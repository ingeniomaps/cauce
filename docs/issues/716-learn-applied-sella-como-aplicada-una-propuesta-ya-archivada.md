---
caso: 716
titulo: ops learn --applied sella como aplicada una propuesta ya archivada, también la no aplicada del 632
estado: resuelto
prioridad: baja
version-detectada: 0.125.1
resuelto-en: 0.126.0
---

# 716 — `ops learn --applied` sella como aplicada una propuesta ya archivada

**🟢 resuelto en 0.126.0** · detectado en 0.125.1 · prioridad **baja**: pide que una persona corra `--applied` sobre algo que ella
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

## Cierre

Las citas de «Causa raíz» y «Tradeoffs» se contrastaron contra `b77a3aad` y están bien: `seal` en
`learning-seal.js:35-85`, la salida de `:47`, la puerta de `:58-65`, la huella de `:68-69`, el sello de `:70` y `:76`, la
fila de `:82`, `noteChange` en `:83`; `archive` con su guarda en `:176-181` y el responsable en `:209` y `:232`;
`discardedProposals` en `learning-files.js:196-203`; el corte de `agent-promote.js:113` y lo que dicta en `:231`; el CLI
en `catalog.js:124-129`.

- **Fix, negarse en `seal` sobre una archivada nombrando el «Motivo»:** se hizo como lo propone, en `seal` justo después
  de leer `state` (`engine/agents/learning-seal.js`). El motivo sale de la misma `REASON_LINE` con que lo lee
  `discardedProposals`, que ahora se exporta de `learning-files.js`; si una archivada no trae motivo —la que se archivó
  con el molde intacto— el mensaje dice «sin motivo escrito». El CLI convierte el error en exit 2 por el `catch` que ya
  tenía `learn`. Esa rama no la mide ninguna prueba, y es benigna: `archive` omite el «Motivo» sólo cuando «Cambio
  propuesto» quedó sin decidir, y sobre eso la puerta «todavía no la decidió nadie» de `seal` ya salía con exit 2 sin
  esta guarda. En el repositorio hay 23 archivadas sin «Motivo» y ninguna pasaría esa puerta (`sin-motivo-716.txt`).
  El comentario de la guarda dice, desde la revisión, que el `--applied` a mano sella cargos y recorridos.
- **Mutación a declarar:** se hizo. Quitar la guarda pone rojas las tres pruebas nuevas de
  `test/agents/learning-not-applied.test.js`: recorrido no aplicado, recorrido descartado sin firmar y cargo no aplicado.
  Cada una espera exit 2, el documento byte por byte igual, sin fila nueva en `HISTORY.md` y la propuesta todavía en
  `discardedProposals`.
- **`noteChange` en un repositorio `toolkit`:** se decidió no correrlo aparte: la guarda corta antes de llegar ahí, así
  que en ningún modo hay anotación que hacer. No se corrió en un banco `toolkit`.
- **Tradeoff, quien archivó por error no tiene cómo sellarla:** se hizo como dice: sin `--force`, y el mensaje nombra la
  salida, una propuesta nueva.
- **Tradeoff, quién depende de `seal`:** se hizo con más forma que el grep. Lo llaman `catalog.js:125` y lo que dicta
  `agent-promote.js:231`, que ya corta las archivadas. De las pruebas que corren `--applied` o `seal`
  —`learning-review`, `learning-approval`, `learning-changelog`, `learning-signature`, `learning-proposal`,
  `flows-learning`, `workflows-eval` y `runners-contract`— ninguna sella una archivada: la única que archiva,
  `learning-approval`, no la sella después. La suite entera pasa. Ninguna guía dicta `--applied` sobre una archivada: `ops.js` sólo lo lista en la ayuda.
- **Tradeoff, `archive()` no cambia:** se hizo así.
- **Lo que el enunciado no preveía:** el banco con el paquete del catálogo trae `flows/system/change-review` con su
  propia `learning/proposals/2026-12.md` archivada, que aparece en `discardedProposals` de los dos motores. No es de este
  caso. Y el control: una firmada sin archivar se sigue sellando igual con el motor nuevo.

