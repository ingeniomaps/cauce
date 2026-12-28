# Reclamos

Un archivo por tarea tomada, con el slug de la tarea como nombre: `dashboard-filtros.md` dice que esa
tarea la está haciendo alguien. Crearlo es tomarla; borrarlo es soltarla.

```bash
node tools/ops.js claim planning dashboard-filtros
node tools/ops.js release planning dashboard-filtros
```

Los dos escriben acá y sólo acá. La cola es de lo aprobado y la decide una persona: el motor sólo la escribe con
`ops promote`, que pasa los hitos de una épica, y con `ops done`, que saca la tarea cerrada.

## Por qué un archivo por tarea y no uno por persona

Dos personas en tareas distintas no tocan nunca el mismo archivo, así que tomar trabajo no produce
conflictos. Y dos que toman la misma sí chocan, en git, al mergear — que es exactamente donde el choque
significa algo y donde alguien lo va a ver.

Un archivo por persona invierte las dos propiedades: dos agentes de la misma persona pelean por su
archivo, y dos personas que tomaron lo mismo no chocan hasta que alguien lo nota a mano.

## Quién es «yo»: el runner, no la persona

El archivo declara dos cosas distintas. `owner` es la persona —a quién preguntarle— y sale de
`git config user.email`. `runner` es **el agente que la está haciendo**, y es lo que decide si una tarea
es tuya.

La diferencia sólo se nota con varios agentes en la misma máquina, y ahí es decisiva: dos sesiones tuyas
resuelven el mismo email, así que si lo que decidiera «esto es mío» fuera la persona, el segundo agente
tomaría por propia la tarea del primero y los dos construirían lo mismo sin que nada fallara.

Cada agente exporta el suyo:

```bash
export CAUCE_RUNNER=/ruta/de/su/arbol-de-trabajo
```

Sin la variable se deduce del árbol donde corre el proceso, lo que acierta si el agente invoca desde el
suyo y devuelve el mismo id para todos si invocan desde una instancia compartida. Eso **no queda en
silencio**: un runner lleva una tarea a la vez, así que el segundo reclamo choca y el mensaje dice qué
poner. `ops worktree` la imprime hecha.

## Qué no va acá

El plan, los pasos tildados y las decisiones en curso viven en `wip/<runner>.md`, que es local y no viaja por
git: cambian en cada paso y no le sirven a nadie más. Acá va lo poco que el equipo necesita —qué está
tomado y por quién—, que cambia dos veces por tarea.

Son también dos exclusiones distintas: el reclamo evita que dos runners tomen la misma tarea, y el WIP
evita que un runner lleve dos.

## Un reclamo sin empujar no protege

El otro runner lee lo que hay en su copia. Tomar una tarea y no commitear el archivo se ve igual que no
haberla tomado, y por eso `ops claim` lo recuerda al terminar. Si el repositorio no tiene remoto lo dice, y con
`runner.allowPush` apagado recuerda que ese push lo pide una persona.

## Cuando alguien se va

Un reclamo abandonado bloquea su tarea para siempre. `ops check` avisa a los tres días **sin señales de
avance**, que no es lo mismo que tres días desde que se tomó: lo que mira es si la rama `task/<tarea>`
tiene commits **propios**, los que no están en el tronco. Una rama recién creada hereda la historia
entera, así que sin esa distinción toda rama parecería haber avanzado el día que se creó. Una tarea larga que sigue recibiendo commits no se apura nunca; una que se detuvo se ve aunque el
reclamo sea de anteayer.

Sin repositorio resoluble —el `service:` no cae en ninguna raíz declarada, o el proyecto nombra sus ramas
de otra forma— el aviso vuelve a mirar sólo la fecha. Degrada a lo que había antes, no rompe.

Soltarlo es borrar el archivo a mano, y `ops release` se niega a hacerlo por vos: liberar el trabajo de
otro es una decisión, no un comando.

## Con el árbol de tareas

Con la clave `tasks` en `ops.config.json` se reclama el hito, no la tarea: `ops claim` publica `claims/<hito>.md` en la
raíz del árbol, y la tarea se reserva en tu carpeta, `people/<vos>/claims/<tarea>.md`, con el mismo `owner` y `runner`
de arriba —`owner` es ahí tu clave del registro de personas, no el email—. Esta carpeta de ops queda para lo que todavía
se toma con la mecánica de antes. El reclamo viejo de un hito lo suelta quien lidera su alcance con `ops release`, sin
borrar nada a mano. Todo eso está en `delivery/tasks.md`.

Cuando la tarea pasa a Review para que la revise otra persona, `ops review <planning> <tarea> --pr <url>` escribe en la
reserva tres campos y la publica en el momento:

```markdown
phase: review
branch: task/cobrar
pr: https://github.com/acme/pagos/pull/42
```

`phase: review` es lo que busca quien revisa —`ops review-take` se niega sin él—, `branch` es la rama que se empujó,
`task/<tarea>` si no se dice otra con `--branch`, y `pr` es por donde quien revisa lee el código. La reserva la lee toda
la organización: `--pr` se niega con usuario, clave, query o fragmento en el enlace.

La reserva del árbol lleva además dos horas que escribe el motor, en UTC: `taken`, cuando se reservó, y `submitted`, la
primera vez que pasó a Review. Las lee `ops metrics`, y `ops done` las copia en la entrada de `done/`, porque la
reserva se suelta después del cierre.
