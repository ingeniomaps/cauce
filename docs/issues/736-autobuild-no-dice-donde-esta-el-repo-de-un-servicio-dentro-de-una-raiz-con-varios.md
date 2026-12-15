---
caso: 736
titulo: sin árbol de línea, autobuild no dice dónde está el repositorio de un servicio que vive dentro de una raíz con varios
estado: resuelto
resuelto-en: 0.126.0
prioridad: media
version-detectada: 0.125.1
---

# 736 — Con una raíz que agrupa varios repositorios, la corrida principal sigue sin saber dónde está el del servicio

**🟢 resuelto en 0.126.0** · detectado en 0.125.1 · prioridad **media**: es el corte del caso 735 en la otra forma de declarar un
servicio. Lo encontró la revisión independiente del cierre de 735, el 2026-12-15.

## Resumen

Un servicio se declara de dos formas, y las dos están en uso (`engine/core/repos.js` → `holds`): con el nombre de una
raíz que ya es el repositorio (`api → ../api`, `service: api`), o como carpeta dentro de una raíz que contiene varios
repositorios (`productos → ..`, `service: api`). El arreglo de 735 (`serviceHome` en
`automatization/workflows/autobuild.js`) busca el servicio sólo por el nombre de la raíz. Con la segunda forma no lo
encuentra, `WHERE` queda vacío como antes de 735, y los pasos de Review vuelven a pedir «el repositorio git dueño de
api» sin decir dónde está.

## Reproducción

Con el arnés de las pruebas (`test/support/autobuild-harness.js`), raíz instalada `/srv/acme/ops`, `service: api`,
el pedido de `review-diff` (script en el scratchpad de la sesión, `multi.js`, 2026-12-15):

```
["api → ../api"] → El repositorio git de api está en /srv/acme/api: | repositorio git dueño de api.
["productos → .."] → sin ruta | repositorio git dueño de api.
```

Con la segunda forma, el agente arranca en `ops/` igual que en 735 y tiene que adivinar dónde está `api`. No se corrió
una corrida real: lo que pasa después es lo de 735, que sí se midió (salida 128 en `ops/<servicio>` y la corrida
cortada en Review).

## Causa raíz

`serviceHome` (`automatization/workflows/autobuild.js`) compara el servicio con el nombre de cada raíz del contrato y
nada más. El motor resuelve el servicio con `holds` y `serviceDirs` (`engine/core/repos.js`), que miran también la
carpeta `<raíz>/<servicio>` en disco y el nombre de la carpeta de la raíz. El workflow no ve el disco: recibe
`workspaceRoots` como texto (`engine/cli/contract.js`, `nombre → ruta`), así que no puede repetir esa resolución.

## Fix propuesto

Que la ruta la resuelva el motor y llegue al workflow ya resuelta: el paso que arma el contexto de la tarea, que ya
conoce `task.service`, agrega la carpeta del servicio con `serviceDirs`, y `serviceHome` usa esa. Con eso las dos formas
dan la misma respuesta que el resto del motor, y las dos diferencias que la revisión marcó desaparecen junto con ésta:
una raíz `api` con una carpeta `api/` adentro (el motor prefiere la de adentro, `serviceHome` la de afuera) y dos raíces
con el mismo nombre (el motor lo marca ambiguo, `serviceHome` toma la primera).

La prueba: las dos formas en `test/workflows/autobuild-service-home.test.js`, y una corrida real en un banco sidecar
con una raíz `..` que contenga `app/`.

## Tradeoffs

- Que el motor resuelva la ruta la ata al disco en el momento del contexto: si la carpeta no existe todavía, no hay
  ruta, que es lo mismo que hoy.

## Contexto de descubrimiento

La revisión independiente que pide el punto 11 del cierre de 735, sobre `fe359a42`, el 2026-12-15.

## Relacionados

- 735 — el corte en Review de la corrida principal en un sidecar; esto es la forma que su arreglo no cubre.
- 254, 263 — las dos formas de nombrar un servicio, del lado del motor.

## Cierre

- **El arreglo**: el motor resuelve el repositorio y el workflow lo recibe. `ops context --json` trae `task.home`
  (`engine/cli/planning.js` → `context`), que es `repoOf` de `engine/core/repos.js`: el toplevel de git del servicio,
  buscado en la carpeta `<raíz>/<servicio>` si existe y en la raíz si no. Es la función que usa `check` (`worktree`
  usa `reposFor`, la que está debajo), y da vacío si no hay repositorio o si hay más de uno. `automatization/workflows/autobuild.js` declara
  `home` en el esquema `CONTEXT`, lo pide en la transcripción de `readPlanning`, lo pasa al objeto `task` y lo usa sin
  árbol de línea (`const home = !tree && task.home`). Se borró la búsqueda por nombre que agregó 735.
  El fix proponía `serviceDirs`, y la revisión independiente encontró por qué no alcanza: con una raíz que agrupa, una
  carpeta del servicio que no es un repositorio salía como ruta, y el agente recibía un `git -C` que falla. Con
  `repoOf` esa carpeta no se nombra. Las dos diferencias que marcaba el caso desaparecen: la carpeta de adentro gana,
  porque git pregunta desde ella, y dos repositorios dan vacío.
