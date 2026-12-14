---
caso: 704
titulo: el AGENTS.md de la instancia carga en cada agente secciones que sirven a una sola clase de tarea
estado: resuelto
prioridad: media
version-detectada: 0.126.0
resuelto-en: 0.126.0
---

# 704 — El AGENTS.md de la instancia carga en cada agente secciones que sirven a una sola clase de tarea

**🟢 resuelto en 0.126.0** · detectado en 0.126.0 · prioridad **media**: nada falla. El costo es contexto: unos 11 KB, cerca
de 3 K tokens, que cada agente de cada instancia lee al arrancar y casi nunca usa. Es el 12 % de lo que Cauce
pone en el arranque.

## Resumen

`template/AGENTS.md` se importa entero en el `CLAUDE.md` de la instancia (`automatization/runners/claude/CLAUDE.md`,
`@{{OPS_DIR}}AGENTS.md`), y lo mismo hacen los otros runners. Pesa 25,4 KB, el archivo más grande de lo que Cauce
carga al arrancar: unos 95 KB en total, contando `PROTOCOL.md` y las cinco reglas del sistema sin `aplica:`. Tres
partes sirven a una sola clase de tarea:

| Sección | Bytes | Cuándo se usa |
|---|---|---|
| `### Cuando un guard te frena con razón` y `### Las variables siguen existiendo, y son de sesión` | 7266 | cuando un guard frena |
| `### El aprendizaje de tus cargos` | 2326 | al mantener cargos propios |
| `## Autonomía`, desde «Publicar es lo único…» hasta antes de «Eso rige sin que nadie escriba nada» | ≈ 2500 | al configurar la publicación y la rama viva |

## Reproducción

Medido el 2026-12-13 sobre `main` (458adcf7), sin modelo:

```bash
python3 -c "import re;t=open('template/AGENTS.md',encoding='utf-8').read();p=re.split(r'^(#{1,3} .*)$',t,flags=re.M);[print(len((p[i]+p[i+1]).encode()),p[i]) for i in range(1,len(p),2)]"
```

Salida, en las secciones de la tabla: `Cuando un guard te frena con razón` 6103, `Las variables siguen existiendo` 1163,
`El aprendizaje de tus cargos` 753 más 1573 del bloque de código que sigue. El script parte ese bloque en dos porque
una línea del bloque empieza con `#`. `Autonomía` mide 4261 en total.

Lo que destraba un bloqueo ya está en el mensaje del guard: `git grep -l ops-approval -- engine/hooks` da 10 archivos,
y ningún mensaje de `engine/hooks` manda a leer `AGENTS.md`. El de `verify` de hoy decía la ruta del archivo de
aprobación, qué líneas pegar y la variable que lo apaga.

## Fix propuesto

1. **Guards y variables** a un documento propio del molde, por ejemplo `planning/GUARDS.md`. Ese documento lo
   mantiene Cauce, y cada mensaje de bloqueo que tiene salida lo nombra. En `AGENTS.md` quedan dos oraciones: que lo
   que la persona pide en el chat no se frena, y dónde está el resto. La primera la necesita la sesión antes del
   bloqueo, no después.
2. **El aprendizaje de los cargos** a su documento: `agents/README.md` del molde u otro que nombre
   `ops agents list --own`.
3. **La publicación de «Autonomía»** se reduce a remitir a R10 (`rules/system/commits.md`), que también se carga y
   ya dice que `allowPush` autoriza y que la rama viva se confirma cada vez. El detalle de `pushToLiveBranches`,
   `git remote set-head` y `commitToLiveBranch` va al mismo documento del punto 1, o al de configuración.

Antes del primer cambio, la línea de base es `weightLine` de una instancia recién instalada (la imprime
`automation install`). Después tiene que bajar en lo que se movió, y nada más.

## Quién depende de lo que se mueve

- `engine/cli/contract.js`, `REQUIRED_SECTIONS` y `STATES_A_LIMIT`: lee `## Autonomía` y toma los párrafos que
  empiezan con «El runner», «Debe» o «Nunca» como límites para cada subagente. Esos tres párrafos se quedan; el punto 3
  toca sólo lo de después.
- `test/instance/core.test.js`, «las llaves de runner que el molde nombra existen en el schema»: lee `AGENTS.md` y
  las reglas buscando `` `runner.<llave>` ``. Si las llaves se mudan a otro documento, ese documento entra en la
  lista que la prueba lee; si no, la atadura con el schema se pierde sin que nada falle.
- `test/repo/amend-wording.test.js` exige en `template/AGENTS.md` la frase de `--force` o `--amend` de «Autonomía».
  Está en los párrafos que se quedan.
