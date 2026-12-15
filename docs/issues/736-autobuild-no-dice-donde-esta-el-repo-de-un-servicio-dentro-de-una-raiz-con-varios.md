---
caso: 736
titulo: sin árbol de línea, autobuild no dice dónde está el repositorio de un servicio que vive dentro de una raíz con varios
estado: abierto
prioridad: media
version-detectada: 0.125.1
---

# 736 — Con una raíz que agrupa varios repositorios, la corrida principal sigue sin saber dónde está el del servicio

**🔴 abierto** · detectado en 0.125.1 · prioridad **media**: es el corte del caso 735 en la otra forma de declarar un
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
