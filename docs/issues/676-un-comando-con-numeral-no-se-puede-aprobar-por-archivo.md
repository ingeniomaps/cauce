---
caso: 676
titulo: un comando con numeral no se puede aprobar por archivo
estado: resuelto
prioridad: baja
version-detectada: 0.125.0
resuelto-en: 0.125.0
---

# 676 — Un comando con numeral no se puede aprobar por archivo

**🟢 resuelto en 0.125.0** · detectado en 0.125.0 · prioridad **baja**: cuando un guard frena un comando que lleva `#`, la línea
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

## Cierre

- **Que un comentario sea sólo la línea que empieza con `#`:** se hizo. `lines` (`engine/hooks/approval.js`) recorta
  la línea y descarta la que empieza con `#`. Un `#` más adentro es parte de la línea.
- **Buscar si alguna aprobación escrita depende de un comentario al final:** se hizo. En pruebas, documentos y
  plantillas, todos los comentarios del archivo van en su propia línea, y el motor no escribe en `.ops-approval`.
  `template/AGENTS.md` decía «con `#` para lo que no sea una ruta» y ahora dice que el comentario va en su línea.
- **Tradeoffs, «una línea vieja con comentario al final dejaría de coincidir»:** se aceptó como dirección segura, y
  se dice en el CHANGELOG. Además `check` la nombra, lo que el caso no pedía y salió de la revisión.

Lo que el enunciado no preveía:

- **`check` dependía del corte viejo.** Contaba como vigente la línea que una nota dejó sin efecto, y leía cortada la
  de un comando con `#`. Ahora `warnings` nombra aparte «con un comentario al final, que ya no aprueban nada». Una
  nota es un `#` después de un blanco, como en el shell: `c#/`, `feat#1` o `nuevo#1.txt` son nombres. Se marca
  detrás del lugar, o sin lugar cuando lo que queda antes es una ruta, una palabra o un push.
- **`ops-config` negaba la línea por archivo a un valor con `#`** porque el archivo lo cortaba (caso 586). Ahora la
  ofrece y la línea pegada destraba. El salto de línea sigue frenando.
- **Seis pasadas de revisión.** La heurística de `check` se rehízo cuatro veces: cada parche abría el borde siguiente,
  hasta que se la achicó a la regla del shell. Bordes que quedan y que no impiden entregar:
  - no se nombran, aunque ya no aprueban: una nota pegada sin blanco (`/ruta#nota`), una nota detrás de `afloja` o
    `borra`, un comando sin lugar con nota, y una nota puesta antes del lugar (`push o r # ok @ /repo`);
  - se nombran como muertos, aunque aprueban: un comando sin lugar con ` @ /ruta #` en su propio texto, y una ruta
    con ` #` en el nombre.
- **`self-approval` (caso 374):** editar la nota al final de una línea aprobada ahora cuenta como escribir una línea
  nueva y se confirma; editar un comentario en su propia línea sigue pasando. Se declara en el CHANGELOG: es la
  dirección segura, y coincide con que esa nota ya no es un comentario.
- **La puerta con cobertura se caía por la cuota de `/tmp`**, llena con las carpetas `node-coverage-*` de corridas
  cortadas a mitad y las copias de mutación. Con eso borrado, pasó.
- **Anotado, ajeno a este caso:** ante `git push origin feat/x # ok`, el guard de push toma `#` y `ok` como refspecs
  y ofrece tres líneas, aunque el shell lo trata como comentario.

Probado:

- **Por la entrada real del hook**, `run.js pre-shell` sobre un banco `suelto`, sin dobles:
  - con el motor anterior: la línea pegada de `git reset --hard HEAD~1 # token=sk-secreto` volvía a frenar (exit 2) y
    una con nota al final aprobaba (exit 0);
  - con el final: la pegada destraba (exit 0), la de nota al final frena (exit 2) y un comentario en su línea no
    estorba (exit 0).
- **`check` sobre el banco:** con el motor anterior leía el `git reset` cortado como «sin el lugar» y contaba la ruta
  con nota como vigente. Con el final nombra la ruta con nota y cuenta como vigentes el `git reset` y `c#/nuevo#1.md`.
- **Rojo y mutaciones:** la prueba de `approval-place.test.js` se vio en rojo con el lector viejo, y su aserción de
  ausencia —la nota al final ya no aprueba— se vio roja sola con una mutación que corta sólo la nota. Sobre la versión
  final, once mutaciones de `noted`, `lines` y `warnings` y dos de `pasteable`, en copias verdes antes de mutar: doce
  rojas. `lastIndexOf(' @ ')` → `indexOf(' @ ')` sobrevivía a la suite entera; `approval-notes.test.js` suma la línea
  viva que la pone roja, y se la vio en rojo en una copia.
- **Las sondas de las revisiones** (`p676b`, `p676d`): veinte comandos que ofrece el bloqueo destraban todos, y sólo
  se marcan los bordes declarados.
- **`npm run ci`**, con todo stageado —este cierre incluido— y sin configuración global de git: exit 0.

**Sin probar:** una sesión con un modelo que pegue la línea; el camino es el hook, y se corrió por su entrada real.

### Lista de cierre

1. hecho: línea de base: la reproducción del caso repetida antes del cambio (exit 2 con la línea pegada).
2. hecho: rama `fix/human-action-for-a-team`, la de la tanda.
3. hecho: la prueba de `approval-place.test.js` roja con el lector viejo y verde con el nuevo; la de
   `approval-notes.test.js` roja con la heurística anterior.
4. hecho: trece mutaciones en copias verdes. De las vueltas anteriores, una sobrevivió por una condición que sobraba,
   y se quitó; en la final sobrevivió `indexOf` por `lastIndexOf`, y se contestó con una línea viva en la prueba.
5. hecho: quita el corte desde cualquier `#`; la aserción de ausencia —la nota al final ya no aprueba— se vio roja
   sola, y el banco muestra la salida de antes y la de después.
6. hecho: hook y `check` por su entrada real sobre un banco, con el motor anterior y el final.
7. no aplica: no depende de un modelo ni de un sistema externo; el runner llega por el hook, que se corrió.
8. hecho: «Probado» separa lo corrido con el motor anterior y con el final; el banco se repitió después del último
   cambio.
9. hecho: dos repositorios del sidecar en la prueba de lugar, y dos lectores del archivo, hook y `check`.
10. hecho: dependían del corte viejo `warnings` y `ops-config` (`pasteable`), corregidos; `self-approval`, `push`,
    `governed` y `filedSet` leen por el mismo `lines` y comparan por igualdad. `self-approval` (caso 374) cambia de
    conducta al editar una nota al final, y se declaró.
11. hecho: seis pasadas independientes, la última sin nada que impida entregar, y un contraste posterior que encontró
    el efecto sobre el 374 y la mutación sobreviviente, contestados arriba. Sus informes quedaron en la sesión.
12. hecho: pasada de comentarios sobre el diff: el de `lines`, el de `noted`, el de `pasteable` y los de las pruebas;
    se recortaron los que repetían el encabezado de `lines`.
13. hecho: `npm run ci` exit 0 con todo stageado y `GIT_CONFIG_GLOBAL=/dev/null GIT_CONFIG_NOSYSTEM=1`.
14. hecho: este cierre recorre el fix, la búsqueda que pedía y el tradeoff.
15. hecho: lo corrido, lo no previsto, los bordes y la línea «Sin probar».
16. hecho: resuelto en el frontmatter y el encabezado, `resuelto-en: 0.125.0`, y la entrada en el CHANGELOG.
