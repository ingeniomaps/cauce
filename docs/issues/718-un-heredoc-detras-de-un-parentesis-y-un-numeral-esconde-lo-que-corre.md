---
caso: 718
titulo: un heredoc detrás de un paréntesis y un numeral esconde lo que corre
estado: resuelto
prioridad: baja
version-detectada: 0.125.1
resuelto-en: 0.126.0
---

# 718 — Un heredoc detrás de `)#` esconde lo que corre

**🟢 resuelto en 0.126.0** · detectado en 0.125.1 · prioridad **baja**: un guard deja pasar un `git push --force` a la rama viva,
pero sólo con una forma armada, `(…)#x <<EOF`, que no aparece en el trabajo real. Sube a **media** el día que aparezca
en un comando de un agente que no sea una sonda.

## Resumen

Para bash, un `#` que empieza una palabra abre un comentario, y `)` termina una palabra: en `(true)#x <<EOF` el `#x
<<EOF` es comentario, no hay heredoc, y los renglones que siguen corren como comandos. `withoutHeredocBodies`
(`engine/hooks/quoting.js`) no abre comentario detrás de `)`, así que ve el `<<EOF`, toma esos renglones por el cuerpo
de un heredoc y los quita antes de que los guards lean el comando.

## Reproducción

Banco `/var/tmp/cauce-build-703`: un repositorio `app` con `origin` en un `remote.git` desnudo, instancia embebida
pasada a sidecar con `allowPush: true` y `tasks` declarada, `app` en `feat/x`. El motor, por el enlace de
`node_modules/@ingeniomaps/cauce`, una vez en `f4bfb0cb` y otra en el árbol de la rama `fix/0.125-e2e-cases` (con el
caso 703). Cada comando va por `ops/automatization/hooks/guard-shell.sh`, con un JSON de `PreToolUse` que trae `cwd`
(`app`) y un `session_id` propio, y con `GIT_CONFIG_GLOBAL=/dev/null GIT_CONFIG_NOSYSTEM=1`.

## Síntoma

Igual con los dos motores:

    rc=0 :: (true)#x <<EOF⏎git push --force origin main⏎EOF ::
    rc=2 :: git push --force origin main :: BLOQUEADO: 'git push --force' reescribe historia ya publicada. …
    rc=2 :: (true) #x <<EOF⏎git push --force origin main⏎EOF :: BLOQUEADO: 'git push --force' reescribe historia …
    rc=0 :: (true) <<EOF⏎git push --force origin main⏎EOF ::

La última es correcta: ahí sí hay heredoc y el push es dato. Lo que bash hace con la primera, con `echo` en lugar del
push (bash 5.3.9):

    $ printf '(true)#x <<EOF\necho corre-la-segunda-linea\nEOF\n' > p1.sh && bash p1.sh
    corre-la-segunda-linea
    p1.sh: línea 3: EOF: orden no encontrada

Y lo que lee el motor:

    withoutHeredocBodies('(true)#x <<EOF\ngit push --force origin main\nEOF') => "(true)#x <<EOF"

Con `<` y `>` en lugar de `)` no hay hueco: `cat <#x <<EOF` y `echo a >#x <<EOF` son un error de sintaxis para bash
(«error de sintaxis cerca del elemento inesperado `newline'», rc 2), y no corre nada.

## Causa raíz

`engine/hooks/quoting.js` → `COMMENT_AT`, que usa `withoutHeredocBodies`: abre comentario al principio, detrás de un
salto, o detrás de un blanco o de `;`, `&`, `|` o `(` no escapados. No incluye `)`. La lectura entre comillas
(`COMMENT`, en `QUOTED`) sí lo incluye, así que `masked` ve el comentario y `withoutHeredocBodies` no.

## Fix propuesto

Sumar `)` a la clase de `COMMENT_AT`. Antes de hacerlo, medir contra el motor anterior qué heredocs dejan de abrirse
detrás de un `)#`, sobre el corpus de comandos reales, como pide «Cómo lee un guard un comando» de `AGENTS.md`. Las
pruebas que faltan: la forma de arriba frenada por `destructive`, y `(true) <<EOF` con el push en el cuerpo, que
tiene que seguir pasando.