- La tabla de contenido de `template/AGENTS.md` (línea 20 en adelante) nombra las secciones.
- Los resultados de evaluación de varios cargos citan «Cuando un guard te frena» y «El aprendizaje de tus cargos».
  Son registro y no se reescriben. Lo que conviene medir es que los cargos sigan encontrando la salida: un cargo que
  hoy cita la tabla de `AGENTS.md` tiene que poder citarla en el documento nuevo.
- `upgrade` reemplaza `AGENTS.md` entero (`TEMPLATE_FILES` en `engine/core/ownership.js`). Esa lista es sólo para la
  raíz del molde: un documento nuevo bajo `planning/` lo reparte `ownership` por otra vía. Antes de elegir la carpeta
  hay que comprobar que `upgrade` lo lleva a una instancia que ya existe, con un `upgrade` real sobre un banco.

## Tradeoffs

- La sesión deja de leer de antemano cómo se destraba cada guard. Lo compensa que el mensaje del bloqueo ya lo dice,
  y que la oración sobre el pedido en el chat se queda en `AGENTS.md`.
- Es un cambio del molde: llega a todas las instancias en su próximo `upgrade` y va al CHANGELOG.
- Un cargo que se apoyaba en esas secciones para negarse con fundamento puede citarlas peor. La regla del toolkit que
  obliga a re-evaluar en el mismo PR es para un cambio que toca el `SKILL.md` de un cargo o uno de sus casos, y éste no
  toca ninguno. Medirlo igual sobre los cargos con casos de guards (por ejemplo frontend-engineer y
  accounting-specialist) es una decisión de costo, a unos 0,24 M tokens por caso.

## Contexto de descubrimiento

`/usage` señaló `template/planning/rules/system/conduct.md` como el archivo que más pesaba por pedido. Al medirlo, el
2026-12-13, sólo el 14 % era recortable (unos 2,6 KB) y ninguna regla sobraba. Se midieron entonces `AGENTS.md` y
`PROTOCOL.md` con el mismo método. `PROTOCOL.md` se queda como está: «Contratos» y «Lanes» los usa cada recorrido, y
el criterio de carril no lo cuida ninguna otra cosa.

## Relacionados

- Caso 141: el peso del arranque y el mecanismo `aplica:` (`engine/automation/rules.js`, `split`), que sirve para
  reglas y no para `AGENTS.md`.
- Caso 703: copias de prosa en lo que reciben las instancias. El párrafo de publicación de «Autonomía» repite R10 con
  otras palabras.

## Cierre

- **Guards y variables (punto 1):** se hizo distinto. No hubo `planning/GUARDS.md`: las dos secciones pasaron casi
  literales a `planning/OPERATING.md`, como `## Cuando un guard te frena con razón`, justo antes de «Guards propios».
  Ese documento ya era la guía de operar la instancia, ya hablaba de `.ops-approval` y del chat, no se carga al
  arrancar y `upgrade` lo reemplaza: un archivo nuevo habría sido un cuarto lugar con el mismo tema. En `AGENTS.md`
  queda `### Cuando un guard te frena`, con lo que la sesión necesita antes del bloqueo y no después: en Claude Code,
  Codex y Gemini lo pedido en el chat no se frena, salvo los gates de un commit; ese pedido no le llega a un subagente
  y la confirmación después del bloqueo sí; en Antigravity y sin chat la salida es `.ops-approval`; el bloqueo dice su
  salida; y dónde está el resto. El alcance por runner y lo del subagente faltaban en la primera versión y los marcó
  la revisión independiente: eran justo lo que se necesita antes de delegar.
- **Cada mensaje de bloqueo que tiene salida lo nombra:** se hizo en un solo lugar, `HOW` de
  `engine/hooks/approval.js`, que arma la salida de todos los guards. Agrega «Qué ruta aprueba qué y cómo funciona cada
  salida: <raíz>/planning/OPERATING.md, en «Cuando un guard te frena con razón»» cuando hay una ruta que pegar y la
  instancia ya tiene el archivo. Sin ruta que pegar no hay nada que esa sección explique; sin el archivo —una instancia
  que todavía no corrió `upgrade`— mandaría a abrir algo que no existe.
- **El aprendizaje de los cargos (punto 2):** se hizo distinto. Fue a `organization/roles/README.md`, como
  `## El aprendizaje de tus cargos propios`, y no a `agents/README.md`, que en la instancia no existe. Ese README es el
  que explica los cargos propios, está en `SYSTEM_FILES` y lo reemplaza `upgrade`. En `AGENTS.md` queda un puntero con
  el archivo y la sección, y que `learn` sobre un cargo de Cauce falla.
