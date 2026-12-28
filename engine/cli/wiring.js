'use strict'

// Lo que conecta la instancia con el afuera: qué hay en el workspace, qué falta para arrancar, los
// proveedores externos y el wiring del runner. Ninguno decide sobre planning; los cuatro escriben o leen
// configuración de borde.

const fs = require('node:fs')
const path = require('node:path')
const F = require('../core/files')
const I = require('../integrations/registry')
const SE = require('../secrets')
const A = require('../automation')
const SC = require('../core/scan')
const OB = require('../core/onboarding')
const IN = require('./instance')
const ST = require('../planning/state')
const { fail, opsRoot, USAGE, REFUSED } = require('./io')

// Cuántos servicios se listan en pantalla antes de recortar. El resto sigue en `--json`, que es lo que
// consume el recorrido de arranque: recortar la lista es para leerla, no para acotar lo que se sabe.
const MAX_LISTED = 20

const INTEGRATION = {
  list: {
    run: (root) => {
      for (const [name, entry] of Object.entries(providerRegistry(root).config.providers || {})) {
        const state = I.providerState(root, name)
        const mark = !entry.enabled ? '○' : { ready: '●', incomplete: '◐', unreadable: '⚠' }[state]
        const note = mark === '◐'
          ? `  — falta completar integrations/${name}/config.json y poner enabled: true`
          : mark === '⚠'
            ? `  — integrations/${name}/config.json no se puede leer: "integration check" dice por qué`
            : ''
        console.log(`${mark} ${name} [${entry.adapter}]${note}`)
      }
    },
  },
  enable: {
    missing: 'Falta <provider>.',
    run: (root, provider) => {
      const source = path.join(IN.PROJECT_ROOT, 'template', 'integrations', provider)
      const fromCauce = fs.existsSync(source)
      // Sin molde en Cauce no hay andamiaje que reponer: habilitar un proveedor propio es sólo el interruptor.
      const own = !fromCauce && (providerRegistry(root).config.providers || {})[provider]
        && fs.existsSync(path.join(root, 'integrations', provider))
      if (!fromCauce && !own) {
        fail(`Cauce no trae un adaptador para ${provider}. Uno propio vive en integrations/${provider}/ y se `
          + `registra en integrations/config.json con "adapter": "./adapter.js"; con eso, enable lo conecta.`, USAGE)
      }
      // Habilitar no es inicializar: repone lo que falte y conserva lo que ya esté. Una instancia que
      // trae el andamiaje de una versión anterior —o que ya tiene snapshots— sólo quiere el interruptor.
      providerRegistry(root)
      if (fromCauce) IN.copyTemplate(source, path.join(root, 'integrations', provider), {}, true)
      switchProvider(root, provider, true)
      console.log(`✓ ${provider}: conectado al proyecto y andamiaje en integrations/${provider}/.`)
      // Sólo se pide lo que falta: reencender un proveedor ya configurado no debería mandar a
      // completar un archivo que la empresa terminó hace meses.
      const state = I.providerState(root, provider)
      if (state === 'ready') {
        console.log(`  Su configuración ya estaba completa: "integration sync" puede correr.`)
        return
      }
      if (state === 'unreadable') {
        console.log(`  Su configuración existe y no se puede leer: "integration check" dice por qué.`)
        return
      }
      console.log(`  Falta lo tuyo: completá integrations/${provider}/config.json y poné enabled: true ahí.`)
      console.log(`  Hasta entonces "integration sync" se niega, que es lo correcto: no hay a dónde apuntar.`)
    },
  },
  // Apagar no desinstala: `integrations/<proveedor>/` puede tener snapshots y borradores de la
  // empresa, y borrarlos para desconectar una integración sería perder trabajo suyo. El andamiaje
  // queda, callado, y volver a encenderlo no pierde nada.
  disable: {
    missing: 'Falta <provider>.',
    run: (root, provider) => {
      switchProvider(root, provider, false)
      console.log(`✓ ${provider}: desconectado del proyecto. "integration sync" deja de correrlo.`)
      if (fs.existsSync(path.join(root, 'integrations', provider))) {
        console.log(`  integrations/${provider}/ queda como está: ahí pueden vivir snapshots y borradores tuyos.`)
      }
    },
  },
  check: {
    run: (root, provider) => {
      const result = I.validate(root, provider || '')
      for (const warning of result.warnings) console.warn(`⚠ ${warning}`)
      for (const error of result.errors) console.error(`✗ ${error}`)
      if (result.errors.length) fail(`${result.errors.length} error(es) de integración`, REFUSED)
      console.log(`✓ integraciones válidas${provider ? `: ${provider}` : ''}`)
    },
  },
  sync: {
    missing: 'sync exige <provider>',
    run: async (root, provider, key, cli) => {
      const result = await I.sync(root, provider, { fixture: cli.value('--fixture'), payload: cli.value('--payload') })
      console.log(
        `✓ ${provider}: ${result.total} items · ${result.created} nuevos · ` +
          `${result.refreshed} refrescados · ${result.preserved} curados preservados`,
      )
      // Lo que el remoto dejó de tener sí cambia el staging, y se contaba sin decirlo: un item que
      // desaparece se borra o queda marcado según tenga curación. Se nombra sólo cuando pasó, porque
      // en la corrida normal los dos son cero y anunciarlo cada vez es ruido.
      if (result.removed) console.log(`  − ${result.removed} sin curar se fueron del remoto y se borraron`)
      if (result.demoted) {
        console.log(`  ↓ ${result.demoted} curados bajaron de ready a pending porque el remoto cambió: `
          + 'reconciliá y volvé a marcarlos')
      }
      if (result.partial) console.log('  ↳ el payload no trajo todo (complete: false): no se borró nada de lo ausente')
      if (result.foreign) {
        console.log(`  ↳ ${result.foreign} de otra persona ya curados: siguen como candidatos y no se pisaron`)
      }
      if (result.missing) {
        console.log(`  ⚠ ${result.missing} con curación ya no están en el remoto: quedan marcados`)
      }
    },
  },
  promote: {
    missing: 'promote exige <provider> <remote-key>',
    needsKey: true,
    run: (root, provider, key) => {
      const result = I.promote(root, provider, key)
      console.log(`✓ ${provider}:${result.key} promovido como ${result.kind}`)
    },
  },
  'writeback-plan': {
    missing: 'writeback-plan exige <provider>',
    run: (root, provider) => console.log(JSON.stringify(I.writebackPlan(root, provider), null, 2)),
  },
}

