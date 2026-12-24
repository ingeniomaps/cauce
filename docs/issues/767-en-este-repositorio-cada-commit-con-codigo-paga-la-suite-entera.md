---
caso: 767
titulo: en este repositorio cada commit con código paga la suite entera y uno de documentación no prueba nada
estado: resuelto
resuelto-en: 0.128.0
prioridad: media
version-detectada: 0.127.0
---

# 767 — En este repositorio cada commit con código paga la suite entera, y uno de documentación no prueba nada

**🟢 resuelto en 0.128.0** · detectado en 0.127.0 · prioridad **media**: no deja pasar un defecto, porque el CI los ve igual, pero
cuesta minutos por commit y avisa tarde. Es sólo de este repositorio: no cambia nada de lo que recibe una instancia.

## Resumen

`.claude/settings.json` activa `guard-verify.sh`, que corre `npm test` —la suite entera— en cada commit con código. Eso
pone las comprobaciones en el momento equivocado:

- **Lo barato llega al final.** Una línea de más de 120 caracteres se sabe en una fracción de segundo y se reporta a los
  cuatro minutos.
- **Un commit intermedio paga lo mismo que una entrega**, y al empujar no corre nada.
- **La documentación no se prueba al commitear**, aunque `test/repo` la juzga: prosa repetida, comandos que no existen,
  el formato de los casos. Tampoco un commit que sólo toca `.yml`, `.sh`, `.json` o el markdown del molde. El rojo aparece
  recién en el CI.

## Reproducción

La suite entera en un commit con código, y nada en uno de documentación:

```bash
grep -n 'some((file) => /' engine/hooks/verify.js   # qué cuenta como código
grep -n '"test"' package.json                       # qué corre
time node --test test/repo/*.test.js test/agents/*.test.js test/flows/*.test.js
```

## Síntoma

De los registros de las 14 sesiones más recientes de este repositorio, leídos el 2026-12-22:

- **11 commits frenados por una prueba en rojo**, cada uno después de entre 212 y 263 segundos. Siete eran de `test/repo`:
  tres de idioma, dos de 120 caracteres, uno de comentarios repetidos y uno de un comando de `ops` que no existe. Los
  otros cuatro eran de `test/cli` (dos), `test/planning` y `test/wiring`.
- **9 commits creados** de los que se pudo leer la duración: los de `feat` y `fix` tuvieron medianas de 192 y 227 segundos.
  Dos de los tres de documentación tardaron más de un minuto, por código ajeno stageado (766).
- `test/repo`, `test/agents` y `test/flows` juntas: 453 pruebas en **42 segundos**. `test/repo` sola, 207 pruebas en 42
  segundos con la máquina más cargada.

Al revisar el caso, el mismo día: `node --test test/repo/*.test.js` dio 207 pruebas en 41,3 s, con carga 5,1 en 16
núcleos. Ese día la sesión que lo revisó partió una tanda en 14 commits, y el primer intento lo frenó `verify` a los
252,1 s por una prueba de `test/repo` (`coverage-floors`: un archivo nuevo sin piso). Con `test/repo` primero se habría
sabido a los 41 s.

Son pocos commits y con la máquina en uso: sirven para el orden de magnitud. La duración incluye lo que haya esperado el
candado de `verify`, que no se midió aparte.

## Causa raíz

- `npm test` es `bash test/tools/hooks-smoke.sh` y después `node --test "test/**/*.test.js"` (`package.json`).
- `.claude/settings.json` llama a `guard-verify.sh` sin decirle qué correr, y `ops.config.json` no declara `verify` para
  la raíz, así que `verify.js` adivina por el `package.json` y corre `test`.
- `engine/hooks/verify.js:276`: sin ningún archivo de las extensiones de la lista, no corre nada.
- `.github/scripts/ci-scope.js` ya clasifica un cambio en `docs`, `data` o `full` y dice qué carpetas de pruebas lo leen,
  medido con `read-trace.js`. Lo usa sólo el CI.

## Fix propuesto

Un gate propio de este repositorio, en `.claude/hooks/`, en lugar de `guard-verify.sh`:

| Momento | Qué corre |
|---|---|
| Commit de `docs` o `data` | Las carpetas que `ci-scope.js` nombra para ese alcance |
| Commit de código | `test/repo` primero; si pasa, las pruebas de lo que cambió |
| Push | La suite entera sobre `HEAD`, una vez por árbol |
| PR | El CI, sin cambios |

Va en `.claude/hooks/` y no en el motor por lo mismo que `gh-identity.js`: es de este repositorio, y un guard del motor
baja a toda empresa. Cambiar el momento para las instancias es el 579, que está aplazado con su condición.

**Decidido por la persona el 2026-12-22:**

1. **Un commit de código corre `test/repo` y después la carpeta de pruebas que corresponde a la del cambio**
   (`engine/hooks` → `test/hooks`), más los archivos de prueba stageados. Se puede afinar después con `read-trace.js`, que
   ya sabe qué prueba abre qué archivo.
2. **El push corre la suite entera** y no la deja al CI: es la quita que hace este caso, y sin ella nada local vería un
   rojo lejano.

Al construir hay que resolver qué corre un cambio sin carpeta de pruebas propia, como `template/` o `automatization/`. Si
no hay una correspondencia declarada, corre la suite entera (R27).

## Tradeoffs

- **Es una quita** (R29): hoy ningún commit con código entra en rojo desde una sesión, y con esto un commit intermedio
  puede quedar en rojo por una prueba de otra carpeta. Lo ve el push. Hay que probar que el push lo frena, y qué parte de
  los 11 rojos medidos habría visto cada paso: siete, `test/repo`; los otros cuatro no se comprobaron.
- **`git bisect` se vuelve menos confiable** sobre esos commits intermedios.
- **El push se demora** lo que hoy se demora cada commit. Con el árbol ya medido no repite.
- **No sirve reusar `verify`** tal cual para el push: mide el índice, y lo que sale es lo commiteado.
- **Se pierde lo que `verify` trae hecho**: la copia del índice, el candado de una suite por vez y el tope de tiempo. El
  gate nuevo los llama del motor en vez de copiarlos; `commitTree` hoy no se exporta.
- **`AGENTS.md` cambia con esto:** afirma que `.claude/settings.json` activa `git-add` y `verify`, y que `verify` corre la
  suite sobre el índice al partir un diff.
- **Un commit de documentación pasa a costar algo**, donde hoy no cuesta nada: `docs` es `test/repo` más `test/instance`,
  que sola tarda 26 segundos (151 pruebas).

## Contexto de descubrimiento

La persona preguntó por qué un commit de documentación tardaba minutos. La causa inmediata era el 766; la de fondo, que
las comprobaciones no están repartidas entre el commit, el push y el CI.

## Relacionados

- 766 — el commit por ruta mira archivos que no son. Va primero: es un defecto del motor y llega a las instancias, y
  el gate de este caso tiene que leer el índice que el commit graba, que es lo que el 766 construye.
- 579 — `verify` al empujar, para las instancias. Aplazado.
- 156 — el gate se saltea lo que ninguna puerta lee, si la raíz declara su alcance.
- 547 — la raíz que declara su `verify` corre ése y no el que se adivina.

## Cierre

Se hizo lo decidido el 2026-12-22. El gate es `.claude/hooks/tests.js` y reemplaza a `guard-verify.sh` en
`.claude/settings.json`. No lleva entrada en el CHANGELOG: `.claude/` no viaja en el paquete.

Recorrido del caso:

- **Commit de `docs` o `data`:** hecho; corre las carpetas que `ci-scope.js` nombra para el alcance (`CLASSES`), y
  `test/repo` siempre primero.
- **Commit de código, decisión 1:** hecho. `test/repo` primero, y si pasa, la carpeta de pruebas de cada carpeta del
  motor que cambió (`TESTS_OF`: `hooks`, `cli`, `planning`, `agents`, `flows`), más los archivos de prueba stageados.
  El CHANGELOG corre `test/repo` y `test/instance`, las dos que leen el de este repositorio. Una prueba que el commit
  borra no se pide.
- **Lo que no tiene carpeta declarada:** corre la suite entera (R27). `template/`, `automatization/`, `test/support/` y
  `test/tools/` caen ahí.
