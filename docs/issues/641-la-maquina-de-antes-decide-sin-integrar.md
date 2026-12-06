---
caso: 641
titulo: después de un --here, la máquina de antes sigue reservando y cerrando tareas del hito si no integró
estado: resuelto
resuelto-en: 0.125.0
prioridad: media
version-detectada: 0.125.0
---

# 641 — Después de un `--here`, la máquina de antes sigue reservando y cerrando si no integró

**🟢 resuelto en 0.125.0** · detectado en 0.125.0 · prioridad **media**: «un hito se trabaja desde una máquina a la vez» (casos 602
y 620) no se cumple en la máquina de antes mientras no corra `ops tasks sync`. Sube a alta si un equipo reporta dos
ramas de la misma tarea por esta vía.

## Resumen

`ops claim`, `ops done`, `ops release`, `ops worktree` y `ops review-take` deciden sobre el árbol de tareas que hay en
el disco, sin integrar antes. Tres daños:

1. Una persona pasa su hito a otra máquina con `--here`. En la máquina de antes, sin `sync`, `claim <tarea>` reserva y
   `done` cierra; la publicación siguiente lleva al remoto una reserva con la máquina que ya no tiene el hito.
2. `claim` de una tarea cuya dependencia acaba de cerrar otra persona se niega con «todavía no está en DONE» hasta que
   alguien corra `sync` a mano.
3. Quien lidera, sin integrar, recibe de `release` «no está reclamado por nadie» sobre un hito que otra persona ya
   reclamó en el remoto. Y `/autobuild --role review --task` para porque `review-take` no ve la reserva que pasó a
   Review hace un minuto: bajo `autobuild` la integración es cada 10 minutos (caso 622).

## Reproducción

Dos máquinas de ana sobre el mismo remoto (`test/support/tasks-bench.js`, `machines`), con el hito de equipo
`ana.cobros` y las tareas `cobrar` y `reembolsar`:

```
m1$ ops claim planning cobrar
m2$ ops tasks sync . && ops claim planning ana.cobros --here
m1$ CAUCE_RUNNER=r3 ops claim planning reembolsar      # sin sync
m1$ ops done planning cobrar --fields campos.txt       # sin sync
m1$ ops tasks sync . --now
```

## Síntoma

Con el motor de `7252d362` (`fix/ab-before.out` en el scratchpad de la sesión):

```
m1 claim reembolsar (sin sync, otro runner) → exit 0
    ✓ reembolsar tomada por ana
m1 done cobrar (sin sync) → exit 0
    ✓ ../acme-ops-tasks/done/cobrar.md
m1 sync --now → exit 0
    ✓ publicado en el árbol de tareas: <sha>, 3 ruta(s)
remoto: reserva de reembolsar sí, done/cobrar sí
```

El remoto queda con el reclamo del hito en la máquina 2 y una reserva hecha desde la 1.

## Causa raíz

En `7252d362`: `engine/cli/claims.js:26` y `engine/cli/done.js:146` leen `ST.snapshot(root)` sin integrar;
`done` integraba recién dentro de `publishClosed` (`done.js:109`), después de haber decidido. `V.elsewhere` (la comprobación de la
máquina) compara contra el reclamo del disco, que en la máquina de antes todavía dice que el hito es suyo.
`engine/planning/publishable.js` no compara la `machine` de una reserva con la del reclamo de su hito, así que `sync`
la publica.

## Fix propuesto

Integrar antes de decidir. Una función en `engine/cli/tasks-fresh.js` que llama a `freshen` sin intervalo y, si no
pudo integrar, avisa por stderr que se decide con lo local; la llaman `claim` (no con `--here`, que ya integra al
publicar), `release`, `done`, `worktree` y `review-take` antes de leer el estado.

No se toca `publishable.js`: negar la publicación de una reserva hecha desde otra máquina dejaría retenido lo que la
persona reservó sin red, que es legítimo hasta que integra.

## Tradeoffs

- Cada uno de esos comandos suma una bajada del remoto: hasta 2 s de espera corta (`SHORT_WAIT`), y con la red colgada
  el tope de `freshen`. Sin la clave `tasks` no cambia nada: `freshen` devuelve `off`.
- Sin red, la ventana sigue abierta: se decide con lo local y se dice. Cerrarla exigiría negar el trabajo sin red, que
  el plan descarta (sección 8).
- Las pruebas que ejercían «perder al integrar» dependían de que `claim` no integrara: hay que rehacerlas para que la
  otra persona publique entre la integración y la publicación, que es la única ventana que queda.