// Las tres reconciliaciones son el mismo comando con otra operación: se declaran en el mismo lugar
// para que agregar una cuarta no pida tocar el despachador.
for (const operation of ['reset', 'rebase', 'reconcile']) {
  INTEGRATION[operation] = {
    missing: `${operation} exige <provider> <remote-key>`,
    needsKey: true,
    run: (root, provider, key) => {
      const changed = I.reconcile(root, provider, operation, [key])
      console.log(`✓ ${provider}: ${operation} aplicado a ${changed.join(', ')}`)
    },
  }
}

function scan(target, cli) {
  const root = path.resolve(target || '.')
  const result = { root, services: target ? SC.candidates(root) : SC.inventory(root) }
  if (cli.has('--json')) return console.log(JSON.stringify(result, null, 2))
  // Un monorepo de sesenta paquetes no se lee en pantalla. Se recorta, y se dice cuánto: un corte que no
  // se anuncia hace pasar lo listado por todo lo que hay.
  for (const service of result.services.slice(0, MAX_LISTED)) {
    // El proyecto que vive en la raíz se nombra por su carpeta: `.` a secas no dice de cuál se habla.
    const label = service.path === '.' ? `. (${path.basename(service.root || result.root)})` : service.path
    // La lista llega entera —quien busca credenciales la necesita así, ver `core/scan.js`— y el recorte
    // de pantalla se aplica acá, junto al de servicios de arriba y por la misma razón.
    const shown = service.env ? service.env.names.slice(0, service.env.names.length - service.env.truncated) : []
    const expects = service.env
      ? `\n    espera ${shown.join(', ')}${service.env.truncated ? ` y ${service.env.truncated} más` : ''} `
        + `(${service.env.file})`
      : ''
    console.log(
      `${label} [${(service.runtimes || []).join(', ')}]${SC.commandsLine(service.commands)}${expects}`,
    )
  }
  if (result.services.length > MAX_LISTED) {
    console.log(`… y ${result.services.length - MAX_LISTED} más, todos en --json`)
  }
  console.log(`${result.services.length} candidato(s). Cuál es el producto y cuál quedó muerto lo ` +
    'decide una persona.')
}

