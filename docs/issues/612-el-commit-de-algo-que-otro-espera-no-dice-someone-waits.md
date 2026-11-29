---
caso: 612
titulo: el commit de algo que otra persona espera no dice (someone waits)
estado: abierto
prioridad: baja
version-detectada: 0.125.0
---

# 612 — `publish <persona>: …` sale igual cuando alguien espera y cuando no, y el historial del árbol no se puede releer

**🔴 abierto** · detectado en 0.125.0 · prioridad **baja**: es «el mensaje que dice qué publica» del punto 8 de la fase 1c
(`docs/plans/large-teams.md:625-627`; §8, `:446-447`). No frena nada, y tiene que estar antes del piloto por una sola
razón: el historial del árbol no se compacta nunca (§8, `:489-491`), así que un formato a medias se queda para siempre en
el `git log`. Es la razón por la que el 598 adoptó el formato entero menos el sufijo (su decisión 1).

## Resumen

§8 dice que el mensaje lleva `(someone waits)` cuando el commit es inmediato porque otra persona espera. Hoy un cierre
esperado sale como `publish ana: 1 done`, igual que un `--now` a pedido. El 598 lo dejó así a propósito y el 593 no lo
adelantó: el sufijo lo suma esta fase.

## Reproducción

Banco de dos máquinas, receta de `test/support/tasks-bench.js`, `HEAD` `a3ff0210` (la base común del 610). `beto`
publica `people/beto/backlog/suyo.md` con `facturar (depende: sumar)`. `ana` integra, toma `sumar` y la cierra.

## Síntoma

```
$ ana: ops done sumar (beto espera)
✓ ../acme-ops-tasks/done/sumar.md
✓ ../acme-ops-tasks/people/ana/claims/sumar.md (reclamo soltado)
✓ facturar (beto) espera sumar: se publicó en el momento
✓ publicado en el árbol de tareas: 4c7e55db, 1 ruta(s)
…
último commit del bare: publish ana: 1 done
```

Y uno a pedido, en la misma corrida: `publish ana: 1 note`. Los dos tienen la misma forma.

## Causa raíz

`engine/cli/tasks-publish.js:220-230` (`message`): `reason` sólo cambia el mensaje cuando es `claim` y hay un reclamo
creado (`:223`). `waits` y `now` caen en el mismo `publish ${me}: …` (`:229`). La prueba que lo fija es
`test/cli/tasks-publish.test.js:211-229`, «cada reason da su mensaje»: con `waits` espera `publish ana: 1 claim`.

## Fix propuesto

- `reason: 'waits'` suma ` (someone waits)` al final: `publish ana: 1 done (someone waits)`. Lo usan:
  - el `done` que alguien espera (593);
  - el cierre de quien revisa (601);
  - **el paso a Review** (`engine/cli/review.js:78`, `reason: 'waits'`, caso 601);
  - la `urgent` (611).
- `reason: 'closing'` (610) suma ` (day close)` (decisión 1). `now` queda sin sufijo. `claim` queda
  `claim <hito>… (<persona>)`.
- Lo cambian, con su prueba:
  - la de las razones, `tasks-publish.test.js:221-223`;
  - las de `done-waits.test.js:63` y `:108`, que hoy esperan `publish ana: 1 done` de un cierre esperado;
  - la de `test/cli/done-reviewer.test.js:68`, que compara exacto `'publish ana: 1 reservation'` del paso a Review.
    La de `:156` usa un regex anclado al principio y no se rompe.

**Mutaciones declaradas (R29):** quitar el sufijo pone roja «un cierre que beto espera sale con (someone waits)», y
ponérselo también a `now` pone roja «un --now a pedido sale sin sufijo». Quitar ` (day close)` pone
roja «el cierre del día sale con (day close)».

Nadie lee los mensajes del árbol para decidir algo. El 613, el conteo de commits por persona, los va a leer, y por eso
la forma tiene que quedar fija antes que él.

## Decisiones

1. **Decidido el 2026-11-29: el cierre del día lleva ` (day close)`, y lo pedido a mano queda sin sufijo.** Así cada
   forma de §8 tiene un mensaje propio, y el 613 puede decir cuántos commits de una persona fueron a pedido, que es la
   señal de quién dispara de más. El historial no se compacta, así que se fijó antes de construir:
   - `publish ana: 3 notes, 1 done (day close)`: el cierre del día;
   - `publish ana: 1 done (someone waits)`: alguien espera;
   - `publish ana: 1 note`: a pedido;
   - `claim ana.cobros (ana)`: un reclamo.

## Tradeoffs

- **Commits ya publicados** en un árbol de prueba quedan sin sufijo. No hay instancias con el modo prendido fuera de los
  bancos, así que no hay historial que corregir.
- **Retroceso**: ninguno fuera del texto. Se comprueba con las tres pruebas de arriba, cambiadas y vistas en rojo antes
  de cambiar `message`.

## Contexto de descubrimiento

Redacción de los casos de la fase 1c, 2026-11-29, sobre `a3ff0210`.

## Relacionados

- 598, decisión 1: el formato y por qué el sufijo esperó a esta fase.
- 593 y 601, que publican con `waits`; 611, la `urgent`, que también.
- 613, que cuenta los commits leyendo este formato.
