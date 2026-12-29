'use strict'

// `ops work` (caso 744, `docs/plans/autonomous-roles.md` §7, fase 2): al prender la máquina, despierta a las funciones
// que corren en ella mientras haya trabajo y quepa en el tope. Toma lo que `autobuild` ya separa en dos sesiones:
// `takes: Ready` construye con `--role build` y `takes: Review` revisa con `--role review`, las dos con el mismo id de
// runner, `work-<máquina>`, que es lo que deja a quien revisa tomar el WIP en Review y a quien construye retomar lo que
// le devolvieron. Lanza con el comando de la instancia (`work.launch` de `ops.config.json`) y cuenta con `ops runs`.

const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const { spawnSync } = require('node:child_process')
const ST = require('../planning/staffing')
const RC = require('../planning/recurring')
const P = require('../planning/parser')
const { machine } = require('../config/machine')
const { roundsOf, validRounds } = require('../config/work')
const { isObject, readJson } = require('../core/values')
const { WORK_LOCK } = require('../core/trails')
const { alive } = require('../hooks/machine-lock')
const { installRoot } = require('../automation/runners')
const { fail, NOW, TODAY, useRoot, REFUSED, USAGE } = require('./io')
const { record, events, tokensOf, CLOSED } = require('./runs')

const OPS = path.join(__dirname, 'ops.js')
// Las fases que tiene un recorrido que las tome por separado (plan §7, fase 2). Las demás piden partir `autobuild`.
const ROLES = { Ready: 'build', Review: 'review' }
// Claude Code corta a los diez minutos lo que `-p` dejó en segundo plano, que es todo `autobuild`, y sale con 0 (caso
// 776). Un número y no 0, para que un recorrido colgado termine y suelte el candado. Otro runner la ignora.
const CEILING = { CLAUDE_CODE_PRINT_BG_WAIT_CEILING_MS: String(2 * 60 * 60 * 1000) }
// Dónde va el pedido en `work.launch`; sin él, al final.
const PROMPT = '{prompt}'

const ops = (args, env = {}) => spawnSync(process.execPath, [OPS, ...args],
  { encoding: 'utf8', env: { ...process.env, ...env } })

// Cada lectura integra el árbol de tareas si pasaron diez minutos, como en `autobuild`: así el primero trae lo nuevo.
function context(planning, runner) {
  const read = ops(['context', planning, '--runner-id', runner, '--sync-every', '10m', '--json'])
  try { return JSON.parse(read.stdout) } catch { return null }
}

// Si una vuelta avanzó: otra tarea, otra fase o más pasos tildados.
const mark = (ctx) => {
  const wip = (ctx && ctx.wip) || {}
  return JSON.stringify([(ctx && ctx.task && ctx.task.slug) || '', wip.phase || '', wip.complete || 0])
}

// Lo devuelto en un encendido anterior también despierta por `returned`: el último evento de la tarea lo dice. Sólo un
// retrabajo terminado lo consume, o uno que salió bien y no movió nada: relanzarlo en cada encendido gastaría lo mismo
// para nada. Uno cortado —la máquina se apagó, el runner falló o lo paró— deja la devolución pendiente.
function returnedBefore(root, task, maker) {
  const log = events(root)
  const stuck = (one) => one.event === 'blocked'
    && log.some((run) => run.run === one.run && run.event === 'interrupted' && run.exit === 0)
  const mine = log.filter((one) => one.task === task
    && (one.event === 'returned' || (one.function === maker && (one.event === 'finished' || stuck(one)))))
  return mine.length > 0 && mine.at(-1).event === 'returned'
}

function launcher(root) {
  const config = readJson(path.join(root, 'ops.config.json'))
  const launch = isObject(config) && isObject(config.work) ? config.work.launch : null
  const ok = Array.isArray(launch) && launch.length && launch.every((one) => typeof one === 'string' && one.trim())
  if (!ok) {
    fail('ops work: falta `work.launch` en ops.config.json, la lista con el comando que lanza un runner y sus '
      + 'argumentos; ops work pone el pedido donde diga {prompt}, o al final, y lee el JSON de su salida.', USAGE)
  }
  if (launch[0] === PROMPT || launch.filter((one) => one === PROMPT).length > 1) {
    fail('ops work: work.launch lleva {prompt} a lo sumo una vez y nunca como programa.', USAGE)
  }
  const rounds = roundsOf(config.work)
  if (!validRounds(rounds)) fail('ops work: work.rounds tiene que ser un entero mayor que 0.', USAGE)
  return { launch, rounds }
}