- `release` de un hito que otra máquina propia ya soltó deja de contestar «ya estaba soltado» (exit 0) y contesta lo
  que contesta con el árbol al día: que no está tomado (exit 2).

## Contexto de descubrimiento

Prueba de punta a punta del modo de tareas del 2026-12-04 (caso 640), banco B, caminos 3x.1 y 3x.2; el daño 2 y el 3
son sus dudosos 2.8 y 4.7, y la parada de la revisión salió en la corrida real con modelo (R3).

## Relacionados

- 602 y 620: un hito, una máquina. 622: la integración bajo `autobuild`. 640: la corrida que lo encontró.

## Cierre

Construido en `feat/large-teams` sobre `7252d362` el 2026-12-04, en la misma tanda que los casos 640 a 645: un
constructor y tres pasadas de revisión para el grupo, un cierre por caso. La evidencia está en el scratchpad de la
sesión, en `fix/`: `ab.js` (el guion por el CLI real), `ab-before.out` (motor de `7252d362`), `ab-after.out` (versión
final), `ab-sidebyside.diff`, `mutate.sh` y `mutate-final.out` (27 mutaciones en una copia de `ops copy`, todas en
rojo), `review1.md` a `review5.md`, `contrast1.md` (el contraste de estos cierres) y `ci6.out` (la puerta).

- **Fix.** Hecho: `current(instance)` en `engine/cli/tasks-fresh.js` integra y, si no pudo, avisa por stderr. La
  llaman `claim` (no con `--here`), `release`, `done`, `worktree` y `review-take`. **Distinto en una cosa:** el caso
  listaba cinco comandos y el primer diff sumó `ops review`; la mutación mostró que ahí no decidía nada —`review` publica
  en el momento, y esa publicación integra— y se quitó (`engine/cli/review.js` queda igual a la base).
- **Fix, `publishable.js`.** Decidido que no, como dice el caso: no se toca.
- **Daño 1 (la máquina de antes).** Hecho. `ab-after.out`: `claim reembolsar` y `done cobrar` desde la máquina de antes,
  sin `sync`, salen con 1 y la negativa de «una máquina a la vez»; el remoto no recibe ni la reserva ni el cierre.
- **Daño 2 (la dependencia recién cerrada).** Hecho: prueba «claim ve la dependencia que otra persona acaba de cerrar».
- **Daño 3 (`release` de quien lidera, `review-take`).** Hecho: pruebas «quien lidera sin integrar…» y «review-take ve
  la reserva que pasó a Review sin que quien revisa haya integrado».
- **Tradeoff, el costo.** Medido leyendo `freshen` e `integrate` (revisión 1, punto 15): sin clave, sin árbol o en una
  línea vieja devuelve `off` sin salida; con el candado tomado espera 2 s y avisa; sin red, hasta 15 s en sidecar y 30 s
  en embebido, y avisa. `claim` y `done` integran dos veces —acá y al publicar—: un fetch más.
- **Tradeoff, sin red.** Hecho como dice: decide con lo local y lo dice una vez (prueba «sin red deciden…»).
- **Tradeoff, las pruebas de «perder al integrar».** Hecho: `publishedAfterFirstFetch` en
  `test/support/tasks-bench.js` hace que la otra persona publique apenas contesta la primera bajada; lo usan tres
  pruebas de `claims-tree.test.js` y una de `done-reviewer.test.js`. Es el único doble del cambio, y dice por qué
  existe. La tercera de `claims-tree` la pidió el contraste: «ya estaba soltado en el árbol integrado» tenía dos pruebas
  en la base, las dos pasaron a la negativa común y la rama quedó sin ninguna; se repuso con la carrera. Y la puerta
  mostró lo mismo en número: el piso de `claims-tree.js` bajó de 79 % a 75 % de ramas. Se repusieron con la carrera
  «…lo pierde al publicar» (`claims-machine.test.js`), las dos de quien suelta tarde y los caminos sin red y «soltalo
  desde allá» (`claims-lead.test.js`); el archivo quedó en 79 %.
- **Tradeoff, `release` de lo ya soltado.** Hecho: sale con 2, con «no está tomada por nadie» en
  `claims-lead.test.js` y «no está reclamado por nadie» en `claims-machine.test.js`. Y cambió una tercera aserción de
  `claims-machine.test.js` por lo mismo: soltar un hito ajeno contesta «lo suelta quien lo reclamó».
