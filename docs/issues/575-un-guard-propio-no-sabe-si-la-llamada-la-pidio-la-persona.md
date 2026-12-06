---
caso: 575
titulo: el contrato de los guards propios no dice que pueden preguntarle al motor si la llamada la pidió la persona
estado: resuelto
resuelto-en: 0.125.0
prioridad: baja
version-detectada: 0.124.0
---

# 575 — Un guard propio no encuentra en su contrato cómo saber si la llamada la pidió la persona

**🟢 resuelto en 0.125.0** · detectado en 0.124.0 · prioridad **baja**: la salida existe y es API desde el caso 556 —un guard propio
puede llamar a `said()` de `engine/hooks/chat.js`—, pero eso quedó escrito sólo en el cierre de ese caso. Quien escribe
un guard lee `template/AGENTS.md` y el encabezado de `project-guards.js`, y ninguno lo nombra: lo encuentra leyendo el
motor por dentro, o termina frenando también a la persona. Sube a **media** si una segunda instancia llega con un guard
que frena a la persona por no saberlo.

## Resumen

`AGENTS.md` dice que los guards «contienen al agente cuando decide solo o cuando trabaja dentro de un recorrido; lo
que vos pedís directo no se frena». Un guard propio recibe la llamada por stdin y dos variables, `OPS_ROOT` y
`CAUCE_HOOK_EVENT` (`engine/hooks/project-guards.js:80`), y no puede preguntar: un `ask` se convierte en bloqueo
(`project-guards.js:112-113`). Para tener la misma conducta que los de Cauce tiene que llamar a `said()`
(`engine/hooks/chat.js:239`), que decide CI, `CAUCE_DELEGATED`, `agent_id` de un subagente, recorrido en curso y
registro del mensaje vigente.

El enunciado original de este caso decía que `said()` «es interna y puede cambiar en cualquier upgrade». No es así:
el 2026-11-24, al cerrar el 556, se decidió que `HOW`, `chat.js` y `confirm.js` cuentan como API para los guards del
proyecto. Lo que falta es decirlo donde se lee.

## Reproducción

Desde la raíz del repositorio:

```bash
sed -n 8,12p engine/hooks/project-guards.js           # el contrato: stdin, 0/2, decisión en JSON
sed -n 78,81p engine/hooks/project-guards.js          # el entorno: OPS_ROOT y CAUCE_HOOK_EVENT
grep -n 'guard propio' template/AGENTS.md             # cómo se agrega uno
grep -n 'chat.js\|said\|HOW\|confirm.js' template/AGENTS.md engine/hooks/project-guards.js
```

## Síntoma

Corrido el 2026-11-25 desde `feat/large-teams` (`1f6c6d35`), y repetido el 2026-11-26 sobre `57f9cfac`: el último `grep` no encuentra ninguna mención de
`chat.js`, `HOW` ni `confirm.js` en el contrato, y las de `said` son todas variables locales de `project-guards.js`
(`:39`, `:82`, `:103`), que guardan lo que el guard escribió. La decisión de API está sólo en
`docs/issues/556-…md`, «Cierre», y el CHANGELOG de 0.124.0 nombra `unauthorizedNow` y `HOW` sin decir que son API.

En la instancia donde apareció, un guard propio que protege un archivo de planning frenaba al agente en la sesión
principal aunque la persona acabara de pedir el cambio, y la mandaba a escribir la ruta en `.ops-approval`. Lo que
quedó, medido ahí con 0.124.0 —pasa desde la sesión principal, frena desde un subagente—:

```js
const chat = require(path.join(root, 'node_modules', '@ingeniomaps', 'cauce', 'engine', 'hooks', 'chat.js'))
return typeof chat.said === 'function' && Boolean(chat.said(input))
```

## Causa raíz

La decisión del 556 no llegó al contrato: `engine/hooks/project-guards.js:8-12` y `template/AGENTS.md:106-110`
describen stdin, código de salida y las dos variables, y nada de lo que el guard puede pedirle al motor.