// Una sola por máquina: dos lanzarían sobre el mismo id de runner y se pisarían el WIP. El estado lo dice el contenido
// (R28). Un pid que ya no vive, o uno de antes de reiniciar —otro proceso pudo heredar el número—, es un encendido
// anterior que se cortó.
// shortcut: leer y escribir no es atómico, lo reabre `ops work --watch` (748), que arranca solo y puede chocar consigo.
const BOOT = '/proc/sys/kernel/random/boot_id'
const boot = () => { try { return fs.readFileSync(BOOT, 'utf8').trim() } catch { return '' } }
function lock(root) {
  const file = path.join(root, WORK_LOCK)
  const held = readJson(file)
  const sameBoot = isObject(held) && (!held.boot || held.boot === boot())
  if (isObject(held) && held.status === 'running' && Number.isInteger(held.pid) && sameBoot && alive(held.pid)) {
    fail(`ops work ya corre en esta máquina (pid ${held.pid}, desde ${held.at}).`, REFUSED)
  }
  fs.writeFileSync(file, `${JSON.stringify({ status: 'running', pid: process.pid, boot: boot(), at: NOW() })}\n`)
  return () => fs.writeFileSync(file, `${JSON.stringify({ status: 'idle', at: NOW() })}\n`)
}

// Las corridas que un encendido anterior dejó abiertas —la máquina se apagó con el runner adentro— se cierran con su
// reserva, si tenían, como un runner que murió.
// shortcut: no distingue la corrida viva de otro lanzador de la misma función, lo reabre el piloto (745) si usa ambos.
function orphans(root, names, here) {
  const log = events(root)
  const closed = new Set(log.filter((one) => CLOSED.includes(one.event)).map((one) => one.run))
  return log.filter((one) => one.event === 'started' && one.machine === here && names.includes(one.function)
    && !closed.has(one.run)).map((one) => {
    ops(['runs', 'finish', root, one.run, '--exit', '137'])
    return one.run
  })
}

function work(dir, cli) {
  useRoot(dir)
  const root = path.resolve(dir || '.')
  const planning = path.join(root, 'planning')
  const broken = ST.errors(root)
  if (broken.length) fail(`la declaración de funciones no se puede usar:\n  ${broken.join('\n  ')}`, USAGE)
  const staffing = ST.read(root)
  const here = machine(root)
  if (here.error) fail(here.error, USAGE)
  if (!here.id) fail(`esta máquina todavía no tiene id: lo crea ops machine ${root}.`, USAGE)
  const mine = Object.entries(staffing.functions).filter(([, one]) => one.machine === here.id)
  if (!mine.length) fail(`ninguna función de organization/functions/ corre en ${here.id}.`, USAGE)
  const { launch, rounds } = launcher(root)
  const out = { machine: here.id, skipped: [], closed: [], due: [], rounds: [], stop: '', reason: '', trouble: false }
  const base = { machine: here.id, account: staffing.machines[here.id].account }
  const by = {}
  for (const [name, one] of mine) {
    const role = ROLES[one.takes]
    if (!role) out.skipped.push(`${name} toma ${one.takes}: ops work lanza por ahora sólo Ready y Review`)
    else if (by[role]) out.skipped.push(`${name} toma ${one.takes}, como ${by[role].name}: corre la primera`)
    else by[role] = { name, wakes: Array.isArray(one.wakeOn) ? one.wakeOn : ST.WAKES }
  }
  const unlock = lock(root)
  try {
    out.closed = orphans(root, mine.map(([name]) => name), here.id)
    out.due = RC.warnings(RC.status({ ...RC.read(planning), done: P.readDone(planning), today: TODAY() }))
    loop({ root, planning, runner: `work-${here.id}`, launch, rounds, by, out, base })
  } finally { unlock() }
  report(out, cli)
}