**Probado:** `base-716.txt`, con el motor de `b77a3aad` y las pruebas nuevas: 3 rojas de 16 (`actual: 0, expected: 2`).
Con el árbol, `green-716-719.txt`: 16 de 16. `mut-716-1.txt`: la guarda apagada en una copia verde, las 3 en rojo y la
copia restaurada con `diff` vacío. `real-716-final.txt`, 19:05 del 2026-12-11, después del último cambio a código: el
mismo guion con `ops learn` real sobre dos bancos en `/var/tmp/cauce-build-g6/`, uno con el motor de `b77a3aad`
(`git archive`) y otro con el de este árbol, con `CAUCE_OWNER="@ejemplo (Prueba)"`. Con el de `b77a3aad` los tres
`--applied` salen con exit 0, el documento cambia, el recorrido suma la fila «aplicada» y `discardedProposals` pierde la
propuesta. Con el nuevo, los tres salen con exit 2, «está archivada (<motivo>): no se aplica», documento intacto, sin
fila, y `discardedProposals` la sigue leyendo. Corrieron los tres caminos del caso: recorrido no aplicado, recorrido
descartado sin firmar y cargo no aplicado. No corrió el cargo descartado sin firmar, que pasa por la misma línea.

**Sin probar:** `agent-promote` de punta a punta con un modelo. Su corte de `:113` no cambió, y lo que dicta en `:231` es
este mismo CLI.

### Lista de cierre

1. hecho: `base-716.txt`, las tres pruebas nuevas en rojo con el motor de `b77a3aad`.
2. hecho: rama `fix/0.125-e2e-cases`.
3. hecho: rojas en `base-716.txt` y verdes en `green-716-719.txt`.
4. hecho: `mut-716-1.txt`, en una copia verde (`mut-copy-green.txt`), las tres en rojo, restaurada con `diff` vacío.
   El contraste repitió la mutación sobre el índice final (`ctr-g6/m716.txt`): las mismas tres en rojo, 13 de 16.
5. hecho: quita el sello de una archivada. La aserción de ausencia (`doesNotMatch(/queda aplicada/)`, documento y
   `HISTORY.md` iguales) va en las pruebas, y `real-716-final.txt` pone la salida de antes y la de después lado a lado.
6. hecho: `ops learn` real en dos bancos, sin dobles; se midió que el sello, la fila y la salida de `discardedProposals`
   se fueron.
7. no aplica: no depende de un modelo ni de un sistema externo.
8. hecho: «Probado» enumera los tres caminos que corrieron y el que no. `real-716-final.txt` es de las 19:05, antes
   del último cambio a código: el texto de `closesWhy` del 719, a las 19:14, que no está en el camino de `seal`. El
   contraste lo repitió sobre el índice final (`ctr-g6/real716-ctr.txt`): con el motor de `b77a3aad`, `--applied` sale
   con exit 0, el documento cambia y hay fila nueva; con el del índice, exit 2, «está archivada», documento intacto y
   sin fila.
9. no aplica: no coordina nada entre runners, raíces ni ramas; los dos sujetos, cargo y recorrido, sí corrieron.
10. hecho: los llamadores de `seal`, las pruebas que lo ejercen y las guías que nombran `--applied`, en «Tradeoff, quién
    depende de `seal`».
11. hecho: dos pasadas de revisión independiente; la primera halló una mutación que sobrevivía en 719 y cinco
    opinables, aplicados; la segunda, nada que impida entregar y un texto falso con tres hitos, corregido.
12. hecho: el comentario de la guarda en `seal` y el de la prueba, uno por uno; el de la prueba se acortó porque repetía
    el del código.
13. hecho: GIT_CONFIG_GLOBAL=/dev/null GIT_CONFIG_NOSYSTEM=1 npm run ci pasa con todo stageado, después de la última
    edición. La primera corrida (`ci-g6-1.txt`) salió roja por el 719, no por éste.
14. hecho: este cierre recorre «Fix propuesto», la mutación, `noteChange` y los tres tradeoffs.
15. hecho: «Probado», lo que el enunciado no preveía y «Sin probar».
16. hecho: resuelto en el frontmatter y el encabezado, `resuelto-en: 0.126.0`, y entrada en el CHANGELOG de 0.126.0.