- **La prueba**: `test/planning/service-home.test.js` cubre las dos formas con repositorios de verdad (`git init`):
  - una carpeta que no es un repositorio da vacío;
  - un servicio que ninguna raíz tiene da vacío;
  - dos repositorios dan vacío;
  - las dos diferencias que marcaba el caso: una raíz `api` con un repositorio `api/` adentro da el de adentro, y dos
    raíces con el mismo nombre dan vacío;
  - `ops context --json` trae `home` con la raíz `productos → ..`, y vacío si `api/` no es un repositorio.

  `test/workflows/autobuild-service-home.test.js` comprueba que los tres pedidos nombran el `home` del contexto, que sin
  `home` no se inventa una ruta, y que el esquema y la transcripción lo declaran. El caso pedía las dos formas en esa
  prueba del workflow; quedaron en la del motor, que es donde ahora se resuelven, y el workflow sólo recibe la ruta.
- **La corrida real** (USD 7,38, sesión `0651f4f9…`). Banco sidecar `/var/tmp/cauce-run-740-grouped` (`bench736.sh` en
  el scratchpad de la sesión), con `workspaceRoots: [productos → ..]`, `app/` como repositorio al lado de `ops/` y
  `service: app`. El motor es el de esta rama, congelado del índice sin `docs/` (`/var/tmp/cauce-engine-736`).
  - Antes de lanzarla, `ops context --json` dio `home: /var/tmp/cauce-run-740-grouped/app`.
  - `claude -p "/autobuild"`, lanzado desde la carpeta del espacio de trabajo, cerró `multiplicar-dos-numeros`.
  - Ocho agentes recibieron «El repositorio git de app está en /var/tmp/cauce-run-740-grouped/app», entre ellos
    `review-baseline`, `review-diff`, `review-read` y el de commit.
  - `review-baseline` y `review-diff` corrieron `git -C /var/tmp/cauce-run-740-grouped/app status --porcelain …`, y el
    de commit corrió `git -C … switch -c feat/multiplicar-dos-numeros` y el commit.
  - El commit quedó en `3046e51`, en la rama `feat/multiplicar-dos-numeros` de `app/`.
  - En las transcripciones no hay ningún `ops/app` ni salida 128.

  Una primera corrida se lanzó por error desde `ops/`, donde no está el `.claude/` que instala `install`. La sesión no
  encontró `/autobuild` e hizo la tarea a mano (USD 0,89), así que esa corrida no cuenta.
- **Tradeoffs**: el del caso se cumple como decía. Sin carpeta, o sin repositorio, no hay ruta, igual que antes de 735.
  Hay uno nuevo: `repoOf` devuelve la ruta real, con los enlaces resueltos. Si la instancia se abre por un enlace, la
  ruta dictada es la real y no la que ve la sesión. `git -C` funciona igual, pero `local()` no le saca el prefijo a lo
  que Review diga haber abierto bajo esa ruta. Queda sin cambio: es la misma ruta que ya usan `check` y `worktree`, y
  sólo pasa con un enlace en el camino.

**Sin probar:** al cerrar, la raíz por servicio (`api → ../api`) en una corrida real con este motor, y la instancia
abierta por un enlace. Las dos se midieron el 2026-12-15 (abajo).

### Lista de cierre

1. hecho: la línea de base es la reproducción del caso con el arnés: con la raíz `productos → ..`, `review-diff` salía
   sin ruta. La corrida real que eso cortaba es la de 735, que está medida.
2. hecho: en la rama `fix/730-check-by-line`, con 730, 734, 735, 737 y 738, porque corrige el arreglo de 735.
3. hecho: las pruebas nuevas, corridas sobre una copia de HEAD, fallaron (3 en rojo: las dos del workflow y la de
   `ops context`); con el arreglo pasan. La de `repoOf` pasa sobre HEAD, porque la función ya existía: la cuidan las
   mutaciones del punto 4.