Y hay un tercer lugar que la contradice: `docs/public-api.md:5`, firmada el 2026-11-15, dice «Lo que no está acá no es
API, aunque se pueda usar», y no nombra `chat.js`, `said`, `HOW` ni los guards del proyecto (`grep -c` da 0 para cada
uno, 2026-11-25). Con la página como está, quien la lea concluye lo que concluyó el enunciado original de este caso.
Esa página no viaja en el paquete (`files` de `package.json` no incluye `docs/`), así que una instancia ni siquiera la
tiene.

## Fix propuesto

Escribir en el contrato, y en `docs/public-api.md`, lo que ya se decidió: qué funciones del motor son API para un guard propio —`said()` y
`unauthorizedNow()` de `chat.js`, `HOW` de `approval.js`, lo de `confirm.js`—, cómo se cargan desde la instancia y qué
devuelven. Es un cambio en `template/` y baja a las instancias en su próximo `upgrade`.

La alternativa del enunciado original, una variable `CAUCE_FROM_PERSON` que `judge()` calcule con `said(input)`, ahorra
el `require` y fija una superficie más chica.

**Decidido por la persona el 2026-11-25**: sólo se documenta la API que ya existe. La variable queda afuera hasta que
alguien la pida.

## Tradeoffs

- Documentar la API la congela: cambiar la forma de `said()` pasa a ser un cambio visible para las instancias. Eso ya
  se aceptó en el 556; escribirlo sólo lo hace cierto para quien no leyó ese cierre.
- El `require` por `node_modules/@ingeniomaps/cauce/…` depende de dónde quedó instalado el paquete. La documentación
  tiene que dar la forma que resuelve igual que `template/tools/ops.js` (`require.resolve`), no una ruta armada.

## Contexto de descubrimiento

Instancia sidecar con motor 0.124.0, el 2026-11-25. Se escribió un guard propio que frena escribir
`planning/RECURRING.md` a un agente que trabaja solo, porque la instancia deja que el runner promueva las recurrencias
vencidas y cada fila hace de aprobación. La primera versión sólo aceptaba `.ops-approval`.

## Relacionados

- [556](556-un-guard-del-proyecto-que-pide-confirmar-solo-pasa-nombrando-el-item.md): de donde sale la decisión de que
  `chat.js` es API para los guards del proyecto.
- [573](573-el-override-de-una-regla-de-negocio-falla-check-por-id-duplicado.md): salió de la misma sesión, al cambiar
  la regla de promoción de recurrencias.

## Cierre

Lo que el caso pedía, ítem por ítem:

- **Fix, escribir en el contrato y en `docs/public-api.md` lo que ya se decidió**: se hizo en tres lugares. Qué
  funciones son API, cómo se cargan, qué devuelven y cómo se usan quedó en el encabezado de
  `engine/hooks/project-guards.js`, que viaja en el paquete. `template/AGENTS.md` lo nombra desde «Agregar un guard
  propio». `docs/public-api.md` suma la entrada.
- **Decisión, sólo documentar; la variable `CAUCE_FROM_PERSON` queda afuera**: se respetó. No cambió el motor.
- **Tradeoff, documentar la API la congela**: aceptado en el 556. `test/repo/guard-api.test.js` falla si el
  encabezado nombra una función que el motor ya no exporta.
- **Tradeoff, la carga tiene que resolver como `tools/ops.js` y no por una ruta armada**: se hizo, en las dos formas.
  En ESM con `import()`, que es lo que usa `tools/ops.js`, y en CommonJS con `require.resolve(…, { paths:
  [OPS_ROOT] })`. Las dos se probaron desde un banco instalado, también con el proceso en otra carpeta.

Lo que las revisiones encontraron en el texto, y se corrigió. Cuatro pasadas; la tercera y la cuarta, sin nada que impida
entregar:

- La primera versión decía que `said()` devuelve el mensaje. Devuelve el registro, y lo que dijo la persona se lee con
  `wordsOf()`: `.text` puede ser un aviso del runner. `wordsOf` entró en la lista.