- **La publicación de «Autonomía» (punto 3):** se hizo distinto en el destino. El detalle —`pushToLiveBranches`,
  `liveBranches`, `git remote set-head`, `commitToLiveBranch`, el estado de planning— fue a
  `planning/delivery/branches.md`, como `## Publicar y la rama viva`, que ya trataba las ramas. En `AGENTS.md` queda
  una oración con lo que no depende de la configuración: lo único habilitable es publicar en las ramas de trabajo con
  `runner.allowPush` (R10), la rama viva se confirma cada vez, reescribir historia publicada se frena siempre. Los tres
  párrafos que lee `contract.js` no se tocaron.
- **Línea de base con `weightLine`:** se tomó y no servía para esto. `weightLine` mide el bloque de reglas (49,8 KB
  antes y después) y no incluye `AGENTS.md`, así que no podía mostrar el cambio. Se midió `AGENTS.md` en bytes sobre
  una instancia: 25 421 en `main`, 14 467 después de `upgrade` (10 954 bytes menos, unos 2,7 K tokens est.). El enunciado no lo
  preveía.
- **`contract.js`, `REQUIRED_SECTIONS` y `STATES_A_LIMIT`:** sin cambios. `## Autonomía` sigue y la oración nueva no
  empieza con «El runner», «Debe» ni «Nunca»; `test/planning/contract.test.js` sigue esperando tres límites y pasa.
- **`test/instance/core.test.js`:** la prueba de las llaves `runner.*` lee ahora también `branches.md`. Sin eso las
  tres llaves que se mudaron quedaban sin atar al schema; agregar `runner.noExiste` a `branches.md` la pone roja.
- **`test/repo/amend-wording.test.js`:** sin cambios, la frase de `--force` y `--amend` sigue en `AGENTS.md`.
- **Tabla de contenido de `AGENTS.md`:** sin cambios, lista sólo los `##` y ninguno se movió.
- **Resultados de evaluación que citan las secciones:** son registro y no se reescribieron. Lo que quedó por medir se
  dice en «Sin probar».
- **`upgrade` lleva los documentos a una instancia existente:** se comprobó con un `upgrade` real sobre un banco
  creado desde `main`. Los cuatro archivos quedaron iguales al molde.
- **Tradeoffs:** el primero se cumplió como estaba escrito, con la oración que se queda y el mensaje del bloqueo. El
  segundo, con la entrada del CHANGELOG. El tercero lo decidió la persona: no se re-evalúan cargos (ver «Sin probar»).
- **Relacionados:** el 141 no cambia. El 703 suma una línea: las copias que ya había entre `AGENTS.md` y
  `OPERATING.md` ahora están en el mismo archivo, y la puerta de duplicados compara entre archivos.

**Lo que el enunciado no preveía:**

- `test/wiring/wiring.test.js`, «toda variable que apague un guard está nombrada en el molde», leía la tabla de
  variables en `AGENTS.md`. La cazó la primera corrida de `npm run ci` (2800 pasan, 1 falla) y ahora lee
  `OPERATING.md`.
- El aviso de credenciales huérfanas (`orphanCredentials` en `engine/core/onboarding.js`) da por nombrada una credencial
  que aparezca en `AGENTS.md`. El bloque de aprendizaje mencionaba `ANTHROPIC_API_KEY` y `CLAUDE_CODE_OAUTH_TOKEN`, así
  que una instancia con una de ésas en el `.env.example` de un servicio quedaba callada por un texto del toolkit.
  Ahora recibe el aviso. Es lo correcto —lo anterior era un falso negativo— y va declarado en el CHANGELOG. Lo marcó la
  segunda revisión; se comprobó con `sensitiveKey` y la misma expresión de `named` sobre los dos `AGENTS.md`.
- `upgrade` conserva el archivo del sistema que la instancia editó (`localChanges` en `ownership.js`). Un banco con
  `organization/roles/README.md` editado lo conservó, lo listó y mandó a `--force`: ahí el puntero de `AGENTS.md`
  apunta a una sección que esa copia no tiene. El CHANGELOG lo dice en vez de «no hay nada que hacer».
- La revisión marcó y quedan anotados sin cambiar: la oración del bloqueo sale también en el modo nativo de Claude
  Code, donde la ve la persona en el diálogo; `organization/roles/README.md` repite lo de que `learn` falla sobre un
  cargo de Cauce, que también dice el puntero; y dentro de `OPERATING.md` hay ahora cuatro pares que dicen lo mismo,
  uno con redacción distinta sobre el mensaje que no nombra PR («pasan los de ese turno» contra «deja mergear, cerrar
  o reabrir cualquiera»). Ésos van al 703.

**Probado:**

- `test/instance/agents-load.test.js` (nueva): rojo contra el `AGENTS.md` de `main` (3 de 4) y verde después. Afirma la
  ausencia en `AGENTS.md` de lo que se mudó, la presencia en el destino con su título, el puntero con archivo y
  sección, que cada destino está en `SYSTEM_FILES` y que la oración del chat y la del subagente se quedan.
