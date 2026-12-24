# Cauce — reglas de este repositorio

Acá se **fabrica** el toolkit; no se lo consume. Éstas son las reglas de este repositorio; las
transversales viven en `template/planning/rules/`, que `CLAUDE.md` importa.

## Acá no se instala nada

**No correr `automation install` de ningún runner. No correr `ops init`. No crear `planning/` en la
raíz.** Cauce es lo que se fabrica en este repositorio, no algo que este repositorio consuma: el
toolkit no se aplica a sí mismo. `install` y `upgrade` fallan solos; lo que sí depende de vos es no
apuntar `init` acá ni crear `planning/` a mano.

El daño es concreto:

- `install` genera un puntero por cada cargo que escribimos en este mismo repo, y una segunda copia de
  los workflows que puede divergir del original.
- Instala todos los guards: `destructive` bloquea el `git push` de cada release y `planning-drift`
  valida un `planning/` que no existe.
- `init` o un `planning/` en la raíz duplicarían `template/planning`, que ya es el nuestro, y el
  molde dejaría de ser el que se distribuye.

`.claude/settings.json` activa `git-add` y, en lugar de `verify`, `.claude/hooks/tests.js`, que reparte las pruebas
entre el commit y el push (caso 767): un commit corre `test/repo` y lo que lee su cambio, y el push, la suite entera,
una vez por árbol. Un commit intermedio puede entrar con un rojo de otra carpeta; lo frena el push. Que
`automation doctor` reporte faltantes es correcto y no hay que "arreglarlo": mide si la superficie de
consumo de una empresa está completa, una pregunta que acá no aplica.

## `system/` es el producto

`agents/roles/system/`, `template/planning/rules/system/` y los ADR del sistema son lo que se fabrica
acá, y mantenerlos es el trabajo. El motor ya lo sabe —`mode: toolkit` en `ops.config.json`—, así que
`fork` se niega a copiar un cargo del catálogo y `learn` sí puede escribirle a uno del sistema: lo que
decide es si el cargo vive en este repo, no si se llama `system`.

La contracara: **editar `template/` cambia lo que recibe cada empresa en su próximo `upgrade`**. Una
regla nueva en `template/planning/rules/system/` baja a todos los consumidores; no es una decisión de
estilo.

## Dónde vive cada cosa

    engine/           el motor: CLI, guards, parsers, ownership. Es el producto.
    template/         el molde que recibe una instancia. Su `planning/` es además el nuestro.
    automatization/   guards, workflows y adaptadores de runner.
    agents/  flows/   el catálogo, que viaja con el paquete en vez de copiarse.
    test/             pruebas del toolkit.

Este repo no tiene `planning/` propio: `ops.config.json` declara `mode: toolkit` y `make check` valida
`template/planning`.

### Procedimientos que se leen cuando tocan

Lo que sigue se usa en una sola clase de tarea y por eso vive aparte: se lee **entero antes de empezar** esa tarea, no
de memoria.

- **Evaluar un cargo, medir algo de Cauce, o medir a mano un guard o una sesión real**: `docs/agents/medir.md`.
  **Antes de sacar una minor que toque `init`, `onboard` o el README se repite la corrida a ciegas** que describe ahí;
  cuesta unos USD 3 y se pregunta antes de correrla. Y una corrida por vez: dos `autobuild` en paralelo dejaron la
  máquina sin memoria.
- **Escribir o revisar un caso de evaluación**: `docs/agents/casos-de-eval.md`.
- **Correr un workflow acá** (`/flow-eval`, `/agent-eval`, `make eval-workflows`): `docs/agents/workflows.md`.
- **Los PR del ciclo de aprendizaje** —destrabar una tanda, abrir uno con propuesta, firmar, declinar, re-runs,
  relanzar el ensamblaje del mes—: `docs/agents/ciclo-de-aprendizaje.md`. Dos que muerden sin leerlo: un PR con una
  propuesta pendiente no se abre con `gh pr create`, y las corridas no se autorizan en tanda por estar pendientes.