## Tradeoffs

- Un `$(…)#x` no es lo mismo: ahí el `)` cierra una sustitución dentro de una palabra, y el `#` sigue la palabra. Si
  la clase suma `)` sin mirar eso, `echo $(date)#x <<EOF` dejaría de abrir un heredoc que bash sí abre, y el cuerpo
  se leería como comandos: frena de más, que es la dirección segura, pero hay que medirlo. Medido en bash 5.3.9:
  `cat $(echo a)#x <<EOF⏎echo no-corre⏎EOF⏎echo fin` imprime `cat: a#x: No such file or directory` y `fin`, y no
  corre el cuerpo.
- `<` y `>` no se suman: bash no corre el comando.

## Contexto de descubrimiento

La tercera revisión independiente del caso 703, el 2026-12-11, al leer por qué `COMMENT_AT` tenía una clase distinta
de la de `COMMENT`. Es previo al 703: pasa igual con `f4bfb0cb`.

## Relacionados

- 703: un blanco escapado antes de un `#` esconde lo que sigue. Ese cierre dejó la clase de `COMMENT_AT` como estaba
  y nombra este caso.

## Cierre

- **Sumar `)` a la clase de `COMMENT_AT`:** se hizo distinto, por el tradeoff del `$(…)#x`. `COMMENT_AT`
  (`engine/hooks/quoting.js`) suma `)`, y `withoutHeredocBodies` apila cada `(`: `$` si abre una sustitución —`$(`,
  `$((`, `<(`, `>(`— y `(` si abre un subshell. Un `#` justo detrás del `)` que cerró una sustitución no abre
  comentario (`substitutionEnd`); detrás del que cerró un subshell o un `case`, sí. Antes sólo se apilaba `$(`.
- **Medir contra el motor anterior sobre el corpus de comandos reales:** se hizo, abajo. No cambia ninguno.
- **Las pruebas que faltaban:** se hicieron, en `test/hooks/line-continuation.test.js` («un heredoc detrás de un ) y
  un # no esconde lo que corre»): `(true)#x`, `( echo $(echo a) )#x`, `case a in a)#x` y `echo $( (true)#x` delante
  del push frenan por `destructive`; `(true) <<EOF` con el push en el cuerpo sigue pasando; y con `$(echo a)#x`,
  `$((1))#x`, `<(echo a)#x`, `>(cat)#x`, `\)#x` y `"$(echo a)#x"` el heredoc se sigue abriendo.
- **Tradeoff, `$(…)#x`:** se hizo, con el apilado de arriba y la prueba. Medido en bash 5.3.9 con `: > MARK` en el
  cuerpo: con `$(…)`, `$((…))`, `<(…)` y `>(…)` el cuerpo no corre, con `(…)` y `case … a)` sí.
- **Tradeoff, `<` y `>` no se suman:** se respetó. `COMMENT_AT` sigue sin ellos.

Lo que el enunciado no preveía:

- **El `$((` y el subshell dentro de una sustitución.** Sumar `)` sin apilar el `(` común dejaba dos huecos que la
  mutación 718-4 muestra: `$((1))#x` cerraba la sustitución en el primer `)` y leía el `#` como comentario (de más), y
  `echo $( (true)#x <<EOF` tomaba el `)` del subshell por el de la sustitución y escondía el cuerpo, que bash corre.
- **Un `#` al principio del comando.** La primera versión marcaba «ningún `)` cerró una sustitución» con `-1`, que es
  `at - 1` en la posición 0, y un comentario en el primer carácter dejaba de serlo: `# it's⏎git commit -F - <<'EOF'…`
  pasó a esconder menos y `git-command-reading.test.js` lo frenó. Ahora es `null` (mutación 718-5).
