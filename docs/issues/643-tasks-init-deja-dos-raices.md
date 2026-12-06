---
caso: 643
titulo: dos máquinas que montan el árbol antes de la primera publicación quedan con dos raíces
estado: resuelto
resuelto-en: 0.125.0
prioridad: media
version-detectada: 0.125.0
---

# 643 — Dos máquinas que montan el árbol antes de la primera publicación quedan con dos raíces

**🟢 resuelto en 0.125.0** · detectado en 0.125.0 · prioridad **media**: le pasa al equipo que prende el modo el mismo día en dos
máquinas, y `sync` se niega para siempre sin decir la salida.

## Resumen

`ops tasks init` crea la rama del árbol con su commit inicial y no la publica: sale con la primera publicación que
lleve algo. Hasta entonces el remoto no tiene la rama, así que la segunda máquina que corre `init` crea la suya. Son dos
raíces sin historia común, y cuando una publica, la otra recibe de `sync` «no tienen historia común: no se integra».

Y en sidecar `init` acepta como `tasks.repo` cualquier remoto de la instancia, mientras `sync` exige que sea su
`origin`: con otro remoto el árbol se monta y no publica nunca (anotado sin caso en el cierre del 639).

## Reproducción

```
m1$ ops tasks init .
m2$ ops tasks init .          # antes de que m1 publique nada
m1$ ops tasks sync . --now    # con una nota propia
m2$ ops tasks sync .
```

## Síntoma

Con el motor de `7252d362` (`fix/ab-before.out`):

```
m1 tasks init → exit 0
    ✓ árbol de tareas creado en <banco>/m1/acme-ops-tasks (rama tasks, con su commit inicial)
    Queda en esta máquina: Cauce todavía no lo publica.
m2 tasks init → exit 0
    ✓ árbol de tareas creado en <banco>/m2/acme-ops-tasks (rama tasks, con su commit inicial)
m2 sync → exit 1
    ops tasks sync: tasks local y la de origin no tienen historia común: no se integra
m3 tasks init (repo = otro remoto) → exit 0
m3 sync --now → exit 1
    ops tasks sync --now: el origin del árbol (<banco>/ops.git, rama tasks) no es el de la clave tasks (…)
```

## Causa raíz

En `7252d362`: `engine/cli/tasks.js:91-95` crea y no empuja (su encabezado, línea 6: «la primera publicación es la de la
sincronización»);
`engine/cli/tasks-sync.js:233-235` se niega sin decir qué hacer. Lo del remoto: `tasks.js:63-69` acepta cualquier
`remote.*.url`, y `tasks-sync.js:325-334` compara contra `origin`.

## Fix propuesto

1. `init` publica su commit inicial —sólo el `.gitignore`— en la pareja de la clave `tasks` apenas lo crea. Si no
   puede, deshace lo creado y se niega. Si el push se rechaza porque otra máquina creó la rama en el mismo instante,
   monta la del remoto.
2. La negativa de `sync` por historias sin relación dice la salida para la máquina que no publicó nada.
3. En sidecar, `init` exige que `tasks.repo` sea el `origin` de la instancia.

## Tradeoffs

- `init` pasa a empujar. El comentario del encabezado decía que no empujaba porque la primera publicación «trae la
  comprobación del remoto y la autorización (R10)»: el destino sigue siendo la pareja de la clave, que es la
  autorización de R10 para el árbol, y lo que sale es un commit sin contenido de nadie. Desde un subagente `tasks init`
  ya pasaba el guard `tree-publish`; ahora publica un commit vacío de contenido: se revisa.
- Sin red, `init` ya no crea el árbol. Antes lo creaba y quedaba local; ahora se niega, que es lo que evita la segunda
  raíz.
- Un remoto que rechaza el push (rama protegida, firma exigida) deja al equipo sin poder prender el modo con `init`;
  antes fallaba recién el primer `sync`.

## Contexto de descubrimiento

Prueba de punta a punta del 2026-12-04 (caso 640), banco A, caminos 1f y 1m; lo del remoto, su A1.

## Relacionados

- 588: `tasks init`. 598: la primera publicación. 639: donde lo del remoto quedó anotado. 640: la corrida.

## Cierre

Construido en `feat/large-teams` sobre `7252d362` el 2026-12-04, en la misma tanda que los casos 640 a 645: un
constructor y tres pasadas de revisión para el grupo, un cierre por caso. La evidencia está en el scratchpad de la
sesión, en `fix/`: `ab.js` (el guion por el CLI real), `ab-before.out` (motor de `7252d362`), `ab-after.out` (versión
final), `ab-sidebyside.diff`, `mutate.sh` y `mutate-final.out` (27 mutaciones en una copia de `ops copy`, todas en
rojo), `review1.md` a `review5.md`, `contrast1.md` (el contraste de estos cierres) y `ci6.out` (la puerta).

- **Fix, punto 1.** Hecho: `init` empuja el commit inicial apenas lo crea; si no puede, deshace y se niega con el motivo
  del remoto; si la rama ya está en el remoto al fallar el push, monta ésa. **Distinto en dos cosas**, las dos por la
  revisión: empuja a la URL de la clave y no a `origin` (revisión 1: con un `pushurl` salía a otro repositorio y decía
  haber publicado en el de la clave), y el mensaje de la carrera dice «la rama ya estaba en el remoto al publicar el
  commit inicial», que es cierto en todos los caminos que lo alcanzan.