// Sólo lo declarado y de dónde salió: un comando inventado se lee igual que uno real.
function onboard(rootArg, cli, runner = '') {
  const root = path.resolve(rootArg || '.')
  const services = SC.inventory(root)
  const state = OB.guide(root, services)
  if (cli.has('--json')) {
    return console.log(JSON.stringify({ ...state, roots: SC.workspaceRoots(root), servicios: services }, null, 2))
  }
  // La pregunta primero, y el inventario después: de qué trata el proyecto es lo mismo esté vacío,
  // sea un monorepo o sean diez repos, y empezar por lo que se encontró invierte de qué se trata esto.
  if (state.fresh) {
    console.log(`${state.opening}\n`)
    console.log(`Según lo que contestes salen hasta ${state.followUps} preguntas más, con las palabras de`)
    console.log('este proyecto, hasta cubrir lo que haga falta de esto:\n')
    for (const dimension of state.dimensions) console.log(`  · ${dimension.need}`)
    console.log('')
  }
  const listed = services.slice(0, MAX_LISTED)
    .map((service) => (service.path === '.' ? 'la raíz del repositorio (.)' : service.path)).join(', ')
  const more = services.length > MAX_LISTED ? ` y ${services.length - MAX_LISTED} más` : ''
  console.log(services.length
    ? `Mientras tanto, esto es lo que hay: ${listed}${more}`
    : 'Mientras tanto, en el workspace todavía no hay ningún proyecto.')
  if (!state.fresh) {
    const parts = [state.written.organization && 'organization/', state.written.roadmap && 'el roadmap']
      .filter(Boolean).join(' y ')
    console.log(`Esta instancia ya tiene ${parts} escrito: el arranque no la va a pisar.`)
    return
  }
  // Un solo cierre: tres líneas que suenan a final se leen como tres finales, y quien recién instaló
  // termina sin saber cuál era el paso.
  // La sesión desde la que se corrió `init` no tiene los subagentes recién instalados (caso 502). `ninguno` no es
  // un runner que abrir.
  const own = A.RUNNER_NAMES.includes(runner)
  const anew = own && A.insideSession(A.runnerManifest(root, runner)) ? 'una sesión nueva de ' : ''
  console.log(own
    ? `\n→ Abrí ${anew}${runner} acá y contestale esa pregunta.`
    : '\n→ Contestá esa pregunta cuando corras el arranque.')
  console.log('  Con tus respuestas escribe organization/, el mapa real en'
    + ' organization/workspace.md y la primera épica.')
}

// El registro de proveedores, leído igual por todos los que lo tocan. `list` lo parseaba suelto y un
// archivo roto salía como un error de JSON sin contexto.
function providerRegistry(root) {
  const file = path.join(root, 'integrations', 'config.json')
  try { return { file, config: JSON.parse(fs.readFileSync(file, 'utf8')) } } catch (error) {
    return fail(`integrations/config.json ilegible: ${error.message}`, USAGE)
  }
}

function switchProvider(root, provider, enabled) {
  const { file, config } = providerRegistry(root)
  if (!config.providers || !config.providers[provider]) {
    fail(`${provider} no está en integrations/config.json.`, USAGE)
  }
  config.providers[provider].enabled = enabled
  F.atomicWriteJson(file, config)
}

async function integration(action, rootArg, provider, key, cli) {
  const step = INTEGRATION[action]
  if (!step) fail(`Acción de integración desconocida: ${action || '(vacía)'}`, USAGE)
  if (step.missing && (!provider || (step.needsKey && !key))) fail(step.missing, USAGE)
  await step.run(path.resolve(rootArg || '.'), provider, key, cli)
}