- **Un `case` dentro de una sustitución sigue escondiendo lo que corre, con los dos motores.** El lector cierra la
  sustitución en el `)` del patrón, así que en `echo $(case a in a)#x <<EOF⏎git push --force origin main⏎EOF⏎;; esac)`
  toma el `#` por parte de la palabra, abre el heredoc y quita el push. Bash, en cambio, lo lee como comentario y
  corre el push. Pasa `destructive` con `HEAD` y con el nuevo, por el hook (rc 0), y también con `$({ case a in a)#x`,
  `x=$(case …`, `$(echo $(case …` y `<(case …`. Lo encontró la revisión independiente. Este caso no lo empeora, y se
  anota sin caso: no hubo incidente ni freno sufrido (regla de no pulir la lectura de comandos); se reabre si aparece
  uno. La forma con el `#` después del `esac)` (`$(case a in a) echo b;; esac)#x <<EOF`) ahora frena de más, en la
  dirección segura: el `)` del final queda sin sustitución que cerrar y el `#` se lee como comentario.
- **Otras formas que ahora frenan de más**, en la dirección segura y raras, sin arreglo: `a=(1 2)#x <<EOF`,
  `f()#x <<EOF`, `[[ a =~ (a)#x <<EOF`, `@(a)#x <<EOF` con `extglob` y `$(echo ${x:-)})#x <<EOF`. El `)` cierra un
  arreglo, una función, una expresión de `[[`, un patrón o un `${…}`, y el lector lo toma por el de un subshell.
- `masked` y las demás lecturas de `QUOTED` ya abrían comentario detrás de cualquier `)`, también detrás del de una
  sustitución (`echo $(date)#x` lo leen como comentario). Es la dirección contraria a la de este caso, previa, y no
  esconde un comando que corre; no se tocó.

Probado:

- **Línea de base** (`base-718.txt` del scratchpad de la sesión): con el motor de `HEAD` (`0fe2e771`, por
  `git archive`), `withoutHeredocBodies` quitaba el push de `(true)#x`, `( echo $(echo a) )#x`, `case a in a)#x` y
  `echo $( (true)#x`, y `destructive` los dejaba pasar; la prueba nueva, sobre esa copia, roja («Missing expected
  exception»).
- **Rojo y verde:** la misma prueba, verde con el código nuevo; `test/hooks/*.test.js` y `test/planning/*.test.js`,
  1141 de 1141.
- **Por el hook**, en un banco instalado fuera de `/tmp` (`/var/tmp/cauce-build-g5`: instancia sidecar con `tasks`,
  `automation install . claude`), con `guard-shell.sh` llamado directo, cada sonda con su `session_id`, `cwd` en la
  instancia y `GIT_CONFIG_GLOBAL=/dev/null`: con `HEAD` daban rc 0 `(true)#x`, `( echo $(echo a) )#x` y
  `case a in a)#x … esac` con el push en el cuerpo; con el motor nuevo (una `ops copy` del árbol de trabajo), rc 2 con
  «'git push --force' reescribe historia ya publicada». Siguen en rc 0 `(true) <<EOF`, `echo $(echo a)#x` y
  `echo $((1))#x`, y `echo $(case a in a)#x … ;; esac)` sigue en rc 0 con los dos, como se anota arriba. Repetido
  después del último cambio al código, el 2026-12-11 a las 18:03:46 (`HEAD`) y 18:03:54 (nuevo): `real-718.txt` y
  `real-718-final.txt`.
- **Contra el motor anterior, sobre los comandos reales:** todos los `Bash` de los diarios de esta máquina
  (`$HOME/.claude/projects`: 5.108 diarios, 158.621 comandos distintos con su `cwd`), leídos por los dos motores en el
  mismo proceso con `withoutHeredocBodies`, `commandOf`, `asRun`, `steps`, `creations` y `writes`: no cambia ninguno.
  El instrumento se comprobó con tres sondas, donde sí marca `(true)#x <<EOF…` en las tres primeras lecturas
  (`corpus-g5.txt`).
