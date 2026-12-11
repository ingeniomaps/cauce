---
caso: 716
titulo: ops learn --applied sella como aplicada una propuesta ya archivada, también la no aplicada del 632
estado: abierto
prioridad: baja
version-detectada: 0.125.1
---

# 716 — `ops learn --applied` sella como aplicada una propuesta ya archivada

**🔴 abierto** · detectado en 0.125.1 · prioridad **baja**: pide que una persona corra `--applied` sobre algo que ella
misma, u otra, archivó. Ningún recorrido lo dicta: `agent-promote` lo dicta sólo después de su corte de archivadas. Sube
a **media** si un recorrido o un workflow empieza a dictar `learn --flow --applied`, porque ahí ya no hay nadie que
mire el estado antes.

## Resumen

`seal()` no mira si la propuesta está archivada. Sobre una archivada, `ops learn <cargo|recorrido> [--flow] --applied`
sale con exit 0 y deja el documento contradictorio: `status: applied` en el frontmatter y «- Estado: archivada» y
«- Motivo: …» en el cuerpo. Para un recorrido suma además una fila «aplicada» en `HISTORY.md`, debajo de la «no aplicada»
o la «descartada».

Pasa con las tres archivadas:

- **la no aplicada del caso 632**: firmada, aplicada, revertida porque su condición falló. Volver a sellarla dice que
  está aplicada justo lo que se revirtió;
- **la descartada**, que nadie firmó. La puerta «todavía no la decidió nadie» (`learning-seal.js:58-65`) no la frena,
  porque `archive` ya le escribió un responsable (`:209`, `:232`), que es quien la archivó y no quien la aprobó;
- con `--agent` (un cargo) pasa igual. No escribe fila, porque para un cargo la escribe `agent-promote`.

Y tiene una consecuencia que no se ve en el documento. `discardedProposals` (`engine/agents/learning-files.js:196-203`)
sólo lee las que tienen `status: archived`, así que la propuesta sale de lo que el informe siguiente recibe como
«ya descartado» o «no aplicada». El hallazgo que se había cerrado vuelve a recomendarse.

Es anterior al 632: con una descartada común pasa lo mismo en 0.125.1, y según la prueba de punta a punta también en
0.124.0. Lo que el 632 agrega es el camino sobre una firmada que se declaró no aplicada. Su CHANGELOG promete la negativa
sólo para `agent-promote`, y un recorrido no pasa por `agent-promote`: su aplicación es este `--applied`.

## Reproducción

Banco con el paquete publicado (`npm install @ingeniomaps/cauce@0.125.1` en `$B/pkg`, con `B=/var/tmp/cauce-case-716`). El
paquete se enlaza en `node_modules/` de la instancia para que `agents fork` encuentre el catálogo:

    ops init $B/acme-ops --name acme --mode sidecar --no-install && cd $B/acme-ops && git init -b main
    cp -r $E/flows/system/change-review flows/revision-pagos      # slug cambiado en flow.json
    ops agents fork product-manager .
    # learning/proposals/2026-11.md en los dos: status: proposed, «Cambio propuesto» con texto, «Evaluación» que nombra
    # un caso del sujeto, y «Aprobación humana» con Estado: aprobada, Responsable: @quien, Fecha: 2026-12-01
    git commit
    export CAUCE_OWNER=@quien
    ops learn revision-pagos --flow --archived --not-applied --case 02-the-dissent --period 2026-11 --reason "…"
    ops learn revision-pagos --flow --applied --period 2026-11
    ops learn product-manager --archived --not-applied --case 01-unsupported-feature --period 2026-11 --reason "…"
    ops learn product-manager --applied --period 2026-11

## Síntoma

Recorrido, archivada como no aplicada:

    $ ops learn revision-pagos --flow --archived --not-applied --case 02-the-dissent --period 2026-11 --reason "la re-corrida perdió el disenso"
    ✓ flows/revision-pagos/learning/proposals/2026-11.md queda archivada: no aplicada — `02-the-dissent` no cumplió …
    exit=0
    $ ops learn revision-pagos --flow --applied --period 2026-11
    ✓ flows/revision-pagos/learning/proposals/2026-11.md queda aplicada: no se vuelve a aplicar
    exit=0
    4:status: applied
    19:- Estado: archivada
    20:- Motivo: No aplicada: `02-the-dissent` no cumplió la condición de «Evaluación»: la re-corrida perdió el disenso
    $ tail -2 flows/revision-pagos/learning/HISTORY.md
    | 2026-12-11 | `2026-11.md` | no aplicada | @quien | `02-the-dissent` no cumplió la condición de «Evaluación»: … |
    | 2026-12-11 | `2026-11.md` | aplicada | @quien | Que la etapa de revisión pida el plan de reversión. |

