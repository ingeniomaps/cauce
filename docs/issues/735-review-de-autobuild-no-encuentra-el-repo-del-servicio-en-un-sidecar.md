---
caso: 735
titulo: en un sidecar sin árbol de línea, los pasos de Review buscan el repositorio del servicio dentro de ops
estado: resuelto
resuelto-en: 0.126.0
prioridad: alta
version-detectada: 0.125.1
---

# 735 — En un sidecar, la corrida principal de `autobuild` se corta al entrar en Review

**🟢 resuelto en 0.126.0** · detectado en 0.125.1 · prioridad **alta**: corta la corrida principal de `autobuild` en una instancia
`sidecar` después de construir, sin commitear nada. Lo encontró la prueba real del caso 734, el 2026-12-14.

## Resumen

Los pasos que listan lo que hay sin commitear antes de construir (`review-baseline`) y lo que la tarea cambió
(`review-diff`) le piden al agente que corra `git status` «en el repositorio git dueño de app», sin decirle dónde está.
En una corrida de línea el pedido lleva la ruta del árbol de trabajo (`WHERE`, que sale de `tree`); en la principal no
hay árbol y no lleva ninguna. El agente arranca en `ops/` y, en un sidecar, el producto está al lado (`../app`, según
`workspaceRoots`), no adentro: los dos agentes de esa corrida probaron `ops/app`, que no existe, y devolvieron
`ran: false`, y la corrida paró con `agent-unavailable`.

## Reproducción

Banco `sidecar` armado con `ops bench sidecar` en `/var/tmp/cauce-run-734`, con el producto en `../app` (raíz
declarada `{ name: 'app', path: '../app', verify: 'npm test' }`), motor congelado del árbol de trabajo de la rama
`fix/730-check-by-line` (`7629afa3`) y una tarea `lite` sin línea (`multiplicar-dos-numeros`, hito `h-p`).
`claude -p "/autobuild"` desde la carpeta del banco, USD 4,12. Build hizo el cambio en `app/` y `npm test` pasó; los dos
pasos de Review corrieron:

    git -C /var/tmp/cauce-run-734/ops/app status --porcelain --untracked-files=all; echo "exit=$?"
    fatal: cannot change to '/var/tmp/cauce-run-734/ops/app': No existe el archivo o el directorio exit=128

y devolvieron `{"ran": false, "files": [], "why": "… El directorio app no existe en /var/tmp/cauce-run-734/ops …"}`.
Después `planning-block` commiteó `chore(planning): block multiplicar-dos-numeros` en `work/planning`, y la corrida
terminó con el WIP en `ACTIVE`, la reserva tomada y el cambio sin commitear.

El pedido textual de `review-baseline`: «Listá lo que está sin commitear ahora en el repositorio git dueño de app,
antes de que multiplicar-dos-numeros empiece: puede no haber nada. Corré "git status --porcelain
--untracked-files=all" y dejá afuera lo que esté bajo /var/tmp/cauce-run-734/ops/planning, con git -C <raíz del
repositorio> y no con cd.»

## Causa raíz

`automatization/workflows/autobuild.js` → los pedidos de `review-baseline` (cerca de «antes de que … empiece: puede no
haber nada») y de `review-diff` (`DIFF_FILES(\`los archivos que cambió …\`)`): nombran el servicio y no su raíz. El
mismo «repositorio git dueño de» aparece también en el pedido de commit; ahí no falló en esta corrida porque no llegó.

Que no haya fallado antes no lo desmiente: los pedidos piden adivinar, y que el agente adivine bien depende de dónde
arranca y de qué lea. Una corrida de línea del mismo banco (`/autobuild b`) pasó porque su pedido trae la ruta del
árbol.

## Fix propuesto

Que los pedidos que nombran «el repositorio git dueño de <servicio>» lleven la ruta absoluta de su raíz, resuelta desde
`workspaceRoots` contra la raíz de ops (el contrato ya la lee para armar `gates`, aunque ahí la deja relativa). La
aserción con el arnés: en una corrida principal de un sidecar, los pedidos de `review-baseline`, `review-diff` y commit nombran la raíz real. La prueba real:
la misma corrida, que tiene que pasar Review.

## Tradeoffs

- Cambia lo que se le dicta a varios agentes: se prueba con una corrida real.
- Busca el servicio sólo por el nombre de una raíz: un servicio que vive dentro de una raíz con varios
  repositorios sigue sin ruta, como antes. Es el caso 736.

## Contexto de descubrimiento

Prueba real de la corrida principal para el cierre del caso 734, 2026-12-14.

## Relacionados

- 734, cuya prueba real de la principal se cortó por esto.
- 736 — la otra forma de declarar un servicio, que este arreglo no cubre.

## Cierre

