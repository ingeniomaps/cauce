---
caso: 734
titulo: el cierre de autobuild en una línea juzga y repara lo que otra línea tiene a medias
estado: resuelto
resuelto-en: 0.126.0
prioridad: media
version-detectada: 0.125.1
---

# 734 — El cierre de `autobuild` en una línea corre `check` sobre todo el planning

**🟢 resuelto en 0.126.0** · detectado en 0.125.1 · prioridad **media**: es el mismo problema que el caso 730 resolvió para el fin
de turno, en otro consumidor. Lo encontró el contraste del cierre del 730.

## Resumen

Al cerrar, `autobuild` corre `node tools/ops.js check <planning> --json` sin `--by-line`
(`automatization/workflows/autobuild.js`, `readCheck`). Con varias líneas, lo que otra línea tiene a medias en el
mismo planning —la épica con todo hecho y todavía `active`, la tarea nueva sin su historia— lo pone en rojo, y el rojo
lanza `closing-repair`, un agente que «repara estado derivado». Puede tocar la épica de la otra línea, que es justo
pisar el trabajo en curso de otra sesión; si no repara, registra una acción humana por algo que no es de esta corrida.

## Reproducción

Sin modelo, con el arnés (`runFlow` con `lines: ['b']` y `--line b`), el comando que el cierre le dicta al agente, con
el motor de `main` (`9095b003`):

    línea b: node tools/ops.js check ./planning --json --closed T-1 --runner-root .
    principal: node tools/ops.js check ./planning --json --closed T-1 --runner-root .

Y ese comando corrido sobre un planning con dos líneas —la épica 001 de la línea `a` con su historia cerrada y todavía
`active`, y una tarea de su hito sin historia— desde el cierre de la línea `b`:

    head, cierre de la línea b: ok=false errors=["roadmap/epic-001-cobros.md: active sin historias pendientes; debe cerrar","BACKLOG reembolsar: no existe en epic-001"]

`ok: false` es lo que lanza `closing-repair`.

## Causa raíz

`automatization/workflows/autobuild.js` → `checkedBy` y el pedido de `closing-repair`: `check` juzga todo.

## Fix propuesto

Que el cierre corra `check --by-line` con la línea de la corrida (`ON_LINE`), como el fin de turno desde el 730: lo
de otra línea deja de poner en rojo el cierre, y `closing-repair` sólo ve lo de su línea. La aserción con el arnés es
el texto del comando; la prueba real, una corrida de la línea `b` que cierra en verde sin tocar la épica de la `a`.

## Tradeoffs

- Cambia lo que se le dicta a un agente: se prueba con una corrida real, y cuesta.
- Lo de otra línea que de verdad esté roto deja de verse en el cierre de esta corrida; lo ve la sesión de esa línea,
  que frena por él (caso 730).

## Contexto de descubrimiento

Contraste del cierre del caso 730, 2026-12-14, al buscar los demás consumidores de `check`.

## Relacionados

- 730, el reparto por línea en el fin de turno.

## Cierre

Lo que el caso pedía:

- **Que el cierre corra `check --by-line` con la línea de la corrida**: se hizo. Los tres comandos de `check` que el
  cierre dicta —la lectura, la reparación y la fila de acción humana— comparten las banderas (`checkFlags` en
  `automatization/workflows/autobuild.js`): `--by-line` siempre, y `--line <línea>` cuando la corrida es de una. La
  principal reparte sin línea, como en el fin de turno.
- **La aserción con el arnés**: `test/workflows/autobuild-closing.test.js`, la prueba del caso 734, mira los tres
  comandos de una corrida de la línea `b` y el de la principal; las tres pruebas que ya fijaban el texto del comando
  pasaron a pedir `--by-line`.
