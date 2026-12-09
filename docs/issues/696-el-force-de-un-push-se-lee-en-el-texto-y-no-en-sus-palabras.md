---
caso: 696
titulo: el force de un push se lee en el texto y no en sus palabras
estado: resuelto
prioridad: media
version-detectada: 0.125.0
resuelto-en: 0.125.0
---

# 696 — El force de un push se lee en el texto y no en sus palabras

**🟢 resuelto en 0.125.0** · detectado en 0.125.0 · prioridad **media**: `git push origin '+feat/x'` reescribe la rama remota y el
guard lo deja pasar, con la regla de R8 que no tiene excepción. Al revés, un `+` o una `f` dentro del valor de `-o`
frenan como force un push que no lo es.

## Resumen

`destructive` (`engine/hooks/shell.js:232`) busca el force con un regex sobre el texto del comando: un espacio y después
`-…f…`, `--force…` o `+`. No parte las palabras como el shell, así que se equivoca para los dos lados:

- **Deja pasar un force entre comillas.** `'+feat/x'` o `"+main"` llegan a git como `+feat/x`, un refspec forzado, y
  el regex no los ve porque antes del `+` hay una comilla. Un `;` entre comillas, como en `-o "x;y"`, corta la lectura
  antes del refspec, y el `+feat/x` que sigue tampoco se ve.
- **Frena lo que no es force.** `-o "t=$(date +%s)"` lleva un espacio y un `+`; `-o "ci -f"`, un espacio y `-f`; y
  `-of` es `-o f`, una opción de push con valor `f`. Ninguno fuerza nada.

## Reproducción

`run.js pre-shell` sobre el banco `sidecar` (`node engine/cli/ops.js bench sidecar`), con `runner.allowPush: true`,
desde `app` en la rama `feat/x`, motor `eb5582f5`:

    exit 0 :: git push origin '+feat/x'
    exit 0 :: git push -o "x;y" origin +feat/x
    exit 2 :: git push origin feat/x -o "t=$(date +%s)" :: BLOQUEADO: 'git push --force' reescribe historia ya publicada…
    exit 2 :: git push origin feat/x -o "ci -f" :: BLOQUEADO: 'git push --force' reescribe historia ya publicada…
    exit 2 :: git push -of origin feat/x :: BLOQUEADO: 'git push --force' reescribe historia ya publicada…

Con git 2.53.0 real, sobre una rama ya publicada y después reescrita, `push -n --porcelain`:

    git push origin '+feat/x'          → +	refs/heads/feat/x:refs/heads/feat/x	ce6dd8e...be05853 (forced update)
    git push -fo x origin feat/x       → +	refs/heads/feat/x:refs/heads/feat/x	… (forced update)
    git push -of origin feat/x         → Updates were rejected because the tip of your current branch is behind
    git push origin feat/x -o '+x'     → Updates were rejected because the tip of your current branch is behind
    git push --forc origin feat/x      → error: opción ambigua: forc (puede ser --force-with-lease o --force-if-includes)

## Causa raíz

`engine/hooks/shell.js:232-233`: el regex `force` corre sobre el texto, con `SAME_COMMAND` hasta el primer `;`, `&`,
`|` o salto de línea, también los que están entre comillas.

## Fix propuesto

Leer el force por palabras, como las lee git, con el lector de `push.js` (`WORD`, `shellWord`, `longOption`, `VALUED`):

- un refspec, o lo que sigue a `--`, que sin comillas empieza con `+`;
- `--force`, `--force-with-lease` o `--force-if-includes`, abreviados o con `=`;
- una `f` en banderas cortas juntas, antes de la primera `o`, que toma el resto como valor.

El valor de `-o` y de las demás que llevan uno no se lee como bandera ni como refspec. Los pushes de afuera de las
comillas se buscan sobre el comando con lo entrecomillado tapado, para que un `;` adentro no corte. Un push escrito
dentro de una cadena —`bash -c "…"`, `eval`— se sigue leyendo como texto, con el regex de hoy: lo parte otro shell.

## Tradeoffs

- **R8 no tiene excepción**, así que el riesgo es dejar pasar un force. Se mide con el motor anterior sobre los pushes
  reales de esta máquina y sobre las formas de la reproducción: ninguno que frenaba por force puede pasar, salvo los
  de arriba que git confirma que no fuerzan.
