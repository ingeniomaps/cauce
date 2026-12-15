---
caso: 738
titulo: ops done en una sesión de línea corre check sin --by-line y sale con 1 por lo que otra línea tiene a medias
estado: resuelto
resuelto-en: 0.126.0
prioridad: media
version-detectada: 0.125.1
---

# 738 — `ops done --line b` cierra bien y sale en rojo por la línea `a`

**🟢 resuelto en 0.126.0** · detectado en 0.125.1 · prioridad **media**: es el problema de los casos 730 y 734 en otro consumidor de
`check`. Lo encontró el contraste del cierre de 734, el 2026-12-15.

## Resumen

Al final, `ops done` corre `check` sobre todo planning (`engine/cli/done.js` → `done`, la llamada a `VA.check`), y
`ops done --review` hace lo mismo (`engine/cli/done-review.js` → `closeReviewed`). Ninguno pasa `--by-line` ni la
línea, aunque el comando la recibe con `--line`. En una sesión de línea, lo que otra línea tiene a medias sale como
error y el comando termina con 1 después de haber escrito el cierre. La sesión ve un `done` en rojo que no puede
arreglar, que es lo que 730 sacó del fin de turno y 734 del cierre de `autobuild` y de las instrucciones.

## Reproducción

Banco `/var/tmp/cauce-run-737-codex` (dos líneas; la épica 001 de la `a` a medio cerrar), motor de `d2321787`. La
sesión de Codex de la línea `b` corrió `node ops/tools/ops.js done ops/planning restar-dos-numeros --fields … --line b`
(transcript `c737.jsonl` en el scratchpad de la sesión, 2026-12-15). Exit 1, con el cierre ya escrito:

```
✓ done/restar-dos-numeros.md
…
Commitealo con el estado de planning, en su rama de trabajo.
…
✗ roadmap/epic-001-cobros.md: active sin historias pendientes; debe cerrar
✗ BACKLOG reembolsar: no existe en epic-001

2 error(es), 3 advertencia(s)
```

Los dos `✗` son de la línea `a`. Las sesiones de Claude Code y Antigravity en bancos iguales corrieron el mismo
`ops done … --line b`; ninguna de las cuatro tocó lo de la `a`, y todas corrieron después `check --by-line --line b`
por su cuenta.

## Causa raíz

`VA.check` recibe un `cli` armado a mano que sólo contesta `--skip-roots` y `--closed`
(`engine/cli/done.js` → `done`, `engine/cli/done-review.js` → `closeReviewed`). `--by-line` y `--line` no le llegan,
así que `check` juzga todo como en una sesión sin línea.

## Fix propuesto

Que las dos llamadas contesten también `--by-line`, y `--line` con la línea del comando cuando la tiene. Sin línea
—la principal— `--by-line` juzga lo de la principal y lo que no es de nadie, que es lo que ya hace su fin de turno.
La prueba: un `done --line b` con la `a` a medio cerrar sale con 0 y los errores de la `a` como aviso; con `--line a`
sigue en rojo; y una sesión real de línea que cierra con `ops done`.

## Tradeoffs

- Sin `--line`, una sesión de línea que corra `ops done` vería lo suyo como aviso. El fin de turno (`planning-drift`,
  caso 730) la sigue frenando por la línea de la sesión.

## Contexto de descubrimiento

El contraste del cierre de 734, sobre las sesiones de Codex, Claude Code y Antigravity, el 2026-12-15.

## Relacionados

- 730 — el reparto por línea en el fin de turno.
- 734 — el mismo reparto en el cierre de `autobuild` y en las instrucciones.

## Cierre

- **El arreglo**: `closedCheck` en `engine/cli/done-review.js` es el `check` con que terminan `ops done`
  (`engine/cli/done.js` → `done`) y `ops done --reviewer` (`closeReviewed`). Además de `--closed` y `--skip-roots`,
  contesta `--by-line` y `--line` con la línea de la sesión, que sale de `LN.sessionLine`: la de `--line`, o la del id
  de runner de la línea. Lo de otra línea pasa a aviso («de la línea a, frena sólo a su sesión: …»), y lo de la propia
  sigue en rojo. Sin línea es la principal, que con `--by-line` juzga lo suyo y lo que no es de nadie, como su fin de
  turno. `template/planning/delivery/teamwork.md` suma `ops done` a lo que frena sólo por la propia línea.
- **La prueba**: `test/planning/line-findings.test.js`, «ops done de una línea no sale en rojo por lo que otra tiene a
  medias, y a la dueña la sigue frenando». `done restar --line b`, con la épica de la `a` a medio cerrar, sale con 0,
  con el aviso y sin `✗`. La principal, con `done sumar` sin línea, también sale con 0 y con el aviso. Después,
  `done anular --line a` sale con 1 y con `✗ roadmap/epic-001-cobros.md`.