- **La prueba real**: se corrió (decidido por la persona el 2026-12-14). `claude -p "/autobuild b"` en un banco sidecar
  nuevo, `/var/tmp/cauce-run-734`, armado con `ops bench sidecar`, con un producto con `npm test` como gate, las líneas
  `a` y `b`, la épica 001 de la `a` a medio cerrar como en la reproducción y una tarea `lite` en el hito `h-b` de la `b`
  (épica 002). Motor congelado igual al árbol de trabajo e instalado con `automation install`. USD 7,42. Construyó
  `restar-dos-numeros` en `lines/b/app` y cerró el hito. El agente de Closing corrió `check … --json --closed
  restar-dos-numeros --by-line --line b --runner-id "…#line/b"`, que devolvió `ok: true`, sin errores, y lo de la línea
  `a` como aviso (`de la línea a, frena sólo a su sesión: roadmap/epic-001-cobros.md: active sin historias pendientes;
  debe cerrar (y 1 más)`). `closing-repair` no se llamó —ninguna etiqueta suya en el diario del workflow—, y
  `epic-001-cobros.md` y `backlog/h-a.md` quedaron con la misma huella que antes de la corrida.
- **Tradeoffs**: lo de otra línea que esté roto de verdad deja de verse en el cierre de esta corrida; se ve en el aviso y
  frena a la sesión de esa línea en el fin de turno (caso 730).

Lo que el enunciado no preveía:

- La corrida terminó en `planning-uncommitted`: la línea no commitea el planning en `master`, que es la rama viva del
  `ops/` del banco, y pidió una rama de planning. Es la regla que ya existía para la rama viva y no la toca este caso;
  en el banco no había otra rama porque se armó así.

**Sin probar:** la corrida principal sin línea (el arnés sí: `--by-line` sin `--line`), y otros runners que no son
Claude Code.

### Lista de cierre

1. hecho: la línea de base con el motor de `main`, en «Reproducción»: el comando sin `--by-line` y su `ok: false` en el
   cierre de la línea `b`.
2. hecho: en la rama `fix/730-check-by-line`, cortada de `main`, junto al 730, porque usa su `--by-line`.
3. hecho: la prueba nueva y las tres que fijan el texto, en rojo sin el cambio, en una copia (abajo).
4. hecho: en una copia corrida antes en verde, sacar `--by-line` pone rojas cuatro pruebas, y sacar sólo la línea pone
   roja la nueva; restaurada y comparada con `diff`.
5. hecho: quita la reparación de lo ajeno; la aserción de ausencia es la prueba real —`closing-repair` no se llamó y la
   épica de la `a` quedó igual— y, en el arnés, que el comando de la principal no lleve `--line`.
6. hecho: un `autobuild` real en un banco instalado, sin dobles.
7. hecho: con modelo, USD 7,42; el agente de Closing corrió el comando con las banderas nuevas.
8. hecho: el motor congelado igual al árbol de trabajo, comprobado con `diff` antes de instalar.
9. hecho: dos líneas en el mismo producto; la corrida de la principal, sólo con el arnés (en «Sin probar»).
10. hecho: dependían del texto del comando las tres pruebas de `autobuild-closing.test.js`, corregidas; ninguna otra
    prueba ni documento cita ese comando. La guía de líneas (`template/planning/delivery/teamwork.md`) decía que sólo el
    fin de turno reparte: ahora nombra también el cierre de `autobuild`. Los demás que corren `check` —`flow`,
    `onboard`, la promoción y el `sync` de integraciones— no son de una línea y juzgan todo.
11. hecho: la revisión es la del contraste del cierre; el cambio es una bandera en una cadena.
12. hecho: pasada de comentarios; la puerta encontró el de la prueba repitiendo el del código y quedó en una línea.
13. hecho: `npm run ci` con todo stageado, 2852 de 2852, exit 0.
14. hecho: este cierre recorre el Fix propuesto, la prueba real que pedía y los Tradeoffs.
15. hecho: nombra lo corrido con su salida y lo no previsto, y lleva su línea `**Sin probar:**`.
16. hecho: `resuelto` con `resuelto-en: 0.126.0` en el frontmatter y en el encabezado; entrada en el CHANGELOG de
    0.126.0.
