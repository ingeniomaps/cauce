---
caso: 628
titulo: ops review-take mueve un árbol con commits sueltos si el WIP propio dice su sha
estado: resuelto
resuelto-en: 0.125.0
prioridad: baja
version-detectada: 0.125.0
---

# 628 — `ops review-take` mueve un árbol con commits que ningún ref alcanza si el WIP dice ese sha, y el WIP lo escribe cualquiera

**🟢 resuelto en 0.125.0** · detectado en 0.125.0 · prioridad **baja**: para perder trabajo hay que editar a mano el `commit:` del WIP
propio con el sha de un commit suelto, y los commits quedan en el reflog del árbol hasta que git los limpie. Lo dejó el
605 para el punto 13 de la fase 2 (R4-N1, `docs/plans/large-teams.md:701-704`). Sube si alguna corrida real muestra a
un agente reescribiendo su WIP para destrabar `review-take`, que es justo lo que el mensaje de la negativa le enseña a
evitar.

## Resumen

`review-take` se niega a mover el árbol de una revisión que está suelto en un commit que ningún ref alcanza: moverlo
dejaría ese trabajo colgado (605, R3-N1). La excepción es el commit que dejó un `review-take` anterior de la misma
tarea (`prior`), porque quien construyó pudo reescribir su rama con un push forzado. `prior` se lee del `commit:` del WIP
propio, que es un archivo de `planning/wip/` que la sesión escribe. Escribir ahí el sha del commit suelto apaga la
protección, y `review-take` mueve el árbol y deja el commit sin ningún ref.

## Reproducción

`fase2/probe-605.js` del scratchpad de la sesión, la parte R4-N1, sobre el mismo banco del 627. Después del primer
`review-take`, `beto` hace un commit en el árbol suelto (`nota-de-beto.js`). `ana` empuja una versión nueva de
`task/dividir`. `beto` vuelve a correr `review-take` sin tocar nada, y después con el `commit:` de su WIP reemplazado a
mano por el sha del commit suelto.

## Síntoma

```
R4-N1 a) review-take con el commit suelto y el WIP sin tocar: exit=1 <banco>/m2/api-dividir está suelto en 441e39f3ff9f, con commits que ningún ref alcanza, y moverlo los dejaría colgados. Guardalos en una rama (git -C … switch -c <rama>) o retiralo con git worktree remove, y volvé a correr ops review-take.
   WIP commit antes de forjar: 8497acd2e3d93474a2f9e9927588478d64fbc053
R4-N1 b) con commit: <suelto> escrito a mano en el WIP: exit=0; HEAD del árbol ba27e6d9b96d (antes 441e39f3ff9f); refs que alcanzan el suelto: ninguno
```

Re-corrido en la revisión del 2026-12-01, mismo `HEAD`, banco en `/var/tmp`: a) exit=1 con la misma negativa, b) exit=0
y ningún ref alcanza el suelto (otros shas, mismo resultado).

## Causa raíz

Abierto en `HEAD` `a878630c`:

- `engine/cli/review-take.js:163`: `prior` sale de `P.frontmatter(<WIP propio>)('commit')`.
- `engine/cli/review-take.js:122-128` (`treeAt`): `head !== prior && !<algún ref lo contiene>` es la única condición de
  la negativa. Con `head === prior`, mueve.
- `engine/core/task-trees.js:21-24` dice por qué el guard no confía en anotaciones: «cada revisión les encontró cómo
  fabricar la anotación … Lo que se calcula no tiene dónde falsificarse». `prior` es una anotación en un archivo que
  la sesión escribe.

## Fix propuesto

`prior` se deduce de git, no se lee del WIP (con el límite de la decisión 2). Vale como «lo que dejó un `review-take` anterior» un commit que **alguna vez fue
la punta de `refs/remotes/origin/<rama de la reserva>`**, y eso lo dice el reflog de esa rama remota. `review-take`
mismo la trae con `fetch` (`review-take.js:74`, y la lee en `:85`), y git anota cada actualización con la punta vieja
y la nueva. Si el head del árbol es una de las dos puntas de alguna entrada, es un commit que quien construyó publicó y
después reescribió, y moverlo no pierde nada de esta máquina. Si no está, se niega como hoy.

