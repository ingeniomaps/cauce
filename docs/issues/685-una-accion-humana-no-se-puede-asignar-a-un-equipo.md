---
caso: 685
titulo: una acción humana no se puede asignar a un equipo
estado: resuelto
resuelto-en: 0.125.0
prioridad: media
version-detectada: 0.125.0
---

# 685 — Una acción humana no se puede asignar a un equipo

**🟢 resuelto en 0.125.0** · detectado en 0.125.0 · prioridad **media**: hoy nada falla, pero la web de coordinación se apoya en
esto para decidir quién puede contestar una pregunta. Sin el equipo como asignado, una pregunta de equipo queda sin
dueño o hay que repartirla a mano.

## Resumen

En modo de tareas, una acción humana nombra a quién le toca con `for`. El motor acepta ahí dos cosas: la clave de una
persona o un rol del registro de personas. El nombre de un equipo no lo reconoce:

- `context` no le dice a nadie del equipo que la acción es suya.
- `check` avisa que el `for` «no es una persona ni un rol».

Quedó decidido el 2026-12-08, al revisar la web de coordinación, que cada pregunta tenga un asignado y que desde la web
sólo pueda contestarla ese asignado. El asignado puede ser una persona, un equipo o un cargo. Con lo que acepta hoy el
motor, el equipo no entra.

## Reproducción

Desde la raíz de Cauce, sobre `main` en `670e640a` (vuelto a correr el 2026-12-08), en proceso:

    const S = require('./engine/planning/state.js')
    const me = { key: 'diego', teams: ['pagos'], roles: ['qa'] }
    for (const target of ['diego', 'qa', 'pagos'])
      console.log('for:', target, '→', S.humanLine({ task: 'calcular-reembolso',
        action: 'decidir el medio de pago', for: target }, me))

## Síntoma

    for: diego → HUMAN  calcular-reembolso: decidir el medio de pago (para vos)
    for: qa → HUMAN  calcular-reembolso: decidir el medio de pago (para vos, como qa)
    for: pagos → HUMAN  calcular-reembolso: decidir el medio de pago

Diego está en el equipo `pagos`, y la acción para `pagos` no le dice que es suya.

## Causa raíz

- `engine/planning/state.js` → `humanLine`. Compara `for` con la clave de quien lee y con sus roles. Sus equipos no
  los mira.
- `engine/planning/tree-check.js` → `forAndUrgent` y el conjunto `known` que recibe. `known` junta las personas y los
  roles del registro, sin los equipos. Por eso un `for` con nombre de equipo sale como aviso.
- `engine/planning/people.js` sí conoce los equipos: `people.<clave>.teams`, validados al leer el registro. Lo que falta
  es que el `for` los use.

Hoy el equipo se expresa por **dónde** vive la acción: en el `human/` de un equipo, sin `for`, queda a la vista de ese
equipo. Pero eso no dice que sea **para** el equipo. Una acción del alcance global, o de otro equipo, no puede
nombrar a un equipo como asignado.

## Fix propuesto

Que `for` acepte también el nombre de un equipo del registro:

- **`humanLine`:** si `for` es un equipo de quien lee, decir «para vos, como `<equipo>`», igual que con un rol.
- **`known`:** sumar los equipos, para que `check` no avise.
- **Choque de nombres:** si un mismo nombre es a la vez rol y equipo, o persona y equipo, `check` lo rechaza. Decidir
  cuál ganaría sería adivinar. Hoy el registro no compara los nombres de equipo con las claves de persona, y eso pasa
  a importar recién cuando el `for` acepte equipos.

Antes de construirlo hay que decidir una cosa: si el asignado de una acción **sin** `for` es el equipo del `human/`
donde vive, o nadie. Para la web cambia quién puede contestar.

## Tradeoffs

- **La web y el motor tienen que decir lo mismo.** En el árbol, el cambio de `status` de una acción ajena lo publica
  sólo su asignado: `engine/planning/publishable.js` lo frena para cualquier otro, y el guard de límites y `sync` usan
  ese mismo veredicto. Si el asignado puede ser un equipo, esa excepción también tiene que aceptarlo, o quien está en
  el equipo ve la acción como suya y no la puede cerrar.
