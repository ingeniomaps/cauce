---
caso: 642
titulo: el cierre del día que el sync del hook no pudo integrar no deja rastro, y context no lo dice
estado: resuelto
resuelto-en: 0.125.0
prioridad: media
version-detectada: 0.125.0
---

# 642 — El cierre del día que el sync del hook no pudo integrar no deja rastro

**🟢 resuelto en 0.125.0** · detectado en 0.125.0 · prioridad **media**: el cierre del día no sale y nadie lo dice hasta que la línea
`LOCAL` avisa, pasado más de un día.

## Resumen

El hook de fin de sesión lanza `ops tasks sync --background` despegado (caso 615), y lo que devuelve queda en
`cauce-sync.background` para que `ops context` lo muestre como `SYNC`. Si ese sync no pudo integrar —sin red—, pasada la
hora de cierre y con algo propio pendiente, no guarda ningún resultado: con la red de vuelta, `context` integra bien, no
muestra `ÁRBOL` ni `SYNC`, y el cierre de hoy no salió.

## Reproducción

Una máquina con `closing: "00:00"`, una nota propia sin publicar y el remoto fuera de alcance:

```
$ ops tasks sync . --background        # sin red
$ ops context planning --sync-every 1s # con la red de vuelta
```

## Síntoma

Con el motor de `7252d362` (`fix/ab-before.out`):

```
m1 sync --background (sin red) → exit 1
    ops tasks sync: sin red: no se pudo traer tasks de origin: …
m1 context (con red) → exit 0
    WAITING teams/pagos: 1 hito, 2 tareas sin reclamar — …
    WIP    idle
remoto: la nota no
```

Ninguna línea `SYNC`.

## Causa raíz

En `7252d362`, `engine/cli/tasks-state.js:242-245`: `settleBackground` sin `published` ni `error` guarda sólo
`finished` y conserva el `result` anterior; `:259-260`, `backgroundLines` arma la línea sólo desde `result`. Y
`engine/cli/tasks-closing.js` no llega a decidir si tocaba el cierre cuando la integración no salió `current` ni
`integrated`.

## Fix propuesto

En `closing()`, con `--background`: si no integró, pasó la hora de cierre y esta máquina no cerró hoy, marcar el
cierre como perdido, y que `settleBackground` guarde un `result` de cierre no publicado con la causa de la integración.
`backgroundLines` ya lo muestra sólo mientras haya algo propio pendiente, y ya lo calla cuando algo propio sale.

## Tradeoffs

- No se sabe qué habría salido: sin integrar no se calcula `outgoing`. La línea dice que el cierre no se publicó, no
  qué llevaba; si no hay nada pendiente, `backgroundLines` no la muestra.
- Antes de la hora de cierre no deja nada: un fin de sesión sin red a media mañana no es un cierre perdido.
- Pisa el `result` anterior. Si era un error de firma más útil, se pierde; el siguiente sync lo vuelve a producir.

## Contexto de descubrimiento

Prueba de punta a punta del 2026-12-04 (caso 640), banco C, camino 9c.

## Relacionados

- 615: el sync despegado y su registro. 610: el cierre del día. 640: la corrida que lo encontró.

## Cierre

Construido en `feat/large-teams` sobre `7252d362` el 2026-12-04, en la misma tanda que los casos 640 a 645: un
constructor y tres pasadas de revisión para el grupo, un cierre por caso. La evidencia está en el scratchpad de la
sesión, en `fix/`: `ab.js` (el guion por el CLI real), `ab-before.out` (motor de `7252d362`), `ab-after.out` (versión
final), `ab-sidebyside.diff`, `mutate.sh` y `mutate-final.out` (27 mutaciones en una copia de `ops copy`, todas en
rojo), `review1.md` a `review5.md`, `contrast1.md` (el contraste de estos cierres) y `ci6.out` (la puerta).

- **Fix.** Hecho: `closing()` marca `missed` cuando el sync despegado no integró, pasó la hora de cierre y la máquina no
  cerró hoy (`engine/cli/tasks-closing.js`), y `settleBackground` guarda un `result` de cierre con la causa
  (`engine/cli/tasks-state.js`). `backgroundLines` no cambió. **Distinto en una cosa:** el `result` no lleva el campo
  `unintegrated` que el caso proponía. El contraste mostró que nadie lo leía —lo usaba una rama que la mutación ya había
  sacado— y se quitó: la causa va en `outcome` y `reason`.
- **Síntoma.** `ab-after.out`: con la red de vuelta, `context` muestra `SYNC   el cierre de las 16:19 no se publicó: sin
  red; corré ops tasks sync --now`, sin línea `ÁRBOL`.
