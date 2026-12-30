# Cauce — sistema operativo reusable para proyectos

Este repositorio convierte planificación escrita en un flujo verificable y recuperable para humanos y
agentes. Está extraído de sistemas en producción, pero no contiene reglas de negocio de ninguno de ellos:
el contexto de cada empresa vive en su propia instancia.

## Qué resuelve

- Una tarea tiene una sola fuente de verdad durante todo su ciclo de vida.
- Una sesión interrumpida se recupera desde el plan del runner en `planning/wip/`, sin reconstruir la intención.
- Las ideas del agente no entran solas a la cola: quedan en `INBOX.md` hasta promoción humana.
- El trabajo que vuelve cada tanto se declara una vez en `RECURRING.md`; el CLI dice cuándo venció y
  nadie lo encola solo.
- Épicas, criterios, tareas y evidencia son validados de forma determinista.
- Vive en su propia carpeta `ops/` dentro del repo, como sidecar `proyecto-ops` para varios repos, o
  embebido en la raíz.
- Incluye un catálogo de cargos reutilizables; el contexto editable de cada empresa vive en
  `organization/`.
- No depende de Claude, Codex, Gemini ni de un stack de aplicación específico.
- Integra herramientas externas mediante adaptadores; Jira es el primer proveedor.

## Inicio rápido

Requiere Node.js 24 o superior y no tiene dependencias externas. No hace falta clonar este repositorio.

```bash
cd mi-repo
npx @ingeniomaps/cauce@latest init        # o: pnpm dlx … init, bunx … init
```

Eso alcanza. `init` crea `./ops`, pregunta con qué runner vas a trabajar y qué integraciones querés,
instala la dependencia, deja el wiring del runner puesto y valida la instancia antes de terminar:

```text
¿Con qué runner vas a trabajar?

  1) claude
  2) codex
  3) gemini
  4) antigravity
  5) ninguno   ← Enter

> 1

¿Habilitar alguna integración?

  1) jira
  2) ninguna   ← Enter

>

· npm install (el motor viene de la dependencia)
✓ claude: adaptador operativo (0 advertencia(s))
✓ planning válido: 0 épica(s), 0 tarea(s) en cola, 0 terminada(s)

2 servicio(s) en el workspace: apps/api, apps/web

¿De qué trata este proyecto? Una línea alcanza.

Según lo que contestes salen hasta 3 preguntas más, con las palabras de
este proyecto, hasta cubrir lo que haga falta de esto:

  · a quién sirve y quién lo usa
  · cómo se sostiene: venta, suscripción, donación, presupuesto interno o trabajo voluntario
  · qué querés que pase en este período y cómo se va a notar
  · qué servicios o carpetas están muertos o fuera de alcance
  · qué sistema externo o MCP hace falta conectar, y contra qué entorno

Mientras tanto, esto es lo que hay: apps/api, apps/web

→ Abrí claude acá y contestale esa pregunta.
  Con tus respuestas escribe organization/, el mapa real en organization/workspace.md y la primera épica.
El ciclo empieza en ops/planning/FLOW.md.
```

El default de las dos preguntas es no hacer nada: instalar un runner escribe en tu repositorio y
habilitar un proveedor deja andamiaje que después hay que completar, así que un Enter apurado no deja
archivos que no pediste. Los dos pasos se pueden agregar más tarde con `automation install` e
`integration enable`.

Queda así, y el resto del repositorio sin tocar:

```text
mi-repo/
├── apps/          tu código, intacto
├── ops/           Cauce: planning/, organization/, flows/, tools/, AGENTS.md, Makefile
├── .claude/       el wiring del runner elegido
└── CLAUDE.md
```

Lo del runner va a la raíz a propósito: ahí abre el dev su herramienta, y uno que sólo viera `ops/` no
tendría acceso a una línea de código.

### Sin preguntas, para un script

Sin terminal —CI, un contenedor, un Dockerfile— `init` no pregunta nada ni descarga nada: materializa la
instancia y dice qué falta. Todo se puede decidir por bandera:

```bash
npx @ingeniomaps/cauce@latest init --runner codex --integration jira --install
```

`--install` es el que instala, con el gestor de paquetes del proyecto; sin él la instancia queda creada pero todavía no funciona, y
la salida lo dice. La dependencia no es opcional: el shim `tools/ops.js`, los cargos, los recorridos y los
adaptadores se resuelven desde `<ops>/node_modules/@ingeniomaps/cauce`, y el lockfile es lo que fija qué
versión del motor corre.

### Dónde vive la instancia

| Situación | Comando | Qué queda |
|---|---|---|
| Un repo: monolito o monorepo | `init` | `ops/` dentro del repo; el runner se instala en la raíz. |
| Varios repos de producto | `init acme-ops --mode sidecar`, desde la carpeta que los contiene | `acme-ops/` hermano de los repos. |
| Planning en la raíz del repo | `init . --mode embedded --force` | `planning/`, `organization/`, `flows/`, `tools/`, `AGENTS.md` y `Makefile` en el primer nivel. |

Los dos primeros son el mismo modo —`sidecar`— y difieren sólo en dónde queda la carpeta: adentro del
repo o al lado. El tercero hay que pedirlo explícito porque es el único que despliega el molde en el
primer nivel del repositorio.

**La sesión del runner se abre donde quedó instalado**: en la raíz del repo, o en la carpeta que contiene los repos
en el sidecar de al lado. Los runners cargan la configuración desde la carpeta en que se abren hasta la raíz de su
repo git, y no más arriba; Claude Code, con su `settings.json`, sólo de la carpeta en que se abre, y por eso `install`
le deja los guards también en el `settings.local.json` de la raíz git. Una sesión abierta dentro de un repo de
producto no ve los guards de la carpeta que lo contiene, y tampoco una abierta en una subcarpeta sin git de una
instalación que no está en un repo. No falla: corre sin Cauce. `install` lo recuerda con la
ruta puesta, y Antigravity tiene una salida para trabajar desde el repo: `agy --add-dir <carpeta>` (caso 393).

El destino debe estar vacío o no existir. `--force` completa archivos faltantes en un directorio que ya
tiene cosas, y nunca sobrescribe los que ya están.

Declarar una dependencia en el repo ops no le impone un stack a nadie: ese repo coordina, no compila. Node y git
sí hacen falta siempre —el motor, los guards y los workflows son JavaScript que corre en Node—; el gestor de paquetes
es el tuyo. Cauce usa npm, pnpm, yarn o bun según `packageManager` de `package.json`; si no está, según el lockfile, y
en una carpeta sin ninguno de los dos, el que lanzó `init`. Yarn, con `nodeLinker: node-modules`.

### El primer ciclo

`init` deja la instancia funcionando, no enterada: `organization/` llega como molde y el roadmap está
vacío. Llenarlo exige leer el repositorio y decidir qué es cada cosa, que es lo que un CLI determinista
no puede hacer, así que ese recorrido vive en el runner:

```text
/onboard    te pregunta de qué trata el proyecto y, según lo que contestes, hasta tres más
            con las palabras de ese proyecto —no un formulario que da por sentado que vendés
            algo—. Con tus respuestas escribe organization/ —el «Mapa real» va en
            workspace.md— y las raíces de ops.config.json.
            Lo deducido queda marcado como supuesto; credenciales, MCP y el permiso de push van
            a planning/human/, un archivo por acción. Cierra con la épica 001, sin promoverla. No corre nada del
            proyecto: verificar los comandos es una historia de esa épica.
/flow       evalúa si una intención posterior es viable y propone su épica.
/autobuild  ejecuta una tarea ya promovida, fase por fase.
```