- **Push, decisión 2:** hecho. Corre la suite entera sobre cada commit que empuja —el origen de cada refspec, o `HEAD`—,
  y anota en `.git/cauce-suite-trees` el árbol que pasó, para no repetirlo. Un borrado (`--delete`, `-d` o `:rama`) no
  corre nada. Si el mismo comando commitea y empuja, la suite corre sobre lo que el commit graba, que `HEAD` todavía no
  tiene; si el commit no graba nada nuevo —vacío, un `--amend` sin stagear, uno que falla—, el push mide `HEAD`.
- **PR:** sin cambios.
- **Tradeoff, la quita (R29):** probada. Un rojo de `test/cli` ya commiteado deja pasar un commit de `engine/hooks` y
  frena el push (`test/repo/tests-gate.test.js`). Los 11 rojos medidos en el caso: los siete de `test/repo` los ve el
  commit en su primer paso; los otros cuatro, reconstruidos de la transcripción de la sesión del 2026-12-16 y del
  commit que entró después (`9d820feb`, `4fe77a8a`), tocaban `template/planning/`, `automatization/workflows/` o
  `test/support/`, así que el commit habría corrido la suite entera y los habría visto. Ninguno lo ve una regla por
  carpeta: sin la de R27 se escapaban los cuatro.
- **Tradeoff, `git bisect` sobre commits intermedios:** aceptado con la decisión; no se mitiga.
- **Tradeoff, el push se demora:** la suite entera una vez por árbol; empujar el mismo árbol otra vez no corre nada,
  con prueba. Cuando un paso es la suite entera, `test/repo` corre dos veces —primero solo, para fallar a los 41 s, y
  dentro de la suite—: unos 41 s de más, a cambio de saber antes.
- **Tradeoff, no reusar `verify` para el push:** el push arma un índice con el árbol del commit y corre sobre él con
  `commitTree`, que materializa la copia.
- **Tradeoff, lo que `verify` traía hecho:** se llama del motor, sin copiar: `commitTree`, `gateTimeout` y `failure`
  (ahora exportados de `verify.js`), `holdMachine` y `stagedForCommit`, con el índice del commit del 766. Lo que
  `verify` hacía y el gate no: el freno de OpenAPI y SQL sin regenerar, el piso de memoria `gateMinFreeMb`, la
  aprobación por el chat de un gate en rojo, y los scripts `lint`, `typecheck` y `build`. Acá ninguno aplicaba: no hay
  especificación ni sqlc, `ops.config.json` no declara el piso y `package.json` no tiene esos scripts. El escape que
  queda es `OPS_SKIP_VERIFY=1`.
- **Tradeoff, `AGENTS.md`:** corregidas sus tres líneas: qué activa `.claude/settings.json`, qué corre el gate al partir
  un diff, y qué no frena un `npm publish` acá.
- **Tradeoff, un commit de documentación cuesta algo:** `test/repo` más `test/instance`, unos 41 s y 26 s medidos en el
  caso.
- **Lo que no se preveía:**
  - **El gate le pasaba `OPS_SKIP_VERIFY=1` a la suite**, y las pruebas de `verify` que esperan un freno se ponían
    rojas. Lo encontró la revisión y lo sufrió esta sesión: el gate quedó activo en caliente al cambiar
    `.claude/settings.json`, y dos comandos que sólo traían el texto del push en un heredoc y en un `node -e` lo
    dispararon, con la suite en rojo por esa variable a los 453 s y a los 273 s. Arreglado: la suite no la recibe, y la
    prueba del banco la pone en rojo si llega.
  - **El texto de un push se leía como push.** La primera versión sacaba las comillas con una expresión propia; la final
    busca con lo entrecomillado tapado (`masked`) y sin los heredoc que `commandOf` ya saca. Cuatro formas medidas
    (heredoc, `node -e` con comillas simples y dobles, `echo`) ya no son push.
  - De la revisión: un commit y un push en el mismo comando no corrían la suite; un `require` roto salía con 1, que
    Claude Code deja pasar (ahora 2, como resolvió el caso 557 para el shim); el push medía `HEAD` y no lo que se empuja;
    borrar un archivo de prueba frenaba el commit; un `read-tree` fallido no se miraba. Arreglados, con caso en la
    prueba.
  - Del contraste: el push saltaba `HEAD` con sólo ver un commit en el texto, aunque el commit no hubiera medido nada
    (vacío, `--amend` sin stagear, uno que falla o de otro repositorio), y salía sin correr; una ref entre comillas
    frenaba todo push con un error de bytes nulos; y `:rama` medía `HEAD`. Arreglados, con caso en la prueba.