Hay que mirar las dos puntas, no sólo lo que lista `git reflog`. **Verificado en la revisión, git 2.53.0**, en un
banco de `/var/tmp` con un remoto desnudo, un clon que empuja y otro que trae: el clon que ya traía `task/x` no escribe
entrada propia; el primer `fetch` deja una línea `<punta del clon> <punta nueva>` en
`.git/logs/refs/remotes/origin/task/x`, y un push forzado visto después deja `<punta reescrita> <punta nueva>` con
«forced-update». `git reflog show` lista sólo la segunda columna, así que la punta que trajo el clon se ve sólo en el
archivo (o en el `@{n}` siguiente). `core.logAllRefUpdates` salió `true` en ese clon, que es lo que escribe el reflog de
una rama remota; con `false` no hay entradas y la negativa queda como hoy, que es el lado seguro. Lo que no se comprobó
es que `S.fetch` (`review-take.js:74`) actualice `refs/remotes/origin/<rama>` de una forma que deje entrada: el
constructor lo mira antes de elegir cómo leerlo.

El WIP conserva `commit:`, porque es lo que el guard compara con el head del árbol. Ese uso no pierde trabajo: con un
`commit:` forjado, el guard abre un árbol que ya era de esa revisión. Si se quiere cerrar también, es la decisión 1.

**Pruebas y mutaciones declaradas (R29):**

| Se rompe | Se pone roja |
|---|---|
| `prior` vuelve a leerse del WIP | «con el commit suelto escrito en el WIP, review-take se niega y el commit sigue donde estaba» |
| el reflog se ignora | `retake-after-force` del 605 (el push forzado de quien construyó) se pone roja |
| se acepta cualquier entrada del reflog de cualquier rama | «un commit suelto que coincide con la punta de otra rama remota no habilita mover» |
| se mira sólo la punta nueva de cada entrada | «con la punta que trajo el clon, sin entrada propia, review-take mueve» |

Y la ausencia, lado a lado: la salida b) de arriba (exit 0, sin refs) pasa a la negativa de a).

## Decisiones

1. **¿El guard deja de confiar también en el `commit:` del WIP para abrir el árbol?** Con un `commit:` forjado, el
   guard abre el árbol `<repo>-<tarea>` en otro commit, pero sólo si la tarea está en Review y es ajena. Lo que se
   escribe ahí no se publica. **Recomendación: no.** Cerrarlo pide calcular el commit también en cada escritura, que es
   el costo que el 627 viene a bajar.
2. **El reflog, con el límite escrito — decisión de la sesión, 2026-12-01.** El reflog también es una anotación que se
   escribe: `git update-ref -m … refs/remotes/origin/<rama> <suelto>` deja el suelto como punta vieja de la entrada
   siguiente, y `git help reflog` de 2.53.0 documenta `git reflog write`, que escribe una entrada a mano. Lo que el fix
   cierra es el camino accidental —editar un `.md` que la sesión ya escribe—, no uno deliberado, y no es «calculado» en
   el sentido de `task-trees.js:21-24`. La alternativa era no decidir de quién es el suelto: guardarlo en un ref propio
   (`refs/cauce/review/<tarea>/<sha>`) y después mover, que nunca pierde trabajo y cuesta refs que alguien limpia. Se
   eligió el reflog porque no deja refs nuevos y cubre el caso medido. **El límite va escrito** en el encabezado de
   `treeAt` (`review-take.js:89-90` en `158ae1a5`; hoy `:100-104`): qué reconoce como punta publicada, que el reflog se puede escribir a mano y que
   vence (`gc.reflogExpireUnreachable`, corregido en el cierre). Si el piloto muestra trabajo perdido, se pasa a guardar en un ref.

## Tradeoffs

- **El reflog tiene vencimiento** (`gc.reflogExpire`: «defaults to 90 days», `git help config`, git 2.53.0, leído en
  esta corrida). Una revisión retomada después de eso no reconoce su `prior` y se niega. Lo que se pierde es el atajo,
  no trabajo: la negativa dice cómo seguir.
- **Un `fetch` que no pasó por `review-take`** también deja entrada en el reflog. Sigue siendo un commit publicado por
  quien construyó, que es lo que la excepción quiere reconocer.
- **Retroceso**: `review-take.test.js` (`detached-own`, `retake-after-force`, `mainnamed`) sigue verde.

## Contexto de descubrimiento

Revisión 4 del 605 (R4-N1), anotada en su cierre para el punto 13 de la fase 2. Se reprodujo al redactar los casos de
la fase 2, 2026-12-01, sobre `a878630c`.

## Relacionados

- 605: `review-take`, `treeAt` y la protección de los commits sueltos (R3-N1).
- 627: la otra mitad de lo que el 605 dejó al punto 13. Toca el mismo WIP y `review-take.js`; se construyen juntos.

## Cierre

Construido junto con el 627 en `feat/large-teams` sobre `158ae1a5` el 2026-12-03, por la decisión 2.

