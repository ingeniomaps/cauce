---
caso: 667
titulo: una redirección de entrada hace leer como ruta cada palabra del comando, también el pedido entre comillas
estado: abierto
prioridad: media
version-detectada: 0.125.0
---

# 667 — Una redirección de entrada lee como ruta todo el comando

**🔴 abierto** · detectado en 0.125.0 · prioridad **media**: frena el lanzamiento de un rol que `teamwork.md` manda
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
