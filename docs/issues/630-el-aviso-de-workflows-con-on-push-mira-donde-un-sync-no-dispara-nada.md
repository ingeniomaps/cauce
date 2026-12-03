---
caso: 630
titulo: el aviso de check sobre workflows con on push sin filtro mira donde un sync no dispara nada
estado: descartado
prioridad: baja
version-detectada: 0.125.0
---

# 630 — El aviso de `check` sobre workflows con `on: push` sin filtro de rama: la rama del árbol es huérfana y no trae workflows

**⚪ descartado** · detectado en 0.125.0 · prioridad **baja**: el aviso no existe y, si la premisa del plan no se sostiene,
no hace falta. Es el punto 15b de la fase 2 (`docs/plans/large-teams.md:706`; §10, `:531-534`). La decisión 1 se contestó
midiendo el mecanismo el 2026-12-03 (ver «Cierre»).

## Resumen

El plan dice que un workflow propio con `on: push` sin filtro de rama correría con cada push al árbol, unas 140 veces
por día con sesenta personas, y que `check`, en modo de tareas, avisa de cada uno (§10, `:531-534`). Hoy `check` no
dice nada, en ningún modo. Pero la sonda encontró dos hechos que ponen en duda la premisa:

- **En sidecar, la rama `tasks` es huérfana.** `ops tasks init` la crea con `git worktree add --orphan`
  (`engine/cli/tasks.js:119`): no comparte historia con `main`, y en el banco no tiene ningún archivo bajo `.github/`.
- **En embebido, el árbol es otro repositorio** (`tareas.git` en el banco), con una sola rama y sin `.github/`.

Si GitHub toma el workflow de un push del commit empujado, un push a `tasks` no dispara ningún workflow de `main` en
ningún modo, y el aviso del plan alertaría sobre algo que no pasa. Lo que sí correría con cada push es un workflow que
viva **en la propia rama del árbol**. Es justo donde el modelo de amenaza (§10, `:526-530`) propone el workflow
opcional que coteja autores, y ahí correr en cada push es lo que se quiere.

## Reproducción

`fase2/probe-15b.js` del scratchpad de la sesión, sobre el banco de dos máquinas de `test/support/tasks-bench.js`, en
embebido y en sidecar. Agrega a la instancia dos workflows (`build.yml` con `on: push` y `lint.yml` con
`on: [push, pull_request]`), corre `ops check <planning>` y lista la rama `tasks` de origin.

## Síntoma

```
## embedded
workflows que sembró init: ninguno
check: exit=0; líneas que nombran workflow/push/.github: ninguna
rama tasks (refs/remotes/origin/tasks): 5 archivos; con .github/: 0
merge-base tasks/main: no aplica: repositorio propio

## sidecar
workflows que sembró init: ci.yml
ci.yml, on:   push:     branches: [main]   pull_request:
check: exit=0; líneas que nombran workflow/push/.github: ninguna
rama tasks (refs/remotes/origin/tasks): 5 archivos; con .github/: 0
merge-base tasks/main: ninguno (exit 1, rama huérfana)
```

Re-corrido en la revisión del 2026-12-01, mismo `HEAD`, banco en `/var/tmp`: la misma salida línea por línea. Lo local
se sostiene: en sidecar `tasks` nace de `git worktree add --orphan` (`engine/cli/tasks.js:119`) y no comparte historia
con `main`; en ninguno de los dos modos la rama tiene `.github/`. Y nada la puede sumar por el camino normal:
`publishable` da `foreign` a `.github/workflows/x.yml` (corrido en la revisión), así que `sync` no la publica, y el
guard de límites ya la frena hoy porque cae fuera de la carpeta propia. La premisa sobre GitHub no se contrastó acá.

## Causa raíz

Abierto en `HEAD` `a878630c`:

- No hay aviso. `check` (`engine/cli/validate.js`) no lee `.github/`: `grep -n '\.github'` sobre `validate.js` y
  `engine/planning/*.js` da sólo `critical-surface.js:55` (un comentario sobre la superficie crítica) y
  `people.js:99`/`:122` (el campo `github` de una persona). Los «workflows propios» que `validate.js:269` revisa
  (`engine/automation/own-workflows.js`, caso 223) son los recorridos del runner, no los de GitHub Actions.
- `engine/cli/tasks.js:119`: el árbol en sidecar es `--orphan`.
- `template/.github/workflows/ci.yml:9-12`: el que siembra `init` ya filtra `push` a `main` (§10 lo cita como
  `:10-12`).

## Mecanismo, con su registro (R14)

**Hipótesis al abrirlo** —verificada en la parte
que decide el caso el 2026-12-03, ver «Cierre»— (la sesión corría sin red): para el evento `push`, GitHub Actions corre los
workflows que están en el commit empujado, no los de la rama por defecto. Se comprueba abriendo docs.github.com,
«Events that trigger workflows», sección `push`, o empujando una rama huérfana sin `.github/` a un repositorio de
prueba con un workflow `on: push` en `main`. Es una invocación inocua y barata, y por eso **se hace antes de construir**
(R14: el rótulo honesto no reemplaza la comprobación barata).

**Documentado, parcial** (docs.github.com, «Events that trigger workflows», sección `push`, leída el 2026-12-01 por
otra sesión; sin versión, la página no la tiene): dice «This includes workflows that are not merged into the default
branch», o sea que un push corre también workflows que no están en la rama por defecto. **No dice de qué commit toma el
archivo del workflow**, que es justo lo que decide este caso: si lo toma del commit empujado, una rama huérfana sin
`.github/` no corre nada; si lo toma de la rama por defecto, correrían los de `main`. La cita sostiene que un workflow
que viva en la rama del árbol corre con cada push, y nada más.

**Comprobarlo exige empujar una rama huérfana a un repositorio de prueba** con un workflow `on: push` en `main`, y eso no
se hace todavía (2026-12-01): es una escritura en GitHub y se decide aparte. Se hizo el 2026-12-03 (ver «Cierre»).

## Fix propuesto

Depende de la decisión 1:

- **Si la hipótesis se confirma:** no se construye el aviso sobre los workflows de la instancia. §10 se corrige: el CI
  de la empresa no corre con un `sync`, porque la rama del árbol no trae sus workflows. La guía (fase 5) dice que un
  workflow que se agregue a la rama del árbol corre con cada push, y que para eso es el de cotejo de autores. El caso se
  cierra como descartado, con la comprobación como prueba del dato.
- **Si no se confirma** (GitHub corre los de `main` con un push a otra rama): `check`, con la clave `tasks`, lee los
  `.github/workflows/*.yml` del repositorio de la clave. Para sidecar es el de la instancia; para embebido, el del árbol.
  Avisa de cada uno con `push` sin `branches` ni `branches-ignore`, en las tres formas del YAML (`on: push`,
  `on: [push, …]`, `on: { push: … }`), sin dependencias. Avisa, no frena.

**Pruebas y mutaciones declaradas, para la segunda rama (R29):**

| Se rompe | Se pone roja |
|---|---|
| el aviso ignora `on: [push, pull_request]` | «la lista con push sin filtro avisa» |
| el aviso cuenta `branches: [main]` como sin filtro | «el ci.yml que siembra init no avisa» |
| el aviso corre sin la clave `tasks` | «sin la clave, check no dice nada de workflows» |

## Decisiones

1. **¿Se comprueba el mecanismo antes de construir, y si se confirma, se descarta el aviso y se corrige §10?**
   **Sí a las dos** (Manuel, 2026-12-03): se corrió el push de prueba, la hipótesis se confirmó, y el aviso se
   descarta. Ver «Cierre». **Recomendación: sí a las dos.** Construir un aviso sobre una premisa que GitHub no cumple enseña a ignorar los
   avisos de `check`, que es lo que §10 cuida con «lo ajeno es aviso».

## Tradeoffs