- **`offboard` y `publishable`** leen el `for` para reasignar cuando alguien se va: `engine/cli/offboard.js` pasa
  `for: <persona>` a quien la reemplaza, y `engine/planning/publishable.js` deja publicar ese cambio sólo cuando el `for`
  es de la persona que se fue. Los dos comparan con la clave exacta, así que un `for` de equipo no lo tocan. Con el
  choque de nombres rechazado, eso se sostiene. Hay que probarlo igual.

## Relacionados

- 611: `for` y `urgent` en las acciones humanas.
- 675 y 677: los otros pedidos que salieron de la misma revisión de la web de coordinación.

## Cierre

La decisión pendiente la tomó la persona el 2026-12-08: sin `for`, la acción del `human/` de un equipo es de ese
equipo, y la de `global/human/` no es de nadie en particular.

- **`humanLine`:** se hizo. Si `for` es un equipo de quien lee, dice «para vos, como <equipo>», igual que con un rol.
- **`known`:** se hizo. `tree-check.js` suma los equipos del registro, y `check` deja de avisar un `for` de equipo. El
  aviso de un `for` desconocido ahora nombra también al equipo.
- **Choque de nombres:** se hizo. `people.js` rechaza un equipo que se llama igual que un rol o que una persona.
- **El asignado sin `for`:** se hizo. `pendingHumanActions` (`state.js`) lo deriva del alcance `teams/<t>`, y
  `context --json` lo trae en `for`. No distingue el `for` escrito del deducido; ningún consumidor del motor los
  confunde, porque los que deciden permisos leen el archivo.
- **La web y el motor dicen lo mismo:** se hizo distinto de lo que el caso preveía. El «Tradeoffs» decía que en un clon
  cualquiera cambia el `status`, y no era cierto: `publishable.js` sólo deja publicar el cambio de `status` de una
  acción ajena a su asignado, y el guard de límites y `sync` usan ese veredicto. La primera revisión independiente lo
  encontró: quien está en el equipo veía la acción como suya y `sync` se la frenaba. Ahora esa excepción acepta al
  equipo, con `for` o sin él, y lee `for` con `HA.parse`, el mismo lector de `context`. Se corrigió el «Tradeoffs».
- **`offboard` y `publishable`:** se revisaron. `offboard` compara contra la clave exacta de la persona y, con el
  choque de nombres rechazado, un `for` de equipo no lo toca. La excepción de reasignar a quien se fue sigue leyendo
  `for` con `P.frontmatter`; no le abre nada al equipo.

Lo que el enunciado no preveía:

- **Dos lectores de `for`.** El guard y `context` leían `for` con parsers distintos. Con un BOM, el guard lo leía vacío
  y se la daba al equipo; con dos `for`, cada uno tomaba uno distinto; con un frontmatter ilegible, el guard caía al
  equipo. Las tres cosas las encontraron la segunda, la tercera y la cuarta revisión. Ahora el guard usa `HA.parse`,
  un `for` repetido es error de `check` como ya lo era un `status`, y un archivo ilegible no se le da al equipo.
- **`urgent` sin `for` en el `human/` de un equipo sigue siendo error.** Se mantuvo: `urgent` dispara una publicación
  inmediata, y se pide que diga a quién bloquea. El mensaje ahora nombra también al equipo.
- **El registro nuevo puede poner en rojo `check` en una instancia.** Una con un equipo y un rol del mismo nombre falla
  después de `upgrade`. El CHANGELOG dice qué hacer: renombrar uno de los dos.
- **Dos caminos que el equipo hereda de persona y rol.** A mano, el asignado puede editar el archivo entero y `sync`
  sólo publica el cambio de `status` (la asimetría del caso 625); ahora alcanza a todo el equipo. Y la copia en
  `archive/<fecha>/` de una acción de equipo vale lo que su ruta original, como ya valía para persona y rol.

Los relacionados: el 611 es el que introdujo `for` y `urgent`, y este caso lo extiende sin cambiar `urgent`. El 675 y el
677 son otros pedidos de la misma revisión de la web; el 677 sigue abierto y el 675 no lo toca este caso.

Probado:

- **Prueba de punta a punta** (`test/cli/tasks-human-team.test.js`), en un banco con dos máquinas, git real y el CLI, sin
  dobles. Ana publica cinco acciones y Beto las ve: `for: pagos` y sin `for` en `teams/pagos` como suyas, `for:
  aprueba` por su rol, la de `global` y la de otro equipo sin asignado. La carpeta personal de Ana no deriva equipo.
  Después Beto resuelve dos y `sync --now` las publica. Con el `publishable.js` de `main` ese último paso da rojo
  («el cierre salió»).
- **`check` en un banco real, con los dos motores, sobre el código final:**
  - `main`, exit 0: `⚠ … for «pagos» no es una persona ni un rol`.
  - rama, exit 1: `✗ … el equipo «aprueba» se llama igual que un rol` y `✗ … for está dos veces`; el aviso de
    `pagos` ya no está.
- **Mutaciones en una copia** (`ops copy`), 16 en total y 15 en rojo: H1-H8, P1, P2, B1, B2, R1, R2 y U1. H4 y H5 sobrevivieron
  la primera vez, y se agregaron los casos de la carpeta personal y de un `for` que le gana a la carpeta. P3 sobrevive
  y es equivalente: en esa rama el alcance es `teams/<t>` o `global`, y `'global'.slice(6)` es vacío.

**Sin probar:** nada de lo que el caso pide. Queda afuera, como decisión y no como hueco, lo que la web haga con un
`for` deducido: `context --json` no los distingue.

### Lista de cierre

1. hecho: línea de base: las dos pruebas nuevas en rojo antes del código (1 fail cada una), y la sonda de `humanLine`
   del caso sin «para vos» con `for: pagos`.
2. hecho: rama `fix/human-action-for-a-team`.
3. hecho: `tasks-human-team.test.js` y la prueba de `people.test.js` en rojo y después en verde; la de
   `publishable.test.js` en rojo contra el `publishable.js` de `main` (14 pass, 1 fail) y después en verde.
4. hecho: 16 mutaciones en la copia, todas en rojo salvo P3, equivalente. Cada tanda corrió en verde sobre las pruebas
   que mutaba antes de mutar; la copia no siguió los últimos cambios de `tasks-urgent.test.js`, que ninguna tanda usó.
   El contraste rehizo siete equivalentes (M1-M7), todas en rojo.
5. hecho: el aviso de `for «pagos»` ausente está asercionado (`doesNotMatch`) y visto en rojo con H2; la salida de
   `check` de antes y de después, lado a lado.
6. hecho: banco con dos máquinas y git real, sin dobles; lo viejo se fue: el aviso de `pagos` y el freno de `sync`.
7. no aplica: no depende de un modelo, un runner ni un sistema externo.
8. hecho: «Probado» enumera los caminos. La prueba de `check` se repitió sobre el código final.
9. hecho: dos máquinas, dos equipos (`pagos` y `envios`) y los tres alcances: equipo, global y carpeta personal.
10. hecho: dependientes revisados: `offboard`, `publishable` (reasignar y human-status), `urgent` y su mensaje en
    `tasks-urgent.test.js`, `archive` (un `for` repetido excluye la fila), autobuild y `claims`, que leen sólo `task`
    y `action`.
11. hecho: cuatro pasadas independientes. La primera encontró el freno de `publishable`; la segunda, el BOM; la
    tercera, el `for` repetido. La cuarta no encontró nada que impida entregar, y lo que dejó (el frontmatter
    ilegible) se cerró con su prueba y la mutación U1.
12. hecho: pasada de comentarios: se acortó el de la prueba de `people`, que repetía la razón de `people.js`, y el de
    `publishable.js` apunta al lector de `context` en vez de repetir el de `state.js`.
13. hecho: `npm run ci` con todo stageado y sin configuración global de git: exit 0, 2754 pass.
14. hecho: este cierre recorre el fix propuesto, la decisión, los tradeoffs y los relacionados (611, 675 y 677).
15. hecho: dice qué se corrió y qué devolvió, lo que el enunciado no preveía y su línea «Sin probar».
16. hecho: estado `resuelto` en los dos lugares, `resuelto-en: 0.125.0` y entrada en el CHANGELOG de 0.125.0.
