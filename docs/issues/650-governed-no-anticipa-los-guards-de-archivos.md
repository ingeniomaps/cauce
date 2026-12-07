---
caso: 650
titulo: ops governed sólo anticipa el guard de gobernanza, y los de archivos se descubren en Build
estado: resuelto
resuelto-en: 0.125.0
prioridad: media
version-detectada: 0.125.0
---

# 650 — `ops governed` sólo anticipa el guard de gobernanza, y los de archivos se descubren en Build

**🟢 resuelto en 0.125.0** · detectado en 0.125.0 · prioridad **media**: es un pedido. Una instancia tuvo dos tareas cuyo plan
pedía editar una plantilla de entorno y una migración ya commiteada; quien construye es un subagente, no puede esperar
la aprobación, y se supo recién en Build.

## Resumen

Con el plan aprobado, `autobuild` pregunta `ops governed` y para antes de construir si el plan toca gobernanza sin
aprobar (caso 383). Los demás guards que frenan una edición por su ruta —una credencial, un generado, una migración que
ya viajó, un snapshot del sincronizador, el motor instalado y los `guards.pre-files` del proyecto— no se preguntan: el
subagente que construye choca con ellos, y la corrida pierde el Build.

## Reproducción

En una instancia embebida con el molde:

    echo x > app/api.generated.ts
    node tools/ops.js governed planning --json app/api.generated.ts .env.production app/alta.js

## Síntoma

Con el motor de `main` (e01103d1):

    {"governed":[],"pending":[]}

Y editar cualquiera de las dos primeras frena: `guard-files.sh` devuelve 2 con «parece código generado» y «parece
contener secretos».

## Causa raíz

`engine/cli/governed.js`, `governed`: sólo llama a `governedOf`. `automatization/workflows/autobuild.js`, el bloque que
sigue al plan aprobado, sólo lee `pending`.

## Fix propuesto

- `ops governed` les pregunta a los guards de archivos que juzgan la ruta sola, con la edición que haría quien
  construye, y a los `guards.pre-files` del proyecto. Devuelve `guarded`: archivo, guard, primera línea del bloqueo y
  si espera a una persona.
- `autobuild` para antes de construir, con su fila de acción humana, cuando alguno espera a una persona
  (`plan-needs-approval`), y la parada dice la ruta que se pega en `.ops-approval`. Lo que frena un guard del
  proyecto no se aprueba ahí: se resuelve como diga su motivo. Lo que quien construye resuelve solo —un generado, una
  migración que ya viajó— viaja como condición.

## Tradeoffs

- **Quedan afuera** los guards que leen la sesión o el contenido: `workspace-boundary`, `plan-first`, `ops-config`,
  `runtime` y `test-evidence`. Ésos siguen contestando en Build.
- **El motor enlazado**: con `node_modules/@ingeniomaps/cauce` como enlace, el guard `engine` frena al editar y acá
  no se anticipa, porque la ruta se resuelve antes de preguntar.
- **Por un enlace simbólico** la ruta que la parada manda a pegar es la real, y el guard de edición coteja la que
  se le pasa: si quien construye entra por el enlace, frena igual y nombra la otra línea.
- **No ve lo concedido en el chat**, igual que la pregunta por gobernanza.
- **Un guard que falla sin llegar a juzgar** tira la respuesta entera, también la de gobernanza. `autobuild` lo lee
  como «la pregunta no se pudo hacer» y sigue: se pierde el aviso temprano, no el freno.
- **La condición viaja con las de la crítica**, bajo el mismo rótulo; su texto dice que viene de un guard.
- **Una parada más** donde antes la corrida seguía y a veces quien construye esquivaba el archivo. Para sólo con lo que
  el guard iba a frenar igual.
- **Los guards del proyecto corren una vez por archivo del plan**, con su tope de tiempo por evento.
- **El contrato de `autobuild` cambia**: una parada nueva en la familia Persona.

## Contexto de descubrimiento

Auditoría de una instancia sidecar: tiene un script propio que hace esta pregunta por cada tarea al plantear un hito.

## Relacionados

- 383: la pregunta por gobernanza, que ésta extiende.
- 428: los guards del proyecto.

## Cierre

**Fix propuesto, motor.** Se hizo: `guardOf` en `engine/cli/governed.js` le pregunta a `secrets`, `generated`,
`migrations`, `integration-snapshot` y `engine` con la edición que haría quien construye, y a los `guards.pre-files`
del proyecto. `guarded` trae archivo, guard, motivo, `needsPerson` y `approve`.

**Fix propuesto, recorrido.** Se hizo distinto en dos cosas que halló la revisión independiente. Si espera a una
persona se decide por el propio bloqueo —el que abre con la frase de `SELF_FIX` no espera a nadie—, así que una
migración que ya viajó viaja como condición y no para. Y la parada lista la ruta que se pega en `.ops-approval`, la que
el guard coteja; lo de un guard del proyecto, que no lee ese archivo, se dice aparte.