4. hecho: ocho mutaciones en copias de `ops copy` corridas antes en verde, todas en rojo:
   - `context` sin `home`;
   - el workflow ignora `home`;
   - `task` sin `home`;
   - el pedido sin `home`;
   - el esquema sin `home`;
   - `repoOf` que elige el primero de dos;
   - la carpeta en vez del repositorio, en la función;
   - la carpeta en vez del repositorio, por `ops context`.

   Las del pedido y el esquema sobrevivieron la primera vez. Se agregó la aserción del esquema y la transcripción, y
   ahí se pusieron rojas. Cada mutación se restauró desde un respaldo y se comparó con `diff`.
5. hecho: quita la búsqueda por nombre de 735. Su ausencia la sostiene «sin una carpeta resuelta no inventa una ruta»:
   con `service: api` y `home` vacío no sale ninguna ruta, y la búsqueda vieja la daba. La prueba vieja de la raíz
   absoluta se reemplazó por la del `home` absoluto.
6. hecho: corrida real de `autobuild` en un banco instalado, sin dobles.
7. hecho: con modelo; los agentes de Review y de commit usaron la ruta dictada.
8. hecho: la corrida usa el motor congelado del índice después del último cambio de código (`.tree` contra el
   índice, comparado por el contraste). `bench736.sh` dejó en ese motor una carpeta `.cauce-eval/_medicion/`, que no
   es código. Después sólo cambiaron
   comentarios, nombres de pruebas y el CHANGELOG: la palabra «carpeta» por «repositorio» y un comentario que pasó a
   apuntar al de `workflows.test.js`.
9. hecho: dos formas en las pruebas (raíz por servicio y raíz que agrupa), y la que agrupa también en la corrida real.
10. hecho: los otros consumidores de `ops context --json` (`flow`, `onboard`, `agent-propose`, `inbox`) reciben un
    campo de más que su esquema descarta, y la salida de texto no lo muestra. `serviceHome` sólo lo nombraba el cierre de
    735, que lleva fecha. La entrada de 735 en el CHANGELOG decía «la raíz que declara `workspaceRoots`»; ahora dice el
    repositorio del servicio.
11. hecho: dos revisiones independientes del código final, el 2026-12-15:
    - La primera encontró la carpeta que no es un repositorio, y se arregló.
    - La segunda encontró que el `serviceHome` nuevo copiaba a `repoOf`: se borró y `context` usa `repoOf`.
    - También marcó los enlaces, que quedan como tradeoff.
    - Ninguna encontró nada más que impida entregar.
12. hecho: dos comentarios nuevos: el de `home` en el esquema y el de `home` en `context`, uno dice qué es y el otro
    quién lo usa. La prueba del esquema apunta al porqué que ya está en `workflows.test.js`.
13. hecho: `npm run ci` con todo stageado y sin la configuración global de git, 2858 de 2858, exit 0. Antes falló una
    vez: la ruta del banco que cita este cierre trae `grouped`, y la prueba de idioma lo leyó como español. Se declaró en
    `test/support/english-words.txt`.
14. hecho: este cierre recorre el fix propuesto, dónde se apartó de él y por qué, la prueba y la corrida real que pedía.
15. hecho: nombra lo corrido con su salida y lleva su línea `**Sin probar:**`.
16. hecho: `resuelto` con `resuelto-en: 0.126.0` en el frontmatter y en el encabezado; entrada en el CHANGELOG de
    0.126.0.

### Medido después del cierre (2026-12-15)

Lo que el cierre dejó sin probar, corrido con el motor de la rama congelado del índice en `/var/tmp/cauce-engine-741`:

- **La raíz por servicio, en una corrida real.** El banco `/var/tmp/cauce-run-741-named` es el de 736 con la raíz
  declarada `app → ../app` (`bench741.sh` en el scratchpad de la sesión). Se lanzó `claude -p "/autobuild"` desde un
  enlace a ese banco, `/var/tmp/cauce-run-741-vista`, y terminó con exit 0 por USD 7,31. Cerró
  `multiplicar-dos-numeros` con el commit `4014ea9` en `app`, la entrada de DONE y el checkpoint del hito.
  `ops context --json` le dio `home` = `/var/tmp/cauce-run-741-named/app`.
- **La instancia abierta por un enlace.** El tradeoff no ocurre en la práctica. Claude Code abrió la sesión en la ruta
  real: su directorio principal fue `…-741-named`, y el enlace quedó sólo como directorio adicional. Node también
  resuelve el directorio de trabajo, así que `ops context planning` contesta la ruta real aunque se lo llame desde el
  enlace. La ruta del enlace sale sólo si se le pasa a mano la ruta absoluta de la vista. `home` y los pasos usan la
  misma ruta, así que no hay prefijo que recortar.

  Se probó un arreglo que devolvía la ruta de la vista, con prueba y tres mutaciones en rojo. Se retiró sin
  commitearlo: cubría un caso que ningún runner produce (R5).
