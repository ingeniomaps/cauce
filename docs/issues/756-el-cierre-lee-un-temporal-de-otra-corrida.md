---
caso: 756
titulo: el cierre lee un temporal de otra corrida
estado: resuelto
resuelto-en: 0.127.0
prioridad: media
version-detectada: 0.127.0
---

# 756 — El cierre lee un temporal de otra corrida

**🟢 resuelto en 0.127.0** · detectado en 0.127.0 · prioridad **media**: el temporal de los campos lleva el commit
de la tarea, y `ops done` rechaza un `commit:` que no está en su repositorio. Sin commit por tarea queda el 757.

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
consigna confía en que el agente reemplace el archivo. **Verificado** en el binario de Claude Code 2.1.351: la
herramienta `Write` dice «Overwriting an existing file you haven't Read will fail», y su error es «File has not been
read yet». **Hipótesis**: que ésa fue la escritura que falló en el 754; la corrida no guardó el error. `ops done` no
comprueba que lo que lee sea de esta corrida.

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

## Cierre

En `84858e42`, con las dos formas del «Fix propuesto»:

- `automatization/workflows/autobuild.js` → `fieldsFile`: el nombre del temporal lleva el último hash de `commit.hash`
  (`done-<runner>-<tarea>-<hash>.md`). Sólo entra un token hexadecimal, porque el nombre va dentro de un comando de
  shell. Con `commitPerTask` prendido, dos corridas chocan sólo si citan el mismo commit, y ahí la evidencia es la
  misma. Apagado no hay hash y el nombre es el de antes: ese resto es el 757.
- `engine/cli/done.js` → `absentCommits`: `ops done` no escribe la entrada si un commit que cita no está en el
  repositorio que nombra (`R.commitStatus` dice `missing`). El mensaje dice qué hacer si es de una rama que no se
  trajo. Lo que no se puede comprobar, un repositorio que no está en esta máquina, pasa: `check` ya lo trata así.

**La prueba real**, en `/var/tmp/cauce-bench-752`, con Claude Code 2.1.351, `ops work`, quien construye y quien revisa
en la misma máquina. Es el banco del 752, 753 y 755, y su consumo está en el cierre del 755.

- Las seis entradas de `done/` que escribieron las corridas citan diez commits, y existen todos: `git -C app cat-file
  -t` dio `commit` para los diez.
- Los temporales quedaron con el commit en el nombre, uno por tarea: `done-work-maq-banco-752-op-mul-5ec3983.md`,
  `…-op-sub-cc8af9a.md` y los demás.
- Con un temporal viejo editado para citar `deadbee`, `ops done planning op-sub --fields <archivo>` salió con 1, «el
  commit deadbee no está en su repositorio…», y `done/` no cambió.

**Las pruebas:**

- `test/cli/done-commit-exists.test.js`: rechaza `deadbee` sin escribir la entrada, acepta el commit real, y cierra
  con `1234567 … (web@main)`, de un repositorio que no está.
- `test/workflows/autobuild-queue.test.js`: el nombre lleva el hash, el último de «abc123; fed987», ninguno con texto
  que no es hexadecimal, y el de antes sin `commitPerTask`.
- `test/workflows/autobuild-claim.test.js`: el comando dictado nombra el temporal con el hash.

**Mutaciones**, en copias de `ops copy` o en el árbol con respaldo y `diff`. Todas en rojo:

- sin `absentCommits` → `done-commit-exists`;
- `status[index] !== 'found'`, que frenaría lo que no se puede comprobar → la prueba del repositorio ausente;
- el nombre sin el hash → `autobuild-queue` y `autobuild-claim`;
- sin el filtro hexadecimal → `autobuild-queue`.

**Lo que no entró**, con su destino:

- **Con `commitPerTask` apagado el defecto sigue**: el nombre no cambia entre corridas, y la entrada cita `n/a` o un
  commit que existe, que el freno no rechaza. Es el **757**, escrito en este mismo cambio.
- **Los temporales se acumulan** en el del sistema, uno por tarea y commit, como anotaba «Tradeoffs». No abro caso:
  son archivos de pocas líneas, y el sistema limpia su temporal.

