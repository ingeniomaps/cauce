# Ramas y ciclo de integración

> Camino recomendado. Adaptar en `project.md` y registrar excepciones durables mediante ADR.

## Topología por defecto

```text
main                 tronco protegido y siempre integrable
<type>/<hito>        rama breve para una unidad revisable
release/vX.Y         opcional; solo para mantener un candidato congelado
hotfix/<slug>        emergencia desde la versión desplegada
```

No crear ramas permanentes por ambiente. `dev`, `staging` y `production` son destinos de despliegue.

## Unidad de cambio

- La épica organiza resultados de varias semanas; normalmente no es una rama.
- El hito puede ser unidad de rama y PR cuando sus tareas se revisan juntas.
- La tarea es unidad de aceptación y evidencia en DONE.
- El commit es una unidad coherente; una tarea puede necesitar varios commits.

Una rama por hito es el default, no un dogma. Dividirla si contiene grupos desplegables y revisables de forma
independiente. Si una rama vive más de una semana o acumula conflictos, reducir la unidad de integración.

## Nombres

Usar `<type>/<slug>` con un vocabulario corto, por ejemplo `feat`, `fix`, `refactor`, `perf`, `docs`, `test`,
`ci`, `build` y `chore`. El nombre documenta intención; nunca decide por sí solo versionado, permisos o CI.

## Ciclo recomendado

1. Crear la rama desde `main` actualizado.
2. Implementar tareas con commits revisables y pruebas proporcionales al riesgo.
3. Abrir PR hacia `main`; ejecutar lint, tipos, tests, integración, build y scans aplicables.
4. Usar preview efímero cuando aporte una validación que CI no puede responder.
5. Obtener las aprobaciones requeridas y mergear sin reescribir evidencia necesaria.
6. Eliminar la rama y desplegar `main` a dev si existe ese ambiente.

El proyecto decide entre merge commit, rebase o squash. Si `commitPerTask` es parte de la evidencia y los
commits son la unidad de revert, no usar squash. Si los commits intermedios no son durables, documentar por qué
el squash es preferible.

## Protección de main

- Sin commits directos, amend ni force-push.
- CI requerido sobre PR, sin depender de un whitelist frágil de nombres de rama.
- Reviews y ownership proporcionales al área cambiada.
- Lo incompleto entra apagado solo cuando existe un release toggle seguro y con plan de eliminación.

## Hotfix

Un hotfix parte del artefacto o tag desplegado, no necesariamente de `main`, porque el tronco puede contener
trabajo aún no liberado. El arreglo pasa por el camino de verificación más corto que conserve seguridad, se
versiona y vuelve a `main` mediante un cambio revisable. No termina hasta que ese retorno queda integrado.

## Publicar y la rama viva

Publicar es lo único de lo que «Autonomía» de `AGENTS.md` le niega al runner que este proyecto puede
habilitar, y `runner.allowPush` en `ops.config.json` es la autorización que R10 pide para las ramas de trabajo. La rama viva —`main`,
`master`, la rama por defecto del remoto o las que el proyecto declara en `runner.liveBranches`, como
`develop` o `production` con GitFlow— no la alcanza si el proyecto no la nombra en
`runner.pushToLiveBranches`: se confirma cada vez, con tu clic o tu sí, y frena sin salida donde no hay quien
conteste —un rol lanzado, un recorrido, CI— o si publica todas las ramas o borra la viva. Ahí sigue haciendo falta la
llave o la línea en `.ops-approval`. Un subagente no publica con ningún permiso —salvo `ops claim`, `ops done` y `ops review` en el árbol de tareas, que publican por el canal de la clave `tasks` (R10)—. Sin la llave, pasa el push
que la persona pide en el chat nombrando el remoto y la rama, o el que ella confirma cuando se frena.
Reescribir historia publicada no entra en el trato (R10): un `push --force` se frena con la llave prendida o
apagada.

**La rama viva es la rama por defecto del remoto**, la que git anota como `origin/HEAD`; `main` y `master`
cuentan siempre. Si la tuya es otra —`develop`, por ejemplo—, se declara en cada repositorio con
`git remote set-head origin develop`, y no hay un campo en `ops.config.json` que la repita. De ella dependen de
dónde nace una línea nueva, qué commits y pushes frenan los guards por caer en la viva, contra qué se cuenta lo
que lleva una línea y cuándo `ops lines join` la da por llegada. Sin declararla, en un repositorio que trabaja
sobre `develop` la línea nace de `main` —`ops line` lo muestra en su «sale de»— y el commit directo sobre
`develop` no se frena.

Commitear en la rama viva es aparte y también se pide: `autobuild` corta una rama por tarea,
`<tipo>/<slug>`, y commitea ahí sin consultar. Sólo commitea en la viva si el proyecto declara
`runner.commitToLiveBranch: true`. Y no depende de quién lo recuerde: un guard frena cualquier commit que
caiga en la rama viva y dice que se corte una rama, sin preguntarle a nadie. Pasa si lo pedís en el chat
nombrando la rama —«commiteá en main»—; «commiteá» a secas termina en una rama.

El estado de planning —la cola, los reclamos, `done/`, el INBOX, las acciones humanas— sigue la misma idea
con una diferencia: no va a una rama por tarea sino a **una sola rama de trabajo** que se acumula, con un
PR abierto. Se trabaja en la carpeta de la instancia; una línea de trabajo (`ops line`) es para cuando otra
sesión toma, a la vez, trabajo que la principal no toma. Con el árbol de tareas, la cola, los reclamos, `done/`, el
inbox y las acciones humanas viven en el árbol y los publica `ops`; a la rama de trabajo va `roadmap/`, y lo
consolidado llega a ops por su propia rama y su PR, con `ops tasks consolidate`.