## Los casos de `docs/issues/`

Revisar, construir y cerrar un caso tiene su procedimiento en `docs/agents/casos.md`, y se lee entero antes de
empezar —también cuando la persona dice «revisá los casos», «revisá los nuevos» o «revisá este caso», que piden ese
procedimiento completo sin enumerarlo—. Tres cosas valen aunque no se abra:

- **Revisar no es construir**: se corrige el `.md` en el lugar, sin rama, commit ni PR, hasta que la persona pida
  construir.
- **Construir va en una rama propia**, nunca en `main`.
- **No se cierra sin probarlo corriendo**, y el estado se cambia al último: después de recorrer por escrito la
  `### Lista de cierre` de 16 puntos y de que un subagente la contraste contra la evidencia.

## Convenciones

- **Cero dependencias**, de runtime y de desarrollo: Node >= 24 y nada más. Por eso no hay linter ni
  formateador —las convenciones se sostienen leyéndolas—, y agregar una dependencia es una decisión,
  no un detalle.
- **El piso de Node sigue a Node.** `engines` promete la versión LTS más vieja que Node todavía mantiene, y el CI prueba
  ese piso y `current`. Cuando Node deja de mantenerla, el piso sube en la minor siguiente, con su entrada en el
  CHANGELOG: cambia `engines.node` y la matriz de `ci.yml`, y nada más, porque el CLI lee el número de `engines` al
  arrancar y se detiene con un Node que no llega. Arrastrar una versión que ni Node cuida no protege a nadie, y subir
  antes deja afuera a quien todavía tiene soporte.
- **120 caracteres por línea y 500 líneas por archivo de código** —`.js` y `.sh`—. El markdown y los
  `.json` de datos quedan fuera: son prosa y fixtures, y envolverlos no los hace más legibles.

  Los dos números son duros acá, y eso no contradice a R7. R7 deja el número al proyecto porque
  depende del lenguaje y de la superficie, y **este** es el proyecto: un repositorio de Node sin
  dependencias, donde 500 líneas ya son varias responsabilidades. La regla que viaja a una empresa
  sigue siendo la de R7; la que se cumple acá es ésta.

  Pasarse se justifica cuando de verdad corresponde, y la justificación se registra en
  `test/repo/repo.test.js` con su razón: hoy la única es el recorrido de `autobuild`, que crece de a
  una fase. Un archivo que crece sin esa razón no pasa la puerta, y una justificación que dejó de
  hacer falta tampoco: se retira cuando el archivo baja del umbral.
- **Código en inglés, prosa en español.** Identificadores y nombres de archivo, en inglés; comentarios y
  documentación, en español; lo que lee una persona —salida del CLI, errores, plantillas—, en español.
  Los mensajes de commit van en inglés, Conventional Commits. Un nombre a medio traducir —`sinFase`,
  `esArchivoCompartido`— cuesta más que cualquiera de los dos idiomas: obliga a adivinar en cuál está
  escrito el siguiente. **Al escribir código nuevo se nombra en inglés desde el principio**, y eso
  incluye mover o partir un archivo: los identificadores viajan tal cual y la deuda termina repartida
  en más archivos que antes.

  **La regla tiene puerta desde el 2026-11-23**: `test/repo/language.test.js` falla con cualquier nombre
  en español del JavaScript, el shell y los `run:` de los workflows. Antes no la tenía, y entre 0.90.0 y
  0.123.1 se acumularon unos 670 nombres que hubo que traducir de una vez. La prueba detecta por una lista
  de palabras, por la forma y por la prosa del propio repositorio: una palabra de un nombre que la prosa en
  español usa cuenta como español hasta que `test/support/english-words.txt` la declara inglesa. Una palabra
  nueva en inglés que la prosa también usa la pone en rojo y se agrega ahí. Lo que sigue abierto es la palabra
  que la prosa nunca usó. El vocabulario que el código nombra igual que el
  documento que escribe se declara en la propia prueba, con su razón. No mira claves ni propiedades, ni
  los fixtures de los casos de evaluación.

  Traducir uno se revisa **leyendo el diff, no corriendo la puerta**, porque un rename entra en tres
  lugares donde no debe y ninguno rompe una prueba: la prosa española dentro de un template literal,
  el vocabulario que un documento usa —`- Estado: pendiente` lo escribe el molde, lo lee un regex y lo
  firma una persona— y una propiedad que cruza archivos, que se renombra en todos o rompe uno. El
  segundo es el caro: cambiarlo dejó molde y regex consistentes entre sí e incompatibles con todo lo
  escrito antes, y `npm run ci` siguió en verde.