- **Un push dentro de una cadena** sigue frenando de más con `-o "x +y"`: leerlo pide partir lo que parte otro shell.

## Contexto de descubrimiento

La primera revisión del caso 693 anotó que `"$(date +%H:%M)"` frena como force con los dos motores. Al reproducirlo
para este caso, la línea de base mostró los dos force que pasan.

## Relacionados

103 (el `+` del refspec), 693 (la `f` en banderas juntas), 690 (las opciones con valor y su abreviatura).

## Cierre

- **El `+` de un refspec, o lo que sigue a `--`:** se hizo, en `forcedWords`, también entre comillas y escapado.
- **`--force` y sus formas, abreviadas o con `=`:** se hizo, con `longOption`.
- **Una `f` en banderas cortas juntas, antes de la `o`:** se hizo.
- **El valor de `-o` y de las demás con valor no se lee:** se hizo, con `VALUED` y `SHORT_VALUED_LAST`.
- **Los pushes de afuera, sobre el comando con lo entrecomillado tapado:** se hizo, en `pushesOf`.
- **El push dentro de una cadena, como texto:** se hizo, y el regex de texto también ve un `+` precedido de comillas.
- **Tradeoff de R8:** se midió, abajo.
- **El push dentro de una cadena sigue frenando de más:** sigue así, con `-o "x +y"` adentro.

Lo que el enunciado no preveía:

- **Una palabra que arma una sustitución** —`$(echo +HEAD):feat/x`, `-o $(echo x -f)`— frenaba por texto con el motor
  anterior, y leída por palabras pasaba: no empieza con `+`. La primera revisión lo encontró y se lee como texto la
  palabra que una sustitución puede partir o empezar. La segunda encontró `$P"$(echo +HEAD)":feat/x`, con sólo
  variables o comillas vacías delante, y se sumó.
- **Ese regex colgaba el hook**: `""` y `"` se solapaban, y con `""` repetido 22 veces tardaba diez segundos. Lo
  encontró la tercera revisión; se quitó `""`, y hay una prueba de tiempo con 40.
- **Leer el force dentro de esa palabra era cuadrático**: con `""` repetido 40.000 veces delante de un `$(x)`, doce
  segundos. Lo encontró la cuarta revisión; `FORCE_INSIDE` lee cada tramo de comillas desde su comienzo y cada tramo de
  letras entero, y tarda unos cien milisegundos. La prueba de tiempo lo cubre.
- **Ensanchar el regex de texto** para ver `bash -c "git push origin '+feat/x'"` hace que un `node -e` cuyo código trae
  `" "+x` frene como force y no como push: dos comandos del corpus, que frenaban igual con el motor anterior.

Probado:

- **Por la entrada real del hook** (`run.js pre-shell`, banco `sidecar` con `allowPush`, desde `app` en `feat/x`), motor
  `eb5582f5` contra final, sobre treinta y un comandos: `'+feat/x'` y `-o "x;y" origin +feat/x` pasaban con exit 0 y ahora frenan como force;
  `-o "t=$(date +%s)"`, `-o "t=$(date +%H:%M)"`, `-of` y `-o "ci -f"` frenaban y ahora pasan; `-f`, `-qfo x`,
  `--force-with-lease`, `--force-w`, `bash -c "git push -f …"`, `echo "$(git push origin +main)"` y las tres
  sustituciones de la primera revisión frenan en los dos.
- **Con git 2.53.0 real**, sobre una rama publicada y reescrita: `'+feat/x'` y `-fo x` dan `forced update`; `-of`, `-o
  '+x'` y `-o "ci -f"` dan `rejected (non-fast-forward)`. Las revisiones confirmaron con git cada force que encontraron.
- **Contra los pushes reales** de las sesiones de esta máquina (880 comandos, en proceso, con `allowPush` y sin él):
  ninguno cambia de veredicto. Cuatro mensajes cambian de push a force: los dos `node -e` de arriba, en los dos modos.
- **Rojo y mutaciones:** las pruebas de `push-reading.test.js` que tocan los casos 692 y 696 a 699 fallan con el motor
  anterior (cinco de nueve) y pasan con el nuevo. Sobre el código final, en una copia verde, 27 mutaciones de lo que los
  casos cuidan las ponen rojas.
