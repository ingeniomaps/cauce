---
caso: 718
titulo: un heredoc detrás de un paréntesis y un numeral esconde lo que corre
estado: abierto
prioridad: baja
version-detectada: 0.125.1
---

# 718 — Un heredoc detrás de `)#` esconde lo que corre

**🔴 abierto** · detectado en 0.125.1 · prioridad **baja**: un guard deja pasar un `git push --force` a la rama viva,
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