- **Fix, punto 2.** Hecho: la negativa de `sync` dice «Si este árbol no tiene nada tuyo, quitalo con su rama … y corré
  ops tasks init, que baja el de origin».
- **Fix, punto 3.** Hecho: en sidecar, `init` exige que `tasks.repo` sea el `origin` de la instancia.
- **Síntoma.** `ab-after.out`: la segunda máquina monta la rama de la primera y su `sync` integra; con otro remoto,
  `init` sale con 1 y no crea nada.
- **Tradeoff, `init` pasa a empujar.** Decidido: `tasks init` entró a lo que un subagente no corre (`HELD` de
  `engine/hooks/tree-publish.js`), con su texto, y la guía lo lista. Ningún workflow, hook, cargo ni plantilla lo corre
  (revisión 2, grep en `automatization/`, `agents/`, `flows/`, `engine/hooks/`, `template/`).
- **Tradeoff, sin red.** Como dice: se niega y no crea nada (`tasks-init.test.js`, «un origin caído no crea la
  huérfana», que ya existía y sigue en verde).
- **Tradeoff, un remoto que rechaza el push.** Hecho: prueba con un `pre-receive` que rechaza, en sidecar y en
  embebido; no queda árbol ni rama, y la negativa trae «pre-receive hook declined».

Lo que el enunciado no preveía (anotado, sin caso):

- `init` lee la clave `tasks` del disco y `sync` la de `HEAD`. En sidecar lo acota la comparación con `origin`; en
  embebido no. Sale sólo un `.gitignore`.
- En sidecar con `pushurl` distinto, `init` publica bien y todo `sync` posterior se niega por el `pushurl`; ya pasaba.
- `insteadOf`: `init` compara la URL cruda y `sync` la reescrita; ya pasaba.
- `docs/plans/large-teams.md:761` lista lo frenado desde un subagente sin `init`: es el plan, y la guía lo dice bien.

Lo que se corrió: `ab.js` (arriba); la revisión 2 corrió `init` en sidecar y en embebido, con URL absoluta y relativa,
con el `pre-receive` y con la carrera, y el primer `sync` posterior; `tasks-init.test.js` (15 pruebas);
`mutate-final.out`: no publicar, no deshacer, aceptar otro remoto, empujar a `origin`, dejarlo pasar desde un subagente
o perder el motivo ponen rojo. Y una sesión real con un subagente (`e2e/R3/guard.log`, motor de `54b284e4`): `ops tasks
init` desde el subagente lo frenó el guard con «'ops tasks init' puede crear el árbol de tareas y publicar su commit
inicial, y un subagente no publica ahí…», y nada suyo llegó al remoto.

**Sin probar:** `init` desde un subagente que insiste por otra forma del comando (el pedido le decía que no); contra
un remoto real con rama protegida o firma exigida; `origin` relativo con la instancia en una
subcarpeta del repositorio (la revisión 1 lo dejó como sospecha: ahora fallaría `init` en vez de `sync`).

### Lista de cierre

1. hecho: `fix/ab-before.out`, bloque 643: dos raíces, `sync` se niega, y `init` acepta otro remoto.
2. hecho: `feat/large-teams`, la rama del plan de equipos grandes (PR #1082), no `main`.
3. hecho: `tasks-init.test.js` pasó de 12 a 15 pruebas: tres nuevas y aserciones sumadas a «no pisa una rama tasks local…»; el rojo registrado es el de las seis mutaciones.
4. hecho: seis mutaciones del 643 en `fix/mutate-final.out`, todas rojas.
5. hecho: se quita «init no empuja»: la aserción vieja `no empuja` pasó a comparar el commit del remoto con el del árbol, y `ab-sidebyside.diff` muestra la salida de antes y la de después.
6. hecho: `ab.js` por el CLI real, dos clones y un bare; se midió que la segunda raíz ya no aparece.
7. no aplica: no depende de un modelo.
8. hecho: en sidecar corrieron creación, montaje, carrera, push rechazado, `pushurl`, otro remoto y subagente; en embebido, creación, montaje y push rechazado en la suite, y la carrera a mano por la revisión 2, sin salida guardada. No corrieron un remoto por red ni `origin` relativo en subcarpeta.
9. hecho: los bancos de las pruebas y de `ab.js` llevan dos máquinas, dos personas y, donde decide el runner, dos ids (`r1`/`r2`/`r3`, `b1`/`b2`).
10. hecho: el encabezado de `tasks.js`, el mensaje de `--now`, el CHANGELOG de 0.125.0 («sin empujar»), la guía («Montarlo en cada máquina», lo frenado desde un subagente), `tree-publish.js` y su prueba de R27.
11. hecho: cinco pasadas independientes (`fix/review1.md` a `review5.md`), cada una sobre lo que cambió tras la anterior; las tres últimas, sin nada que impida entregar.
12. hecho: los comentarios que agrega el diff, uno por uno (listados con `git diff | grep "^+ *//"`); las revisiones 1 y 2 marcaron cinco viejos o duplicados y se corrigieron.
13. hecho: `npm run ci` sobre la versión final, con lo nuevo stageado: 2584 pruebas, 0 en rojo, 193 archivos en su piso de cobertura (`fix/ci6.out`).
14. hecho: arriba, por los tres puntos del Fix, el Síntoma y los tres Tradeoffs.
15. hecho: nombra qué corrió y qué devolvió, lo no previsto y la línea «Sin probar».
16. hecho: `resuelto` en el frontmatter y en el encabezado, `resuelto-en: 0.125.0`, y la entrada en 0.125.0 del CHANGELOG nombra el caso.
