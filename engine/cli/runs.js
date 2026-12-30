'use strict'

// `ops runs` (caso 743, `docs/plans/autonomous-roles.md` §5 y §6): el tope de consumo de los cargos que trabajan
// solos.
// `start` reserva antes de lanzar y, si la cuenta tiene tope, rechaza lo que no cabe; `finish` anota los tokens que
// devolvió el runner; sin subcomando, lo gastado hoy. Todo queda en `planning/.run-log`, local a la máquina como
// `.verify-log`.

const crypto = require('node:crypto')
const fs = require('node:fs')
const path = require('node:path')
const ST = require('../planning/staffing')
const { STOP_REASONS } = require('../planning/stops')
const { machine } = require('../config/machine')
const { fail, NOW, TODAY, REFUSED, USAGE } = require('./io')

const LOG = require('../core/trails').RUNS
// Cuántas corridas terminadas entran en la mediana: las últimas, porque una función cambia de tarea y de tamaño.
const RECENT = 5
const CLOSED = ['finished', 'interrupted']

function events(root) {
  let text = ''
  try { text = fs.readFileSync(path.join(root, LOG), 'utf8') } catch { return [] }
  return text.split('\n').filter(Boolean).flatMap((line) => {
    try { return [JSON.parse(line)] } catch { return [] }
  })
}

// Un número que no lo es —el registro se puede tocar a mano— vale 0, y no se concatena como texto.
const count = (value) => (Number.isFinite(value) ? value : 0)
const append = (root, entry) => fs.appendFileSync(path.join(root, LOG), `${JSON.stringify(entry)}\n`)

function median(values) {
  const sorted = [...values].sort((left, right) => left - right)
  const middle = Math.floor(sorted.length / 2)
  return sorted.length % 2 ? sorted[middle] : Math.round((sorted[middle - 1] + sorted[middle]) / 2)
}

// Lo que hoy ya pesa sobre una cuenta: lo que gastaron las corridas cerradas y la reserva de las que siguen abiertas.
function usedToday(log, account, today) {
  const mine = log.filter((one) => one.account === account && one.day === today)
  const closed = new Set(mine.filter((one) => CLOSED.includes(one.event)).map((one) => one.run))
  return mine.reduce((sum, one) => {
    if (CLOSED.includes(one.event)) return sum + count(one.tokens)
    if (one.event === 'started' && !closed.has(one.run)) return sum + count(one.reserve)
    return sum
  }, 0)
}

// Lo que se aparta antes de lanzar: la mediana de las últimas corridas o, sin ninguna, lo declarado.
function reserveOf(log, name, one) {
  const past = log.filter((entry) => entry.function === name && CLOSED.includes(entry.event)
    && Number.isFinite(entry.tokens)).slice(-RECENT).map((entry) => entry.tokens)
  return past.length ? median(past) : (one.limit || {}).reserveTokens
}

// Una reserva más grande que el tope entero no entra tampoco mañana, y sin corridas nuevas la mediana no se mueve
// (caso 777). Un tope en 0 es `share` en 0, que las apaga a propósito.
const never = (reserve, budget) => (budget > 0 && reserve > budget
  ? `no cabe ningún día: dailyTokens × share de la cuenta tiene que llegar a ${reserve}` : '')

// Una declaración rota frena todas las funciones, también las sanas (plan §5).
function valid(root) {
  const broken = ST.errors(root)
  if (broken.length) fail(`la declaración de funciones no se puede usar:\n  ${broken.join('\n  ')}`, USAGE)
  return ST.read(root)
}

function declared(root, name) {
  const staffing = valid(root)
  if (!Object.hasOwn(staffing.functions, name)) fail(`no hay una función «${name}» en organization/functions/.`, USAGE)
  const one = staffing.functions[name]
  const host = staffing.machines[one.machine]
  const account = staffing.accounts[host.account]
  return { one, account: host.account, budget: ST.budgetOf(account) }
}

