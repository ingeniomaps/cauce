---
caso: 588
titulo: el árbol de tareas no tiene cómo crearse ni montarse
estado: abierto
prioridad: alta
version-detectada: 0.125.0
---

# 588 — El árbol de tareas se arma a mano: no hay comando que lo cree ni lo monte

**🔴 abierto** · detectado en 0.125.0 · prioridad **alta**: es la primera mitad del punto 5 de la fase 1b del plan de
equipos grandes (`docs/plans/large-teams.md`, secciones 4 y 13). Sin crear el árbol no hay nada que `ops tasks sync`
(punto 6) pueda publicar.

**Partido (R17).** Este caso traía además «`V.of` comprueba lo montado», que es un defecto de hoy y se entrega y se
prueba aparte: salió como el **603**. Acá queda crear y montar el árbol.

## Resumen

**Crear y montar el árbol no existe.** No hay ningún comando del grupo `ops tasks` (plan, sección 14). Lo que pide la
sección 4 —en sidecar, la rama huérfana `tasks` del repositorio de ops como worktree; en embebido, un repositorio
propio; en los dos, el commit inicial con su `.gitignore` y la comprobación de ramas `tasks/*` en el remoto y en el
clon— hoy se hace a mano o no se hace.

Que el motor acepte por árbol cualquier carpeta que exista es el 603.

## Medición (antes de escribir el caso)

**La tabla de la sección 4, repetida con git 2.53.0** (`git --version`), en `/var/tmp`, con un repositorio con un commit
en `main`:

```
[0]   git -C repo worktree add --orphan -b tasks ../t
[1]   git -C repo rev-parse --verify -q refs/heads/tasks          ← sin commit, la rama todavía no existe
[128] git -C repo branch work            (con work/ana creada)   :: cannot lock ref 'refs/heads/work': 'refs/heads/work/ana' existe
[0]   git -C repo branch tasks/x         (antes del primer commit en t)
[128] git -C t commit -m 'init tasks'    (con tasks/x ya creada) :: cannot lock ref 'HEAD': 'refs/heads/tasks/x' existe; no se puede crear 'refs/heads/tasks'
--- en otro repositorio, con el commit inicial hecho:
[0]   git -C t commit -qm 'init tasks'
[128] git -C repo branch tasks/y                                  :: cannot lock ref 'refs/heads/tasks/y': 'refs/heads/tasks' existe
[0]   git -C repo branch task/slug
[1]   git -C repo merge-base main tasks                           ← huérfana: sin historia común
```

La tabla sigue igual. Lo que no dice: **lo que choca es el commit inicial**. Con una `tasks/x` creada antes, el
`commit` del árbol nuevo falla con 128. Por eso la comprobación de `tasks/*` va antes de crear, y el commit va enseguida.

**Las ramas `tasks/*` en el remoto y en un clon** (remoto bare local):

```
[1]   git -C repo push origin tasks            (el remoto tiene tasks/x)  :: error: falló el empuje de algunas referencias
[0]   git -C repo ls-remote --heads origin 'tasks/*'                      :: e422f41… refs/heads/tasks/x
--- clon con origin/tasks/x de seguimiento; el remoto la borra y publica tasks:
[1]   git -C clone fetch origin   :: * [nueva rama] tasks -> origin/tasks
                                     error: algunos refs locales no pudieron ser actualizados; intenta ejecutar
                                     'git remote prune origin' para eliminar cualquier rama vieja o conflictiva
[0]   git -C clone fetch --prune origin
[0]   git -C clone worktree add ../ct tasks
--- clon con una rama local tasks/x:
[0]   git -C clone3 fetch origin
[255] git -C clone3 worktree add ../ct4 tasks :: cannot lock ref 'refs/heads/tasks': 'refs/heads/tasks/x' existe
      (no deja carpeta ni entrada en `git worktree list`)
```

Confirma la sección 4: una `origin/tasks/x` de seguimiento hace fallar el `fetch` con 1, y una `tasks/x` local hace
fallar el montaje con 255. Hay un matiz: `fetch --prune` sí resuelve la de seguimiento, si el remoto ya la borró. La
local no la resuelve nada.

**Embebido**, repositorio propio al lado del producto:

```
git init -b tasks api-tasks && git -C api-tasks add .gitignore && git -C api-tasks commit -m init   → exit 0
```

**Lo que hace el motor hoy** (HEAD de `feat/large-teams`, `56245dc6`):

- `node tools/ops.js tasks init planning` → la ayuda general, exit 2: el grupo no existe.
- `ops lines .` con el árbol montado a mano no lo lista: el filtro del 567 está.

## Reproducción

Desde la raíz del checkout de Cauce (el despacho no llega a leer la instancia, así que cualquier raíz sirve):

```
node engine/cli/ops.js tasks init planning; echo "exit=$?"
```

## Síntoma

La ayuda general, 69 líneas, y exit 2:

```
Uso:
  ops init [destino] [--name <nombre>] [--mode embedded|sidecar] [--force]
           [--runner claude|codex|gemini|antigravity] [--integration <proveedor>] [--install|--no-install]
…
exit=2
```

Y la tabla de la medición de arriba es lo que hoy hace falta saber para armarlo a mano sin chocar con una `tasks/*`.

## Causa raíz

