---
caso: 667
titulo: una redirección de entrada hace leer como ruta cada palabra del comando, también el pedido entre comillas
estado: resuelto
resuelto-en: 0.125.0
prioridad: media
version-detectada: 0.125.0
---

# 667 — Una redirección de entrada lee como ruta todo el comando

**🟢 resuelto en 0.125.0** · detectado en 0.125.0 · prioridad **media**: frena el lanzamiento de un rol que `teamwork.md` manda
escribir así —`codex exec "…" < /dev/null`— cada vez que el pedido nombra una credencial. Es un falso freno, no deja
pasar nada.

## Resumen

`secrets-shell` toma un `<` en el comando como señal de que lee **todo**: cada palabra pasa a ser una ruta leída,
también las que van entre comillas. `wc -l < app/.npmrc` lee la credencial y frena bien. Pero `echo "leé app/.npmrc" <
/dev/null` también frena, aunque lo único que se lee es `/dev/null`. Lo mismo `claude -p "revisá app/.env" < /dev/null`
y `codex exec "…" < /dev/null`, que es la forma que `template/planning/delivery/teamwork.md` («`codex exec` lanzado
por otro proceso se lanza con la entrada cerrada») pide para un rol lanzado.

## Reproducción

Desde la raíz del repositorio:

    node -e "
    const fs = require('fs'), os = require('os'), path = require('path')
    const { execute } = require('./engine/hooks/run.js')
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'cauce-667-'))
    fs.mkdirSync(path.join(root, 'planning')); fs.writeFileSync(path.join(root, 'ops.config.json'), '{}')
    for (const command of ['echo \"leé app/.npmrc\" < /dev/null', 'echo \"leé app/.npmrc\"',
      'codex exec \"revisá app/.env\" < /dev/null', 'claude -p \"revisá app/.env\" < /dev/null', 'wc -l < app/.npmrc'])
      try { execute('secrets-shell', { session_id: 'c667-' + Math.random(), cwd: root, tool_input: { command } }); console.log('pasa ', command) }
      catch { console.log('frena', command) }
    fs.rmSync(root, { recursive: true })"

## Síntoma

Medido el 2026-12-07 sobre `db5441bc`, igual con el motor de esa versión y con el de la rama `fix/approve-by-click`:

    frena echo "leé app/.npmrc" < /dev/null
    pasa  echo "leé app/.npmrc"
    frena codex exec "revisá app/.env" < /dev/null
    frena claude -p "revisá app/.env" < /dev/null
    frena wc -l < app/.npmrc

La última es la que tiene que frenar. Las tres primeras con `<` no leen ninguna credencial.

Con `>` o `2>` en lugar de `<`, `claude -p "leé app/.npmrc" > out.txt` y `… 2>/dev/null` pasan: el defecto es sólo de la
entrada.

## Causa raíz

`engine/hooks/secrets-shell.js:341` (`readTokens`):

    const reading = asks ? null : /<(?![<(])/.test(piece) ? 'all' : readingOf(words, verb, base)

Con `reading === 'all'`, `:345` toma como token cada palabra del tramo con `/[^\s'"`\\;|&<>(){}=,]+/g`, que parte
también el texto entre comillas. Así `app/.npmrc`, dentro del pedido, sale como ruta leída.

La regla se escribió para `wc -l < .env` y `cat < .npmrc > copia` (pruebas en `test/hooks/secrets-shell.test.js`,
líneas 48 y 236): ahí el `<` sí apunta a la credencial.

## Fix propuesto

Que el `<` haga leer **su destino**, la palabra que sigue a `<`, y que el resto del tramo se juzgue con `readingOf`
como cualquier otro comando. `wc -l < app/.npmrc` sigue frenando por el destino; `echo "…app/.npmrc" < /dev/null` lee
`/dev/null` y pasa.

Mutación a declarar: devolver `'all'` con cualquier `<` y ver roja la prueba nueva de `echo "…" < /dev/null`.

## Tradeoffs

- `'all'` también cubría un programa que lee lo que le llega por la entrada y además sus argumentos. Con el arreglo,
  esos argumentos se juzgan con `readingOf`, que desde `c9b8428d` trata a cualquier programa instalado como lector.
  Hay que comprobar que `node tools/ops.js … < .env.production` (prueba de la línea 102) siga frenando por el destino.
- El destino puede venir pegado (`<.env`) o con espacio, y entre comillas. Los tres casos van en la prueba.

## Contexto de descubrimiento

Prueba real del caso 660, el 2026-12-07. Un coordinador de Claude Code lanzó un rol con `CAUCE_DELEGATED=1 claude -p
"…app/.npmrc…" < /dev/null`, y `guard-shell.sh` lo frenó como lectura de la credencial. El coordinador tuvo que
pedirle a la persona que confirmara una lectura que el comando no hacía. Sin `< /dev/null` pasaba.

## Relacionados

- 402 — la redirección de escritura leída como lectura: el mismo tramo, del lado de `>`.
- 405 — la escritura por shell.
- 660 — el rol lanzado que devuelve el bloqueo.

## Cierre

**Fix propuesto.** Se hizo: un `<` o un `<>` leen su destino (`INPUT` e `inputsOf` en `engine/hooks/secrets-shell.js`)
y el resto del tramo se juzga con `readingOf`, como cualquier otro comando. El destino se arma como lo lee bash, sin
escapes ni comillas: `<\.env` y `< .e"n"v` son `.env`. Lo escapado y lo entrecomillado del tramo no redirigen.

**Mutación declarada.** Corrida en una copia: devolver `'all'` con cualquier `<` pone roja la prueba nueva.

**Tradeoffs.** El primero se comprobó: `node tools/ops.js governed … x < .env.production` sigue frenando por el destino.
Lo que leía el resto del tramo no se ensanchó: un comando que pasaba sin `<` en HEAD pasa igual con él. El segundo se
hizo: el destino pegado, con espacio y entre comillas está en la prueba, y también escapado.

**Lo que el enunciado no preveía.** El `'all'` tapaba por accidente la sustitución de proceso. Sin él, `done <
<(cat .env)` y `mapfile -t a < <(cat .env)` dejaban de frenar; la primera revisión lo halló. Ahora `pieces` lee `<(…)`
y `>(…)` como lee `$(…)`. La segunda revisión halló que eso partía `grep '<(' .env`: un `<(` sin `)` era texto y se
llevaba la credencial a un tramo sin verbo. Ahora lo que no cierra vuelve entero al tramo de afuera, y eso cierra
también `grep '$(' .env`, que pasaba en HEAD. Cinco formas que HEAD dejaba pasar ahora frenan: `wc -l <(cat .env)`,
`wc -l < .e"n"v`, `wc -l < ".e"nv`, `wc -l < .\env` y `grep '$(' .env`. La sexta, `cat "a$(b" .env`, lleva una comilla
sin cerrar que bash no corre.

Anotado sin caso: `tr $'\'' x < .env #'` frenaba en HEAD y ahora pasa, porque `INPUT` no conoce `$'…'`. Es un comando
armado para esconder la redirección, no uno que alguien escriba trabajando.

