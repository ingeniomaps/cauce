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
const { isObject, readJson } = require('../core/values')
const { WORK_LOCK } = require('../core/trails')
const { alive } = require('../hooks/machine-lock')
const { installRoot } = require('../automation/runners')
const { fail, NOW, TODAY, useRoot, REFUSED, USAGE } = require('./io')
const { record, events, CLOSED } = require('./runs')

const OPS = path.join(__dirname, 'ops.js')
// Las fases que tiene un recorrido que las tome por separado (plan §7, fase 2). Las demás piden partir `autobuild`.
const ROLES = { Ready: 'build', Review: 'review' }
// Un tope de vueltas por encendido: cada una lanza un runner, y una cola que no se vacía por un defecto no debería
// gastar el día entero antes de que alguien lo mire.
const ROUNDS = 20

const ops = (args, env = {}) => spawnSync(process.execPath, [OPS, ...args],
  { encoding: 'utf8', env: { ...process.env, ...env } })

// Al prender trae lo nuevo del árbol de tareas, igual que `autobuild` cada diez minutos.
function context(planning, runner) {
  const read = ops(['context', planning, '--runner-id', runner, '--sync-every', '10m', '--json'])
  try { return JSON.parse(read.stdout) } catch { return null }
}

// Lo que dice si una vuelta avanzó: otra tarea, otra fase o más pasos tildados. Igual que antes es una corrida que no
// movió nada, y repetirla gastaría lo mismo para dejar lo mismo.
const mark = (ctx) => {
  const wip = (ctx && ctx.wip) || {}
  return JSON.stringify([(ctx && ctx.task && ctx.task.slug) || wip.task || '', wip.phase || '', wip.complete || 0])
}

function launcher(root) {
  const config = readJson(path.join(root, 'ops.config.json'))
  const launch = isObject(config) && isObject(config.work) ? config.work.launch : null
  const ok = Array.isArray(launch) && launch.length && launch.every((one) => typeof one === 'string' && one)
  if (!ok) {
    fail('ops work: falta `work.launch` en ops.config.json, la lista con el comando que lanza un runner y sus '
      + 'argumentos; ops work le agrega el pedido al final y lee el JSON de su salida.', USAGE)
  }
  return launch
}

// Una sola por máquina: dos lanzarían sobre el mismo id de runner y se pisarían el WIP. El estado lo dice el contenido
// (R28), y un pid que ya no vive es un encendido anterior que se cortó.
function lock(root) {
  const file = path.join(root, WORK_LOCK)
  const held = readJson(file)
  if (isObject(held) && held.status === 'running' && Number.isInteger(held.pid) && alive(held.pid)) {
    fail(`ops work ya corre en esta máquina (pid ${held.pid}, desde ${held.at}).`, REFUSED)
  }
  fs.writeFileSync(file, `${JSON.stringify({ status: 'running', pid: process.pid, at: NOW() })}\n`)
  return () => fs.writeFileSync(file, `${JSON.stringify({ status: 'idle', at: NOW() })}\n`)
}

// Las corridas que un encendido anterior dejó abiertas —la máquina se apagó con el runner adentro— se cierran con su
// reserva, como manda `runs finish` para un runner que murió. Sin eso pesarían sobre el tope hasta el fin del día.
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
  if (!here.id) fail('esta máquina todavía no tiene id: lo genera el primer reclamo.', USAGE)
  const mine = Object.entries(staffing.functions).filter(([, one]) => one.machine === here.id)
  if (!mine.length) fail(`ninguna función de organization/functions/ corre en ${here.id}.`, USAGE)
  const launch = launcher(root)
  const out = { machine: here.id, skipped: [], closed: [], due: [], rounds: [], stop: '', reason: '' }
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
    loop({ root, planning, runner: `work-${here.id}`, launch, by, out, base })
  } finally { unlock() }
  report(out, cli)
}

