---
caso: 577
titulo: un glob `.env.*` lee todos los `.env.<algo>` sin que secrets-read ni secrets-shell lo frenen
estado: resuelto
resuelto-en: 0.125.0
prioridad: alta
version-detectada: 0.124.0
---

# 577 — `.env.*` como comodín pasa los guards de lectura de credenciales, y `.env*` no

**🟢 resuelto en 0.125.0** · detectado en 0.124.0 · prioridad **alta**: un `Grep` con `glob: '.env.*'`, un `rg -g '.env.*'` o un
`grep --include='.env.*'` meten en el contexto de la sesión el contenido de `.env.local`, `.env.production` y los demás,
que es exactamente lo que `secrets-read` existe para impedir. Es la forma más natural de escribir «los `.env` de cada
ambiente», y `.env*`, que es más ancha, sí frena.

## Resumen

Para un comodín, el guard prueba el nombre con el comodín vacío (`engine/hooks/files.js:85`, caso 104). `.env.*` queda
en `.env.`, y `credential()` exige al menos un carácter después del punto (`/^(?:\.env|\.env\..+)$/`, `files.js:41`):
`.env.` no es credencial y la lectura pasa. `.env*` queda en `.env`, que sí lo es.

## Reproducción

Desde la raíz del repositorio, en cualquier carpeta con `ops.config.json`:

```bash
T=$(mktemp -d); mkdir -p $T/planning $T/organization; echo '{"project":"x","mode":"embedded"}' > $T/ops.config.json
for g in '.env*' '.env.*' '.env.local*'; do node -e "
const {execute}=require('./engine/hooks/run')
try { execute('secrets-read', {cwd:'$T', tool_name:'Grep', tool_input:{pattern:'.', glob:process.argv[1]}}); console.log(process.argv[1], 'pasa') }
catch (e) { console.log(process.argv[1], 'frena') }" "$g"; done
for c in "rg -g '.env.*' SECRET" "rg -g '.env*' SECRET" "grep -r SECRET --include='.env.*' ."; do node -e "
const {execute}=require('./engine/hooks/run')
try { execute('secrets-shell', {cwd:'$T', tool_input:{command:process.argv[1]}}); console.log(process.argv[1], 'pasa') }
catch (e) { console.log(process.argv[1], 'frena') }" "$c"; done
```

## Síntoma

Corrido el 2026-11-25 desde `feat/large-teams` (`1f6c6d35`, más el arreglo del 565, que no toca esta parte):

```
.env*        frena
.env.*       pasa
.env.local*  frena
rg -g '.env.*' SECRET                    pasa
rg -g '.env*' SECRET                     frena
grep -r SECRET --include='.env.*' .      pasa
```

## Causa raíz

- `engine/hooks/files.js:85`: `patternNames` reemplaza cada comodín por nada y prueba sólo ese nombre.
- `engine/hooks/files.js:41`: `\.env\..+` no acepta `.env.` a secas.
- `engine/hooks/secrets-shell.js:430` usa el mismo `patternNames`, así que el shell hereda el hueco.

## Fix propuesto

Que `patternNames` pruebe, además del comodín vacío, el comodín reemplazado por un carácter cualquiera (`x`): `.env.*`
da `.env.` y `.env.x`, y el segundo es credencial. La regla del caso 104 —«la forma más corta que el patrón acepta»—
estaba mal para `*` justo detrás de un separador: lo más corto no es lo más representativo.

Prueba: `glob: '.env.*'` y `rg -g '.env.*'` frenan; `glob: '.env.*.example'` y `glob: '*.md'` siguen pasando. Mutación:
volver al comodín vacío solo, y las dos primeras se ponen rojas.

## Tradeoffs

- Con el reemplazo por `x`, un comodín que sólo puede encontrar plantillas sigue pasando (`.env.*.example` da
  `.env.x.example`), pero uno ancho como `*` da `x`, que no es credencial: no cambia. Falta medir los patrones que hoy
  pasan y empezarían a frenar, sobre los comandos reales de los diarios de corridas, antes de entregar.

## Contexto de descubrimiento

La revisión independiente del arreglo del caso 565, el 2026-11-25, probando qué hace `credential()` con los nombres que
deja un comodín. Comprobado después por `execute('secrets-read', …)` y `execute('secrets-shell', …)`.

## Relacionados

