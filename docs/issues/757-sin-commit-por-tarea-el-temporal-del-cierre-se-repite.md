---
caso: 757
titulo: sin commit por tarea, el temporal del cierre se repite entre corridas
estado: abierto
prioridad: baja
version-detectada: 0.127.0
---

# 757 — Sin commit por tarea, el temporal del cierre se repite entre corridas

**🔴 abierto** · detectado en 0.127.0 · prioridad **baja**: con `runner.commitPerTask` apagado, el archivo de campos de
`ops done` se llama igual en cada corrida con el mismo runner y la misma tarea, y el freno del 756 no lo ataja.

## Resumen

El 756 se arregló de dos formas. El nombre del temporal ahora lleva el commit de la tarea, y `ops done` rechaza un
`commit:` que no existe. Con `commitPerTask` apagado no alcanza ninguna de las dos: no hay commit por tarea, así que el
nombre es el de antes, y la entrada cita `n/a` o un commit que sí existe, que el freno no rechaza. Si la escritura del
temporal falla otra vez, el cierre lee la evidencia de la corrida anterior.

## Reproducción

No corrió en real. Se ve en el código y en la prueba que lo acepta:

- `automatization/workflows/autobuild.js` → `fieldsFile`: sin hash en `commit.hash`, el nombre es
  `done-<runner>-<tarea>.md`.
- `test/workflows/autobuild-queue.test.js`, «el archivo de campos del cierre se nombra con el commit de la tarea»:
  con `commitPerTask: false` espera ese nombre.

## Causa raíz

El nombre no tiene nada de la corrida cuando falta el commit. El workflow no puede poner una marca de tiempo:
`automatization/workflows/README.md` dice que el runtime hace lanzar `Date.now()`, `new Date()` y `Math.random()` a
propósito, para no romper la reanudación, que repite los pasos desde caché.

## Fix propuesto

Que el pedido de escribir los campos diga, si el archivo ya existe, que se lea antes de reemplazarlo (la herramienta
`Write` de Claude Code se niega a pisar un archivo que no leyó). O pasarle al workflow un identificador de corrida
desde quien lo lanza, como el `CAUCE_RUN` de `ops work`.

## Tradeoffs

Lo primero le pide algo a un modelo y depende de una herramienta; lo segundo sólo existe cuando lanza `ops work`.

## Contexto de descubrimiento

El contraste del cierre del 756 (2026-12-16).

## Relacionados

- **756**: el arreglo que deja este resto.
