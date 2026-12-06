---
caso: 571
titulo: un agente puede darse la identidad de otra persona escribiendo el registro de personas
estado: resuelto
resuelto-en: 0.125.0
prioridad: alta
version-detectada: 0.124.0
---

# 571 — `organization/people.json` se escribe sin que nadie lo confirme

**🟢 resuelto en 0.125.0** · detectado en 0.124.0 · prioridad **alta**: desde el 570, el guard de límites abre la carpeta del
árbol de tareas de quien la máquina dice ser, y quién es quién lo dice este archivo, que un agente edita como
cualquier otro.

## Resumen

`organization/people.json` traduce la identidad de la máquina a la clave de una persona (caso 566). Un agente que suma
su email a los `ids` de otra persona pasa a ser esa persona para el árbol: lee su cola, reserva y cierra en su nombre,
y el guard le abre su carpeta. Lo mismo con un equipo, un alcance de `leads` o un rol. Ningún guard mira el archivo.

## Reproducción

Con el motor de HEAD al abrir el caso (`2ca9f7ea`; con `e518bef0` da lo mismo), una escritura que suma `ana@example.com` a los `ids` de `beto`:

```
HEAD: pasa la escritura que suma ana@example.com a beto
```

## Causa raíz

`engine/hooks/ops-config.js` (`targets`) juzga sólo `ops.config.json` y `ops.config.local.json`.

## Fix propuesto

El mismo guard (`ops-config` y `ops-config-shell`) juzga `organization/people.json`:

- **Por la herramienta de edición**, compara el archivo entero con el de disco y frena lo que ensancha quién es quién
  —una persona nueva, un id o login nuevo de alguien, un equipo sumado, una clave sumada a `leads` o a un rol— hasta
  que una persona lo confirme, con la entrada a la vista (`registra beto +ana@example.com`). Lo que angosta o no cambia
  a nadie (quitar, el nombre para mostrar) pasa. Un fragmento (`Edit`) no dice con qué queda el archivo y se frena.
- **Por comando**, toda escritura se frena, con la misma confirmación a ciegas que `ops.config.json`.

Decidido por la persona el 2026-11-24: protegerlo como `ops.config.json`.

## Tradeoffs

- Quien edita el registro desde una sesión confirma cada ensanchamiento. El registro cambia poco (altas y bajas) y
  entra a ops por PR.
- No impide que una persona con permiso de escritura en ops lo cambie a mano: la identidad sigue siendo declarada
  (plan, sección 10).

## Contexto de descubrimiento

La revisión independiente del 570, 2026-11-24.

## Relacionados

- 566, el registro.
- 570, el guard que abre la carpeta de quien la máquina dice ser.

## Cierre

Lo que el caso pedía, ítem por ítem:

- **Por la herramienta de edición, lo que ensancha quién es quién se confirma**: se hizo (`engine/hooks/people-registry.js`
  decide qué abre, `judgeRegistry` en `engine/hooks/ops-config.js` frena). La primera versión nombraba un alta como un
  solo ítem, `suma a caro`: no se veía qué se confirmaba y una línea pegada valía para cualquier contenido futuro de
  esa clave. Lo encontró la revisión independiente; ahora un alta nombra cada id y cada equipo que trae.
- **Lo que angosta o no cambia a nadie pasa**: se hizo (quitar, el nombre para mostrar, cambiar mayúsculas de un id).
- **Un fragmento se frena**: se hizo.
- **Por comando, toda escritura se frena**, confirmable sólo en el turno y sin línea para pegar: se hizo.
- **En un worktree de la instancia**, igual que `ops.config.json` (caso 465): no estaba en el Fix propuesto y lo
  encontró la revisión; se hizo, por las dos vías.
- **Tradeoffs**: quien edita el registro desde una sesión confirma cada ensanchamiento; la identidad sigue declarada.

Lo corrido:

- La reproducción con el motor de HEAD, pegada arriba: la escritura que suma `ana@example.com` a `beto` pasaba.
- Por el shim instalado en el banco de `/var/tmp/cauce-run-569`, con el motor final congelado y la entrada como la
  manda Claude Code: el robo sale con `BLOQUEADO: … cambia quién es quién en el árbol de tareas: alta de beto, beto
  +ana@example.com` y las dos líneas para pegar; cambiar el nombre para mostrar sale con 0.
- `test/hooks/people-registry.test.js`: qué abre y qué no, la confirmación, el fragmento, por comando los dos lados
  (frena, lo confirmado en el turno pasa, sin línea para pegar, otro archivo pasa) y el worktree. Cada pregunta con su
  sesión de chat: después de un bloqueo, el mensaje siguiente que no lo niega lo confirma.
- Mutaciones en una copia, sobre el código final: 12, las 12 rojas. La de las mayúsculas sobrevivía y sumó su caso; la
  aserción «sin línea para pegar» no distinguía nada (lo encontró la segunda revisión) y ahora se ve roja devolviendo
  la línea. El script de mutaciones no quedó guardado.