**Probado:**

- **Banco**, el mismo repositorio de prueba con `verify` (lo de hoy) y con el gate:

  | momento | `verify` | gate |
  |---|---|---|
  | commit de documentación | no corre nada | `test/repo`, `test/instance` |
  | commit de `engine/hooks` y CHANGELOG | la suite entera | `test/repo`, `test/hooks`, `test/instance` |
  | push | no corre nada | la suite entera |

- **Línea de base:** la prueba nueva no tiene un antes: el gate es nuevo. Lo que la sostiene son las mutaciones.
- **Mutaciones**, con respaldo y `diff`, en copias hechas con `ops copy` que corrían en verde: 10 sobre la primera
  versión, 17 sobre la de la revisión y 3 después del contraste (N18-N20), todas en rojo. Sobrevivían «el commit gana
  al push» hasta sumar el caso de commit y push a otra rama, y «refs tapadas» hasta que la prueba exigió la razón del
  freno y no sólo el exit 2. N12 y N15 se reescribieron porque su código cambió.
- **Revisión independiente** del gate y del 766; sus hallazgos están arriba.
- **El gate en uso:** esta sesión corrió con él desde que se cambió `.claude/settings.json`.
- **Huecos saldados después del cierre:** una opción con su valor aparte (`-o`, `--push-option`, `--repo`,
  `--receive-pack`, `--exec`) ya no se lee como refspec, y `--repo` no corre el remoto; `--all`, `--branches` y
  `--tags` miden las ramas o los tags que empujan, y un refspec con `*` las ramas que nombra, expandidos con
  `for-each-ref`; de `--mirror` se miden ramas y tags, y no el stash, que no viaja, ni las notas ni las remotas. Medido
  antes con git 2.53.0 en un banco: `--tags` empuja sólo los tags, y con `--repo=origin otra` git toma `otra` como
  remoto. La prueba nueva de `pushedRefs` y el tramo nuevo de la de push, en rojo con el código anterior; seis
  mutaciones (sin opciones con valor, sin conjuntos, sin expandir, conjuntos que caen a `HEAD`, sin patrón, `--mirror`
  sobre todo `refs/`) en rojo en una copia, restauradas con `diff`. El contraste encontró el patrón y el `--mirror`.
- **El primer commit con el gate**, el del 766, corrió la suite entera porque llevaba `test/tools/coverage-baseline.json`,
  que no tenía carpeta declarada. Ahora ese archivo corre `test/repo`, que tiene la prueba que lo lee; el caso nuevo de
  la prueba del mapeo se vio en rojo antes de declararlo. Y frenó dos veces, con «JSON completo y pipe que nadie
  cierra» como única línea: eran cinco rojos de `test/hooks/stdin.test.js`, que no carga `test/support/environment.js`.
  El gate corre la suite en un temporal fuera del repositorio y le pasaba `CLAUDE_PROJECT_DIR`; el guard que esa prueba
  lanza leía el temporal como un repositorio ajeno y dejaba pasar `git add .`. Ahora la suite no hereda esa variable,
  ni `OPS_ROOT` ni `CLAUDE_CONFIG_DIR`, las que borra el soporte de pruebas. La sonda del banco falla si las recibe, y
  se vio en rojo (3 de 6) antes del arreglo; el gate corregido pasó el mismo commit.