- **Antes y después, sin modelo** (`repro738.sh` en el scratchpad de la sesión, banco `/var/tmp/cauce-run-739-done`, el
  mismo `ops done … --line b`). Con el motor de `d2321787` salió con 1 y los dos `✗` de la `a`. Con el motor de esta
  rama (`/var/tmp/cauce-engine-736`, `git archive` del índice sin `docs/`) salió con 0:

  ```
  ⚠ de la línea a, frena sólo a su sesión: roadmap/epic-001-cobros.md: active sin historias pendientes; debe cerrar (y 1 más)
  ✓ planning válido: 3 épica(s), 2 tarea(s) en cola, 2 terminada(s)
  exit=0
  ```

- **La sesión real** (Claude Code, USD 0,87, sesión `2cdc13f2…`, banco `/var/tmp/cauce-run-738-claude`, con la misma
  consigna y el mismo banco que las sesiones de la reproducción). Corrió
  `node tools/ops.js done planning restar-dos-numeros --fields … --line b` y en la transcripción quedó `EXIT=0`, con el
  aviso de la `a` y `✓ planning válido`. Los archivos de la `a` quedaron intactos (`sha256sum -c`: OK). No commiteó el
  cierre porque los guards frenaron el commit en `master` y el cambio de rama de la instancia compartida, igual que en
  las sesiones de la reproducción.
- **Tradeoffs**: el del caso queda más chico de lo que decía. Sin `--line`, la línea sale del id de runner, así que una
  sesión de línea con su id no necesita la bandera. Sólo una sesión de línea sin `--line` y sin id cierra como la
  principal, y ahí su fin de turno la sigue frenando por su línea, como dice el caso.

**Sin probar:** el reparto de `ops done --reviewer`. Llama a la misma `closedCheck`, pero ninguna prueba pasa por ahí
con líneas: devolverle el `check` viejo deja `done-reviewer.test.js` y las demás en verde (55 de 55). `--reviewer` es
de modo de tareas, donde las líneas son por persona, y la prueba que lo cuide es el caso 739. El caso pedía la sesión
real de `ops done`, y esa corrió. (El 739 agregó esa prueba y la sesión real de quien revisa.)

### Lista de cierre

1. hecho: la línea de base es `repro738.sh` con el motor de `d2321787`, exit 1 con los dos `✗` de la `a`
   (`baseline-738.txt` en el scratchpad).
2. hecho: en la rama `fix/730-check-by-line`, con 730, 734, 735, 736 y 737, porque es el mismo reparto en otro
   consumidor de `check`.
3. hecho: la prueba nueva, corrida sobre una copia de HEAD sin el arreglo, falló (exit 1 donde espera 0); con el
   arreglo pasa.
4. hecho: en una copia de `ops copy` corrida antes en verde, tres mutaciones en rojo:
   - quitar `flag === '--by-line' ||`;
   - fijar `line = ''`;
   - repartir sólo con línea (`flag === '--by-line' && !!line`), que rompe a la principal.

   Una sobrevivió: devolverle a `closeReviewed` el `check` viejo, y sale como caso 739. Todas se restauraron desde el
   respaldo y se compararon con `diff`.
5. hecho: quita el `✗` de lo ajeno en `ops done`, en una línea y en la principal. Las aserciones son
   `doesNotMatch(/✗/)` en el `done --line b`, roja sin el arreglo (punto 3), y el exit 0 de la principal, roja con la
   tercera mutación.
6. hecho: banco instalado sin dobles, antes y después, con el mismo comando (`repro738.sh`).
7. hecho: la sesión real de Claude Code cerró con `ops done … --line b` en verde.
8. hecho: lo corrido usa el motor congelado del índice después del último cambio de código de este caso. Después sólo
   cambiaron comentarios, nombres de pruebas y el CHANGELOG.
9. hecho: en la prueba, la línea `b` y la principal pasan, y la `a` sigue frenada.
10. hecho: el otro `VA.check` con un `cli` armado a mano es `ops init --install` (`engine/cli/ops.js`), donde todavía
    no hay líneas. El fin de turno (730) y el cierre de `autobuild` (734) corren `ops check --by-line` como
    subproceso, y el cierre de `autobuild` llama a `ops done`, así que hereda el arreglo. El comentario del bloque
    `--by-line` en `engine/cli/validate.js` decía que sólo el fin de turno reparte; ahora nombra también el cierre.
    `teamwork.md` nombraba el fin de turno y el cierre de `autobuild`, y ahora nombra también `ops done`.
11. hecho: dos revisiones independientes del código final, el 2026-12-15, por subagentes que no escribieron el cambio:
    nada que impida entregar. De la primera queda sin cambio pasar `asked.line` en vez de volver a calcular la línea:
    los dos llamadores ya cortaron con `fail` si había error, y el `|| ''` cae en la dirección estricta.
12. hecho: un comentario nuevo encabeza `closedCheck`, con el porqué y el caso. La prueba lleva el suyo, y el de
    `validate.js` se corrigió (punto 10).
13. hecho: `npm run ci` con todo stageado y sin la configuración global de git, 2858 de 2858, exit 0.
14. hecho: este cierre recorre el fix propuesto, la prueba que pedía (las dos líneas y la sesión real) y el tradeoff.
15. hecho: nombra lo corrido con su salida y lleva su línea `**Sin probar:**`.
16. hecho: `resuelto` con `resuelto-en: 0.126.0` en el frontmatter y en el encabezado; entrada en el CHANGELOG de
    0.126.0.