- **Descartarlo deja sin aviso un caso raro**: alguien que agregue a mano `.github/workflows` a la rama del árbol. El
  guard de límites ya frena esa escritura hoy, y con el 625 la sigue frenando: `.github/` no está en ninguna fila de §7,
  y es `foreign`. `sync` no la publica; un push a mano sí, y eso es el 629.
- **Construirlo sobre la premisa equivocada** daría un aviso permanente en cada instancia sidecar con un workflow
  propio `on: push`, por algo que no pasa.

## Contexto de descubrimiento

Punto 15b de la fase 2, al reproducirlo el 2026-12-01 sobre `a878630c`: la sonda buscó el aviso y, para ver qué
correría, listó la rama del árbol.

## Relacionados

- 625: frena la escritura de `.github/` en el árbol, y lleva el punto 15a.
- 598: `sync` empuja sin los hooks de la instancia, y por eso un control de la empresa va en un workflow (fase 5).

## Cierre

**Se decidió no construirlo**: un push a la rama del árbol no dispara los workflows de la instancia, así que el aviso
alertaría sobre algo que no pasa. **Verificado**: un push a una rama sin `.github/` no corre el workflow `on: push` de la
rama por defecto. Que sí corra uno que viva en la propia rama sigue siendo **documentado** («This includes workflows
that are not merged into the default branch») y no se midió: la rama de la prueba no tenía ninguno.

Probado el 2026-12-03, con git 2.53.0 y la API de GitHub como `ingeniomaps`. Se usó un repositorio privado de prueba,
creado para esto y borrado al terminar (después del borrado, la API devuelve 404):

- `main` con `.github/workflows/push.yml` (`on: push`, sin filtro) y una rama `tasks` huérfana, sin `.github/`, armada
  como la arma `ops tasks init` en sidecar.
- Control: el push de `main` corrió el workflow (`main push completed success 2026-12-03T21:15:50Z`).
- Dos push a `tasks`, uno que crea la rama y uno que la actualiza. 90 s después, `actions/runs` daba `total_count` 1:
  sólo la de `main`.

Recorrido del caso:

- **Resumen, Reproducción y Síntoma.** Lo local ya estaba re-corrido en la revisión del 2026-12-01. Lo que faltaba era
  la premisa sobre GitHub, que ahora está medida.
- **Causa raíz.** No hay defecto: el aviso no existe y no hace falta.
- **Mecanismo (R14).** La mitad que decide el caso pasa de hipótesis a verificado. Vale para `push` en github.com el
  2026-12-03, y no se extiende a GitHub Enterprise Server ni a otros eventos. La otra mitad sigue documentada.
- **Fix propuesto, primera rama.** Hecho: §10 del plan dice que un sync no dispara los workflows de la instancia y que
  el único que corre con cada push es el que viva en la rama del árbol. El punto 15 de la fase 2 nombra el descarte, y
  la fase 5 pide que la guía lo diga. La segunda rama y su tabla de pruebas no aplican.
- **Decisión 1.** Sí a las dos, arriba.
- **Tradeoff 1** (un caso raro sin aviso). Se acepta tal como el caso lo describe: escribir `.github/` en el árbol lo
  frena el guard de límites, y empujarlo a mano lo frena el 629.
- **Tradeoff 2.** Evitado.

El contraste encontró dos lugares del plan que suponían lo descartado, y se corrigieron. El §3 decía que la rama en el
repositorio del producto dispararía los workflows; ahora dice que es porque nacería de `main` con su `.github/`. Y el
§12 pedía a cada instancia filtrar sus workflows con `on: push`; ahora pide no agregar `.github/` a la rama del árbol.

Lo que el enunciado no preveía: el embebido no hizo falta medirlo aparte. Su árbol es otro repositorio, sin `.github/`,
y lo medido es lo mismo: una rama sin `.github/` no corre los de otra rama.

**Sin probar:** que un workflow en la propia rama del árbol corra con cada push (documentado, no medido); GitHub Enterprise Server; un árbol embebido en un repositorio que sí tenga workflows propios en su rama de tareas (no lo arma `init`, y entonces correrían con cada push, como dice §10).