- **Prioridad.** La condición de escalada —dos ramas de la misma tarea por esta vía— queda sin camino con red; sin red
  sigue abierta y dicha.

Lo que el enunciado no preveía:

- `done` integraba dentro de `publishClosed` y avisaba «se buscó quién espera en el árbol de esta máquina». Esa
  integración se quitó porque ahora ocurre al entrar; el aviso es el de `current`, una vez
  (`done-fresh.test.js`, y la aserción de «una sola vez» en `claims-fresh.test.js`).
- Bajo `autobuild`, la sesión de revisión de la corrida real tuvo que correr `ops tasks sync` a mano antes de
  `review-take` (R3 del 640): con este cambio no hace falta.

Lo que se corrió: `ab.js` contra los dos motores (arriba); las pruebas nuevas vistas en rojo con el motor sin el arreglo
(`git stash` de `engine/`: 4 de 4 en rojo, `fix/red.txt`) y en verde con él; `mutate-final.out`: quitar `current` de
`claim`, `done`, `worktree`, `release` o `review-take`, callar su aviso, o no reconocer lo ya soltado tras la carrera,
pone en rojo su prueba —en la primera pasada
`done` y `worktree` sobrevivían porque la prueba los corría después de un `claim` que ya había integrado, y se separó un
banco por comando—.

**Sin probar:** el costo en segundos contra un remoto real por red (se leyó el tope, no se midió); una sesión con
modelo que revise sin el `sync` a mano.

### Lista de cierre

1. hecho: `fix/ab-before.out`, bloque 641, con el motor de `7252d362`: `claim` y `done` salen con 0 y el remoto recibe la reserva.
2. hecho: `feat/large-teams`, la rama del plan de equipos grandes (PR #1082), no `main`.
3. hecho: `test/cli/claims-fresh.test.js` y la última de `review-take.test.js`, en rojo sin `engine/` y en verde con él.
4. hecho: siete mutaciones del 641 en `fix/mutate-final.out`, todas rojas; las dos que sobrevivieron en la primera pasada se contestaron separando un banco por comando.
5. hecho: lo que se quita es la integración dentro de `publishClosed` y su aviso. Antes y después de `done` sin red, por la sonda del contraste: una línea «se buscó quién espera…» con el motor de antes, una sola «se decide con el árbol de tareas de esta máquina» con el actual; la aserción de «una vez» no tiene un rojo registrado.
6. hecho: `ab.js` por el CLI real, sin dobles, dos máquinas sobre un remoto; se midió que la reserva y el cierre de la máquina de antes ya no llegan al remoto.
7. no aplica: no depende de un modelo; lo de `autobuild` (R3) es el mismo `review-take`, probado por el CLI.
8. hecho: con red corrieron `claim`, `done`, `worktree`, `release` y `review-take`; sin red, `claim` y `done`; la carrera, `claim`, `done --reviewer` y `release`. No corrieron `worktree`, `release` ni `review-take` sin red, ni el modo embebido de punta a punta (`current` no distingue el modo).
9. hecho: los bancos de las pruebas y de `ab.js` llevan dos máquinas, dos personas y, donde decide el runner, dos ids (`r1`/`r2`/`r3`, `b1`/`b2`).
10. hecho: tres pruebas que dependían de que `claim` y `done` no integraran, el aviso viejo de `done`, el encabezado de `tasks-fresh.js` y de `review-take.js`, y la guía (`tasks.md`, «Cuándo se publica»).
11. hecho: cinco pasadas independientes (`fix/review1.md` a `review5.md`), cada una sobre lo que cambió tras la anterior; las tres últimas, sin nada que impida entregar.
12. hecho: los comentarios que agrega el diff, uno por uno (listados con `git diff | grep "^+ *//"`); las revisiones 1 y 2 marcaron cinco viejos o duplicados y se corrigieron.
13. hecho: `npm run ci` sobre la versión final, con lo nuevo stageado: 2584 pruebas, 0 en rojo, 193 archivos en su piso de cobertura (`fix/ci6.out`).
14. hecho: arriba, por Fix, los tres daños del Resumen, los cuatro Tradeoffs y la Prioridad.
15. hecho: nombra qué corrió y qué devolvió, lo no previsto y la línea «Sin probar».
16. hecho: `resuelto` en el frontmatter y en el encabezado, `resuelto-en: 0.125.0`, y la entrada en 0.125.0 del CHANGELOG nombra el caso.
