---
caso: 676
titulo: un comando con numeral no se puede aprobar por archivo
estado: abierto
prioridad: baja
version-detectada: 0.125.0
---

# 676 — Un comando con numeral no se puede aprobar por archivo

**🔴 abierto** · detectado en 0.125.0 · prioridad **baja**: cuando un guard frena un comando que lleva `#`, la línea
que ofrece pegar en `planning/.ops-approval` nunca lo destraba. El lector del archivo corta todo lo que sigue a `#`
como comentario, y lo que queda ya no coincide con lo que el guard coteja. La salida por chat o por diálogo sigue
funcionando; la del archivo, no.

## Resumen

`lines` de `engine/hooks/approval.js` lee el archivo quitando `#.*$` de cada línea, para que se puedan escribir
comentarios. El bloqueo ofrece la línea con el comando entero (`HOW`, con `command: true` desde `shell.js`), y si el
comando trae un `#` —un comentario al final, un `#` dentro de una URL o de un argumento entre comillas— la línea
pegada se lee cortada y el comando vuelve a frenar con el mismo mensaje.

## Reproducción

Sin modelo, con el hook por su entrada real, sobre una instancia desechable (`embedded`, `planning/` vacío):

1. `git reset --hard HEAD~1 # token=sk-secreto` por `run.js pre-shell` → sale 2 y ofrece la línea
   `git reset --hard HEAD~1 # token=sk-secreto @ <raíz>`.
2. Pegada tal cual en `planning/.ops-approval`, la misma llamada vuelve a salir 2 con el mismo mensaje.
3. Sin el comentario, los mismos dos pasos destraban (sale 0).

Corrido el 2026-12-08 al construir el caso 674, con el script de la sesión; el comentario es lo único que cambia entre 2
y 3.

## Causa raíz

`lines` (`engine/hooks/approval.js`) trata `#` como comentario en cualquier posición, y `HOW` no lo escapa ni lo
evita al armar la línea que ofrece. Las dos mitades fueron escritas por separado: una para rutas, donde un `#` no
aparece, y la otra ofrece comandos enteros.

## Fix propuesto

Que un comentario sea sólo la línea que **empieza** con `#`, no cualquier `#`. Antes, buscar si alguna aprobación ya
escrita depende de un comentario al final de una línea: si alguna lo hace, cambia de significado.

## Tradeoffs

- Una línea vieja con comentario al final dejaría de coincidir y volvería a frenar: es la dirección segura, y se dice.

## Contexto de descubrimiento

Construyendo el 674, la prueba de la aprobación por archivo usaba un comando con un comentario para comprobar que el
secreto no llegara al rastro, y la línea pegada no destrababa nada. Se cambió el comando de la prueba y se abrió esto.

## Relacionados

- 674: el rastro de lo que destraba el archivo.