- **Un cambio que toca el SKILL.md de un cargo o uno de sus casos entrega su eval en el mismo PR.** El veredicto
  anterior vence con ese cambio (caso 480), y lo que se entrega sin medir se acumula: el 2026-11-12 había 290 veredictos
  vencidos, 227 de ellos de un solo commit que agregó un párrafo a todos los SKILL.md y 58 de cambios de octubre aplicados
  sin re-evaluar. Renovarlos costó una corrida entera del catálogo. El promote mensual ya lo cumple; la regla es para lo
  demás, sobre todo el cambio transversal, que vence todo el catálogo a la vez. Ahí la re-evaluación es parte del costo
  que se decide, a unos 0,24M tokens por caso, y no algo que queda para después. Si no se va a medir, se declara en
  `UNMEASURED` de `test/repo/verdicts.test.js`, con su razón, y el cambio no se entrega como si estuviera probado.
  Desde el 2026-11-23 esa prueba falla con cualquier veredicto vencido o caso sin medir que no esté declarado. Por eso
  el job de CI clona con historia: sin ella no hay fechas contra qué comparar.

- **Un doble de prueba sale de `test/support/fakes.js` y dice por qué existe** (R18). Hoy los dobles de este repo son
  comandos falsos puestos delante en el `PATH`; `test/repo/doubles.test.js` frena el que se escriba a mano y el que no
  tenga encima el comentario con su porqué.

- **Un guard no decide con una lista de palabras permitidas.** Lo que la persona quiso lo lee el agente, que
  es quien entiende intención; un guard es un script y sólo ve palabras. Por eso un guard nunca exige que
  el mensaje traiga cierto verbo o cierta frase para dejar pasar: decide sólo la dirección segura —lo que
  niega, lo que frena, lo que pregunta— y lo que se puede comprobar sin interpretar, como el número de un PR,
  un remoto, una rama o una ruta. Una lista de formas de pedir siempre queda corta, y cada forma que falta
  es una persona repitiendo lo que ya dijo.

  Pasó dos veces. La confirmación exigía empezar con una de once formas y frenaba «confirmo» (caso 184); y
  la orden de mergear de 0.102.0 traía diez verbos y frenaba nueve de doce maneras de pedir el mismo merge.
  La segunda se escribió después de que el dueño lo hubiera pedido, así que esta línea existe para que no
  haya una tercera. Desde el caso 658 no queda ninguna que habilite: `ASKS` salió, y `PUSHES` sólo niega.
  `test/repo/chat-lists.test.js` falla con cualquier lista nueva en los módulos que leen el mensaje que no esté
  declarada ahí, con su dirección.
- **Cómo lee un guard un comando se cambia midiendo contra el motor anterior**, en proceso y sobre miles de
  comandos reales o generados, y no afinando la heurística revisión tras revisión. En el 464, y al cerrar
  `secrets-shell` por defecto, cada arreglo puntual abrió el hueco de la vuelta siguiente. Lo que convergió fue
  achicar lo que se lee distinto y comparar cada vuelta contra el motor base.