**Tradeoffs.** Los guards que quedan afuera están nombrados en el código y acá. La parada de más: para sólo con lo que
el guard iba a frenar. Los guards del proyecto corren una vez por archivo: sin medir el tiempo con muchos archivos. El
contrato cambió: `plan-needs-approval` está en `engine/planning/stops.js` y en `PROTOCOL.md`, y la prueba que compara
las paradas en los dos sentidos pasa.

Lo concedido en el chat no se ve, como ya pasaba con la gobernanza: sin cambio. Un guard que falla sin juzgar tira la
respuesta entera: se intentó tragarlo, no hubo forma de provocarlo para probarlo —los guards del motor no fallan con
una configuración rota— y se dejó como estaba, declarado. El rótulo de la condición y una respuesta sin `approve` de
un motor anterior quedan anotados sin caso: motor y recorrido viajan en el mismo paquete.

**Lo que el enunciado no preveía.** Ordenar las lecturas de la ruta por la que existe sobraba —la mutación que lo
quitaba sobrevivió— y se sacó. El motor enlazado y la ruta por enlace simbólico no se anticipan bien: anotados en
Tradeoffs, sin caso, porque el bloqueo de Build nombra la línea correcta. `guardOf` no deja estado: la revisión midió
`git status` y el registro del chat iguales antes y después.

**Lo que mostró la sonda real.** Con `--service`, un archivo frenado pide una aprobación por lectura y la corrida no sigue hasta que estén todas,
aunque se edite una sola; los guards del proyecto corren una vez por lectura. Si la instancia sidecar tiene además una
carpeta propia con el nombre del servicio, esa lectura ya no se pregunta, y una ruta escrita `./servicio/…` sigue
armando `servicio/servicio`. Anotados, sin caso.

**Lo que mostró el recorrido real.** Una respuesta de `governed` con `readOk: false` sigue sin frenar nada: el
recorrido continúa como antes de este caso. La línea aprobada no se borra al cerrar la tarea y vale también para leer
ese archivo por shell; `closing` lo avisa. La exención del guard deja pasar lecturas armadas a propósito que ya pasaban
con otro verbo —`… governed .env | xargs cat`, un `ops.js` propio, `NODE_OPTIONS`—: es la clase que el encabezado del
guard declara abierta. El paso `review-read` no corrió, como en el 652. Anotados, sin caso.

**Qué se corrió.**

- `ops governed planning --json` sobre la misma instancia de sonda: con el motor de `main`
  `{"governed":[],"pending":[]}`; con la rama, `guarded` con `app/api.generated.ts` (`generated`) y `.env.production`
  (`secrets`).
- La revisión, en un banco: pegando en `.ops-approval` los `approve` tal cual, la siguiente `ops governed` devuelve
  sólo lo del guard del proyecto, y el guard real de edición pasa de `exit 2` a `exit 0`.
- El recorrido en el arnés: para con `plan-needs-approval` sin llegar a Build y deja su fila; con un generado sigue y
  la condición llega a un pedido posterior.
- Nueve mutaciones en una copia: ocho rojas y la del orden, que sobraba.
- Una corrida real de `/autobuild` en un banco sidecar instalado, con el motor de la rama y una tarea cuya aceptación
  pide escribir `.env.production`: paró sin construir, pero en Ready, con `not-ready` y su fila humana, que manda a
  pegar en `.ops-approval` la misma ruta absoluta. Costó USD 5,72. La parada nueva no llegó a ejercerse: cuando la
  aceptación nombra el archivo, Ready lo ve antes. Queda para el plan que elige solo un archivo que la tarea no nombra.
- Dos sesiones reales de `claude -p` con el pedido textual de la fase, sacado del arnés, en un banco sidecar, con el pedido de gobernanza sobre un plan que edita `.env.production`: las dos
  devolvieron `readOk: true` y `guarded` tal cual, con `guard`, `needsPerson` y `approve`.
- Esa sonda mostró un defecto: en un sidecar el servicio es un nombre y vive al lado de la instancia, y la ruta a
  aprobar salía bajo la instancia. Ahora `governed` ubica el servicio donde la instancia lo declara y reporta cada
  lectura que frena, no la primera. Prueba nueva roja con el motor anterior y verde después; siete mutaciones rojas
  en una copia. Sobreviven cinco —sin `new Set`, sin `real()` en esas rutas, sin mirar si hay servicio, sólo la
  primera raíz, y el prefijo comparado sin la barra—: anotadas.
- Con el motor final, la misma pregunta por CLI en el banco de la sonda: una entrada con el motor anterior, bajo la
  instancia; dos con éste, la segunda bajo el servicio.

- Un `/autobuild` real en un banco sidecar instalado, con una tarea cuya aceptación no nombra el archivo y cuyo plan
  elige solo crear `.env.production` en el servicio. Con el motor de ese momento **la parada no ocurrió**: el guard
  que frena leer credenciales por shell frenó la propia pregunta `ops governed … .env.production`, la respuesta
  volvió con `readOk: false`, el recorrido la ignoró y terminó en `build-blocked` (USD 9,00).