function start(root, cli) {
  const name = cli.value('--function')
  if (!name) fail('runs start: falta --function <nombre>.', USAGE)
  const { one, account, budget } = declared(root, name)
  const here = machine(root)
  if (here.error) fail(here.error, USAGE)
  if (!here.id) fail(`${name} corre en ${one.machine}, y ésta todavía no tiene id: lo crea ops machine ${root}.`, USAGE)
  if (here.id !== one.machine) fail(`${name} corre en ${one.machine}, y ésta es ${here.id}: se lanza de allá.`, USAGE)
  const log = events(root)
  const today = TODAY()
  const task = cli.value('--task') || ''
  const base = { at: NOW(), day: today, function: name, machine: here.id, account, task }
  const limit = one.limit || {}
  const ran = log.filter((one) => one.event === 'started' && one.function === name && one.day === today).length
  const reserve = reserveOf(log, name, one) ?? null
  if (budget !== null && !Number.isFinite(reserve)) {
    fail(`${name} no tiene corridas terminadas ni limit.reserveTokens: declaralo para que la primera tenga reserva.`,
      USAGE)
  }
  const used = usedToday(log, account, today)
  let reason = ''
  if (limit.runsPerDay && ran >= limit.runsPerDay) reason = `${name} ya corrió ${ran} de ${limit.runsPerDay} veces hoy`
  else if (budget !== null && used + reserve > budget) {
    reason = `la cuenta ${account} gastó ${used} de ${budget} tokens hoy, y ${name} reserva ${reserve}`
      + (never(reserve, budget) && `; ${never(reserve, budget)}`)
  }
  if (reason) {
    append(root, { ...base, event: 'limit-reached', reserve, reason })
    return fail(`limit-reached: ${reason}. No se lanza; la corrida en curso, si hay, termina igual.`, REFUSED)
  }
  const run = `${today}-${crypto.randomBytes(3).toString('hex')}`
  append(root, { ...base, event: 'started', run, reserve })
  if (cli.has('--json')) return console.log(JSON.stringify({ run, reserve, used, budget }))
  console.log(run)
}

// Los cuatro campos de `usage` que devuelve `claude -p --output-format json`. Los de caché cuentan igual: el cupo de
// un plan no dice cuánto pesa cada uno, y contar de más es la dirección segura. Sin entrada ni salida no es un usage.
// `usage` deja afuera a los subagentes, que en un `autobuild` gastan varias veces más; `modelUsage` los suma (caso
// 744), así que manda cuando viene.
const MODEL_FIELDS = ['inputTokens', 'outputTokens', 'cacheReadInputTokens', 'cacheCreationInputTokens']
function modelTokens(byModel) {
  if (!byModel || typeof byModel !== 'object') return null
  const values = Object.values(byModel).flatMap((one) => MODEL_FIELDS.map((field) => (one || {})[field]))
    .filter(Number.isFinite)
  return values.length ? values.reduce((sum, value) => sum + value, 0) : null
}

function tokensOf(file) {
  let parsed
  try { parsed = JSON.parse(fs.readFileSync(path.resolve(file), 'utf8')) } catch { return null }
  const counted = modelTokens(parsed && parsed.modelUsage)
  if (counted !== null) return counted
  const usage = parsed && parsed.usage
  if (!usage || typeof usage !== 'object') return null
  if (!Number.isFinite(usage.input_tokens) && !Number.isFinite(usage.output_tokens)) return null
  const fields = ['input_tokens', 'output_tokens', 'cache_read_input_tokens', 'cache_creation_input_tokens']
  return fields.reduce((sum, field) => sum + (Number.isFinite(usage[field]) ? usage[field] : 0), 0)
}