- **El arreglo**: `serviceHome` en `automatization/workflows/autobuild.js` busca el servicio por su nombre en
  `workspaceRoots` y devuelve su raíz, absoluta cuando la instancia lo es. Sin árbol de línea, `WHERE` —que acompaña a
  `review-baseline`, `review-diff` y las demás fases que miran el trabajo— dice «El repositorio git de <servicio> está en
  <raíz>: todo git va con git -C <raíz>.», y el pedido de commit, que no llevaba `WHERE`, lo lleva cuando no hay árbol.
  Con árbol no cambia nada. Un servicio que no es una raíz declarada no recibe ninguna ruta.
- **La prueba**: `test/workflows/autobuild-service-home.test.js`, los tres pedidos de una corrida principal con la raíz
  del servicio, y ninguna con un servicio sin raíz. En una copia, `home = null` y sacar `WHERE` del commit la ponen roja.
- **La corrida real** (USD 7,44): banco nuevo armado igual que el de la reproducción, `/var/tmp/cauce-run-735`, con el
  motor de esta rama. `claude -p "/autobuild"` terminó la tarea `multiplicar-dos-numeros` y su hito. `review-baseline` y
  `review-diff` recibieron «El repositorio git de app está en /var/tmp/cauce-run-735/app», corrieron `git -C
  /var/tmp/cauce-run-735/app status …` y devolvieron `ran: true` —el segundo con `src/app.js` y `test/app.test.js`—, y el
  commit quedó en `4bd9520` en la rama `feat/multiplicar-dos-numeros` de `app/`.
- **Tradeoffs**: los pedidos de la principal cambian y la corrida real los cubre; los de línea no cambian.

- **La corrida `embedded`** (USD 7,39), el 2026-12-15: producto e instancia en el mismo repositorio
  (`/var/tmp/cauce-run-738-embedded/app`, `init --mode embedded`, raíz `main → .`) con el motor de `d2321787`
  congelado sin `docs/`. `claude -p "/autobuild"` cerró `multiplicar-dos-numeros`: `review-baseline`, `review-diff`,
  `review-read` y el commit recibieron «El repositorio git de main está en /var/tmp/cauce-run-738-embedded/app», los
  agentes corrieron `git -C` sobre esa ruta, y el commit quedó en `6f1c5e0`; el cierre corrió `check --by-line` en
  verde.

**Sin probar:** nada de lo que el caso cambia. La forma de servicio que el arreglo no cubre es el caso 736.

### Lista de cierre

1. hecho: la línea de base es la corrida de la reproducción, con el motor sin el arreglo: Review cortó la corrida.
2. hecho: en la rama `fix/730-check-by-line`, junto a 730 y 734, porque lo encontró la prueba del 734.
3. hecho: la prueba nueva, en rojo sin el arreglo (punto 4).
4. hecho: tres mutaciones en copias corridas antes en verde, las tres rojas: `home = null`, el commit sin `WHERE` y
   la raíz sin resolver en una instancia absoluta (`${ROOT}/${given}`); restauradas y comparadas con `diff`.
5. no aplica: no quita nada; agrega la raíz a unos pedidos.
6. hecho: dos corridas reales de `autobuild`, sidecar y `embedded`, en bancos instalados, sin dobles.
7. hecho: con modelo; los agentes de Review y de commit usaron la ruta dictada.
8. hecho: el motor congelado igual al árbol de trabajo (`diff`) en la sidecar, y `git archive` de `d2321787` en la `embedded`.
9. hecho: la principal de un sidecar, que es donde fallaba, y la de un `embedded`; las de línea no cambian.
10. hecho: el mismo «repositorio git dueño de» aparece en la búsqueda de commits del rol de revisión, que ya llevaba
    `WHERE`; ahora lo lleva con la raíz. No hay otros consumidores de ese texto.
11. hecho: revisión independiente del código final (`fe359a42`, `e772a02a` y la prueba sin commitear) el 2026-12-15,
    por un subagente que no escribió el cambio: nada que impida entregar. De sus mejoras entró la prueba de la raíz
    absoluta, que es la rama que corre instalada y ninguna prueba tocaba; una mutación que la saca la pone en rojo. La
    forma de servicio que el arreglo no cubre salió como caso 736; el ruido de la ruta en `review-read` y
    `review-human`, y la raíz absoluta con una instancia relativa (sólo en el toolkit), quedan sin cambio.
12. hecho: un comentario nuevo, sobre `home`, con el porqué y el caso; otro encabeza `serviceHome`.
13. hecho: `npm run ci` con todo stageado y sin la configuración global de git, 2856 de 2856, exit 0.
14. hecho: este cierre recorre el fix propuesto, su prueba y la corrida real que pedía.
15. hecho: nombra lo corrido con su salida y lleva su línea `**Sin probar:**`.
16. hecho: `resuelto` con `resuelto-en: 0.126.0` en el frontmatter y en el encabezado; entrada en el CHANGELOG de
    0.126.0.