- Las pruebas corren con `node --test`. La puerta real es `npm run ci`: `check`, automatización,
  integraciones y cobertura, y `prepublishOnly` la exige antes de publicar.
- **La puerta local tapa lo que el CI no tiene**: la configuración global de git y lo que no está trackeado.
  Antes de empujar una tanda se corre con los archivos nuevos stageados, con `GIT_CONFIG_GLOBAL=/dev/null
  GIT_CONFIG_NOSYSTEM=1` y con las variables que exporte el job, como `CAUCE_SKIP_READ_TRACE` en
  `ci (current)`. Y al partir un diff en commits, cada prueba se stagea junto con el código que prueba: el gate de
  commit corre sobre lo que el commit graba, y una prueba stageada antes que su código frena el commit anterior.
- **La pasada de comentarios que pide R11 no la cubre la puerta.** «Ninguna razón está escrita en dos
  lugares sin decir por qué» compara párrafos de ocho palabras o más y marca desde 0.35 de solapamiento;
  lo que queda arriba sin ser copia se acepta en `ACCEPTED_PAIRS`, con su razón. Hasta el 2026-11-23 el
  umbral fue 0.45, y por debajo se acumularon 97 pares nuevos en dos meses, casi todos una prueba que
  transcribía el porqué del código que cubre. Desde el mismo día, otra prueba marca dos comentarios que
  comparten doce palabras seguidas, que es la oración copiada dentro de un párrafo que cambió alrededor:
  había 127. Lo que sigue sin verse es la copia reescrita con otras palabras por debajo de 0.35 y el
  comentario que repite el nombre que tiene al lado, que está en otro idioma y ninguna comparación lo va a
  ver. Para mirar lo que la puerta deja pasar alcanza con reusar el tokenizador de esa prueba con
  el umbral en 0.22: lo propio no debería aparecer por encima de lo preexistente. El tokenizador vive en
  `test/support/duplicates.js` y lo usa también la puerta del markdown, `test/repo/prose-duplicates.test.js`,
  que desde el 2026-12-13 compara el markdown propio entre sí y con los comentarios. Entró como trinquete: lo que
  había quedó en `prose-duplicates-baseline.json` con una clase que lo explica, y el caso 703 decidió cuál texto
  queda en cada copia que viajaba a las instancias. Arreglar una baja su conteo ahí.
- El CLI se invoca con `node engine/cli/ops.js` o `npm run ops -- <comando>`; `make help` lista los
  atajos frecuentes.
- **En `main` no se trabaja.** El ruleset del repositorio exige pull request y dos status checks, y el
  trabajo entra por rama y PR — también el de una sesión de agente. Que el checkout esté en `main` al
  abrir no la convierte en rama de trabajo: ahí se crea una y se abre el PR.

  **Y el push a `main` no falla, avisa después.** El dueño está en la lista de bypass a propósito, como
  vidrio a romper si algo se rompe, así que `git push origin main` **sale bien** y lo único que queda es
  una línea en la respuesta del remoto: `Bypassed rule violations for refs/heads/main`. Verificado el
  2026-09-06 empujando 32 commits sin querer. O sea que acá el límite no lo sostiene el mecanismo: lo
  sostiene esta línea, y usar el bypass es una decisión que se dice, no un default.

  Para el bump de versión no hace falta ir a `main`: `release-pr.yml` abre solo el PR que sincroniza
  `package.json` con el encabezado más nuevo del CHANGELOG.