function finish(root, id, cli) {
  const log = events(root)
  const begun = log.find((entry) => entry.event === 'started' && entry.run === id)
  if (!id || !begun) fail(`no hay una corrida «${id || ''}» empezada en ${LOG}.`, USAGE)
  if (log.some((one) => one.run === id && CLOSED.includes(one.event))) fail(`la corrida ${id} ya terminó.`, USAGE)
  const exit = Number(cli.value('--exit'))
  if (!Number.isInteger(exit)) fail('runs finish: falta --exit <código de salida del runner>.', USAGE)
  const stop = cli.value('--stop') || ''
  if (stop && !STOP_REASONS.includes(stop)) fail(`--stop «${stop}» no es una parada de PROTOCOL.md.`, USAGE)
  const file = cli.value('--usage')
  // Un runner que murió —matado, sin memoria, la máquina apagada— no deja JSON. Sin cerrarla, su reserva pesaría hasta
  // el fin del día; se cierra con la reserva como lo gastado, que es lo que se había estimado. Sin reserva, que pasa en
  // una cuenta sin tope, queda `null`: un 0 bajaría la mediana, y al poner un tope la función no reservaría nada.
  const estimated = !file && exit !== 0
  const kept = Number.isFinite(begun.reserve) ? begun.reserve : null
  const tokens = estimated ? kept : file ? tokensOf(file) : null
  if (tokens === null && !estimated) {
    fail(`--usage ${file ? path.resolve(file) : '(falta)'} no es el JSON de una corrida con su usage.`, USAGE)
  }
  const { run, reserve, ...rest } = begun
  // El día es el de cuando terminó: lo gastado pesa sobre el día en que se gastó.
  const event = exit === 0 && !cli.has('--undelivered') ? 'finished' : 'interrupted'
  append(root, { ...rest, at: NOW(), day: TODAY(), event, run, tokens, exit,
    phase: cli.value('--phase') || '', stop, ...(estimated ? { estimated: true } : {}) })
}

function list(root, cli) {
  const log = events(root)
  const today = TODAY()
  const staffing = valid(root)
  const accounts = Object.fromEntries(Object.entries(staffing.accounts).map(([name, one]) =>
    [name, { used: usedToday(log, name, today), budget: ST.budgetOf(one) }]))
  const functions = Object.fromEntries(Object.entries(staffing.functions).map(([name, one]) => {
    const mine = log.filter((entry) => entry.function === name && entry.day === today)
    const reserve = reserveOf(log, name, one)
    return [name, { runs: mine.filter((entry) => entry.event === 'started').length,
      runsPerDay: (one.limit || {}).runsPerDay || null,
      tokens: mine.filter((entry) => CLOSED.includes(entry.event))
        .reduce((sum, entry) => sum + count(entry.tokens), 0),
      reserve: Number.isFinite(reserve) ? reserve : null,
      never: never(reserve, accounts[staffing.machines[one.machine].account].budget) }]
  }))
  const stops = log.filter((entry) => entry.day === today && (entry.event === 'limit-reached' || entry.stop))
  if (cli.has('--json')) return console.log(JSON.stringify({ day: today, accounts, functions, stops }))
  console.log(`Hoy, ${today}. Es una estimación: el cupo del plan no se puede leer, y se cuenta lo que devolvió `
    + 'cada corrida.')
  for (const [name, one] of Object.entries(accounts)) {
    console.log(`${name}  ${one.used}${one.budget === null ? ' tokens, sin tope' : ` de ${one.budget} tokens`}`)
  }
  for (const [name, one] of Object.entries(functions)) {
    console.log(`  ${name}: ${one.runs}${one.runsPerDay ? ` de ${one.runsPerDay}` : ''} corridas, ${one.tokens} tokens`
      + (one.never && `; reserva ${one.reserve} y ${one.never}`))
  }
  for (const one of stops) console.log(`  ${one.event === 'limit-reached' ? 'limit-reached' : one.stop}: ${one.reason
    || `${one.function} ${one.task || ''}`.trim()}`)
}

function runs(sub, dir, rest, cli) {
  if (sub === 'start') return start(path.resolve(dir || '.'), cli)
  if (sub === 'finish') return finish(path.resolve(dir || '.'), rest[0], cli)
  return list(path.resolve(sub || '.'), cli)
}

// Un evento del worker con la fecha de hoy: `returned` y `blocked` (caso 744).
const record = (root, entry) => append(root, { at: NOW(), day: TODAY(), ...entry })

module.exports = { runs, record, events, tokensOf, CLOSED }