function loop({ root, planning, runner, launch, by, out, base }) {
  // `stop` es la parada con nombre del vocabulario de PROTOCOL.md; `end`, el final sin parada: la cola se vació.
  const stop = (reason, detail) => { out.reason = reason; out.stop = detail }
  const end = (detail) => { out.stop = detail }
  let returned = false
  for (let round = 0; round < ROUNDS; round += 1) {
    const ctx = context(planning, runner)
    if (!ctx) return end('ops context no devolvió JSON')
    if (ctx.blocked) return end(`planning frenado: ${ctx.blocked}`)
    const wip = ctx.wip
    const review = Boolean(wip) && /^review$/i.test(String(wip.phase))
    if (!wip && !ctx.task) return end('la cola está vacía')
    const role = review ? 'review' : 'build'
    const wake = review || !returned ? 'task' : 'returned'
    const fn = by[role]
    if (!fn) {
      return end(`${review ? 'una tarea espera revisión' : 'hay una tarea por construir'} y ninguna función de esta `
        + `máquina toma ${review ? 'Review' : 'Ready'}`)
    }
    if (!fn.wakes.includes(wake)) return end(`${fn.name} no despierta con ${wake} (wakeOn)`)
    const task = (wip && wip.task) || (ctx.task && ctx.task.slug) || ''
    const started = ops(['runs', 'start', root, '--function', fn.name, '--task', task, '--json'])
    if (started.status === REFUSED) return stop('limit-reached', started.stderr.trim())
    if (started.status !== 0) fail(started.stderr.trim() || 'ops runs start falló', USAGE)
    const { run } = JSON.parse(started.stdout)
    const ran = launchOne(root, launch, role, { CAUCE_RUNNER: runner, CAUCE_FUNCTION: fn.name, CAUCE_RUN: run })
    const after = context(planning, runner)
    const phase = (after && after.wip && after.wip.phase) || ''
    // Sin el JSON del runner no hay tokens que contar: se cierra como uno que murió, con su reserva.
    const finish = ['runs', 'finish', root, run, '--exit', String(ran.usage ? ran.exit : ran.exit || 1)]
    if (ran.usage) finish.push('--usage', ran.usage)
    if (phase) finish.push('--phase', phase)
    ops(finish)
    fs.rmSync(ran.dir, { recursive: true, force: true })
    out.rounds.push({ function: fn.name, role, task, run, exit: ran.exit, phase })
    if (!ran.usage && ran.exit === 0) {
      return end('el lanzador salió con 0 sin dejar en su salida el JSON con usage: la corrida se cerró con su reserva')
    }
    const event = { ...base, function: fn.name, task, run }
    returned = review && Boolean(after && after.wip) && /^build$/i.test(phase)
    if (returned) record(root, { ...event, event: 'returned' })
    if (mark(after) === mark(ctx)) {
      record(root, { ...event, event: 'blocked' })
      return end(`${task || 'la tarea'} no avanzó en la última vuelta: queda para una persona`)
    }
  }
  return end(`${ROUNDS} vueltas en un encendido: se para para que alguien mire la cola`)
}

// El pedido va al final del comando de la instancia; el JSON del runner sale por stdout y queda en un archivo para
// `runs finish --usage`. stderr se ve, porque es lo que alguien mira si algo sale mal. Corre donde está instalado el
// runner, que en sidecar es la carpeta de arriba: desde la raíz ops no encontraría `/autobuild`.
function launchOne(root, launch, role, env) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cauce-work-'))
  const file = path.join(dir, 'usage.json')
  const fd = fs.openSync(file, 'w')
  const done = spawnSync(launch[0], [...launch.slice(1), `/autobuild --role ${role}`],
    { cwd: installRoot(root), env: { ...process.env, ...env }, stdio: ['ignore', fd, 'inherit'] })
  fs.closeSync(fd)
  const exit = Number.isInteger(done.status) ? done.status : 128 + (os.constants.signals[done.signal] || 1)
  let usage = ''
  try {
    const parsed = JSON.parse(fs.readFileSync(file, 'utf8'))
    if (isObject(parsed) && isObject(parsed.usage)) usage = file
  } catch { usage = '' }
  return { exit, usage, dir }
}

function report(out, cli) {
  if (cli.has('--json')) return console.log(JSON.stringify(out))
  console.log(`ops work en ${out.machine}`)
  for (const one of out.closed) console.log(`  · cerrada con su reserva, de un encendido anterior: ${one}`)
  for (const one of out.skipped) console.log(`  · ${one}`)
  for (const one of out.due) console.log(`  · para promover: ${one}`)
  for (const one of out.rounds) {
    console.log(`  ${one.function} (${one.role}) ${one.task || '-'}: exit ${one.exit}, queda en ${one.phase || '-'}`)
  }
  console.log(`Paró${out.reason ? ` (${out.reason})` : ''}: ${out.stop}.`)
}

module.exports = { work }