`engine/cli/ops.js:164-233` (la ayuda) y el despacho (desde `:258`) no tienen `tasks`.

## Fix propuesto

**`ops tasks init <ops-root>`**, un solo comando que crea y monta (decisión 1), dentro del grupo ya decidido (plan, sección 14):

- Antes de escribir nada: `git ls-remote --heads <tasks.repo> 'tasks/*'` y la rama `tasks.branch`. Lo del clon se mira
  con `git for-each-ref refs/heads/tasks/ refs/remotes/*/tasks/`. Si hay una `tasks/*`, se niega y nombra cada ref.
  También se niega sin `tasks` en `ops.config.json`, con el árbol ya montado o si la carpeta destino existe.
- **Sidecar**: si `tasks.branch` no está en el remoto, `git worktree add --orphan -b <branch> <ruta>`, el `.gitignore`
  (con `people/*/scratch/`, plan, sección 5) y el commit inicial en la misma corrida. Si ya está, `fetch` y
  `git worktree add <ruta> <branch>`, que es montarlo en otra máquina. La ruta es la de la convención, o
  `tasksPath` si la persona la declaró.
- **Embebido**: lo mismo con un repositorio propio (`git init -b <branch>`, `remote add origin <tasks.repo>`, commit
  inicial), o con `git clone -b <branch>` si ya existe.
- No empuja (decisión 2): la primera publicación es la de `ops tasks sync` (punto 6).
- La firma del commit inicial sigue la configuración, como `sync` (plan, sección 14, «`sync` firma cuando la
  configuración lo pide»).

**Pruebas** (una por camino, en un banco con remoto bare local, fuera de `/tmp`):

- `ops tasks init` en sidecar: crea la huérfana con un commit cuyo único archivo es `.gitignore`. `git merge-base main
  tasks` sale con 1. Correrlo otra vez se niega.
- Con `tasks/x` en el remoto, con `origin/tasks/x` y con una `tasks/x` local: se niega nombrando la ref y no deja
  carpeta, rama ni entrada en `git worktree list`.
- Segunda máquina (un clon del remoto bare): monta la rama que ya existe, sin commit nuevo.
- Embebido: repositorio propio en `<repo>-tasks`, con su commit inicial.
- Con un `tasks.repo` que no existe: se niega y no crea la huérfana.

**Mutaciones declaradas** (R29), cada una en una copia:

- Sacar la comprobación de `tasks/*` del clon: se pone roja «con una `tasks/x` local se niega».
- Mover el commit inicial después de la comprobación del remoto, dejando la rama sin commit: se pone roja «crea la
  huérfana con un commit».
- Tratar un `ls-remote` fallido como remoto vacío: se pone roja la del `tasks.repo` que no existe.

**Sin la clave `tasks`**, `ops tasks init` se niega diciendo que el modo no está prendido, y ningún otro comando cambia de
salida: es un comando nuevo y nadie lo llama. La comparación va en la prueba: `ops context` y `ops check` sobre la misma
instancia sin la clave, antes y después del cambio, idénticos.

## Decisiones

1. **Decidido el 2026-11-27: un solo comando, `ops tasks init`, que crea si el remoto no tiene la rama y monta si la
   tiene.** El plan nombra `sync`, `move`, `repoint` y `leave`, y no dice cómo nace el árbol. Con uno solo, la persona
   hace lo mismo en la primera máquina y en la décima, y el caso «ya existe» no es un error que haya que explicar.
2. **Decidido el 2026-11-27: `init` no empuja.** Es un push (R10), y la sección 8 deja todo push del árbol en `sync`.
   Crea y commitea en local; la primera publicación es el primer `ops tasks sync`, que ya tiene la comprobación del
   remoto, la función de destino del 587 y la autorización. El costo es que hasta el primer sync otra máquina no lo puede
   montar, y en la fase 1b los dos salen juntos.

## Tradeoffs

- **Embebido con `tasks.repo` remoto:** comprobar `ls-remote` contra un remoto real pide red y credencial. El caso se
  mide con un bare local. El primer uso real puede encontrar el remoto pidiendo usuario: `init` tiene que fallar
  diciendo qué ref no pudo leer, nunca seguir como si el remoto estuviera vacío. Se comprueba con un `tasks.repo` que no
  existe: tiene que negarse y no crear la huérfana.
- **Que `init` monte no impide montar a mano**: quien lo haga en otra rama o con otro nombre lo descubre por el 603,
  que lo lee como sin montar y dice cómo montarlo con este comando.

## Contexto de descubrimiento

Escritura de los casos de la fase 1b, 2026-11-27, midiendo en un banco de `ops init` en `/var/tmp` lo que la sección 4
afirma. Lo que medía qué hace la vista con un `tasksPath` raro pasó al 603.

## Relacionados

- 603, partido de éste: que lo montado sea el árbol. Es lo que comprueba, en cada máquina, lo que este comando monta.
- 567, la vista que resuelve dónde está el árbol; 570, el guard que abre la carpeta propia; 566, el registro; 568, 569 y
  571, sin cambio.
- 586 y 587, el punto 4: la clave `tasks` de la que `init` lee repositorio y rama, y la función de destino que usará el
  primer `sync`.
- 589, las reglas de `check` sobre el árbol, que corren sobre lo que este caso monta.
- 590, el primer `sync`, que es la primera publicación de lo que este comando crea.