- **Tradeoff, no se sabe qué habría salido.** Como dice: la línea no nombra rutas, y sin nada pendiente no sale.
- **Tradeoff, antes de la hora.** Hecho: prueba «antes de la hora de cierre, un sync despegado sin red no deja ningún
  aviso de cierre».
- **Tradeoff, pisa el `result` anterior.** Se probó no pisarlo y se deshizo: la revisión 1 lo anotó como menor, se
  agregó una guarda, y la revisión 2 mostró con una sonda que esa guarda callaba el cierre perdido después de una
  publicación sana de la mañana o de un fallo ya superado, que es el defecto de este caso. Queda pisando siempre, con la
  aserción que lo fija en `tasks-launch.test.js`. Lo que cuesta, anotado por la revisión 3: tras una firma fallida la
  línea pasa a decir «sin red», y un aviso de más de 3 commits de la mañana deja de salir si el `missed` no tiene nada
  pendiente. Y un despegado que no consigue el candado pasada la hora también cuenta como cierre perdido, con «otro ops
  tasks sync tiene el candado»: se calla cuando ese otro publica.

Lo que el enunciado no preveía:

- El primer diff borraba el `unintegrated` cuando un sync sano posterior no publicaba. La mutación sobrevivió: lo borra
  la publicación, no esa rama, y se quitó. Consecuencia anotada (revisión 2, punto 6): si el sync sano siguiente queda
  frenado por un commit a mano, la línea sigue diciendo «sin red»; el consejo que da —`sync --now`— lleva a la causa.

Lo que se corrió: `ab.js` (arriba); las dos pruebas nuevas de `tasks-launch.test.js`, la primera en rojo sin `engine/`;
`mutate-final.out`: no marcar `missed`, marcarlo antes de la hora o no pisar un resultado anterior ponen rojo.

**Sin probar:** el hook real de fin de sesión de un runner sin red (se corrió `ops tasks sync --background`, que es lo
que el hook lanza); la línea al día siguiente, con el cierre perdido de ayer; el candado tomado pasada la hora, que
cuenta como cierre perdido (la revisión 3 lo leyó, no corrió).

### Lista de cierre

1. hecho: `fix/ab-before.out`, bloque 642: `context` sin `SYNC` con la red de vuelta.
2. hecho: `feat/large-teams`, la rama del plan de equipos grandes (PR #1082), no `main`.
3. hecho: «un cierre despegado que no pudo integrar lo dice context…», en rojo sin `engine/` y en verde con él.
4. hecho: tres mutaciones del 642 en `fix/mutate-final.out`, rojas; la que sobrevivió en la primera pasada mostró una rama inobservable, que se quitó con el campo que sólo ella leía.
5. hecho: reemplaza el `result` anterior, y lo que se pierde está dicho arriba; la mutación que no lo pisa pone roja la aserción («642 no pisa un resultado anterior»).
6. hecho: `ab.js` por el CLI real, con el remoto fuera de alcance de verdad (renombrado) y de vuelta.
7. no aplica: no depende de un modelo.
8. hecho: corrieron pasada la hora sin red, antes de la hora sin red, y el sync sano posterior que publica; no corrió el hook de un runner ni el día siguiente.
9. hecho: los bancos de las pruebas y de `ab.js` llevan dos máquinas, dos personas y, donde decide el runner, dos ids (`r1`/`r2`/`r3`, `b1`/`b2`).
10. hecho: quien lee `result` es `backgroundLines`, sondeado por las revisiones 2 y 3 con los escenarios de mañana y tarde; el encabezado de `settleBackground` se corrigió.
11. hecho: cinco pasadas independientes (`fix/review1.md` a `review5.md`), cada una sobre lo que cambió tras la anterior; las tres últimas, sin nada que impida entregar.
12. hecho: los comentarios que agrega el diff, uno por uno (listados con `git diff | grep "^+ *//"`); las revisiones 1 y 2 marcaron cinco viejos o duplicados y se corrigieron.
13. hecho: `npm run ci` sobre la versión final, con lo nuevo stageado: 2584 pruebas, 0 en rojo, 193 archivos en su piso de cobertura (`fix/ci6.out`).
14. hecho: arriba, por Fix, Síntoma y los tres Tradeoffs.
15. hecho: nombra qué corrió y qué devolvió, lo no previsto y la línea «Sin probar».
16. hecho: `resuelto` en el frontmatter y en el encabezado, `resuelto-en: 0.125.0`, y la entrada en 0.125.0 del CHANGELOG nombra el caso.