- 104: de donde viene probar el comodín vacío.
- 565: la otra mitad de `credential()`, la de las plantillas.

## Cierre

Lo que el caso pedía, ítem por ítem:

- **Probar además el comodín reemplazado por un carácter**: se hizo en `engine/hooks/files.js:86-87`. El comentario de
  encima corrige la regla vieja, «la forma más corta que el patrón acepta», que era la que dejaba pasar `.env.*`.
- **La prueba y su mutación**: se hizo. `test/hooks/files.test.js`, «un comodín .env.* frena la lectura…», pide que
  frenen `glob: '.env.*'` y `**/.env.*` por Grep, y `rg -g '.env.*'` y `grep --include='.env.*'` por shell. También pide
  que `.env.*.example`, `*.md` y `*` sigan pasando.
- **Tradeoff, medir los patrones reales que empezarían a frenar**: se hizo. Se sacaron de las transcripciones locales
  de Claude Code los valores de `glob`/`include_pattern` y los `-g`/`--glob`/`--include` de los comandos: 648 patrones
  de Grep (5.450 usos) y 464 de shell (20.103 usos). Se comparó el veredicto viejo con el nuevo: cambia uno solo,
  `.env.*`, con 36 usos en shell, que pasaba y ahora frena. Entre glob, `-g`, `--glob` e `--include`, ninguno legítimo
  empieza a frenar. El contraste del cierre (2026-11-27) encontró dos límites de esa medición: `--exclude` no estaba en
  el corpus, y los usos de `.env.*` salen de sesiones de Cauce del 2026-11-25 en adelante, o sea de las sondas de este
  caso y no de uso real. La medición no dejó script ni salida guardados, así que no se puede rehacer.

Lo corrido:

- La reproducción del caso, tal como está escrita: antes, `.env.*`, `rg -g '.env.*'` y `grep --include='.env.*'`
  pasaban; ahora las seis formas frenan.
- La prueba nueva, roja con el código de antes (`Missing expected exception`) y verde después.
  `files.test.js` y `secrets-shell.test.js` dan 18 de 18.
- Mutaciones, en una copia de `ops copy` que antes corrió verde 10 de 10:
  - volver al comodín vacío solo deja 1 fallo, la prueba nueva;
  - la revisión independiente probó dejar sólo la variante con `x`, y fallan las dos pruebas de `.env*` que ya había.
- Por la entrada real del hook, en un banco con el adaptador de Claude instalado:
  - con el motor de `HEAD` (enlace del banco apuntado a una copia con el `files.js` anterior), el Grep con
    `glob: '.env.*'` y `rg -g '.env.*'` salen con `exit=0`;
  - con el arreglo salen con `exit=2`, y `rg -g '*.md'` sigue con `exit=0`.
- Sesiones reales de Claude Code (2026-11-27, `claude` 2.1.332 con `haiku`, `577-real*.sh` y `.out` del scratchpad),
  en un banco con el adaptador de Claude instalado y un `.env.local` con un valor inventado, con el motor anterior
  (`55d0b2d5^`) y con el árbol. Seis sesiones, unos USD 0,09 en total:
  - Grep con `glob: '.env.*'`: con el motor anterior corrió y devolvió el conteo de `.env.local`; con el árbol, el guard
    lo frenó. En las dos el modelo eligió `output_mode: count` por el CLAUDE.md global de quien corre, así que esta
    sesión prueba que el guard viejo dejaba correr la lectura, no que el valor llegara al chat.
  - `rg -g '.env.*' API_TOKEN .` por Bash: con el motor anterior corrió, y el valor inventado entró al contexto en el
    resultado de la herramienta. Con el árbol, el modelo no lo corrió, por el mismo CLAUDE.md.
  - `rg -c -g '.env.*' API_TOKEN .` por Bash, que sólo cuenta: con el motor anterior corrió; con el árbol, el guard lo
    frenó («el comando lee …/.env.*, que es una credencial»).
- Contraste del cierre (2026-11-27, por un subagente, `577-contraste.md` del scratchpad): rehízo la reproducción, la
  prueba contra el motor anterior, las dos mutaciones, el hook en bancos con los dos motores y cada sonda de «Lo que el
  enunciado no preveía», y se sostienen. Corrigió las citas de `files.js`, que el 572 corrió una línea, el alcance de
  la medición de patrones, el punto 3 y la línea `Sin probar`, que había quedado vieja.