- El arreglo: `secrets-shell` deja pasar esa pregunta, que consulta rutas y no las abre, y sólo ésa. Prueba nueva con
  tres formas que pasan y catorce que frenan; siete mutaciones rojas en una copia. La revisión independiente comparó
  103 comandos contra el motor anterior y halló dos retrocesos —`>(cat …)` y `su -c '…'` delante—, cerrados con su
  prueba. Midió además que `ops governed` no imprime el contenido de lo que recibe.
- El banco rehecho, con el motor arreglado: `governed` volvió con `readOk: true` y el guard `secrets`, y el recorrido
  paró con `plan-needs-approval` sin WIP ni Build, con su fila humana y la ruta del servicio a aprobar (USD 6,72).
- Con esa ruta pegada en `.ops-approval` y la fila pasada a resuelta, se relanzó `/autobuild` —una corrida nueva, no
  la reanudación por id que la anterior ofrecía—: `governed` devolvió `guarded` vacío, Build escribió el archivo, la
  tarea cerró con su commit y la corrida terminó en el checkpoint del hito (USD 17,30, con Ready y Plan rehechos).
- Un primer intento no valió (USD 2,61): se lanzó desde la carpeta de la instancia y no desde la raíz del banco.

**Sin probar:** el tiempo de los guards del proyecto con muchos archivos. Un servicio declarado en dos raíces. Dos
entradas `guarded` del mismo archivo en un recorrido real. `approve` medido sólo con `secrets`. `--service` con guards
del proyecto. La reanudación por id de corrida; relanzar con sólo la línea aprobada o sólo la fila resuelta. La parada
con un guard del proyecto en un recorrido real.

### Lista de cierre

1. hecho: `ops governed --json` con el motor de `main`, sin `guarded`, y los dos guards frenando la edición.
2. hecho: rama `feat/instance-audit-defects`.
3. hecho: las pruebas del motor y del recorrido pasan con el cambio; el rojo de cada una se vio por mutación, porque se escribieron junto con el código.
4. hecho: nueve mutaciones en una copia; ocho rojas, y lo que mutaba la novena se quitó. De la exención del guard, siete mutaciones rojas; las seis que la revisión vio sobrevivir sumaron su caso.
5. hecho: la exención del guard es una quita; su antes y después son 103 comandos corridos contra el motor anterior, y los dos retrocesos que salieron tienen aserción de que frenan.
6. hecho: el comando real en una instancia de sonda y en un banco, y el guard real de edición antes y después de aprobar.
7. hecho: `/autobuild` real en un banco sidecar instalado, con el motor final: paró con `plan-needs-approval` sin WIP ni Build, y relanzado con la ruta aprobada construyó, commiteó y cerró la tarea. Con el motor anterior al arreglo del guard la misma tarea llegó a Build y paró con `build-blocked`.
8. hecho: corrieron secretos, generado, migración que ya viajó, aprobado, variable de escape, guard del proyecto y las dos lecturas con `--service`; no corrieron `integration-snapshot` ni `engine`. Con `--service` corrieron además el servicio declarado al lado y el servicio sin declarar; no corrieron dos raíces. La sonda real es anterior a ese cambio: con el motor final la pregunta se rehízo por CLI.
9. no aplica: no coordina runners ni ramas.
10. hecho: consumidores de `ops governed --json`: sólo `autobuild`, cuyo esquema `GOVERNED` se amplió; `stops.js` y `PROTOCOL.md` al día; `AP.HOW` usa la misma constante `SELF_FIX`. De que `node … .env*` frenara siempre dependían el encabezado de `secrets-shell.js` y el README de hooks: ninguno lo afirma así, y la exención queda dicha junto a su código.
11. hecho: dos pasadas de revisión independiente; la segunda sin nada que impida entregar. Una tercera pasada revisó cómo se reconoce «ninguno» y las lecturas de `governed`: nada que impida entregar. Lo que anotó se corrigió con prueba y mutación —el prefijo `servicio/servicio` y las dos formas de «ninguno»— o quedó declarado. Esa corrección la miró el contraste del cierre, no una cuarta pasada: sin retrocesos contra el motor anterior en 27 configuraciones. La exención del guard tuvo su propia pasada independiente; la corrección que propuso se aplicó tal cual, con los casos que pidió, y esa versión no tuvo otra pasada.
12. hecho: pasada de comentarios sobre el diff.
13. hecho: `npm run ci` con lo nuevo stageado, 2628 de 2628, exit 0, con el estado del caso ya puesto.
14. hecho: recorre las dos partes del Fix propuesto y los Tradeoffs.
15. hecho: nombra lo corrido con su salida y lleva `**Sin probar:**`.
16. hecho: `resuelto` con `resuelto-en: 0.125.0` en los dos lugares; entrada en «Agregado» de 0.125.0.