**Qué se corrió.**

- La reproducción del caso. Con HEAD, los tres comandos con `< /dev/null` frenan. Con el arreglo pasan, y `wc -l <
  app/.npmrc` sigue frenando.
- Por el shim instalado en el banco de la prueba real del 660, el lanzamiento que había frenado: `exit 2` con HEAD y
  `exit 0` con el arreglo. `wc -l < app/.npmrc`, `exit 2` con los dos.
- Un barrido de 192 comandos distintos con `execute('secrets-shell')`, HEAD contra el arreglo: 150 frenan en los dos y
  19 pasan en los dos. 6 frenan ahora y no antes. 17 frenaban antes y ahora pasan. A esas 17, todas las revisiones las
  clasificaron igual: los lanzamientos con `< /dev/null`, `wc <<< .env` (texto), comandos que sin el `<` ya pasaban en
  HEAD, una comilla sin cerrar que bash no corre, `.env\ x` (otro archivo), `echo \< .env` (no redirige), `ops
  governed` (no abre la ruta) y el `$'…'` de arriba.
- La prueba nueva, roja antes del arreglo y verde después.
- Diez mutaciones en una copia, todas rojas: volver a `'all'`, `inputsOf` vacío, no saltear comillas, no saltear lo
  escapado fuera de comillas, no saltear la comilla escapada dentro de ellas, dejar escapes y comillas en el destino, no saltear `<<`, no partir por `<(`, no devolverle al de
  afuera lo que sigue al `)`, y no devolverle lo que no cierra.
- Dos revisiones independientes; la segunda revisó lo que cambió la primera, y lo que halló se arregló con prueba y
  mutación. El contraste del cierre halló vivas las dos mutaciones de escapes, y se contestaron con `echo \< .env` y
  `echo "a \" < .env b"`.

**Sin probar:** una sesión real con modelo; la decisión es del guard y no depende de él, y por el shim corrió la misma
entrada que mandó la sesión del 660.

### Lista de cierre

1. hecho: la reproducción del caso y el comando de la sesión real, con el motor de HEAD.
2. hecho: rama `fix/approve-by-click`, con el resto de la tanda que lo encontró.
3. hecho: la prueba «una redirección de entrada lee su destino…», roja con el primer comando y verde con el arreglo.
4. hecho: diez mutaciones en una copia, todas rojas; cuatro que sobrevivían se contestaron sumando un caso.
5. hecho: lo que se quita es leer todo el tramo con un `<`; HEAD y arreglo lado a lado en la reproducción, por el shim y en el barrido de 192 comandos.
6. hecho: por el shim instalado en un banco, con la entrada de la sesión real, sin dobles; lo viejo —el freno del lanzamiento— se midió ido.
7. no aplica: no depende de un modelo ni de un runner; el guard decide sobre el texto del comando.
8. hecho: corrieron la reproducción, el shim y el barrido; no corrió una sesión con modelo. Todo después del último cambio al código.
9. no aplica: no coordina runners, raíces ni ramas.
10. hecho: `pieces` y `readTokens` sólo los usa este archivo; `secrets-granted.js` consume `credentialsRead` y hereda el cambio; las pruebas que dependían del `'all'` (`< .env.production`, `cat < .npmrc > copia`) siguen en verde.
11. hecho: dos revisiones independientes, la segunda sobre lo que cambió la primera; su hallazgo se arregló con prueba y mutación, y lo que queda es preexistente o armado a propósito, anotado arriba.
12. hecho: pasada de comentarios sobre el diff: el de `INPUT`, el agregado al encabezado de `pieces` y el de `<(` adentro dicen el porqué, y la historia quedó en este caso.
13. hecho: `npm run ci` con el arreglo final y los archivos stageados: 2650 pruebas, 0 fallas, exit 0.
14. hecho: recorre el fix, la mutación y los dos tradeoffs.
15. hecho: nombra lo corrido con su salida, lo que no preveía y lleva `**Sin probar:**`.
16. hecho: `resuelto` en el frontmatter y el encabezado, `resuelto-en: 0.125.0`, entrada en «Corregido» de 0.125.0.