Lo que el informe siguiente recibe como cerrado:

    después de archivar:   discardedProposals: [{"name":"2026-11.md","reason":"No aplicada: …","notApplied":true}]
    después de --applied:  discardedProposals: []

Recorrido, descartada sin firmar («Estado: pendiente», «Responsable: por definir»):

    $ ops learn revision-pagos --flow --archived --period 2026-10 --reason "no cambia nada"
    ✓ … queda archivada: descartada — no cambia nada
    19:- Estado: archivada   20:- Motivo: no cambia nada   21:- Responsable: @quien
    $ ops learn revision-pagos --flow --applied --period 2026-10
    ✓ flows/revision-pagos/learning/proposals/2026-10.md queda aplicada: no se vuelve a aplicar
    exit=0
    4:status: applied
    | 2026-12-11 | `2026-10.md` | aplicada | @quien | Que la etapa de revisión pida el plan de reversión. |

Cargo:

    $ ops learn product-manager --archived --not-applied --case 01-unsupported-feature --period 2026-11 --reason "no pasó"
    ✓ agents/roles/product-manager/learning/proposals/2026-11.md queda archivada: no aplicada — …
    $ ops learn product-manager --applied --period 2026-11
    ✓ agents/roles/product-manager/learning/proposals/2026-11.md queda aplicada: no se vuelve a aplicar
    exit=0
    4:status: applied
    19:- Estado: archivada

## Causa raíz

- `engine/agents/learning-seal.js:35-85` (`seal`): lee `state` en `:39` y sólo pregunta por `'applied'` (`:47`). Una
  archivada sigue de largo. La puerta de `:58-65` pasa porque `archive` dejó un responsable, y la huella de `:68-69` pasa
  porque archivar no toca «Cambio propuesto» ni «Evaluación».
- `:70` reescribe `status:` a `applied`, y `:76` no toca el cuerpo, porque `UNSEALED` (`:26`) busca «pendiente» o
  «aprobada» y ahí dice «archivada». `:82` agrega la fila para un recorrido.
- `:83` (`noteChange`): en el repositorio de Cauce (`mode: toolkit`) anotaría además en el CHANGELOG un cambio de cargo
  que nunca se aplicó. Esto es leído: no se corrió en un banco `toolkit`.
- La guarda simétrica existe del otro lado: `archive()` en `:176-181` sale si ya está archivada y se niega si está
  aplicada. `agent-promote` corta las archivadas antes de sellar
  (`automatization/workflows/agent-promote.js:113`), pero el CLI (`engine/cli/catalog.js:124-129`) llama a `seal`
  directo.

## Fix propuesto

En `seal`, junto a la lectura de `state` y antes de la salida de `:47`:

    if (state === 'archived') throw new Error(`${path.basename(file)} está archivada (${motivo}): no se aplica. `
      + 'Si se decidió aplicarla igual, es una propuesta nueva.')

El mensaje nombra el «Motivo» del documento, para que quien lo corrió vea qué se había decidido.

Mutación a declarar: quitar esa línea tiene que poner roja una prueba que archiva como no aplicada (y otra como
descartada), corre `--applied` y espera exit 2 y el documento intacto, con `status: archived` y sin fila nueva en
`HISTORY.md`. Las dos sobre un recorrido y una sobre un cargo.

## Tradeoffs

- Quien archivó por error una propuesta que sí aplicó ya no tiene cómo sellarla. Hoy esa salida existe sin querer, y con
  los efectos de arriba. La salida honesta es una propuesta nueva. No se propone un `--force`.
- Quién depende de `seal`: `catalog.js:125` y lo que dicta `agent-promote.js:231`, que ya cortó las archivadas en `:113`.
  Las pruebas de `seal` que no siembran archivadas no cambian. No se buscó con más forma que un grep de `seal(` en `engine/`.
- No toca `archive()`, que ya tiene su guarda.

## Contexto de descubrimiento

Prueba de punta a punta del paquete publicado 0.125.1 (2026-12-11), grupo de tareas y personas, al medir el caso 632.
Reproducido de nuevo para este caso en un banco propio, en recorrido y en cargo. La descartada y `discardedProposals`
se midieron acá. Que en 0.124.0 pase igual lo midió la prueba de punta a punta, y no se repitió.

## Relacionados

- 632: la salida «no aplicada» de una firmada. Lo agrava.
- 142 y 179: archivar y el motivo que lee el informe siguiente (`discardedProposals`).
- 558: la puerta de `seal` sobre una propuesta sin responsable, que acá pasa porque `archive` puso uno.
