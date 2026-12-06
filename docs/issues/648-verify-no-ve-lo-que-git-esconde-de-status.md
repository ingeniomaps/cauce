---
caso: 648
titulo: verify da verde sobre un archivo que git esconde de status
estado: resuelto
resuelto-en: 0.125.0
prioridad: alta
version-detectada: 0.125.0
---

# 648 — `verify` da verde sobre un archivo que git esconde de `status`

**🟢 resuelto en 0.125.0** · detectado en 0.125.0 · prioridad **alta**: es el verde calculado sobre código que el commit no lleva,
que es lo que `commitTree` existe para cerrar, y no deja ningún rastro.

## Resumen

`verify` decide si el árbol coincide con el índice leyendo `git status --porcelain --ignored`. Un archivo marcado
`assume-unchanged` o `skip-worktree` no aparece ahí aunque difiera del índice, así que el gate corre sobre el árbol:
juzga la versión de disco y el commit graba la del índice. El registro de `.verify-log` queda verde.

Y hay un segundo daño, que apareció al arreglar el primero: cuando la copia sí se arma por otro motivo,
`git checkout-index -a` saltea lo marcado `skip-worktree`, así que el archivo falta entero en la copia.

## Reproducción

En un repositorio con `ops.config.json` embebido y `planning/.verify-log` ignorado, como lo deja `init`:

    echo 'if (require("./app.js") !== 1) { console.error("ROTO_EN_EL_INDICE"); process.exit(1) }' > gate.js
    echo '{"scripts":{"test":"node gate.js"}}' > package.json
    echo 'module.exports = 2' > app.js
    git add … && git commit -qm base
    git update-index --skip-worktree app.js
    echo 'module.exports = 1' > app.js          # el arreglo queda sólo en disco
    echo '// x' >> gate.js && git add gate.js
    echo '{"cwd":"<repo>","tool_name":"Bash","tool_input":{"command":"git commit -m x"}}' \
      | bash automatization/hooks/guard-verify.sh

## Síntoma

Con el motor de `main` (e01103d1), por la entrada real del guard:

    status: []  ls-files -v: S app.js
    staged: gate.js
    --- motor de main:
    exit=0

El commit sale con `app.js` en `2`, que es la versión que el gate habría frenado.

## Causa raíz

`engine/hooks/verify.js`, `commitTree`: el delta sale sólo de `git status --porcelain --ignored`, y sin delta devuelve
el árbol como lugar de corrida. Git documenta que las dos marcas sacan al archivo de esa comparación
(`git-update-index(1)`, «Using "assume unchanged" bit» y «Skip-worktree bit»; verificado con git 2.53.0).

## Fix propuesto

Sumar al delta lo que git esconde: listar con `git ls-files -v` las entradas marcadas y comparar el hash del archivo en
disco contra el del índice. Lo que difiere entra como una línea más del delta, así que la copia se arma igual que con
cualquier otro cambio sin stagear. Al materializar, pasar `--ignore-skip-worktree-bits` cuando alguno difiere. Y nombrar
esos archivos en el bloqueo, porque quien mire `git status` no va a ver nada.

## Tradeoffs

- **Costo por commit**: un `git ls-files -v` más siempre; con algo marcado, un `ls-files -s` y un `hash-object` cada
  200 archivos presentes.
- **Checkout parcial**: ahí todo lo que falta está marcado `skip-worktree`. Contarlo como diferencia materializaría el
  repositorio entero en cada commit, así que un `skip-worktree` ausente de disco no cuenta. Un gate que corre sobre un
  checkout parcial sigue juzgando sólo lo que hay, como antes.
- **No cuenta** un enlace simbólico ni un submódulo marcados, cambien o no —`hash-object` no los compara—, ni un
  cambio que es sólo de modo: se compara el contenido de archivos corrientes.

## Contexto de descubrimiento

Auditoría de una instancia sidecar que escribió su propio gate: el suyo se niega a correr si hay archivos con
cualquiera de las dos marcas. En empresas es corriente marcar así un ajuste local de configuración.

## Relacionados

- 045, 069, 095: los otros casos de `commitTree`.
- 156: el alcance que decide si un delta llega a una puerta; lo escondido pasa por la misma decisión.

## Cierre

