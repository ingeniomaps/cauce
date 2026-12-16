---
caso: 756
titulo: el cierre lee un temporal de otra corrida
estado: abierto
prioridad: media
version-detectada: 0.127.0
---

# 756 — El cierre lee un temporal de otra corrida

**🔴 abierto** · detectado en 0.127.0 · prioridad **media**: si el archivo de campos de `ops done` ya existe de una
corrida anterior con el mismo runner y la misma tarea, la escritura nueva puede fallar y `done/<tarea>.md` queda con la
evidencia vieja, incluido un commit que no existe.

## Resumen

Antes de `ops done`, `autobuild` pide escribir los campos del cierre en un temporal llamado
`done-<runner>-<tarea>.md`, «el de esta sesión si tenés uno, si no el del sistema; si ya existe de otra corrida,
reemplazalo entero». El nombre no cambia entre corridas, así que en el temporal del sistema queda el de la anterior.
En una corrida real la escritura falló, el agente siguió y `ops done` cerró la tarea con el archivo viejo.

## Reproducción

Dos corridas de `ops work` en la misma máquina, con el mismo id de runner (`work-<máquina>`), que cierran una tarea con
el mismo slug: dos bancos sucesivos con la misma máquina, o la misma tarea cerrada dos veces.

## Síntoma

En el banco del 754 (2026-12-16), la revisión de `op-neg` lo reportó ella misma:

```
El archivo de campos `/tmp/done-work-maq-banco-754-op-neg.md` ya existía de una corrida anterior. La escritura nueva
falló y `ops done` corrió igual con el contenido viejo. Por eso `done/op-neg.md` cita `commit: c7955cb (app@feat/op-neg)`,
y ese commit no existe: `git cat-file -t c7955cb` → `fatal: Not a valid object name`, exit 128. El commit real es
`68fb2f1 feat(math): add neg function`.
```

El commit de planning `chore(planning): close op-neg` quedó con esa entrada. `c7955cb` era de un banco anterior con la
misma máquina, ya borrado. En `/tmp` quedan los `done-work-maq-banco-744-*.md` de las corridas del 744.

## Causa raíz

`automatization/workflows/autobuild.js` → `fieldsFile`: el nombre sale del WIP y del slug, sin nada de la corrida. La
consigna confía en que el agente reemplace el archivo. **Hipótesis**: la herramienta de archivos de Claude Code no
sobrescribe un archivo que no leyó antes, y esa fue la escritura que falló. `ops done` no comprueba que lo que lee sea
de esta corrida.

## Fix propuesto

Un nombre que no se repita entre corridas, con algo de la corrida (la fecha y hora, o el id de `CAUCE_RUN` cuando lo
lanza `ops work`), o que `ops done` rechace un `commit:` que no existe en el repositorio de la tarea. Lo segundo ataja
también otras formas de evidencia vieja.

## Tradeoffs

Un nombre por corrida deja más archivos en el temporal del sistema. Comprobar el commit le pide a `ops done` resolver
el repositorio de la tarea, que en una línea o en el árbol de tareas es otro checkout.

## Contexto de descubrimiento

Lo encontró el contraste del cierre del 754, leyendo el JSON de la corrida real.

## Relacionados

- **538**: `ops done` en una sola llamada, que introdujo el archivo de campos.
- **754**: la corrida donde apareció.