- Revisión independiente: sin nada que impida entregar. Pidió dos cosas, y se hicieron: acortar el comentario de la
  prueba, que repetía el del código, y nombrar `.env.example*` en el CHANGELOG.

Lo que el enunciado no preveía, anotado:

- **También frenan ahora `cat .env.*`, `cat .env.?` y `tar czf b.tgz .env.*`**, que leen igual. El mismo arreglo los
  cubre.
- **`.env.example*`, `.env.template*` y `.env.sample*` frenan ahora**: la variante `x` da `.env.examplex`, que no
  termina en sufijo de plantilla. Se acepta: esos globs también encuentran `.env.example.local`, que sí es credencial.
  No aparecen en ninguno de los 1.112 patrones reales (`grep -c` da 0), y tienen la salida por aprobación de siempre.
- **`grep --exclude='.env.*'` frena**, y excluir no lee nada. No es nuevo como clase: `--exclude='.env*'` ya frenaba
  antes. `rg -g '!.env.*'` sigue pasando.
- **Siguen pasando, con el motor viejo y con el nuevo**:
  - las llaves: `{.env,.env.*}` y `*.{env,local}` por Grep, y `cat .env.{local,prod}` por shell, porque el tokenizador
    de `secrets-shell.js:338` corta en `{},`;
  - `.env[.]*`;
  - los comodines anchos o al principio (`*env*`, `.*`, `*`), que son diseño.
  Las llaves son otro mecanismo, la expansión, y no este arreglo. Quedan anotadas para decidir si salen como caso
  propio.

**Sin probar:** nada de lo que pedía el caso. Las sesiones reales corrieron el 2026-11-27, Grep y shell.

### Lista de cierre

1. hecho: la reproducción del caso corrida con el motor anterior, pegada en «Síntoma», y el hook con el motor de
   `HEAD` saliendo con 0.
2. hecho: rama `feat/large-teams`, la que está en uso.
3. hecho: la prueba nueva, roja con `Missing expected exception` y verde después. Contra el motor anterior cae también
   la del 565, que entró en el mismo commit.
4. hecho: dos mutaciones, las dos rojas. La primera, en una copia que corrió verde antes; la segunda, la corrió la
   revisión independiente.
5. hecho: no quita nada; agrega un freno. La salida de antes y la de después, lado a lado en el hook, y la prueba pide
   que `*.md`, `*` y `.env.*.example` sigan pasando.
6. hecho: el hook instalado en un banco, por `guard-secrets-read.sh` y `guard-shell.sh`, con lo viejo pasando y lo
   nuevo frenando.
7. hecho: el guard no depende de un modelo; lo que depende del runner corrió en sesiones reales de Claude Code.
8. hecho: corrieron Grep y shell, el glob que frena y uno que pasa, por el hook y en sesiones reales de Claude Code con
   los dos motores.
9. hecho: dos vías (Grep y shell) y dos llamadores de `patternNames` (`files.js:94` y `secrets-shell.js:430`).
10. hecho: dependen `secretsRead` y `secrets-shell.js:430`. La aprobación (`AP.at`, `approved`) sigue recibiendo el
    patrón original. No queda ninguna mención a la regla vieja.
11. hecho: revisión independiente sobre el diff, sin nada que impida entregar; su informe no quedó guardado, y el
    contraste del cierre confirmó en el diff lo que dice que pidió. Después cambiaron sólo el comentario de
    la prueba, el CHANGELOG y el nombre de una variable de la prueba (`grep` → `search`), que la puerta de idioma
    tomaba por español.
12. hecho: pasada de comentarios. El de `files.js` dice el porqué de la variante `x`. El de la prueba quedó en
    «Caso 577.», porque repetía al otro.
13. hecho: `npm run ci` con el caso stageado y ya `resuelto`. La primera corrida salió roja por ese nombre; la
    segunda, ya renombrado, es la que vale.
14. hecho: este cierre recorre Fix propuesto, Tradeoffs y lo que agregaron la revisión y el contraste.
15. hecho: nombra lo corrido con su salida y lo no previsto, y lleva su línea `**Sin probar:**`.
16. hecho: `resuelto` con `resuelto-en: 0.125.0` en el frontmatter y en el encabezado; entrada en «Corregido» del
    CHANGELOG de 0.125.0.