function loop({ root, planning, runner, launch, rounds, by, out, base }) {
  // `stop` es la parada con nombre del vocabulario de PROTOCOL.md; `end`, el final sin parada: la cola se vació.
  // `trouble`, el final que alguien tiene que mirar: `ops work` sale distinto de 0.
  const stop = (reason, detail) => { out.reason = reason; out.stop = detail; out.trouble = true }
  const end = (detail) => { out.stop = detail }
  const trouble = (detail) => { out.stop = detail; out.trouble = true }
  let returned = false
  for (let round = 0; round < rounds; round += 1) {
    const ctx = context(planning, runner)
    if (!ctx) return trouble('ops context no devolvió JSON')
    if (ctx.blocked) return end(`planning frenado: ${ctx.blocked}`)
    const wip = ctx.wip
    const review = Boolean(wip) && /^review$/i.test(String(wip.phase))
    if (!wip && !ctx.task) return end('la cola está vacía')
    const role = review ? 'review' : 'build'
    const task = (ctx.task && ctx.task.slug) || ''
    if (!review && !returned && by.build) returned = returnedBefore(root, task, by.build.name)
    const wake = review || !returned ? 'task' : 'returned'
    const fn = by[role]
    if (!fn) {
      return end(`${review ? 'una tarea espera revisión' : 'hay una tarea por construir'} y ninguna función de esta `
        + `máquina toma ${review ? 'Review' : 'Ready'}`)
    }
    if (!fn.wakes.includes(wake)) return end(`${fn.name} no despierta con ${wake} (wakeOn)`)
    const started = ops(['runs', 'start', root, '--function', fn.name, '--task', task, '--json'])
    if (started.status === REFUSED) return stop('limit-reached', started.stderr.trim())
    if (started.status !== 0) return trouble(`ops runs start falló: ${started.stderr.trim()}`)
    let run = ''
    try { run = JSON.parse(started.stdout).run } catch { run = '' }
    if (!run) return trouble(`ops runs start no devolvió el id de la corrida: ${started.stdout.trim()}`)
    const ran = launchOne(root, launch, role, { CAUCE_RUNNER: runner, CAUCE_FUNCTION: fn.name, CAUCE_RUN: run })
    const after = context(planning, runner)
    const phase = (after && after.wip && after.wip.phase) || ''
    // `finish` con exit 0 exige el usage: sin él, la corrida se cierra con exit distinto de 0 y su reserva.
    const finish = ['runs', 'finish', root, run, '--exit', String(ran.usage ? ran.exit : ran.exit || 1)]
    if (ran.usage) finish.push('--usage', ran.usage)
    if (phase) finish.push('--phase', phase)
    // Un exit 0 no dice que entregó (caso 776), y sin WIP tampoco: pudo cortarse antes de escribirlo.
    if (role === 'build' && !/^review$/i.test(phase)) finish.push('--undelivered')
    const closed = ops(finish)
    fs.rmSync(ran.dir, { recursive: true, force: true })
    out.rounds.push({ function: fn.name, role, task, run, exit: ran.exit, phase })
    if (closed.status !== 0) return trouble(`ops runs finish falló: ${closed.stderr.trim()}`)
    if (ran.error) return trouble(`el lanzador no arrancó: ${ran.error}`)
    if (!ran.usage && ran.exit === 0) {
      return trouble('el lanzador salió con 0 sin dejar en su salida el JSON con usage: la corrida se cerró con su '
        + 'reserva, si tenía')
    }
    const event = { ...base, function: fn.name, task, run }
    returned = review && Boolean(after && after.wip) && /^build$/i.test(phase)
    if (returned) record(root, { ...event, event: 'returned' })
    if (mark(after) === mark(ctx)) {
      record(root, { ...event, event: 'blocked' })
      return trouble(`${task || 'la tarea'} no avanzó en la última vuelta: queda para una persona`)
    }
  }
  const turns = rounds === 1 ? 'vuelta' : 'vueltas'
  return trouble(`${rounds} ${turns} en un encendido: se para para que alguien mire la cola`)
}

// El pedido va donde la lista dice `{prompt}`, o al final si no lo dice (caso 760): una bandera que acepta varios
// valores, como `--allowedTools` de claude, se lo come si va justo detrás de los suyos. El JSON del runner sale por
// stdout y queda en un archivo para `runs finish --usage`. stderr se ve, porque es lo que alguien mira si algo sale
// mal. Corre donde está instalado el runner, que en sidecar es la carpeta de arriba: desde la raíz ops no encontraría
// `/autobuild`.
function launchOne(root, launch, role, env) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cauce-work-'))
  const file = path.join(dir, 'usage.json')
  const fd = fs.openSync(file, 'w')
  const prompt = `/autobuild --role ${role}`
  const args = launch.includes(PROMPT) ? launch.slice(1).map((one) => (one === PROMPT ? prompt : one))
    : [...launch.slice(1), prompt]
  const done = spawnSync(launch[0], args,
    { cwd: installRoot(root), env: { ...CEILING, ...process.env, ...env }, stdio: ['ignore', fd, 'inherit'] })
  fs.closeSync(fd)
  // Sin arrancar —el programa no existe— no hay exit ni señal: 127, como el shell.
  if (done.error) return { exit: 127, usage: '', dir, error: done.error.message }
  const exit = Number.isInteger(done.status) ? done.status : 128 + (os.constants.signals[done.signal] || 1)
  // El mismo juicio que `runs finish`: un JSON que ése rechazaría dejaría la corrida abierta.
  return { exit, usage: tokensOf(file) === null ? '' : file, dir }
}

function report(out, cli) {
  if (out.trouble) process.exitCode = 1
  if (cli.has('--json')) return console.log(JSON.stringify(out))
  console.log(`ops work en ${out.machine}`)
  for (const one of out.closed) console.log(`  · cerrada con su reserva, si tenía, de un encendido anterior: ${one}`)
  for (const one of out.skipped) console.log(`  · ${one}`)
  for (const one of out.due) console.log(`  · para promover: ${one}`)
  for (const one of out.rounds) {
    console.log(`  ${one.function} (${one.role}) ${one.task || '-'}: exit ${one.exit}, queda en ${one.phase || '-'}`)
  }
  console.log(`Paró${out.reason ? ` (${out.reason})` : ''}: ${out.stop}.`)
}

module.exports = { work }