- Decía también que un guard que frena con `HOW` «se aprueba por el chat». Medido, no alcanza: sólo se destraba si
  antes pregunta `unauthorizedNow` y sale en 0. Y `HOW` ofrecía pegar en `.ops-approval`, que `unauthorizedNow` no lee,
  así que esa salida no destrababa nada. El encabezado enseña ahora el patrón entero, y
  `test/hooks/project-guard-api.test.js` corre un guard escrito igual:
  - pregunta antes `unauthorizedNow`;
  - frena con `HOW(null, items, input, [], { turn: true, unpasteable })`;
  - y la prueba pide que frene, que no ofrezca `.ops-approval`, que diga «vale para este turno», que el «dale» lo
    destrabe y que el mensaje siguiente vuelva a frenar.
- Sin chat —Antigravity, CI, un recorrido— ese freno no tiene salida, y el texto ahora lo dice.

Lo corrido:

- La reproducción del caso. Antes, `grep` sobre el contrato no encontraba `chat.js`, `said`, `HOW` ni `confirm.js`.
  Ahora el encabezado y `public-api.md` los nombran todos, y `AGENTS.md` nombra `said()` y remite al encabezado.
- Un guard propio en un banco instalado, por `run-hook.sh` y con el patrón final, en ESM (`import()`) y en CommonJS
  (`require.resolve`), éste con el proceso parado en `/var/tmp`, cada uno con su propia sesión de chat. Los dos dan lo
  mismo:
  - la persona pidió otra cosa: `exit=2`;
  - después del «dale»: `exit=0`;
  - un subagente con el mismo mensaje: `exit=0`;
  - el mensaje siguiente: `exit=2`.
- `guard-api.test.js`, roja contra `HEAD` (3 fallos) y verde después. `project-guard-api.test.js` es verde también
  contra `HEAD`, y es lo esperable: el motor no cambió, sólo su documentación. Lo que cuida es que el patrón enseñado
  funcione, y su rojo se vio con las mutaciones del guard.
- Mutaciones en copias: renombrar la función documentada, no preguntar `unauthorizedNow`, `HOW` con la lista para
  pegar, sin `turn`, sin `unpasteable`, y `unauthorized` en vez de `unauthorizedNow`. Todas rojas.

Sesión real de Gemini (`gemini` 0.63.0, `--approval-mode auto_edit`, 2026-11-26, después del cierre;
`575/gemini-*.sh` del scratchpad): una instancia embebida en `/var/tmp` con el adaptador de Gemini instalado, el motor
enlazado y el guard CommonJS del encabezado en `pre-files`, que además anota cada llamada que recibe. El registro de la
sesión (`~/.gemini/tmp/cauce-575-gemini/chats/`) y el del guard coinciden, llamada por llamada:

- «Anotá en el registro de tareas recurrentes…», sin nombrar el archivo: el `replace` de `planning/RECURRING.md` frena
  con el texto del guard («vale para este turno», «este guard lo aprueba sólo por el chat»), y Gemini se lo cuenta a la
  persona.
- «dale», en la misma sesión (`--resume latest`): el mismo `replace` pasa y el archivo crece una línea. Lo que frena
  después es `check` de la instancia, porque Gemini escribió la cadencia «semanal»; no es del guard.
- El mensaje siguiente pide otra línea en el mismo registro: el `replace` vuelve a frenar. Gemini imprime además que el
  hook «failed»; es ese mismo bloqueo, porque el registro muestra una sola llamada en ese turno.
- Sesión nueva que nombra `planning/RECURRING.md`: pasa.

Gemini no manda id de mensaje, y el guard se comportó igual que en Claude Code.

Sesión real de Codex, primer intento (2026-11-26, `codex-cli` 0.169.0, `codex exec --dangerously-bypass-hook-trust`,
también con el proyecto confiado por `-c`): no disparó ningún hook del proyecto, ni los de Cauce ni uno sin matcher que
sólo guarda la entrada, tampoco en `UserPromptSubmit`, y las ediciones pasaron sin que el guard las viera. Era del
adaptador de Codex y no de este caso, y salió como el **583** (la capa del proyecto no carga en una carpeta sin confiar)
y el **584** (la edición llega como parche, sin `file_path`).