- **GitHub se opera como `ingeniomaps`, y la cuenta la resuelve la máquina.** El push elige la identidad por el
  remoto, así que va a secas: `git push origin <rama>`. `gh` depende de si esta carpeta
  tiene `.envrc`, que no viaja con el repositorio. **Sin `.envrc`, `gh` va a secas**, y que falte `direnv` no frena nada:
  el 2026-12-22, sin ninguno de los dos, lo resolvió el wrapper de `gh` de la máquina por el dueño del remoto. **Con
  `.envrc`, va `direnv exec . gh …`**, sin token: direnv lo carga sólo en una shell interactiva, y desde una sesión de
  agente `gh` a secas cayó en otra cuenta (2026-12-12). En los dos casos se comprueba antes de escribir algo en GitHub:
  `gh api user`, por la misma vía, tiene que decir `ingeniomaps`. Nunca el navegador, que abre la sesión de quien esté
  logueado ahí. `.claude/hooks/gh-identity.js` frena un `gh auth` que cambie la cuenta o el helper y, donde la carpeta tiene `.envrc`, todo `gh` que no vaya por `direnv exec .`, y el scope
  `workflow` no se pide nunca; `.claude/settings.json` niega los dos navegadores, Claude in Chrome y el integrado de la app. Si algo de esto falla, se para y se dice:
  probar otra vía es lo que pasó varias veces el 2026-10-21, y lo que esta línea evita. Hasta el 2026-12-09 iba por
  HTTPS y con `GH_TOKEN="$GITHUB_PAT_CAUCE"`, porque `gh` a secas y la clave SSH caían en otra cuenta.
- **Se publica mergeando el PR de release, por OIDC; el `NPM_TOKEN` es el respaldo.** El merge cambia la
  versión de `package.json` en `main` y eso dispara `release.yml`, que publica con `npm publish
  --provenance` y crea el tag con la release: no hay tag que empujar a mano, y ninguna credencial de npm
  guardada en el repositorio —no guardarla es la mitad del punto—. Si falla después del merge, se
  reintenta con `gh workflow run release.yml`: reconoce lo que ya salió y no lo repite. En el minuto y pico
  en que npm todavía no muestra una versión recién publicada, la reconoce recién cuando npm la rechaza, después
  de correr la puerta (caso 425).
  Esa demora llegó a 25 minutos sin ningún incidente abierto. Que el registro muestre la versión anterior no
  prueba que no salió: se vuelve a consultar sin caché antes de mirar `status.npmjs.org`, y no se republica con
  `NPM_TOKEN` encima de una versión que npm ya aceptó.
  Lo que abre ese PR es una entrada nueva en el CHANGELOG, y la de los cargos la escribe el motor: al
  sellar la propuesta que `agent-promote` aplicó, la anota en la versión que todavía no salió —la minor
  siguiente si no hay una abierta—. El resto de las entradas se siguen escribiendo a mano.
  La vía manual se queda porque es la única salida si el trusted publishing falla, no porque sea el
  camino principal.
  **Ese respaldo necesita `NPM_TOKEN` exportado**: `.npmrc` lo expande desde el entorno, no desde `.env`.
  Ese archivo no viaja con el repositorio —está gitignoreado; el guard de secretos que lo bloquea por nombre
  corre en las instancias, no acá—, así que un clon nuevo hay que dárselo a mano con su
  única línea: `//registry.npmjs.org/:_authToken=${NPM_TOKEN}`.
  Corré `set -a; . ./.env; set +a` antes de `npm publish`, o `make release-check`, que lo carga, corre
  la puerta entera y se detiene sin publicar. El `npm publish` no se envuelve en un target a propósito:
  en una instancia el guard de dependencias lo bloquea por su nombre, y un target que lo corriera adentro no
  matchearía ese patrón. Acá ese guard no corre —`.claude/settings.json` activa sólo `git-add` y el gate de pruebas—, así que
  nada frena un `npm publish`: lo sostiene esta línea.
  `git push` y `gh` no lo necesitan —van por la cuenta de la máquina—, y esa asimetría es la que hace
  parecer que ya está cargado. Los nombres de las credenciales están en `.env.example`.
- **Nada de `exports` en `package.json`.** Una instancia resuelve el motor por subpath —
  `require.resolve('@ingeniomaps/cauce/engine/cli/ops.js')` en `template/tools/ops.js`—, y un mapa
  `exports` lo dejaría fuera. Agregarlo parece higiene y rompe toda instancia instalada.
