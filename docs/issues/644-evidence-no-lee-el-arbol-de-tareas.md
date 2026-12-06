---
caso: 644
titulo: ops evidence no lee el árbol de tareas
estado: resuelto
resuelto-en: 0.125.0
prioridad: baja
version-detectada: 0.125.0
---

# 644 — `ops evidence` no lee el árbol de tareas

**🟢 resuelto en 0.125.0** · detectado en 0.125.0 · prioridad **baja**: es un comando de consulta, y la entrada existe.

## Resumen

Con el modo de tareas, una tarea cerrada tiene su entrada en el `done/` del árbol hasta que el hito se consolida.
`ops evidence <planning> --task <tarea>` busca sólo en el `done/` de ops y contesta que la entrada no existe.

## Reproducción

```
$ ops claim planning cobrar && ops done planning cobrar --fields campos.txt
$ ops evidence planning --task cobrar
```

## Síntoma

Con el motor de `7252d362` (`fix/ab-before.out`):

```
m1 evidence --task cobrar → exit 2
    DONE no tiene la entrada cobrar
```

## Causa raíz

En `7252d362`, `engine/cli/evidence.js:27`: `P.readDone(root).entries`. Los demás comandos leen la vista compuesta
(`V.done(V.of(root))`, `engine/planning/view.js:185`), que suma el `done/` del árbol y lo archivado.

## Fix propuesto

Leer `V.done(V.of(root)).entries`. Sin la clave `tasks`, la vista devuelve lo de ops.

## Tradeoffs

- Sin `--task`, «la más reciente» pasa a elegirse entre ops, el árbol y lo archivado, por `fecha:`.
- Una entrada que está en ops y en el árbol cuenta una vez, la de ops (`view.js:183-184`).

## Contexto de descubrimiento

Corrida real con modelo del 2026-12-04 (caso 640, R2): la sesión de revisión lo corrió sobre `restar` recién cerrada.

## Relacionados

- 604: la vista compuesta de `done/`. 640: la corrida.

## Cierre

Construido en `feat/large-teams` sobre `7252d362` el 2026-12-04, en la misma tanda que los casos 640 a 645: un
constructor y tres pasadas de revisión para el grupo, un cierre por caso. La evidencia está en el scratchpad de la
sesión, en `fix/`: `ab.js` (el guion por el CLI real), `ab-before.out` (motor de `7252d362`), `ab-after.out` (versión
final), `ab-sidebyside.diff`, `mutate.sh` y `mutate-final.out` (27 mutaciones en una copia de `ops copy`, todas en
rojo), `review1.md` a `review5.md`, `contrast1.md` (el contraste de estos cierres) y `ci6.out` (la puerta).

- **Fix.** Hecho: `engine/cli/evidence.js` lee `V.done(V.of(root)).entries`.
- **Síntoma.** `ab-after.out`: `evidence --task cobrar` sale con 0 y `TAREA  cobrar`.
- **Tradeoff, «la más reciente».** Hecho: sin `--task` devuelve la del árbol (aserción en la prueba).
- **Tradeoff, la entrada duplicada.** No cambia: la resuelve `V.done`, que ya lo hacía para los demás comandos.

Lo que se corrió: `ab.js` (arriba); la prueba «ops evidence encuentra la entrada cerrada en el árbol de tareas, y dice la
que no existe», en rojo sin el cambio de `evidence.js`; `mutate-final.out`: volver a leer sólo ops la pone roja.

**Sin probar:** una entrada con `tests:` que rastree criterios contra un repositorio de producto (la del banco dice
`n/a`); una entrada ya archivada; «la más reciente» eligiendo entre ops y el árbol (corrió con una sola fuente); la
misma entrada en los dos lados.

### Lista de cierre

1. hecho: `fix/ab-before.out`, bloque 644: exit 2, «DONE no tiene la entrada cobrar».
2. hecho: `feat/large-teams`, la rama del plan de equipos grandes (PR #1082), no `main`.
3. hecho: la prueba de `claims-fresh.test.js`, en rojo con `evidence.js` de la base y en verde con el cambio.
4. hecho: una mutación en `fix/mutate-final.out`, roja.
5. hecho: cambia de dónde lee; antes y después lado a lado en `ab-sidebyside.diff`, y sin la clave `tasks` la vista devuelve lo de ops (`engine/planning/view.js`, `done`: sin árbol devuelve `readDone` de ops).
6. hecho: `ab.js` por el CLI real.
7. no aplica: no depende de un modelo.
8. hecho: corrieron con `--task`, sin `--task` y con una tarea que no existe; no corrieron una entrada con criterios rastreados ni una archivada.
9. hecho: los bancos de las pruebas y de `ab.js` llevan dos máquinas, dos personas y, donde decide el runner, dos ids (`r1`/`r2`/`r3`, `b1`/`b2`).
10. hecho: `evidence.js` no tiene otros llamadores; el `require` del parser quedó sin uso y se quitó.
11. hecho: cinco pasadas independientes (`fix/review1.md` a `review5.md`), cada una sobre lo que cambió tras la anterior; las tres últimas, sin nada que impida entregar.
12. hecho: los comentarios que agrega el diff, uno por uno (listados con `git diff | grep "^+ *//"`); las revisiones 1 y 2 marcaron cinco viejos o duplicados y se corrigieron.
13. hecho: `npm run ci` sobre la versión final, con lo nuevo stageado: 2584 pruebas, 0 en rojo, 193 archivos en su piso de cobertura (`fix/ci6.out`).
14. hecho: arriba, por Fix, Síntoma y los dos Tradeoffs.
15. hecho: nombra qué corrió y qué devolvió y la línea «Sin probar».
16. hecho: `resuelto` en el frontmatter y en el encabezado, `resuelto-en: 0.125.0`, y la entrada en 0.125.0 del CHANGELOG nombra el caso.