**Sin probar:** la escritura fallida misma. No la reproduje: con el commit en el nombre, la sesión ya no encuentra un
archivo viejo que no leyó. Si vuelve a pasar la ataja el freno de `ops done`, y eso sí corrió en real.

### Lista de cierre

1. hecho: el defecto se vio en el banco del 754, con `done/op-neg.md` citando `c7955cb`, que no existía. La prueba de
   `done-commit-exists` se vio en rojo sobre el motor de `79364f57`: escribió la entrada con `deadbee`.
2. hecho: en la rama `fix/cases-741-751-744`.
3. hecho: rojo antes y verde después, en las tres pruebas de arriba.
4. hecho: las cuatro mutaciones de arriba, en rojo, restauradas con respaldo y `diff`.
5. hecho: lo que se quita es la entrada con un commit que no existe. La aserción de ausencia es «no se escribió la
   entrada» con `deadbee`, en rojo sin `absentCommits`. Antes y después sobre el mismo caso: con `79364f57` la entrada
   se escribía; ahora sale con 1 y no la escribe.
6. hecho: las 18 corridas reales del banco, sin dobles, y el freno por CLI.
7. hecho: Claude Code 2.1.351 con `autobuild` en sus dos roles, lanzado por `ops work`.
8. hecho: el hito `uno` corrió con un motor anterior a las últimas revisiones. Los hitos `dos`, `tres` y `cuatro`
   corrieron con el motor final salvo un cambio del 752 (la condición de `commitPerTask` en `RESUMED_TREE`) que no
   toca este camino ni cambia ningún pedido con la opción prendida: los de Verify y QA salieron idénticos byte por
   byte antes y después. `done.js` del banco es el de `84858e42`.
9. hecho: seis cierres reales con su commit en el nombre, y el freno por CLI. Dos corridas sobre la misma tarea no
   ocurrieron en real; las simula el freno, con el temporal de otra tarea editado.
10. hecho: dependían de lo cambiado:
    - las pruebas que llaman a `ops done`, en verde: la primera revisión corrió las de `test/cli` que lo hacen;
    - `done-review.js` → `closeReviewed`, que escribe por `writeEntry` y hereda el rechazo;
    - `check`, que sigue sólo avisando por un commit que no encuentra;
    - `done/README.md`, que no nombra el temporal.
11. hecho: cinco revisiones independientes, ninguna con nada que impida entregar. De ellas salieron la prueba del
    repositorio ausente, el mensaje de la rama que no se trajo y el filtro hexadecimal; la quinta revisó el comentario
    reescrito (`1a7fb44a`) y el 757.
12. hecho: los comentarios nuevos son el de `absentCommits`, el de `fieldsFile`, el encabezado y el de la prueba del
    repositorio ausente en `done-commit-exists.test.js`, y los dos de `autobuild-queue.test.js`. El contraste encontró
    que la prueba de `autobuild-queue` repetía el porqué de `fieldsFile`; ahora apunta al símbolo.
13. hecho: `GIT_CONFIG_GLOBAL=/dev/null GIT_CONFIG_NOSYSTEM=1 CAUCE_SKIP_READ_TRACE=1 npm run ci` con todo stageado,
    después del último commit de código (`81d26485`): 2946 en verde y cobertura en su piso.
14. hecho: Resumen y Síntoma siguen valiendo, salvo que los `done-work-maq-banco-744-*.md` ya no están en `/tmp`. La
    Causa separa ahora lo verificado (la herramienta) de la hipótesis (que ésa fue la escritura). El «Fix propuesto»
    se hizo entero con `commitPerTask` prendido, y el resto es el 757. El tradeoff del repositorio de la tarea lo
    resuelve `commitStatus`, leído y no corrido en una línea ni en un árbol de tareas.
15. hecho: nombra lo corrido, con el consumo en el cierre del 755, y lleva su línea `**Sin probar:**`.
16. hecho: `resuelto` con `resuelto-en: 0.127.0`, y la entrada en «Corregido» del CHANGELOG de 0.127.0.