**Después de `init`, una sesión nueva.** Si corriste `init` desde una sesión de Claude Code, esa sesión no tiene los
subagentes que `/autobuild` necesita: Claude Code los lee al arrancar el proceso. Tampoco cuenta lo que le pediste
antes de instalar, porque el hook que registra tus mensajes todavía no existía. `install` lo avisa con la ruta donde
abrir la nueva (casos 502 y 503).

### Cómo se lo llama en cada runner

El nombre del recorrido es el mismo en todos —`onboard`, `flow`, `autobuild`, `integration-sync`,
`integration-promote`—; el prefijo lo pone cada runner según su espacio de nombres:

| Runner | Se invoca | |
|---|---|---|
| Claude | `/onboard` | workflow ejecutable |
| Gemini | `/cauce:onboard` | comando |
| Antigravity | `cauce:onboard` | skill |
| Codex | `$onboard` | skill |

`automation install` termina diciendo la lista exacta para el runner que instalaste, que es lo que
evita buscar en Gemini el nombre que se usó en Claude. Sin runner, la [tabla de comandos](#comandos) y
[FLOW.md](template/planning/FLOW.md) hacen el mismo camino a mano.

Dentro del proyecto el CLI se invoca con `node tools/ops.js` —o `npx cauce`, que la dependencia deja
disponible—; desde este repositorio, con `node engine/cli/ops.js`. En la tabla de abajo `ops` representa
cualquiera de esas formas.

## Flujo

```text
idea → INBOX → roadmap → BACKLOG → claim → WIP → done/<tarea>.md
                    aprobación      reserva  ejecución    evidencia
```

1. Captura ideas, deuda o lecciones en `INBOX.md`.
2. Especifica el resultado de producto en una épica de `roadmap/`. El workflow `/flow` puede recorrer
   un recorrido —una etapa por dueño de decisión, con su exit gate— y dejar la épica candidata escrita;
   si falta evidencia o autoridad, para y registra la acción humana en vez de suponer.
3. Promueve historias listas a un `## Hito` de `BACKLOG.md`.
4. Un runner reclama la tarea con `ops claim`, para que otro no la tome, y persiste su plan en `wip/<runner>.md`.
5. Tras Build, Review, Verify y QA, escribe la evidencia en `done/<slug>.md` y suelta el reclamo.
6. Al cerrar la última historia, la épica pasa a `closed`.

Lo que vuelve cada tanto —actualizar dependencias, revisar accesos, mirar el gasto del mes— entra por
un costado: se declara una vez en `RECURRING.md` con su cadencia, y `ops recurring planning` dice qué
venció y emite la línea de esa vuelta. Nada se dispara; pegarla en `BACKLOG.md` es el paso 3 de
arriba, hecho por una persona.

Lee [template/planning/PROTOCOL.md](template/planning/PROTOCOL.md) para el contrato completo y
[template/planning/FLOW.md](template/planning/FLOW.md) para operar el ciclo.

## Comandos

| Comando | Función |
|---|---|
| `ops init [destino]` | Materializa una instancia y la deja usable; sin destino, en `ops/` y modo sidecar. |
| `ops scan [workspace]` | Inventaría servicios y comandos declarados, sin correr ninguno. |
| `ops onboard [ops-root]` | Dice qué falta para arrancar y con qué pregunta empezar. |
| `ops check <planning>` | Valida contratos, unicidad, trazabilidad y estados. |
| `ops tree <planning>` | Muestra roadmap, backlog, WIP, inbox y done sin mutar nada. |
| `ops context <planning>` | Emite el contexto mínimo de la tarea vigente para un runner. |
| `ops upgrade <ops-root>` | Actualiza `system/` y el runtime sin tocar lo del proyecto. |
| `ops destroy <ops-root>` | Enumera qué se pierde y, con `--force`, saca wiring e instancia. |
| `ops claim <planning> <tarea>` | Reserva una tarea o un hito para que otro runner no la tome; `ops release` la suelta. |
| `ops done <planning> <tarea> --draft` | Crea un directorio temporal e imprime la ruta donde escribir los campos del cierre. |
| `ops done <planning> <tarea> --fields <archivo>` | Cierra la tarea: escribe su evidencia, la saca de la cola y suelta el reclamo. |
| `ops review <planning> <tarea> --pr <url>` | Publica una tarea construida para que la revise otra persona, que la toma con `ops review-take`. |
| `ops evidence <planning>` | Contrasta la evidencia de lo cerrado contra lo que quedó registrado en la máquina; con `--build`, muestra la que dejó quien construyó. |
| `ops metrics <planning> <hito>` | En el árbol de tareas, cuánto tardó cada tarea de un hito y dónde esperó. |
| `ops inbox\|human\|recurring\|lessons <planning>` | Listan el inbox, las acciones humanas, lo recurrente vencido y las lecciones. |
| `ops debt <ops-root>` | Lista los atajos que el código marca con `shortcut:`. |
| `ops runners <planning>` | Dice qué runners tienen trabajo abierto. |
| `ops promote <planning> <epic-NNN-slug>` | Pasa a la cola los hitos que una épica propone. |
| `ops renumber-epic <planning> <epic-NNN-slug> <NNN>` | Le cambia el número a una épica que chocó con otra. |
| `ops split-backlog <planning>` | Pasa los hitos de `BACKLOG.md` a un archivo por hito. |
| `ops archive <planning> human-actions` | Archiva las acciones humanas resueltas. |
| `ops adopt <planning>` | Registra como línea base la historia que llegó con el proyecto. |
| `ops worktree <planning> <tarea>` | Prepara un árbol de trabajo para una tarea. |
| `ops line <ops-root> <nombre>` | Crea una línea de trabajo; `ops lines` las lista, las junta, las migra y les copia el `.env`. |
| `ops tasks init\|sync\|consolidate\|migrate <ops-root>` | El árbol de tareas de un equipo grande: lo crea, lo publica, lo consolida y le lleva la cola. |
| `ops offboard <ops-root> <persona> --to <persona>` | Da de baja a una persona del árbol de tareas. |
| `ops work <ops-root>` | Experimental: lanza los cargos que trabajan solos en esta máquina; `ops runs` cuenta su gasto y `ops machine` da su id. |
| `ops copy <repo>` | Copia un repositorio para probar un cambio sin tocar el árbol vivo. |
| `ops bench <suelto\|tarea\|sidecar>` | Arma una instancia desechable para probar Cauce. |
| `ops mask [archivo]` | Tapa en un texto lo que no tiene que quedar guardado en la evidencia. |
| `ops agents list [ops-root]` | Lista los cargos visibles resolviendo la precedencia. |
| `ops agents fork <cargo>` | Copia un cargo del catálogo a la empresa, que pasa a mantenerlo. |
| `ops learn <agent>` | Prepara el informe de aprendizaje del período. |
| `ops learn <agent> --proposal` | Consolida los informes en una propuesta, sin aplicar cambios. |
| `ops learn <agent> --archived --reason "<motivo>"` | Descarta la propuesta sin aplicarla. El motivo lo lee el informe siguiente, para no volver a recomendarla. |
| `ops learn <agent> --archived --not-applied --case <id> --reason "<motivo>"` | Cierra una propuesta firmada cuyo caso de condición no pasó al re-correrlo: queda «no aplicada», con el caso y el motivo. |
| `ops evaluate <agent>` | Valida controles, casos y propuestas del cargo; los casos los corre `/agent-eval`. |
| `ops evaluate <agent> --bench [caso]` | Arma el banco desechable donde un cargo trabaja ese caso. |
| `ops flow list` | Lista equipos disponibles. |
| `ops flow check <flow>` | Valida manifiesto, agentes, dependencias y gates del recorrido. |
| `ops flow show <flow>` | Muestra el recorrido y artefactos del recorrido. |
| `ops integration list <ops-root>` | Lista proveedores registrados. |
| `ops integration enable\|disable <ops-root> <prov>` | Activa o desactiva un proveedor. |
| `ops integration check <ops-root>` | Valida configuración y staging sin conectarse. |
| `ops integration sync <ops-root> jira` | Lee Jira y actualiza staging. |
| `ops integration promote <ops-root> jira KEY` | Promueve un draft `ready` al roadmap. |
| `ops integration reset <ops-root> jira KEY` | Descarta curación y adopta el remoto. |
| `ops integration rebase <ops-root> jira KEY` | Recalcula el borrador canónico sin avanzar la base remota. |
| `ops integration reconcile <ops-root> jira KEY` | Conserva curación sobre la nueva base remota. |
| `ops integration writeback-plan <ops-root> jira` | Muestra escrituras posibles sin ejecutarlas. |
| `ops secrets check <ops-root>` | Compara el contrato de secretos compartido contra cada servicio, sin conectarse. |
| `ops automation list <ops-root>` | Lista adaptadores y su instalación. |
| `ops automation list-hooks <ops-root>` | Describe los guards portables disponibles. |
| `ops automation check <ops-root>` | Valida guards, permisos y configuraciones. |
| `ops automation install <ops-root> <runner>` | Instala el wiring de Claude, Codex, Antigravity o Gemini. |
| `ops automation uninstall <ops-root> <runner>` | Quita ese wiring y conserva lo que no escribió Cauce. |
| `ops automation doctor <ops-root> <runner>` | Diagnostica una instalación materializada. |

`ops --help` lista las banderas de cada uno. En un proyecto generado, `make help` muestra los atajos
equivalentes.

## Adaptación por proyecto

Después de inicializar:

1. Edita `ops.config.json`: nombre, modo y raíces de código.
2. Completa `organization/workspace.md`: el mapa real, las integraciones con su entorno y las
   excepciones de autonomía. Es del proyecto y `upgrade` no lo toca; `AGENTS.md`, en cambio, lo
   mantiene Cauce entero.
3. Completa `organization/company.md` y `organization/product.md` con el contexto estable de la empresa.
4. Copia `planning/roadmap/epic-000-template.md` a `epic-001-<slug>.md`.
5. Ejecuta `node tools/ops.js check planning` antes de activar cualquier runner.

`organization/` describe el negocio; `planning/` describe intención y estado; los repos de código siguen
siendo dueños de sus comandos, convenciones y commits.

Los cargos, su adopción y su evaluación están en [agents/README.md](agents/README.md).

### La frontera `system/`

Cada colección adaptable separa lo que actualiza el toolkit de lo que escribe el proyecto:

| Directorio | `system/` | Junto a `system/` |
|---|---|---|
| `planning/business-rules/` | `BR-OPS-NNN` | las reglas de la empresa |
| `planning/adr/` | `OPS-NNN` | las decisiones de la empresa, que no reemplazan a las de `system/` |
| `planning/rules/` | proceso, forma del cambio, commits, conducta | las convenciones propias |
| `flows/` | composiciones que vienen con Cauce | los recorridos propios |
| `agents/<tipo>/` | *(en el paquete, no se copia)* | los cargos propios |

Un archivo propio con el mismo nombre o ID que uno de `system/` lo reemplaza: el del proyecto manda y
`check` lo reporta como override explícito. Las ADR no: una del sistema no se pisa, y apartarse de ella es escribir
una propia que documente la excepción. Así una mejora del proceso no obliga a forkear el archivo,
y actualizar no exige resolver conflictos.

`upgrade` reemplaza además los documentos que escribe el toolkit y que no llevan una línea de la
empresa: el protocolo, la metodología, el flujo, los moldes, la guía de entrega de `planning/delivery/`
y los README de cada directorio. Se reemplazan enteros para que las mejoras lleguen, y lo que un
proyecto decide distinto va donde sí es suyo —una ADR propia, una regla propia,
`planning/delivery/project.md`—. Lo que lleva tu contenido no se toca: roadmap, backlog, WIP, done,
inbox, acciones humanas, informes y `organization/`. `planning/QA.md` y los README de `planning/backlog/` y
`planning/inbox/` son tuyos, y por eso quedan en medio: mientras cada uno sea exactamente uno que
entregó Cauce, salvo los fines de línea, `upgrade` lo reemplaza por el nuevo; si lo editaste, lo conserva y te dice con
qué compararlo.

`automatization/hooks/` no tiene `system/`: es runtime que se reemplaza entero. Un guard propio convive
y sobrevive, y se declara en `guards` de `ops.config.json` para que el motor lo corra en todos los runners;
los del toolkit se registran por grupo en la configuración del runner, y quitar una entrada apaga el grupo entero.
Editar uno existente detiene el `upgrade` antes de pisarlo.

### Actualizar

Son tres pasos y `make upgrade` hace los dos primeros, con el gestor de tu proyecto. Con npm:

```bash
npm install --save-exact --save-dev @ingeniomaps/cauce@latest   # trae el motor nuevo
node tools/ops.js upgrade .                        # aplica system/ y el runtime
node tools/ops.js automation install . claude      # el wiring del runner
```

El primero no se puede saltear: `init` fija la versión exacta, así que `npm update` no la mueve y
`upgrade` compara contra el motor instalado —lo dice en su salida—. Va con `--save-exact` porque npm
guarda con caret por defecto, y ese caret es justamente lo que volvería falsa la frase anterior; si
alguna vez se instaló sin él, `upgrade` repone la versión exacta al terminar. Con otro gestor, el comando es
`pnpm add --save-exact --save-dev`, `yarn add --exact --dev` o `bun add --exact --dev`, y `upgrade --check` imprime el
tuyo. El tercero tampoco: los workflows y
las skills viven en el runner, no en la instancia, y `upgrade` no los toca. `upgrade` lo recuerda al
terminar.

Como `upgrade` reemplaza sin pedir confirmación lo que es del toolkit, un cambio en el protocolo, en
una regla del sistema o en un guard es visible para quien actualiza y sube minor aunque no toque
código. `upgrade` y
`upgrade --check` imprimen las entradas de [CHANGELOG.md](CHANGELOG.md) que hay entre la versión
instalada y la que se recibe, para que la actualización se lea antes de aplicarse.

## Integraciones

Cada proveedor implementa únicamente autenticación, lectura paginada y normalización. El núcleo comparte el
resto del recorrido:

```text
proveedor → snapshot remoto → borrador local → validación → promoción al roadmap
```

La plantilla incluye Jira deshabilitado. Para activarlo, edita `integrations/config.json` y
`integrations/jira/config.json`, configura `JIRA_EMAIL`/`JIRA_API_TOKEN` en el entorno y ejecuta:

```bash
node tools/ops.js integration check . jira
node tools/ops.js integration sync . jira
```

La sincronización solo lee Jira. `writeback-plan` calcula intención local, no llama la API de escritura, y
`writeBack` permanece en `false`. Consulta el [recorrido de Jira](template/integrations/jira/README.md) antes
de conectar una instancia real.

Para añadir otra herramienta no hace falta tocar Cauce: el adaptador se escribe en la instancia, se
registra con una ruta en el campo `adapter` y cumple el contrato —`contract: 1`, `validateConfig`,
`fetchItems` y `normalizeFixture`—. Staging, revisión, promoción y validación no se reimplementan. El
recorrido está en [template/integrations/README.md](template/integrations/README.md) y el contrato en
[integrations/README.md](integrations/README.md).

## Hooks y runners

Los guards portables viven en `automatization/hooks/` y comparten el motor `engine/hooks/run.js`. Una
instancia nueva los recibe sin activar ningún runner en silencio:

```bash
node tools/ops.js automation check .
node tools/ops.js automation install . claude    # o codex / gemini / antigravity
node tools/ops.js automation doctor . claude
```

La instalación fusiona la configuración propia del runner y conserva las entradas existentes; sólo
reemplaza los guards que el propio toolkit había registrado sueltos por el grupo que ahora los cubre, y
lista cuáles quitó. Nada que no haya escrito el toolkit se toca.

Para sacar una instancia entera —wiring incluido— está `ops destroy`, que primero enumera qué se pierde
y sólo borra si se lo repite con `--force`: el orden importa, porque borrar la carpeta antes que el
wiring deja al runner ejecutando guards que ya no existen. Para sacar sólo el wiring y conservar la
instancia, `automation uninstall` quita exactamente lo que Cauce entregó y sigue igual que como lo
entregó: los guards de la configuración del runner, los workflows, los punteros a cargos. Lo que no
escribió —tus hooks, tus workflows, tus skills— queda donde está, y un archivo suyo que hayas editado se
conserva y se nombra en la salida. Borrar la carpeta ops sin esto deja al runner ejecutando guards que ya
no existen.

Qué comprueba cada guard, qué no puede comprobar y cómo se agrupan por evento está en
[automatization/hooks/README.md](automatization/hooks/README.md).

## Arquitectura del toolkit

- `engine/`: código determinista del CLI, planning, integraciones y aprendizaje de agentes.
- `automatization/`: guards, workflows y adaptadores de runner.
- `integrations/`: documentación del contrato para herramientas externas.
- `template/`: estructura materializada dentro de cada proyecto.
- `agents/`: el catálogo de cargos, que viaja con el paquete en vez de copiarse.
- `flows/`: composiciones de cargos, con orden, handoffs y responsabilidades compartidas.
- `test/`: pruebas del toolkit; ver [test/README.md](test/README.md).

Cualquier directorio bajo `agents/` es un tipo válido y se reconoce cuando tiene contenido, sin
registrarlo en ningún lado. Hoy existe `agents/roles/`.

El toolkit no guarda contexto real de ninguna empresa. `template/organization/` es el molde que cada
proyecto recibe como `organization/`. De igual forma, `planning/` pertenece a la instancia generada:
conserva su intención, estado y evidencia, mientras el motor reusable permanece en la dependencia.

Para trabajar sobre este repositorio, lee [AGENTS.md](AGENTS.md).

## Hecho con Cauce

Proyectos que se construyeron usando Cauce. El trabajo es de quienes los hicieron; Cauce les dio un
orden.

- [nictalope](https://github.com/Santiago1916/nictalope): Terminal en Rust para macOS, Linux y Windows: la torre de
  control de tus agentes de IA, con permisos desde el sidebar y el estado de cada sesión.
- [El Cartel Running Club](https://elcartelrunningclub.com): Web del club de running El Cartel (Cali, Colombia): landing,
  inscripciones a eventos y una plataforma de miembros con planes de entrenamiento personalizados.
- [Map Running Routes 3D](https://map-running-routes-3d.vercel.app): Arma una ruta de running en Cali y Jamundí y
  recórrela en 3D, con instrucciones en español.
- [Corre y Libérate 2026](https://corre-y-liberate-2026.vercel.app): Landing e inscripción propia de la carrera atlética
  Corre y Libérate (Jamundí), con pago por QR y revisión del comprobante.

¿Construiste algo con Cauce?
[Contanos](https://github.com/ingeniomaps/cauce/issues/new?template=built-with-cauce.yml): revisamos
cada pedido y, si lo aprobamos, tu proyecto queda acá con su enlace. Y si querés mencionarlo en tu
README, alcanza con una línea, que es opcional:

```markdown
Organizado con [Cauce](https://github.com/ingeniomaps/cauce).
```

## Licencia

[MIT](LICENSE). Sin dependencias: no hay licencias de terceros que arrastrar.

Lo que `ops init` genera en tu repositorio —`planning/`, `AGENTS.md`, el `Makefile`, `tools/ops.js` y
el resto del molde— es tuyo: usalo, editalo y distribuilo sin obligación de atribuir ni de incluir este
aviso. La condición de MIT aplica a redistribuir Cauce, no a lo que construyas con él.
