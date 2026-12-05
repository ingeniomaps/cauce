---
caso: 633
titulo: en modo de tareas dos personas que declaran la misma línea comparten la rama y el ops.config.json
estado: resuelto
resuelto-en: 0.125.0
prioridad: media
version-detectada: 0.125.0
---

# 633 — En modo de tareas, dos personas que declaran la misma línea comparten rama y declaración

**🟢 resuelto en 0.125.0** · detectado en 0.125.0 · prioridad **media**: no rompe nada hoy, porque ninguna instancia corre el modo de
tareas fuera del piloto, pero es el punto 16 de la fase 3 (`docs/plans/large-teams.md:715`) y la decisión del
2026-11-23 (`:829-831`) ya está tomada. Con sesenta personas, dos nombres de línea iguales son cuestión de días.

## Resumen

El plan decide que en modo de tareas las líneas son por persona. Cada una se declara en
`people/<person>/lines/<line>.json` del árbol, su rama es `line/<person>-<line>` y declararla comprueba que el nombre
de la rama no choque (§3, `:133-136`). Hoy no cambia nada con la clave `tasks`. `ops line` escribe la línea en el
`ops.config.json` compartido y pide commitearlo, y la rama es `line/<línea>` para todos. Dos personas que eligen el
mismo nombre empujan a la misma rama, y la segunda recibe un rechazo de git que no dice por qué.

## Reproducción

`f3/probe16.js` del scratchpad de esta sesión, sobre `reviewBench` en sidecar (dos máquinas, `api` en un bare compartido),
con el motor de `1e0c7d9b`. Ana corre `ops line <ops> pagos api` en m1 y beto lo mismo en m2. Después cada uno commitea en su
árbol de la línea y empuja la rama.

## Síntoma

```
ana  ops line exit 0 → ✓ …/m1/lines/pagos/api  (line/pagos) |   sale de: main |   ops.config.json declara la línea: commitealo, que es de donde la lee el equipo
beto ops line exit 0 → ✓ …/m2/lines/pagos/api  (line/pagos) |   sale de: origin/main |   ops.config.json declara la línea: commitealo, …
ana: lines en ops.config.json: {"pagos":["api"]}      git status ops: M ops.config.json
beto: lines en ops.config.json: {"pagos":["api"]}     git status ops: M ops.config.json
ana: people/<yo>/lines en el árbol: false              beto: people/<yo>/lines en el árbol: false
ana: push de su línea exit 0   * [new branch]      HEAD -> line/pagos
beto: push de su línea exit 1  hint: 'git pull' before pushing again.
```

## Causa raíz

Abierto en `1e0c7d9b`:

- `engine/core/line-trees.js:21`: `BRANCH = 'line/'`, y la rama es `${BRANCH}${name}` en `engine/cli/lines.js:86` y en
  `engine/planning/lines.js:297`. Al revés, `engine/planning/lines.js:31` y `:239` sacan la línea de la rama cortando
  el prefijo. Ninguno mira la clave `tasks` ni la persona.
- `engine/core/line-trees.js:34-39` (`declared`): la única fuente de lo declarado es `lines` de `ops.config.json`. La
  leen los guards (`hooks/line-scope.js:76`, `:120`; `hooks/line-command.js:30`), `promote.js:41`, `contract.js:246`,
  `line-env.js:158` y `lines-join.js:43`.
- `engine/cli/lines.js:286`: el mensaje manda a commitear `ops.config.json`, que en modo de tareas es lo que todo el
  equipo comparte por PR.

El id de runner de una línea (`line-trees.js:63`, `<base>#line/<línea>`) no tiene el mismo problema. Es de una máquina y
de una persona, y no viaja.

## Fix propuesto

Sólo con la clave `tasks`; sin ella, todo como hoy (decisión del 2026-11-23).