- El contraste del cierre (2026-11-27, `contraste-569-571.md` del scratchpad), por el shim real en una copia del banco:
  con el motor anterior (`e518bef0`), el robo por `Write`, el cambio de nombre y
  `sed -i s/beto/zoe/ organization/people.json` salen con 0; con el actual, el robo sale con 2, el nombre con 0 y el
  `sed -i` con 2. `cp` a carpeta y `node -e` pasan con el actual, como se anota abajo. Rehízo 3 de las 12 mutaciones,
  y las 3 salen rojas.

Lo que el enunciado no preveía, anotado sin peso para un caso propio:

- **La identidad se esquiva sin tocar el registro**: `git config user.email` de la instancia, o `CAUCE_OWNER` delante
  de un comando, cambia quién es «yo» y pasa los guards. Es lo que la sección 10 del plan ya declara: la protección es
  contra el error, no contra la mala fe, y la identidad es declarada.
- **Comandos que escriben el archivo sin que un guard los lea como escritura** —`cp` con destino carpeta, `cp -r`, un
  intérprete (`node -e`, `python3 -c`), `ln -sf`, `dd`, `tar x`, `git checkout otra -- …`, `git restore --source`,
  `git stash pop`, `git merge`—: pasan igual para `ops.config.json`; no los introduce este cambio.
- **Quitar un id puede ensanchar** cuando la identidad ya estaba en dos personas (la vista apaga el árbol) y se quita
  de una: llegar ahí pide haber confirmado antes un `+id`.
- Por comando, el bloqueo termina con la indicación general de que la ruta llegó con una expansión del shell sin
  resolver (`engine/hooks/approval.js`, cuando no hay nada para pegar), que con una ruta escrita no es cierta; ya
  pasaba igual con `ops.config.json`.
- `NotebookEdit` no lo lee ningún guard de archivos, y una instancia en una subcarpeta de su repositorio deja el
  worktree sin juzgar; las dos ya valían para `ops.config.json`.

**Sin probar:** nada.

### Lista de cierre

1. hecho: la reproducción con el motor de HEAD, pegada arriba.
2. hecho: rama `feat/large-teams`.
3. hecho: de otra forma que la pedida, sin rojo previo, porque las pruebas se escribieron con el código; el rojo que
   muestra que miran lo que nombran es el de las 12 mutaciones. Contra el motor anterior (`e518bef0`) la prueba cae por
   módulo ausente, y la conducta que cuida (el robo pasa) se reprodujo por el shim (contraste del cierre).
4. hecho: 12 mutaciones en una copia sobre el código final, las 12 rojas; la que sobrevivió sumó su caso. Su registro
   no quedó guardado; el contraste del cierre rehízo 3 y salen rojas.
5. no aplica: agrega un freno sobre un archivo que ningún guard miraba; no quita ni reemplaza nada.
6. hecho: el guard por el shim instalado en un banco real, con el motor final.
7. no aplica: el guard no depende de un modelo ni de un sistema externo.
8. hecho: la prueba por el shim corrió con el motor final.
9. hecho: la instancia y un worktree suyo, y dos personas (la que roba y la robada). El worktree, en la prueba; el shim
   real corrió sobre la instancia.
10. hecho: dependen los dos guards de `ops-config`; ningún comando `ops` escribe el registro (buscado), y `onboard` no
    lo toca.
11. hecho: dos pasadas de revisión independiente; la segunda, sin nada que impida entregar. Lo que cambió después (el
    rename de `registriesIn` a `peopleFilesIn`, el comentario deduplicado con `inWorktrees` y la aserción vacía) no
    tuvo revisión hasta la acotada del 2026-11-27: la aserción se vio en rojo, y el rename lo cubren las 4 pruebas en
    verde. La acotada lo aprobó: `git log --all -S registriesIn` no devuelve nada (el nombre viejo nunca llegó a un
    commit), los dos llamadores usan el nuevo y el comentario sigue siendo cierto (`revisiones-2026-11-27.md` §2 del
    scratchpad).
12. hecho: pasada de comentarios; la puerta encontró una razón repetida con `inWorktrees` y quedó en un lugar.
13. hecho: `npm run ci` con los archivos nuevos stageados, 2027 de 2027 al cerrar; y sobre el árbol final del 2026-11-27, terminado a las 15:06 UTC después del último cambio de código, 2060 de 2060, exit 0 (`ci-final-1127.txt` y `.rc` del scratchpad).
14. hecho: este cierre recorre el Fix propuesto, los Tradeoffs y lo que agregaron las revisiones.
15. hecho: nombra lo corrido con su salida y lo no previsto, y lleva su línea `**Sin probar:**`.
16. hecho: `resuelto` con `resuelto-en: 0.125.0` en el frontmatter y en el encabezado; entrada en el CHANGELOG de
    0.125.0.