function automation(action, rootArg, runnerName, cli) {
  const root = opsRoot(rootArg)
  if (action === 'list-hooks') return A.listHooks()
  if (!fs.existsSync(path.join(root, 'ops.config.json'))) {
    fail(`${root} no es una instancia de Cauce: falta ops.config.json. Pasá la raíz de la instancia.`, USAGE)
  }
  if (action === 'list') {
    for (const name of A.RUNNER_NAMES) {
      const runner = A.runnerManifest(root, name)
      // La misma resolución que usan `install`, `doctor` y `uninstall`: en `sidecar` el wiring vive
      // en el padre, donde el dev abre su herramienta. Componer la ruta contra la instancia sólo
      // acierta en `embedded`, y dejaba a los cuatro adaptadores marcados como no instalados en el
      // modo por defecto, con `doctor` diciendo lo contrario dos líneas después.
      const installed = fs.existsSync(A.runnerPaths(root, name, runner).configTarget)
      const capabilities = Object.entries(runner.capabilities)
        .filter(([, enabled]) => enabled)
        .map(([capability]) => capability)
        .join(', ')
      console.log(`${installed ? '●' : '○'} ${name}${installed ? ' [instalado]' : ''} · ${capabilities}`)
    }
    return
  }
  if (action === 'check') {
    const errors = A.check(root)
    for (const error of errors) console.error(`✗ ${error}`)
    if (errors.length) fail(`${errors.length} error(es) de automatización`, REFUSED)
    console.log(
      `✓ automatización válida: ${A.GUARD_NAMES.length} guards, ${A.RUNNER_NAMES.length} adaptadores`,
    )
    // De los guards instalados hay uno que no siempre corre, y un guard que a veces no corre tiene que
    // decir cuándo. `plan-first` queda inerte mientras el planning no declare ninguna tarea; sin esta
    // línea la condición sería invisible y el conteo de arriba prometería una cobertura que no está.
    const planning = path.join(root, 'planning')
    if (fs.existsSync(planning) && !ST.hasTasks(planning)) {
      console.log('  plan-first: inerte, el planning todavía no declara tareas')
    }
    return
  }
  if (action === 'doctor') {
    let result
    try { result = A.doctor(root, runnerName) } catch (error) { fail(error.message, USAGE) }
    if (result.errors.length) {
      fail(`${runnerName}: ${result.errors.length} error(es), ${result.warnings.length} advertencia(s)`, REFUSED)
    }
    // Lo que carga una sesión entera, que es lo que mide el aviso de Claude Code (caso 532): sólo de Claude, que es
    // quien lleva esa cuenta.
    if (runnerName === 'claude') {
      const { installRoot } = require('../automation/runners')
      const SL = require('../automation/session-load')
      console.log(`  ${SL.loadLine(installRoot(root), { opsRoot: root, delivered: SL.delivered(root) })}`)
    }
    console.log(`✓ ${runnerName}: adaptador operativo (${result.warnings.length} advertencia(s))`)
    return
  }
  if (action === 'uninstall') {
    try { A.uninstall(root, runnerName, console) } catch (error) { fail(error.message, USAGE) }
    console.log('  la instancia sigue en pie: borrar la carpeta ops es una decisión aparte.')
    return
  }
  if (action === 'install') {
    let runner
    const force = cli.has('--force')
    try { runner = A.install(root, runnerName, console, { force }) } catch (error) { fail(error.message, USAGE) }
    if (runnerName === 'codex') {
      console.log('  Codex deja los hooks nuevos o cambiados sin correr hasta que los confíes: abrí una sesión')
      console.log('  y usá /hooks para revisarlos y marcarlos como confiables.')
    }
    if (!runner.capabilities.nativeHooks) {
      console.log(`  ${runnerName} no expone hooks nativos; aplica guards como prechecks.`)
    }
    const result = A.doctor(root, runnerName, console, { afterInstall: true })
    if (result.errors.length) fail(`${runnerName}: instalación incompleta`, REFUSED)
    console.log(`✓ ${runnerName}: adaptador operativo (${result.warnings.length} advertencia(s))`)
    return
  }
  fail(`Acción de automatización desconocida: ${action || '(vacía)'}`, USAGE)
}

function secrets(action, rootArg) {
  if (action !== 'check') fail(`Acción de secretos desconocida: ${action || '(vacía)'}`, USAGE)
  const result = SE.check(opsRoot(rootArg))
  if (!result.declared) return console.log(`Sin ${SE.DECLARATION}: no hay contrato de secretos que comprobar.`)
  for (const warning of result.warnings) console.log(`⚠ ${warning}`)
  for (const error of result.errors) console.error(`✗ ${error}`)
  if (result.errors.length) fail(`${result.errors.length} error(es) en el contrato de secretos`, REFUSED)
  console.log(`✓ contrato de secretos: ${result.current} servicio(s) al día`)
}

// `init` enciende un proveedor en la misma corrida en que crea la instancia, y ésta es la operación
// que lo hace: se expone para que la composición no tenga que conocer la tabla entera.
const enableProvider = (root, provider) => INTEGRATION.enable.run(root, provider)

module.exports = { scan, onboard, integration, automation, secrets, enableProvider }