1. **La declaración vive en el árbol.** `ops line <ops> <línea> <repo>…` escribe
   `people/<yo>/lines/<línea>.json` (`{ "repos": [...] }`) en vez de `ops.config.json`, y no pide commitear nada.
   `declared()` lee esas declaraciones cuando hay árbol montado y registro; sin árbol, sigue leyendo `ops.config.json`.
   Ver la decisión 1 sobre las líneas que queden en `ops.config.json`.
2. **La rama es `line/<yo>-<línea>`.** Una sola función arma la rama desde la persona y la línea, y la usan
   `lines.js` y `planning/lines.js`. El camino inverso (rama → línea) deja de cortar el prefijo: busca la declaración
   cuya rama coincide (§3: «la rama no se lee nunca al revés»).
3. **No chocar.** Al declarar, si la rama `line/<yo>-<línea>` coincide con la de otra declaración del árbol o con una
   rama del remoto que no sea de esta misma declaración, `ops line` se niega y nombra con cuál choca
   (`ana-b` con `x` y `ana` con `b-x`).
4. **La carpeta en disco no cambia:** `lines/<línea>/<repo>`. La carpeta de sesión es de una persona, así que no hay
   dos líneas con el mismo nombre en ella.

**Pruebas y mutaciones declaradas (R29):**

| Se rompe | Se pone roja |
|---|---|
| la rama vuelve a `line/<línea>` con árbol | «con árbol, dos personas en la misma línea empujan a ramas distintas» |
| `ops line` sigue escribiendo `ops.config.json` con árbol | «con árbol, la línea se declara en people/<yo>/lines y ops.config.json no cambia» |
| no se comprueba el choque con otra declaración | «ana-b con x choca con ana con b-x» |
| no se comprueba el choque con una rama del remoto | «una rama del remoto con el mismo nombre frena la declaración» |
| `declared()` deja de leer `ops.config.json` sin árbol | las de `line-trees.test.js` y `lines*.test.js` de hoy |
| la línea se lee cortando el prefijo de la rama | «ops lines lista la línea de ana por su declaración, no por la rama» |

## Decisiones

1. **Qué pasa con `lines` de `ops.config.json` en modo de tareas.** **Decidido** (Manuel, 2026-12-03), como se
   recomendaba: no declaran nada, y
   `check` da error nombrando cómo pasarlas (`ops line` con el mismo nombre, que la escribe en el árbol). Leerlas igual
   devuelve la rama compartida que este caso quita; ignorarlas sin decir nada deja líneas que existían sin guard.
2. **Cuándo se publica la declaración.** **Decidido** (Manuel, 2026-12-03), como se recomendaba: con el cierre del día, como el resto de lo propio
   (§8). Nadie espera una línea ajena, y el choque que importa —el push a la misma rama— lo frena la comprobación contra
   las ramas del remoto.

## Tradeoffs

- **Es una quita** (R29): cambiar de dónde se lee una línea y cómo se llama su rama. Cada consumidor de `declared()` y de
  `BRANCH` se lista, y la salida de antes y de después se compara sin árbol, donde no tiene que cambiar nada.
- Las ramas `line/<línea>` que ya existan en un remoto no se renombran: eso es la migración (fase 4, punto 19).
- `declared()` lo leen los guards antes de cada escritura (`line-trees.js`: «No lanza procesos»). Leer el árbol suma
  lecturas de disco, y saber quién es «yo» puede lanzar un proceso: `view.js:105` usa `C.owner`, que sin
  `CAUCE_OWNER` corre `git config user.email`. Se mide el costo por escritura, como en el 625.

## Contexto de descubrimiento

Punto 16 de la fase 3, al reproducirlo el 2026-12-03 sobre `1e0c7d9b`.

## Relacionados

- 634: `ops review-take` dentro de una línea, la otra mitad del punto 16.
- 394 y 422: las líneas y el guard de su alcance.
- 605: la revisión entre máquinas.

## Cierre

Construido en `feat/large-teams` sobre `1e0c7d9b` el 2026-12-03, junto con el 634 y el 635. El núcleo está en
`engine/core/line-trees.js`:

- Con la clave `tasks`, `declared()` lee `people/<yo>/lines/*.json` del árbol, con `ownTree()` para saber quién soy y dónde está el árbol.
- `branchOf()` da `line/<yo>-<línea>`.
- `declarations()` lista las de todas las personas, y `clash()` encuentra la de otra que da la misma rama.
- `home()` nombra dónde se declara, para los mensajes.

Sobre eso:

- `ops line` escribe la declaración en el árbol y no toca `ops.config.json`. Se niega con otra declaración que da la misma rama y con una rama del remoto que ya existe, y planta los árboles en la rama nueva.
- El retiro borra la declaración.
- `ops lines` usa `branchOf`.
- `check` da error con `lines` en `ops.config.json`.
- `sessionLine` y `ops lines env` dicen dónde no está declarada.

Recorrido del caso:

- **Prioridad, Resumen, Reproducción y Síntoma.** Hecho, con `f3/probe16.js`.
- **Causa raíz.** Las citas se sostienen sobre `1e0c7d9b`.
- **Fix, punto 1** (la declaración en el árbol). Hecho. Sin árbol montado o sin entrada en `people.json`, `ops line` se niega diciéndolo.
- **Fix, punto 2** (la rama). Hecho para lo que arma la rama: `plant`, `declaredStatus` y el retiro.
  - «El camino inverso deja de cortar el prefijo» no aplica, y la 1.ª revisión lo confirmó.
  - Los cortes que quedan (`planning/lines.js:31` y `:240`, `lines-join.js`, `promote.js:40`, `isLine` en `task-trees.js:96` y `treeAt` en `review-take.js:108`) son de la disposición de antes de 0.111.0 y miran ramas de la instancia, no las del producto.
  - Ninguna línea nueva se lee desde su rama.
- **Fix, punto 3** (no chocar). Hecho, con dos cambios:
  - El remoto se mira sólo para los repositorios que la línea suma, porque la rama de un repositorio que ya es de la línea es la suya.
  - Si `ls-remote` falla (sin `origin` o sin red), se avisa y no se frena (1.ª revisión).
- **Fix, punto 4** (la carpeta en disco). Hecho: no cambió.
- **Pruebas y mutaciones declaradas.** Hecho: las seis filas.
  - M11 (rama sin la persona), M12 (escribe `ops.config.json`), M13 (sin choque entre declaraciones), M14 (sin mirar el remoto), M15 (declaraciones de todos), M16 (las `lines` de config valen), M17 (`check` sin error), M18 (el retiro no borra), M19 (`ops lines` con la rama vieja) y M20 (`clash` no compara): todas rojas.
  - La fila «`declared()` deja de leer `ops.config.json` sin árbol» la cubren las suites de líneas de antes, que siguen en verde, y la comparación lado a lado de abajo.
- **Decisiones 1 y 2.** Tomadas por Manuel el 2026-12-03, como se recomendaban.
  - La 2 se midió: `ops tasks sync --now` publica `people/<yo>/lines/<línea>.json` (sonda `p1.js` de la 1.ª revisión), porque `publishable` trata como propio todo lo de `people/<yo>/`.
  - El cierre del día no la archiva: `personal-age.fate` sólo archiva `inbox`, `notes`, `human` y `backlog`.
- **Tradeoff 1** (la quita). Hecho: la salida de antes y de después lado a lado, abajo.
- **Tradeoff 2** (las ramas viejas no se renombran). Queda para la fase 4, punto 19.
  - Re-declarar con `ops line` reusa el árbol que sigue en `line/<línea>`, con el aviso de «otra rama».