**Fix propuesto.** Se hizo: `hiddenDelta` en `engine/hooks/verify.js` lista lo marcado con `git ls-files -v`, compara
el hash de disco contra el del índice y lo que difiere entra al delta de `commitTree`. Al materializar se pasa
`--ignore-skip-worktree-bits` cuando algo escondido difiere, y el bloqueo nombra esos archivos.

**Resumen, segundo daño.** Se hizo: sin la bandera la copia salía sin el archivo `skip-worktree`; la mutación que la
quita deja roja la variante `--skip-worktree` de la prueba.

**Tradeoffs.** El costo por commit: un proceso más siempre, y con algo marcado un `ls-files -s` y un `hash-object` cada
200 archivos; la revisión midió que 3.000 archivos marcados suman unos 600 ms. El checkout parcial se decidió así: un `skip-worktree` ausente no cuenta,
y la bandera va sólo cuando algo difiere, para no escribir el índice entero. Lo del aviso de `hash-object` era falso y
se sacó del caso: la revisión midió que `run` pone stderr después de stdout, así que no corre las líneas.

**Lo que el enunciado no preveía.** La revisión independiente halló que un enlace simbólico o un submódulo marcados
armaban la copia en cada commit, y con el submódulo el bloqueo afirmaba una diferencia falsa: ahora no se comparan. A
cambio, un enlace marcado que cambia no se ve, y un cambio sólo de modo tampoco. Anotado, sin caso: es rarísimo.

**Qué se corrió.**

- Por la entrada real, `guard-verify.sh`, sobre el mismo repositorio de sonda: con el motor de `main` `exit=0`; con el
  arreglo `exit=2` y «Y git no te lo muestra en `status`: app.js está marcado…»; con el arreglo ya en el índice
  `exit=0`.
- La prueba nueva, roja antes del arreglo («Missing expected exception») y verde después, en sus dos variantes.
- Cinco mutaciones en una copia, las cinco rojas: no sumar al delta, sin la bandera, el ausente cuenta, todo lo
  presente cuenta, el enlace marcado cuenta.
- La revisión independiente, llamando a `verify` desde sus sondas: nombre con espacio y con salto de línea, `assume-unchanged`
  borrado, CRLF convertido por filtro.

Anotado sin caso: si `git ls-files -v` falla, lo escondido no se cuenta y `verify` sigue como antes de este cambio.

**Sin probar:** git anterior a 2.36, donde la bandera no existe y el código reintenta sin ella; un checkout parcial en
cono real; `fsmonitor`.

### Lista de cierre

1. hecho: sonda por `guard-verify.sh` con el motor de `main`, `exit=0` sobre el índice roto.
2. hecho: rama `feat/instance-audit-defects`.
3. hecho: la prueba «verify juzga el índice aunque git esconda la diferencia» roja y después verde.
4. hecho: cinco mutaciones en una copia, las cinco rojas.
5. no aplica: no quita ni reemplaza conducta; la copia se arma en un caso más.
6. hecho: sonda por el script real del guard, sin dobles, con `main` y con el arreglo lado a lado.
7. no aplica: no depende de un modelo ni de un sistema externo; git es el de la máquina, 2.53.0.
8. hecho: corrieron las dos marcas, el archivo igual, el ausente y el enlace; no corrieron git viejo ni checkout en cono. La sonda real se repitió después del último cambio al código.
9. no aplica: no coordina runners, raíces ni ramas.
10. hecho: `commitTree` tiene un solo llamador, `verify`; `hidden` es un campo más del retorno y `verifyGates` lo recibe con valor por defecto.
11. hecho: dos pasadas de revisión independiente; la segunda, sobre lo que cambió la primera, sin nada que impida entregar.
12. hecho: pasada de comentarios sobre el diff; la puerta de razones repetidas no marcó nada de este caso.
13. hecho: `npm run ci` con este caso ya marcado resuelto y lo nuevo stageado, 2614 de 2614, exit 0.
14. hecho: recorre el Fix propuesto, el segundo daño del Resumen y los tres Tradeoffs.
15. hecho: nombra lo corrido con su salida, lo que la revisión agregó, y lleva `**Sin probar:**`.
16. hecho: `resuelto` con `resuelto-en: 0.125.0` en los dos lugares; entrada en «Corregido» de 0.125.0.