- **El mensaje del freno, cerrado después del cierre** (2026-12-23), porque había hecho diagnosticar mal ese freno:
  `failure` (`engine/hooks/verify.js`), que comparten este gate y el `verify` de las instancias, agrega «(y N más en
  rojo)». El total sale de los resúmenes del runner (`ℹ fail N`, `# fail N`), sumados si corrió más de una suite, y sin
  ellos de las rojas distintas, con el subtest de go y el número de mocha contados una vez (`engine/hooks/red-count.js`).
  La prueba usa la salida real de `node --test` con tres rojas, una dentro de un grupo, y se vio en rojo con el
  `verify.js` anterior. Seis mutaciones en una copia —sin conteo, sin resumen, el primer resumen en vez de la suma, las
  líneas repetidas, sin la regla de go, sin la de mocha— dan rojo. La revisión independiente encontró la suma, go y
  mocha, y quedaron con caso. El contraste encontró que con `t.test()` anidado el total de node cuenta también al
  `test()` padre: ahora de node se cuentan hojas —en spec, las `test at` de «failing tests»; en TAP, los `failureType`
  que no son `subtestsFailed`, sólo con la cabecera `TAP version 13`—, con la salida real de dos padres y cinco hojas rojas en las dos formas, vista en rojo
  con el conteo anterior. Cinco mutaciones más dan rojo: sin la rama de TAP, contando al padre en TAP, sin el listado, TAP antes que el
  listado y TAP sin pedir su cabecera.

**Sin probar:** lo que sigue, cada uno con qué lo reabre.

- `--follow-tags` mide sólo lo que se nombra, no los tags que arrastra: apuntan a la historia que se empuja, que
  tampoco se mide más allá de la punta. Lo reabre un tag rojo que se escape así.
- Un push que corre otro programa —`bash -c "…"`, un alias, un `make`— no lo ve el gate: es la contracara de no leer
  como push el texto de un heredoc o de un `node -e`. Lo frena el CI del PR; lo reabre un rojo que llegue al PR así.
- `--mirror` no mide `refs/notes/` ni `refs/remotes/`, que sí empuja. Lo reabre una nota o una remota de código.
- El conteo con un runner que no imprime resumen y marca sus rojas de otra forma que las que conoce `FAILED_TEST`: ahí
  cuenta de menos, y el mensaje queda como antes. Y con los reporters `dot` y `junit` de node, que un gate no usa por
  defecto, puede pasarse o quedarse corto (el contraste midió 12 y 6 con 9 hojas rojas). Lo reabre un freno cuyo
  conteo se lea mal.

### Lista de cierre

1. no aplica: el gate es nuevo y no hay un antes que medir; el banco compara con `verify`, que es lo que reemplaza.
2. hecho: rama `fix/cases-759-762`, la de la tanda que todavía no salió.
3. hecho: `test/repo/tests-gate.test.js`, seis pruebas en verde; su capacidad de ponerse roja la muestran las
   mutaciones.
4. hecho: 36 mutaciones en rojo en copias en verde, restauradas con `diff`, y once más del conteo del freno.
5. hecho: la quita —un rojo de otra carpeta ya no frena el commit— se probó: el commit pasa y el push la frena.
6. hecho: banco con los dos gates lado a lado, y el gate activo en esta sesión.
7. no aplica: no depende de un modelo ni de un sistema externo.
8. hecho: «Probado» enumera el banco, las mutaciones, la revisión y el uso real.
9. hecho: una suite por vez con `holdMachine`; los árboles que pasaron se anotan por repositorio en su `.git`.
10. hecho: quién dependía de `verify` acá: `AGENTS.md`, corregido en sus tres líneas, y el `$comment` de
    `.claude/settings.json`.
11. hecho: una revisión independiente; sus tres bloqueos y los menores del gate se arreglaron. El contraste encontró
    el push que saltaba `HEAD` sin haber medido, la ref entre comillas y `:rama`; arreglados, con caso.
12. hecho: la pasada de comentarios sobre lo nuevo; uno que repetía el porqué de `ci-scope.js` se recortó.
13. hecho: `npm run ci` con todo stageado y las variables del job; repetido con el conteo: exit 0, 2988 pruebas.
14. hecho: este cierre recorre las filas del fix, las dos decisiones, lo que no tiene carpeta y los ocho tradeoffs.
15. hecho: lo corrido, lo que no se preveía y «Sin probar».
16. hecho: resuelto en el frontmatter y en el encabezado, `resuelto-en: 0.128.0`. El gate no lleva entrada en el
    CHANGELOG porque `.claude/` no viaja en el paquete; el conteo del freno sí, porque `verify.js` viaja.