- **Tradeoff 3** (costo en los guards). Medido por la 1.ª revisión: en sidecar con modo de tareas, `LT.trees()` suma 1 proceso (`rev-parse` del árbol), o 2 sin `CAUCE_OWNER` (`git config`), de 13 a 19 ms cada uno.
  - Lo llaman `input.js`, `files.js` y `task-trees.js` en cada escritura, también en las sesiones sin línea: de unos 9 procesos por escritura de `workspace-boundary` se pasa a 10, unos 30 ms en el banco.
  - Se dejó así. El encabezado de `line-trees.js` lo dice, y se paga una vez por proceso.

Lo que el enunciado no preveía:

- **Un ciclo de `require`.** `claims` lee `line-trees`, y la vista lee `claims`, así que `ownTree()` los pide por adentro.
- **El `--json` de `ops line`.** `declared` sigue siendo booleano, porque una prueba de antes lo leía así; el lugar va en el campo nuevo `declaredIn`.
- **Un choque posterior.** Si otra persona declara después una combinación que da la misma rama, quien ya la tenía no puede sumarle repositorios. El mensaje nombra la declaración (1.ª revisión).
- **El `ls-remote` no lleva `GIT_TERMINAL_PROMPT=0` ni un tope de tiempo** (2.ª revisión). `review-take` tampoco los lleva, así que no es una regresión de esta tanda. Queda anotado.
- **`ops worktree --line` decía «ops.config.json la declara con él, commitealo»** también con el árbol. Lo encontró el contraste del cierre. Ahora dice dónde quedó la declaración, con su prueba («ops worktree --line suma el repositorio…», roja antes del arreglo). El texto del freno de `line-command.js` ("lo que escribe en ops.config.json") y el comentario de `promote.js` se corrigieron igual.
- **Los documentos del molde.** `teamwork.md` y `OPERATING.md`, que viajan a las instancias, decían `ops.config.json` y `line/pagos` sin el modo de tareas. Se corrigieron.

Probado:

- Línea de base, con el motor de `1e0c7d9b` (`f3/probe16.out`): las dos personas en `line/pagos`, `ops.config.json` modificado en las dos, sin `people/<yo>/lines`, y el push de beto rechazado.
- Después (`f3/probe16.after.out`):
  - `line/ana-pagos` y `line/beto-pagos`;
  - `people/<yo>/lines` en el árbol;
  - `lines` ausente de `ops.config.json` (el `M` que queda es el `workspaceRoots` que escribe el banco);
  - los dos push, exit 0.
- Sin la clave `tasks`, lado a lado (`f3/same-old.out` y `f3/same-new.out`): `ops line`, `ops line --json`, `ops lines --json`, el retiro y `check` dicen lo mismo. La única diferencia es el campo nuevo `declaredIn`.
- `lines-per-person.test.js`: 10 de 10. Las dos últimas —la de `ops worktree --line` y la de los bordes de `line-trees` en proceso, que sumó la puerta de cobertura— se escribieron después de las mutaciones.
- El aviso de un `ls-remote` que falla (sin `origin`: `⚠ api: no se pudo mirar si line/ana-pagos ya existe…`, exit 0) y la negativa de `ops line` con una persona que el registro no conoce (exit 1), corridos por el contraste (`f3/redo/noorigin.js`).
- Mutaciones en copias de `ops copy` sobre el código final (`f3/mut-final2.out`): M11 a M20, rojas.

- Las sondas de después se repitieron sobre el código final, en `f3/redo/` (`probe16.out`, `probe16b.out`, `probe17.out`, `probe634real.out` y `same-new.out`): sin rutas ni SHA dan lo mismo que las anteriores, y `same-old` contra `redo/same-new` sigue difiriendo sólo en `declaredIn`.

**Sin probar:** el piloto con personas reales; otro runner; una red que no contesta al `ls-remote`; macOS y Windows.

### Lista de cierre

