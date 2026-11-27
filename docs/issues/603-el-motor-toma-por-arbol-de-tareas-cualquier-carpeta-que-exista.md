---
caso: 603
titulo: el motor toma por árbol de tareas cualquier carpeta que exista
estado: abierto
prioridad: alta
version-detectada: 0.125.0
---

# 603 — El motor acepta por árbol de tareas un archivo, `/` o el home

**🔴 abierto** · detectado en 0.125.0 · prioridad **alta**: es un defecto de hoy, no una funcionalidad por construir. La
vista da el árbol por montado con sólo ver que la ruta existe, así que la carpeta de la persona que abre el guard (caso
570) puede caer en cualquier parte de la máquina, y `context` manda a escribir ahí. El 596 depende de éste.

Partido del 588 (R17): ahí queda crear y montar el árbol (`ops tasks init`), que es una funcionalidad nueva del punto 5
de la fase 1b (`docs/plans/large-teams.md`, secciones 4 y 13); acá, comprobar que lo montado sea el árbol. Se entregan y
se prueban por separado: esto vale aunque el árbol se monte a mano, y `init` no lo necesita para crear.

## Resumen

`V.of` (`engine/planning/view.js:47-79`) da el árbol por montado si la ruta existe (`:53`, `:79`). No mira si es una
carpeta, si es un repositorio git, si está en la rama de `tasks.branch` ni si es de ese repositorio. Con `tasksPath`
apuntando a un archivo, a una carpeta suelta, a la propia instancia, a `/`, al home o a un clon de ops en `main`,
`check` da verde y `context` manda a escribir ahí (`writeTo`). Y donde la ruta cae fuera de toda raíz declarada, el
guard de límites abre `<eso>/people/<yo>/`.

## Medición (antes de escribir el caso)

Motor de `feat/large-teams` en `56245dc6`. Instancia sidecar de `ops init` en `/var/tmp`, con
`tasks: { repo, branch: "tasks" }`, el registro con `ana` y `beto` y `CAUCE_OWNER=ana@example.com`. Para cada
`tasksPath` de `ops.config.local.json` se corrió `check`, `context --json` y `workspace-boundary` sobre
`<árbol>/people/ana/x.md` y `<árbol>/people/beto/x.md`:

| `tasksPath` | `check` | `context` `writeTo` | guard, ana | guard, beto |
|---|---|---|---|---|
| sin local, árbol sin montar | exit 1: `el árbol no está en …/acme-ops-tasks (convención)` | — | — | — |
| `/var/tmp/b588/nope` (no existe) | exit 1: `el árbol no está en …/nope` | — | — | — |
| un archivo | **exit 0, `✓ planning válido`** | `…/afile/people/ana` | [0] | [0] |
| una carpeta sin git | **exit 0** | `…/plain/people/ana` | [0] | [0] |
| `.` (la instancia) | **exit 0** | `…/acme-ops/people/ana` | [0] | [0] |
| `/` | **exit 0** | `/people/ana` | [0] | [2] |
| `~` | **exit 0** | `$HOME/people/ana` | [0] | [2] |
| un clon de ops en `main` | **exit 0** | `…/otroclon/people/ana` | [0] | [0] |
| la huérfana `tasks` de verdad | exit 0 | `…/acme-ops-tasks/people/ana` | [0] | [0] (596) |

**La columna del guard está mezclada con otro defecto, y hay que leerla así.** En una sidecar la raíz declarada es `..`,
que contiene el archivo, la carpeta, la instancia, el otro clon y el árbol: ahí beto pasa igual que ana, porque la ruta
cae dentro de una raíz, y eso es el 596, no `V.of`. Sólo las filas `/` y `~`, que caen fuera de toda raíz, muestran el
efecto de `V.of` en el guard: ana [0] y beto [2], o sea que el guard abre la carpeta de ana porque `V.of` le dijo que
`/` y el home eran el árbol. Salida del contraste, dos filas:

```
/var/tmp/c1b-gsG4/afile | check 0 | writeTo …/afile/people/ana | ana [0] beto [0]
/ | … | ana [0] beto [2]
```

Y además: `tasksPath` en `ops.config.json` en vez del local → `✗ ops.config.json: propiedad desconocida tasksPath`. Lo
versionado ya está cerrado (`engine/config/validate.js:60-62`), y no falta nada ahí.

**Lo que ya está del guard:** `writableRoots` (`engine/hooks/input.js:360-371`) suma la carpeta propia con
`ownTreeFolder` (`:378-383`, caso 570), y ésta la abre sólo si `landing` la deja donde dice. Eso cubre los enlaces
adentro del árbol. **No** cubre que el árbol mismo sea otra cosa: la ruta sale de `V.of`, que acepta cualquier carpeta.
`withTaskTrees` (`:366`) es otra cosa, los árboles `task/<slug>` del caso 360, y no toca el árbol de tareas.

## Reproducción

Desde `/var/tmp/b588` vacío, con el motor enlazado en `node_modules/@ingeniomaps/cauce`:

```
ops init /var/tmp/b588/acme-ops --mode sidecar --no-install --name acme
git -C acme-ops init -b main && (commit inicial)
# ops.config.json: "tasks": { "repo": "../remote-ops.git", "branch": "tasks" }
# organization/people.json: ana (ana@example.com) y beto, equipo pagos
echo hi > /var/tmp/b588/afile
echo '{"tasksPath":"/var/tmp/b588/afile"}' > acme-ops/ops.config.local.json
CAUCE_OWNER=ana@example.com node tools/ops.js check planning
CAUCE_OWNER=ana@example.com node tools/ops.js context planning --json
```

## Síntoma