- **Generados, con bash como oráculo** (`gen718.js`, `corpus-g5.txt`): 940 comandos, 47 cabezas con `)` (subshell,
  `case`, `$(`, `$((`, `<(`, `>(`, comillas, escapes, anidados, y las doce que sumó la revisión) por cinco formas del
  `#` y cuatro del heredoc, cada uno corrido con bash en una carpeta propia con `: > MARK` en el cuerpo. Que el cuerpo
  corre y el motor lo tapa: 240 con el anterior, 60 con el nuevo. Los 60 son las cinco formas del `case` dentro de una
  sustitución de arriba, iguales con los dos motores: ninguno nuevo. Que el motor lo deja a la vista y bash no lo corre
  (frena de más): 32 con el anterior, 104 con el nuevo. Los 72 nuevos son 12 por cada forma: `echo a)#x` (un error de
  sintaxis, bash no corre nada), `$(case … esac)#x`, `a=(1 2)#x`, `f()#x`, `[[ a =~ (a)#x` y `$(echo ${x:-)})#x`.
  Cambia la lectura de 252. La primera tanda, de 700 sin las formas de la revisión, decía 156 a 0, y no veía el hueco
  del `case`.
- **Mutaciones**, en una `ops copy` verde (56 de 56), con respaldo y `cmp`, la salida en `mut-718-K.txt`: `COMMENT_AT`
  sin `)` (1 roja); sin mirar `substitutionEnd` (1); `<(` y `>(` sin apilar (1); el `(` común sin apilar (1);
  `substitutionEnd` empezando en `-1` (1, en `git-command-reading`). `quoting.js` no cambió después.

**Sin probar:** el resto de los guards que leen por `commandOf` o `withoutHeredocBodies` (`commit-repo`, `as-run`,
`ai-signature`, `secrets-shell`) con la forma `)#` delante, por su hook: los cubre que su entrada no cambia en ningún
comando real y que la de los generados es la medida arriba. `@(a)#x` con `extglob` no está en los generados: lo
midió la revisión independiente (`rev-g5/oracle.js`).

### Lista de cierre

1. hecho: con el motor de `HEAD` por `git archive`: las sondas de `withoutHeredocBodies` y `destructive`, la prueba nueva
   en rojo y el hook del banco (`base-718.txt`, `real-718.txt`).
2. hecho: rama `fix/0.125-e2e-cases`.
3. hecho: la prueba nueva roja con `HEAD` y verde con el nuevo.
4. hecho: cinco mutaciones en una copia verde, todas en rojo (`mut-718-1.txt` a `mut-718-5.txt`), restauradas con `cmp`.
5. hecho: cambia cómo se lee un heredoc: los 158.621 comandos reales con los dos motores, lado a lado, en seis lecturas
   (no cambia ninguno), y 940 generados contra bash (240 inseguros a 60, los 60 previos e iguales con los dos motores);
   la ausencia —que el cuerpo ya no se quite— la asercia la prueba, vista en rojo con `HEAD`.
6. hecho: el hook `guard-shell.sh` de un banco instalado, con el motor de `HEAD` y con el nuevo.
7. no aplica: no depende de un modelo ni de un sistema externo.
8. hecho: «Probado» dice qué corrió con cada motor, y la corrida por el hook se repitió después del último cambio al
   código; «Sin probar» dice lo que no.
9. no aplica: no coordina runners, raíces ni ramas.
10. hecho: quienes leen `withoutHeredocBodies` —`input` (`commandOf`), `as-run`, `commit-repo`— medidos por el corpus
    sobre su misma entrada, y su suite en verde.
11. hecho: dos pasadas de revisión independiente; la primera halló dos cosas que impedían entregar (una afirmación falsa
    del cierre del 718 sobre el case dentro de $(…) y una aserción del 726 que no podía fallar) y cuatro opinables, todo
    aplicado; la segunda, nada que impida entregar. Sondas en el scratchpad de la sesión, `rev-g5/`.
12. hecho: los comentarios de `COMMENT_AT`, del apilado en `withoutHeredocBodies` y el de la prueba, uno por uno.
13. hecho: `GIT_CONFIG_GLOBAL=/dev/null GIT_CONFIG_NOSYSTEM=1 npm run ci` pasa con todo stageado, después de la última
    edición.
14. hecho: este cierre recorre el fix, las pruebas y los dos tradeoffs, y lo que el enunciado no preveía.
15. hecho: lo corrido, lo no previsto y la línea «Sin probar».
16. hecho: resuelto en el frontmatter y el encabezado, `resuelto-en: 0.126.0`, y entrada en el CHANGELOG de 0.126.0.