1. hecho: línea de base con el motor de `1e0c7d9b`, `f3/probe16.out`, antes del primer cambio.
2. hecho: en la rama `feat/large-teams`, la que está en uso.
3. hecho: siete de las diez, rojas antes de la implementación y verdes después; la de `ops worktree --line`, roja antes de su arreglo; la de los bordes en proceso mide ramas ya cubiertas por las demás (su rojo lo dan M11 y M15). La del choque por la CLI se escribió después, para que M13 no sobreviviera, y su rojo lo da M13. La de `ops lines` falló primero por leer `line` en vez de `name`: corregida la prueba, su rojo lo da M19.
4. hecho: M11 a M20, rojas en una copia sobre el código final.
5. hecho: es una quita (deja de escribir `ops.config.json` y de usar `line/<línea>` con árbol).
   - Hay aserciones de ausencia, vistas en rojo con M12 y M11: `ops.config.json` sin cambios, sin «commitealo» y la rama nueva. La de `ops worktree --line` (sin `ops.config.json` ni «commitealo») se vio en rojo antes de su arreglo.
   - La salida de antes y de después, sin árbol, va lado a lado.
6. hecho: (repetido sobre el código final, `f3/redo/`) la sonda por el CLI en un banco de dos máquinas, con repositorios y push de verdad. Lo viejo (rama compartida, push rechazado) ya no está.
7. no aplica: comandos del CLI que no dependen de un modelo, y el caso no pide una corrida real.
8. hecho: con árbol y sin él, dos personas, choque por declaración y por remoto, repositorio nuevo y ya sumado, `check` y retiro. No corrió una sesión real ni una red caída.
9. hecho: dos personas en dos máquinas, con la misma línea, y dos motores sobre los mismos bancos.
10. hecho: los consumidores de `LT.declared`, de la rama `line/…` y del JSON de `ops line` se listaron y se midieron (`line-scope`, `line-command`, `contract`, `line-env`, `lines-join`, `promote`, `planning/lines`, `worktree` y `review-take`), y se corrigieron los dos documentos del molde.
11. hecho: cuatro pasadas de subagentes que no construyeron, sobre la tanda 633-635.
    - La 1.ª encontró dos cosas que impedían entregar, y se arreglaron: el runner de `review-take` (`asked.id`) y las rutas citadas del `git log`. También varias opinables, que se arreglaron o se anotaron.
    - La 2.ª encontró el escape por un enlace dentro del árbol de la revisión, que se arregló con su prueba.
    - La 3.ª encontró que `reviewedBy` le creía al `tree:` del WIP, y se endureció con dos pruebas.
    - La 4.ª, sobre ese último cambio, no encontró nada que impida entregar; sus opinables están anotados en el 634.
    - Después, el contraste del cierre encontró el mensaje de `ops worktree --line` (633) y un hito sin prueba (635). Se arreglaron con su prueba, y una 5.ª pasada revisó esos cambios: sin nada que impida entregar. Sus tres opinables (la rama «commitealo» sin aserción, un regex truncado y la forma del fixture de `done`) se aplicaron (`f3/review5.md`).
    - Informes en `f3/review1.md` a `review4.md`.
12. hecho: pasada de comentarios. Encabezado de `line-trees.js` corregido, y cada función nueva con su contrato.
13. hecho: `npm run ci` sobre el estado final, con los archivos nuevos y los casos stageados: 2539 de 2539 y exit 0, con la cobertura sobre sus pisos (`f3/ci7.log`). Las corridas anteriores frenaron por el ancho de línea, la puerta de idioma, un comentario repetido y la cobertura de `line-trees.js` (96 % → 87 %); se arreglaron sumando pruebas, no bajando el piso.
14. hecho: el cierre recorre Prioridad, Resumen, Reproducción, Síntoma, Causa raíz, los cuatro puntos del Fix, la tabla, las dos Decisiones, los tres Tradeoffs, Contexto y Relacionados.
15. hecho: nombra lo corrido y su salida, lo que el enunciado no preveía y la línea `**Sin probar:**`.
16. hecho: `resuelto` con `resuelto-en: 0.125.0` en los dos lugares; entrada en «Agregado» de 0.125.0.