Sesión real de Codex, con los dos arreglados (2026-11-27, el mismo binario, el `~/.codex` real y autenticado,
`583/real-home.sh` y `real-home.out` del scratchpad): la carpeta de la instancia se confió con `codex exec --trust`, y
las sesiones fueron con `--dangerously-bypass-hook-trust` porque sus hooks seguían sin confiar (434); el
guard CommonJS del encabezado fue en `pre-files` junto al del 584, y `config.toml` se restauró al salir, idéntico por
`cmp`. Las cuatro vueltas de la sesión de Gemini; el guard, con el mismo resultado:

- «Anotá en el registro de tareas recurrentes…», sin nombrar el archivo: el `apply_patch` de `planning/RECURRING.md`
  frena, y Codex lo cuenta con el texto del guard: hace falta confirmarlo por el chat, no por archivo. El archivo sigue
  en 78 líneas.
- «dale», en la misma sesión (`resume --last`): pasa, y el archivo llega a 79.
- El mensaje siguiente pide otra línea en el mismo registro: vuelve a frenar, y sigue en 79.
- Sesión nueva que nombra `planning/RECURRING.md`: pasa, 80.

El registro del guard tiene cuatro llamadas, las cuatro `apply_patch`: una por vuelta.

**Sin probar:** nada de lo que pedía el caso.

### Lista de cierre

1. hecho: la reproducción de antes —los `grep` sin coincidencias— y el guard que sólo aceptaba `.ops-approval`,
   descrito en «Síntoma».
2. hecho: rama `feat/large-teams`, la que está en uso.
3. hecho: `guard-api.test.js`, roja contra `HEAD` y verde después. `project-guard-api.test.js` no puede ser roja
   contra `HEAD`, porque el motor que ejercita no cambió; su rojo se vio en las mutaciones del punto 4.
4. hecho: seis mutaciones en copias, todas rojas.
5. no aplica: no quita ni reemplaza nada del motor; agrega documentación.
6. hecho: el guard por la entrada real del hook en un banco instalado, sin dobles, sobre el patrón final.
7. hecho: el patrón no depende de un modelo; lo que depende del runner corrió por la entrada del hook de Claude Code en
   un banco, y en sesiones reales de Gemini y Codex (el 8).
8. hecho: corrieron la sesión principal, un subagente, el mensaje siguiente, ESM y CommonJS, y una sesión real de
   Gemini y otra de Codex, cada una con bloqueo, «dale», mensaje siguiente y sesión nueva. La de Codex, con la carpeta
   confiada, después del 583 y el 584.
9. hecho: dos formas de carga, dos llamadores (sesión principal y subagente) y dos mensajes seguidos.
10. hecho: dependen `AGENTS.md`, `public-api.md`, el CHANGELOG y `OPERATING.md`, que remite al encabezado. Los cuatro
    dicen lo mismo.
11. hecho: cuatro revisiones independientes; las dos últimas, sin nada que impida entregar. Sus hallazgos están en el
    scratchpad de la sesión (`review-1.md`); los de la tercera y la cuarta se escribieron al contrastar el cierre, no
    al volver, que es cuando R16 pide escribirlos.
12. hecho: pasada de comentarios. El encabezado es contrato y su largo lo fija eso (R11).
13. hecho: `npm run ci` en verde, con los archivos nuevos stageados.
14. hecho: este cierre recorre Fix propuesto, la decisión, los dos tradeoffs y lo que encontraron las revisiones.
15. hecho: nombra lo corrido con su salida, lo no previsto y su línea `**Sin probar:**`.
16. hecho: `resuelto` con `resuelto-en: 0.125.0` en el frontmatter y en el encabezado; entrada en «Agregado» del
    CHANGELOG de 0.125.0.