- Mutaciones en el árbol, cada una con copia del archivo y `diff` al restaurar: sacar la oración de `HOW` → rojo;
  sacar la condición de que exista `OPERATING.md` → rojo; sacar `pasteable.length` → rojo; borrar la oración del
  subagente de `AGENTS.md` → rojo; renombrar la sección de `OPERATING.md` → rojo en `approval.test.js`;
  `runner.noExiste` en `branches.md` → rojo en `core.test.js`. Ninguna apaga una defensa, por eso no fueron a una copia.
- Banco real: `upgrade` sobre una instancia de `main`, después de las correcciones de la revisión. Los cuatro archivos
  iguales al molde, cero marcas movidas en `AGENTS.md`, `CLAUDE.md` sin importar ninguno de los tres destinos, y un
  bloqueo verdadero de `test-evidence` que nombra la guía con la ruta de esa instancia.
- Revisión independiente en dos pasadas; la segunda, sobre las correcciones, sin nada que impida entregar.
- `npm run ci` con todo stageado. La primera corrida cazó `wiring.test.js`; la segunda, `operating` como nombre en español en el caso nuevo de `approval.test.js`, y siete pruebas con tope de tiempo que vencieron porque la máquina se suspendió durante la corrida (duraron entre 10 y 42 minutos). La tercera, con la máquina despierta: 2801 pasan y 0 fallan.

**Sin probar:** si los cargos siguen encontrando la salida de un guard en su nueva casa. La persona decidió no
re-evaluar: ningún `SKILL.md` ni caso cita las secciones movidas, sólo resultados viejos, y la sección que citó
accounting-specialist el 2026-12-03 sigue en `AGENTS.md` con ese título. Tampoco se corrieron Codex, Gemini ni
Antigravity: cargan el mismo `AGENTS.md` y el mismo motor, pero no se miraron.

### Lista de cierre

1. hecho: `AGENTS.md` de 25 421 bytes y bloque de reglas de 49,8 KB en un banco de `main`; `agents-load` en rojo contra ese `AGENTS.md`.
2. hecho: `refactor/704-lighter-instance-agents`.
3. hecho: `agents-load` 3 de 4 en rojo contra `main` y verde después; el caso nuevo de `approval.test.js` rojo con cada mutación.
4. hecho: seis mutaciones, todas rojas, corridas en el árbol con copia y `diff` porque ninguna apaga una defensa. El subagente del contraste las repitió en una copia del índice, verde antes de mutar, y sumó una séptima —sacar `OPS_GOVERNANCE_OVERRIDE` de `OPERATING.md`, rojo en `wiring.test.js`—: las siete rojas.
5. hecho: aserción de ausencia de lo movido en `AGENTS.md`, vista en rojo contra el de `main`.
6. hecho: `upgrade` real sobre un banco y un bloqueo verdadero; se midió que las marcas se fueron de `AGENTS.md`.
7. hecho: el motor y `upgrade` se corrieron en el banco. Lo que depende de un modelo —que un cargo encuentre la salida— la persona decidió no correrlo, y está en «Sin probar».
8. hecho: la prueba en el banco se repitió después del último cambio de código; los runners no corridos están en «Sin probar».
9. no aplica: no coordina nada entre runners, raíces ni ramas.
10. hecho: `contract.js`, `core.test`, `amend-wording`, `wiring.test`, `orphanCredentials`, `upgrade` con archivos editados, la tabla de contenido y el registro de duplicados.
11. hecho: dos pasadas independientes. La primera marcó dos cosas que impedían entregar —el alcance por runner y lo del subagente en `AGENTS.md`— y tres opinables que se aplicaron: la oración del bloqueo sin ruta que pegar, el título sin atar y el CHANGELOG. La segunda, sobre las correcciones, no halló nada que impida entregar y marcó el aviso de credenciales y dos retoques de redacción.
12. hecho: los ocho comentarios nuevos —trece líneas— de `approval.js`, `approval.test.js`, `agents-load.test.js`, `core.test.js` y `wiring.test.js`, uno por uno; se sacó el de la prueba que repetía el porqué de `approval.js`.
13. hecho: `npm run ci` con los archivos stageados, en la tercera corrida: 2801 pasan y 0 fallan.
14. hecho: los tres puntos del fix, la línea de base, los dependientes, los tradeoffs y los relacionados.
15. hecho: lo corrido, lo que el enunciado no preveía y la línea «Sin probar».
16. hecho: `resuelto` en el frontmatter y en el encabezado, `resuelto-en: 0.126.0`, y entrada en el CHANGELOG.