```
check exit=0 :: ✓ planning válido: 0 épica(s), 0 tarea(s) en cola, 0 terminada(s)
context exit=0 :: writeTo=/var/tmp/b588/afile/people/ana
guard [0] /var/tmp/b588/afile/people/ana/x.md
```

Con `tasksPath: "~"`: `writeTo=$HOME/people/ana`, y el guard deja escribir en `$HOME/people/ana/` y frena
`$HOME/people/beto/`.

## Causa raíz

`engine/planning/view.js:26-34` (`treeDir`) resuelve la ruta y `:53`/`:79` deciden con `fs.existsSync`. Nada pregunta a
git qué es.

## Fix propuesto

**`V.of` comprueba lo montado**, y si no es el árbol lo trata como sin montar: `tree.me = null`, con un error que
`check` muestra. «Es el árbol» quiere decir que es un worktree de git cuya rama es `tasks.branch`. En sidecar, además,
que su `--git-common-dir` sea el del repositorio de la instancia. En embebido, que su `origin` sea `tasks.repo`. Es la
misma regla que ya aplica el 570 al árbol sin montar («sin el árbol montado tampoco hay yo»). Así `context` no manda a
escribir en cualquier parte, y el guard no abre `<cualquier cosa>/people/<yo>/` fuera de las raíces. Cuesta un
`git rev-parse` más, sólo con la clave.

Se decide acá, sin preguntar: que lo montado que no es el árbol se lea como sin montar. Es la regla del 570 extendida, y
la sección 12, paso 2, del plan ya pide que `sync` se niegue cuando el remoto o la rama no coinciden con la clave.

**Pruebas** (fuera de `/tmp`, como `test/hooks/tree-boundary.test.js`). Dos aserciones distintas según dónde cae la ruta,
porque en una sidecar de raíz `..` el guard no puede distinguir nada (596):

- **El guard, sólo sobre rutas fuera de toda raíz**: `tasksPath` en `/`, en `~` y en una carpeta fuera de la raíz, en
  una instancia con raíces por repositorio (no `..`). El guard frena `<eso>/people/ana/x.md`. Una prueba que pide que el
  guard frene `<la instancia>/people/ana/x.md` no puede cumplirse: la instancia es la raíz de ops, que siempre se puede
  escribir.
- **`check` y `writeTo`, en los demás**: `tasksPath` en un archivo, en una carpeta sin git, en `.` (la instancia), en un
  clon de ops en `main` y en un worktree de otro repositorio: `check` en rojo con el error de lo montado y `writeTo`
  ausente en `context --json`.
- Con la huérfana de verdad, igual que hoy.

**Mutaciones declaradas** (R29), cada una en una copia:

- Volver a `fs.existsSync` en `V.of`: se ponen rojas las aserciones de `check` y `writeTo` de las cinco rutas raras, y
  la del guard en `/`, `~` y la carpeta fuera de la raíz.
- Aceptar cualquier rama (sin comparar con `tasks.branch`): se pone roja la del clon en `main`.
- En sidecar, no comparar el `--git-common-dir`: se pone roja la del worktree de otro repositorio.

**Es una quita en el sentido de R29**, porque `V.of` deja de aceptar lo que hoy acepta. Su aserción de ausencia es
`writeTo` ausente y el guard frenando fuera de las raíces, y tiene que verse en rojo devolviendo el `existsSync`.

**Sin la clave `tasks`** la salida de `check`, `context` y los dos guards de límites es la de hoy: `V.of` no llega a
lanzar git (`view.js:41`). Va como prueba con el antes y el después lado a lado sobre la misma instancia sin la clave.

## Tradeoffs

- **`V.of` más estricto apaga el árbol a quien lo montó a mano** en otra rama o con otro nombre. Hoy no hay instancias en
  modo de tareas (el modo no se anunció; caso 567, «Tradeoffs»), así que no rompe a nadie, y el error dice cómo
  montarlo (`ops tasks init`, 588).
- **Un proceso más por escritura con la clave:** el 570 ya midió hasta cuatro por escritura sin `CAUCE_OWNER`, y esto
  suma un `rev-parse`. Se mide con el mismo recuento.
- **Dependientes**: `test/hooks/tree-boundary.test.js`, `test/planning/view.test.js`,
  `test/planning/tree-writes.test.js`, `test/workflows/autobuild-tree.test.js` y `test/flows/flow.test.js` arman el
  árbol como carpeta suelta, sin git (`instance()` en `tree-boundary.test.js:18-31`). Con este arreglo quedan sin árbol.
  Hay que pasarlas a un worktree de verdad o a un ayudante compartido, y eso se mide contando las pruebas antes y
  después. Que baje el total es la señal de que se pisó algo.
- **En una sidecar de raíz `..` este caso solo no cierra el guard**: lo que la raíz contiene sigue abierto hasta el 596.

## Contexto de descubrimiento

Escritura de los casos de la fase 1b, 2026-11-27, midiendo en un banco de `ops init` en `/var/tmp` qué hace la vista con
un `tasksPath` raro. El contraste independiente de la tanda mostró que la columna del guard mezclaba este defecto con el
596, y de ahí salió partirlo del 588.

## Relacionados

- 588, del que se partió: crear y montar el árbol. El mensaje de error de este caso apunta a su comando.
- 596, el árbol entero abierto cuando la raíz declarada lo contiene: depende de éste, porque sin saber qué es el árbol no
  hay qué cerrar.
- 567, la vista que resuelve dónde está el árbol; 570, el guard que abre la carpeta propia; 566, el registro; 568, 569 y
  571, sin cambio.
- 589, las reglas de `check` sobre el árbol, que corren sobre lo que esto acepta como montado.