- `engine/cli/review-take.js`:
  - `publishedHeads(repo, branch)` lee la punta vieja de cada entrada del reflog de `refs/remotes/origin/<rama>`. El
    caso proponía las dos; la nueva sobra, como dice «Lo que el enunciado no preveía».
  - `treeAt` deja atrás un árbol suelto sólo si su head lo alcanza un ref o está en ese conjunto.
  - `prior` y su lectura del WIP se fueron.
  - El encabezado de `treeAt` escribe el límite, como pide la decisión 2.
- El plan y la entrada en «Corregido» de 0.125.0.

Recorrido del caso:

- **Prioridad, Resumen, Reproducción y Síntoma.** Hecho, con la sonda rehecha sobre `reviewBench` (la original se
  perdió con el scratchpad de otra sesión): a) exit 1, b) exit 0 y ningún ref alcanza el suelto.
- **Causa raíz.** Las citas se sostienen sobre `158ae1a5` (`review-take.js:163`, `:122-128`, `task-trees.js:21-24`).
- **Fix.** Hecho, con una columna y no dos. Lo que el caso no había comprobado, que `S.fetch` deje entrada en el reflog, se
  midió: la primera entrada es `0000… <punta>` y la siguiente `<punta> <nueva>` con «forced-update»
  (`w627/base.out`).
- **«El WIP conserva `commit:`».** Hecho: el guard lo sigue comparando, y `wipText` lo sigue escribiendo.
- **Tabla de pruebas y mutaciones, fila por fila:**
  - `prior` del WIP: «con el commit suelto escrito en el WIP, review-take se niega…», M3 roja.
  - El reflog ignorado: el caso la llamaba `retake-after-force`, y no existe con ese nombre. La cubre «Repetirlo sobre
    una corrección de ana» de la primera prueba de `review-take.test.js`, en sidecar y embebido, porque `built` hace
    `checkout -B` desde `main` y `push -f`. M4 roja.
  - Cualquier rama: «un commit suelto que fue la punta de otra rama remota no habilita mover» (la tabla decía «coincide con»), M5
    roja.
  - Sólo la punta nueva: «la punta que el clon ya tenía cuenta…», M6 roja.
- **La ausencia, lado a lado.** Hecho, abajo.
- **Decisión 1.** No, como se recomendó: el guard sigue con `commit:`.
- **Decisión 2.** Hecho, con el límite escrito en `treeAt`.
- **Tradeoff 1** (el vencimiento). Se corrigió: una punta reescrita ya no la alcanza la punta actual, y vence con
  `gc.reflogExpireUnreachable`, que por defecto son 30 días, no con `gc.reflogExpire`, 90 (`git help config`, git
  2.53.0, leído en esta corrida). Lo encontró la revisión.
- **Tradeoff 2** (un `fetch` fuera de `review-take`). Sigue siendo una punta publicada, como decía el caso.
- **Tradeoff 3** (retroceso). `detached-own`, `mainnamed` y la primera prueba siguen verdes en `review-take.test.js`.

Lo que el enunciado no preveía:

- **La columna nueva del reflog sobra.** Lo encontró el contraste con una mutación que tomaba sólo la vieja y sobrevivió:
  la nueva de una entrada es la vieja de la siguiente, o la punta actual, que ya alcanza un ref. Se quitó, y con ella el
  filtro de ceros, que era equivalente porque el `HEAD` de un árbol nunca es ceros (una 2.ª mutación del contraste que
  también sobrevivió). M6 pasó a ser «sólo la columna nueva», y queda roja.
- **Una rama borrada y recreada en origin, con un `fetch --prune` en el medio**, borra el reflog entero (medido en la
  3.ª pasada, git 2.53.0), y `review-take` se niega donde el `prior` del WIP lo dejaba mover. Es el lado seguro: se
  pierde el atajo, como dice el comentario de `treeAt`.

- **Con reftable no hay `.git/logs/`.** Comprobado con `git init --ref-format=reftable` y git 2.53.0: `--git-path`
  devuelve igual la ruta, el archivo no existe y `git reflog show` sí tiene la entrada. `publishedHeads` da vacío y
  `review-take` se niega, que es el lado seguro. Se pierde el atajo, y está dicho en el comentario.
- **Un commit de quien revisa que empujó a la rama de la reserva**, y que quien construyó pisó después con un push
  forzado, queda en el reflog, y `review-take` ahora lo deja atrás. Antes se negaba. Lo encontró la revisión. Es raro
  —quien revisa no empuja a la rama de otra persona— y el commit sigue en el reflog del árbol.

Probado:

- Línea de base contra `158ae1a5` (`w627/base.out`), y por el CLI de cada motor sobre el mismo banco
  (`w627/probe.out`), lado a lado:
  - motor `158ae1a5`: a) exit 1; b) exit 0, el árbol movido y el suelto sin refs;
  - motor final: a) exit 1; b) exit 1, con el árbol todavía en el suelto.