- **`npm run ci`**, con todo stageado y sin configuración global de git: exit 0, 2777 pruebas.

Lo que las revisiones hallaron y ya pasaba con el motor anterior, que no se arregla acá —la lectura de comandos se toca
ante un incidente real—: `$'+HEAD':feat/x`, `{+,}HEAD:feat/x`, `${X:-+HEAD}:feat/x`, `$(printf '+%s' HEAD):feat/x`,
`"x"$(echo ' +HEAD'):feat/x`, una variable que vale `+`, `eval "git push origin feat/x" '-f'`, `bash -c "git push origin
\\+feat/x"`, `"git" push origin +feat/x`, un heredoc y `xargs` pasan con los dos motores; `$'-f'` y `{-f,}` frenan como
algo que expande el shell, que destraba un sí, y no como force. Y la cuarta revisión midió formas superlineales que
tienen los dos motores por igual, como `$(` repetido sin cerrar o `(-ab` repetido después de una sustitución: con
40.000, unos ocho segundos en cada uno. La quinta comparó `FORCE_INSIDE` con la forma anterior sobre más de cinco
millones de palabras: sólo difiere en una comilla precedida por una barra o por otra, que no fuerza.

- **Las palabras con un literal delante de la sustitución**, que ahora pasan, con git 2.53.0 real sobre una rama
  reescrita y una rama `x+HEAD` para que el origen exista: `"x$(echo +HEAD)":feat/x`, `x"$(…)"`, `'x'"$(…)"`, `"x""$(…)"`
  y ``"x`echo +HEAD`"`` dan `rejected (non-fast-forward)`; `"\$(echo +HEAD)"` y `"a$(echo b) +HEAD:feat/x"`, `src refspec
  … no concuerda`. El control, `"$(echo +HEAD)":feat/x`, da `forced update` y el hook lo frena como force.

**Sin probar:** nada.

### Lista de cierre

1. hecho: línea de base: `run.js` con el motor `eb5582f5` sobre el banco `sidecar`, con la salida de la reproducción.
2. hecho: rama `fix/human-action-for-a-team`, la de la tanda.
3. hecho: `el force de un push se lee en sus palabras, también entre comillas`, roja con el motor anterior y verde.
4. hecho: las mutaciones del `+` entre comillas, de la `f` antes de la `o`, del valor salteado, de las sustituciones,
   del solape del regex y de `FORCE_INSIDE` cuadrático, rojas en una copia verde.
5. hecho: cambia cómo se lee el force: los 880 pushes reales y treinta y un comandos con los dos motores, lado a lado.
6. hecho: `run.js pre-shell` sobre el banco `sidecar` y git real.
7. no aplica: no depende de un modelo ni de un sistema externo; git se corrió en local.
8. hecho: «Probado» dice qué corrió con cada motor, después del último cambio al código.
9. no aplica: no coordina runners, raíces ni ramas.
10. hecho: el force lo leía sólo `shell.js`, que ahora llama a `forces`; `SAME_COMMAND` sigue en uso ahí.
11. hecho: cinco pasadas independientes, cada una sobre lo que cambió la anterior. Las tres primeras dejaron sus
    sondas en `rev/`, la cuarta en `rv696/` y la quinta en `rv/`, todas en el scratchpad de la sesión; la quinta, sobre el
    código final, sin nada que impida entregar. Las tres primeras: la primera encontró las sustituciones y el `#` del 697, la segunda el prefijo de
    variables, la tercera el solape del regex y la cuarta `FORCE_INSIDE` cuadrático; los cuatro se arreglaron.
12. hecho: los comentarios de `pushesOf`, `FORCED` y `forces`, uno por uno; se quitó una razón repetida.
13. hecho: `npm run ci` exit 0 con todo stageado y `GIT_CONFIG_GLOBAL=/dev/null GIT_CONFIG_NOSYSTEM=1`.
14. hecho: este cierre recorre el fix y los tradeoffs.
15. hecho: lo corrido, lo que no se preveía y la línea «Sin probar».
16. hecho: resuelto en el frontmatter y el encabezado, `resuelto-en: 0.125.0`, y la entrada en el CHANGELOG.