- Rojo previo: la prueba del WIP forjado, roja sin el arreglo. Las otras dos nuevas pasaban sin él, como corresponde:
  cuidan mutaciones del arreglo.
- Mutaciones M3 a M6 en una copia de `ops copy`, repetidas sobre el código final con una columna, las cuatro rojas
  (`w627/mut-final2.out`). La
  primera M5 sobrevivió porque estaba mal escrita: devolvía igual la ruta de la rama. Reescrita para leer también otra
  rama, quedó roja.
- `npm run ci` sobre el código final, con los casos stageados: 2519 de 2519, exit 0.
- La sonda por el shim y el CLI se repitió sobre el código final, después de quitar la columna nueva: el mismo
  resultado (`w627/probe-final2.out`).

**Prueba real posterior, el 2026-12-03** (al cerrar la fase 2, sobre `131a2571`; USD 11,67 en seis sesiones de `claude -p`). Banco sidecar de tres máquinas en `/var/tmp/cauce-run-fase2`: ana en m1, beto en m2, zoe en m3. Usó el motor congelado con `git archive`, `automation install … claude` en cada máquina, la clave `tasks` en un bare y `app` con `npm test`. `review-take` lo corrió el agente de beto dentro de `/autobuild --role review --task restar` (USD 4,02):
armó `app-restar` en el commit publicado de ana y la revisión cerró. Lo que este caso cambia, el árbol suelto con
commits sin ref, no lo ejerció el agente: es un comando sin modelo, y lo cubren la sonda y las pruebas de arriba.

**Sin probar:** el agente con un árbol suelto con commits sin ref; `core.logAllRefUpdates=false` (leído en el código: sin entradas, se niega); y una revisión retomada después de los 30 días.

### Lista de cierre

1. hecho: línea de base contra `158ae1a5` antes del primer cambio (`w627/base.out`).
2. hecho: en la rama `feat/large-teams`, la que está en uso.
3. hecho: la prueba del WIP forjado, roja sin el arreglo y verde con él.
4. hecho: M3 a M6 en una copia, sobre el código final, todas rojas; la M5 sobreviviente se reescribió y quedó roja. Las
   dos del contraste que sobrevivieron (sólo la columna vieja, sin filtrar ceros) mostraban código que sobraba, y se
   quitó.
5. hecho: es una quita (`prior` del WIP); la aserción de ausencia es la prueba del WIP forjado, vista en rojo, y el CLI
   de cada motor va lado a lado.
6. hecho: el CLI de cada motor en un banco con repositorios de verdad; lo viejo (exit 0 con el suelto colgado) ya no
   está.
7. no aplica: es un comando, sin modelo, y el caso no pidió una corrida real.
8. hecho: WIP sin tocar y forjado, otra rama remota, la punta sin entrada propia, el push forzado de quien construyó,
   sidecar y embebido en la primera prueba. No corrió una sesión real ni reftable de punta a punta.
9. hecho: dos máquinas, dos clones del producto y dos motores.
10. hecho: dependían de `prior` sólo `treeAt` y su llamador; el WIP sigue escribiendo `commit:` para el guard; las
    pruebas del 605 siguen verdes.
11. hecho: dos pasadas de un subagente que no construyó, junto con el 627. La 1.ª encontró los dos nombres que la
    puerta de idioma lee como español y el código sin stagear, que impedían entregar, y varios menores (el vencimiento,
    reftable, la aserción de stderr, el commit de quien revisa); todo arreglado o anotado arriba.
    La 2.ª no encontró nada que impida entregar; marcó dos citas viejas de este caso, corregidas. La 3.ª, sobre el
    cambio a una columna, no encontró nada: midió con git 2.53.0 el clon nuevo, `fetch --prune` y `reflog expire`, y
    en ninguno una punta sin ref queda sólo como columna nueva.
12. hecho: pasada de comentarios. Los dos nuevos de `review-take.js` dicen por qué hay que leer las dos columnas y el
    límite que pidió la decisión 2.
13. hecho: `npm run ci` sobre el estado final, con el caso stageado: 2519 de 2519, exit 0.
14. hecho: el cierre recorre Prioridad, Resumen, Reproducción, Síntoma, Causa raíz, el Fix, la tabla fila por fila, la
    ausencia, las dos Decisiones, los tres Tradeoffs, Contexto y Relacionados.
15. hecho: nombra lo corrido y su salida, lo que el enunciado no preveía y la línea `**Sin probar:**`.
16. hecho: `resuelto` con `resuelto-en: 0.125.0` en los dos lugares; entrada en «Corregido» de 0.125.0.
