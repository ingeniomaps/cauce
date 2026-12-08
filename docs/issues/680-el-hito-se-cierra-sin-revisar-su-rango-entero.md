---
caso: 680
titulo: el hito se cierra sin revisar su rango entero
estado: resuelto
resuelto-en: 0.125.0
prioridad: media
version-detectada: 0.125.0
---

# 680 — El hito se cierra sin revisar su rango entero

**🟢 resuelto en 0.125.0** · detectado en 0.125.0 · prioridad **media**: cada tarea se revisa sola, y lo que dos tareas del mismo
hito rompen juntas no lo mira nadie antes del checkpoint humano.

## Resumen

En `/autobuild`, Review mira el diff de **una** tarea. Al terminar el hito, el recorrido escribe el checkpoint
(`automatization/workflows/autobuild.js` → el bloque `human-checkpoint`) con las tareas, la evidencia y las acciones
pendientes, pero nadie revisa el rango completo del hito: la tarea 3 que rompe un supuesto de la tarea 1, una
duplicación que nace en dos tareas, una regla que ninguna tarea sola cruzaba. Quien resuelve el checkpoint lee la
evidencia de cada tarea, no el diff entero.

## Medición del 2026-12-08

Una instancia lo construyó por su cuenta: antes de cerrar cada entrega, una sesión reparte el diff del rango en
baldes (código productivo, pruebas, infraestructura), lanza revisores en paralelo con las reglas que tocan cada balde,
consolida y escribe el eje «Calidad de código» de la medición de cierre.

- Corrió en **26 de 26** entregas, desde el 2026-11-10.
- En 18 de las 26, la sección de calidad tiene hallazgos marcados (🔴 o `introducido <sha>`); en 8, ninguno.
- Costo: de 1 a 8 subagentes por entrega.

Es la señal de uso más fuerte de la auditoría: se usa en cada cierre y encuentra algo en dos de cada tres.

## Reproducción

No es un defecto que se reproduzca con una salida: es una fase que falta. Lo comprobable:

    grep -n "rango\|range" automatization/workflows/autobuild.js

no devuelve ninguna revisión del hito, y la única fase entre la última tarea y el checkpoint es la escritura del
checkpoint.

## Causa raíz

Review se diseñó por tarea (caso 105 y siguientes), y el checkpoint entre hitos se pensó como lectura humana de la
evidencia, no como revisión de código.

## Fix propuesto

**Antes de construir hay que decidir** las preguntas de «Decisiones». La forma propuesta:

- **Clave** `runner.milestoneReview` en `ops.config.json`, booleana. La plantilla la trae en `true`. Apagarla es una
  quita, así que entra al guard de claves (`engine/hooks/config-keys.js`) como `turnedOff`, igual que
  `humanCheckpointBetweenMilestones`.
- **Cuándo:** al terminar el hito, antes de escribir el checkpoint, con las mismas condiciones que él (hito
  completo, sin corte por `--max` ni revisión ajena). Sin checkpoint humano no corre: sus hallazgos necesitan a una
  persona.
- **Rango:** por repositorio, los commits de las tareas del hito, que ya están en `commit:` de cada entrada de
  `done/`.
- **Revisores:** el diff se reparte por balde —productivo, pruebas, infraestructura—, con un revisor por balde que
  tenga archivos, hasta tres. Cada uno recibe su parte del diff y las reglas que rigen (`governing`), y reporta sólo
  lo que el rango escribió.
- **Salida:** los hallazgos van a una sección «Revisión del hito» del checkpoint, separando lo que impide aprobar de
  lo opinable (R3). No corrige código ni crea tareas: lo decide quien resuelve el checkpoint.

## Decisiones

1. ¿La plantilla la trae prendida? La medición dice que encuentra algo en dos de cada tres cierres; el costo es de
   uno a tres subagentes más por hito.
2. ¿Los hallazgos van sólo al checkpoint, o lo que impide aprobar se vuelve tarea en la cola?
3. ¿Reparto por balde de archivos, o por los revisores del reparto (`cast`) de las tareas del hito?

## Tradeoffs

- **Costo:** de uno a tres subagentes por hito, más el que consolida.
- **Baja a las instancias nuevas:** `upgrade` no toca `ops.config.json`, así que una instancia existente la prende a
  mano; sin la clave, `contract` da `false` y no cambia nada.
- **`autobuild.js` crece una fase** sobre un archivo que ya pasa el umbral por diseño (`test/repo/repo.test.js`).
- **Pide una corrida real:** un banco con un hito de dos tareas donde la segunda rompe un supuesto de la primera, que
  la revisión por tarea no ve. Unos USD 15-20; se pregunta antes.

## Contexto de descubrimiento

La auditoría de instancias del 2026-12-08, ítem 14.

## Relacionados

- 105: el revisor nombra sus reglas.
- 684: `review-read` contrasta las reglas que el revisor declara.

## Cierre

Las tres decisiones las tomó la persona el 2026-12-08: prendida en la plantilla, hallazgos sólo al checkpoint, y
revisores por tipo de archivo.

- **Clave `runner.milestoneReview`:** se hizo. Está en la plantilla en `true`, en el schema, en `validate.js` como
  booleano opcional, en `contract` como `milestoneReview` y en el guard de claves como `turnedOff`.
- **Cuándo:** se hizo. Corre dentro del bloque del checkpoint, con sus mismas condiciones, antes de escribirlo.
- **Rango:** se hizo distinto. El fix proponía leerlo de `commit:` en `done/`, y la primera revisión independiente mostró
  que no alcanza. Esa entrada nombra el repositorio y no su ruta, y con el árbol de tareas ni siquiera vive en `done/`.
  Además `<primero>^..<último>` arrastraba los commits de planning y las ramas por tarea. Ahora el recorrido guarda, al
  cerrar cada tarea, sus commits y la raíz del repositorio: la devuelve quien commitea (`repo`, con
  `git rev-parse --show-toplevel`) o, en una línea, `tree.repo`. Un clerk corre un `git show --name-only` dictado
  sobre esos commits.
- **Revisores:** se hizo. Hay hasta tres, uno por tipo con archivos —productivo, pruebas, infraestructura—, y lo
  generado no va a ninguno. Las reglas llegan por `SCOPE()` y las que cada uno declara salen en la sección.
- **Salida:** se hizo. La sección «Revisión del hito» trae primero lo que impide aprobar y después lo opinable. No
  corrige ni crea tareas.
- **Lo que el enunciado no preveía:** un hito que cruza corridas, cortado por `--max` o frenado a mitad. La revisión
  cubre sólo las tareas que cerró esta corrida, y la sección lo dice con sus nombres. Se decidió no resolverlo acá ni
  abrir un caso: la lista de tareas del checkpoint tiene la misma limitación desde antes, y no hay fuente en disco que
  diga a qué hito perteneció una entrada de `done/`. También: sin raíz de repositorio la tarea no se adivina desde el
  servicio y queda nombrada («Sin commit que revisar»); un repositorio sin listar impide decir «Sin hallazgos».

**Probado:** corrida real en `/var/tmp/cauce-run-680`, un banco sidecar, con el motor de este árbol y un hito de dos
tareas. `saludo-por-nombre` rechaza el nombre vacío; `nombre-sin-espacios` recorta los bordes. Sesión `2d3a98c2`,
USD 19,23, exit 0.

- **El defecto cruzado apareció:** la segunda tarea recorta después de la guarda, y `greet('   ')` devuelve `Hola, `.
- **Los pasos:**
  - los dos `commit` devolvieron `repo: /var/tmp/cauce-run-680/app`;
  - `milestone-files:/var/tmp/cauce-run-680/app` corrió;
  - corrieron `milestone-review:productivo` y `milestone-review:pruebas`; infraestructura no tenía archivos.
- **El checkpoint:** `checkpoints/saludo.md` trae «## Revisión del hito», con dos hallazgos que impiden aprobar sobre
  `5738c8e` y lo opinable aparte.
- **Contra la revisión por tarea:** la de `nombre-sin-espacios` sondeó `greet('   ')` y aprobó. Build de
  `saludo-por-nombre` había dejado la pregunta del contrato como acción humana (`open-decisions`). Ninguna revisión por
  tarea la marcó como regresión que impide aprobar.
- **Lo viejo se fue:** el checkpoint del banco del caso 670 (`version.md`), escrito con el motor anterior, no tiene
  la sección; el de este banco sí, una vez.

En el arnés, sin la clave, con la clave en `false` o sin checkpoint, no corre ningún paso de la fase ni aparece la
sección.

**Sin probar:** tres caminos que sólo cubre el arnés:
- la fase en una línea de trabajo real;
- con dos repositorios reales;
- en el rol review, donde la raíz la devuelve `commit-found`.

Tampoco se comprobó si el runner real descarta un campo que el schema no admite o rechaza la respuesta entera. La
prueba fija que el schema admite `repo`.

### Lista de cierre

1. hecho: línea de base con `node --test test/workflows/*.test.js`: 385 pass y 3 fail, que eran las pruebas nuevas en
   rojo.
2. hecho: rama `feat/instance-audit-defects`.
3. hecho: `autobuild-milestone-review.test.js` en rojo (1 pass, 3 fail) y después en verde.
4. hecho: mutaciones en la copia (`ops copy`), todas en rojo.
   - Sobre el código final: M1, M9-M12, N3, N5, N6, N8 y P3-P9.
   - Las X1-X12 del contraste.
   - X13, sobre la caída a `commit.repo`.
   - M2-M8, N1, N2, N4, N7, N9, N10, P1 y P2 apuntaban a versiones anteriores. El contraste rehízo su equivalente
     sobre el código final (X1-X10), en rojo.
   - Sobrevivieron P4 (se agregó el caso de dos repositorios) y X8, X11 y X12, que quitaban el pedido de `repo` o su
     campo del schema. Se agregó la prueba «quien commitea y quien encuentra el commit devuelven la raíz del
     repositorio», y ahí dan rojo.
5. hecho: la ausencia de la sección sin la clave está asercionada; la salida de antes y la de después se comparan en
   los checkpoints reales de los bancos 670 y 680.
6. hecho: banco sidecar real, sin dobles. Lo viejo se fue: el checkpoint anterior no tiene la sección.
7. hecho: `/autobuild` real con Claude, USD 19,23.
8. hecho: «Probado» enumera los caminos que corrieron, y «Sin probar» los que no. La corrida usó el motor final.
9. no aplica: la fase no coordina runners ni raíces. Los dos repositorios se ejercieron en el arnés.
10. hecho: dependientes revisados:
    - el schema `COMMIT`: `planning-block`, `planning-commit` y `closing-commit` no leen `repo`; `commit-found` sí, y
      ahora lo pide y tiene prueba;
    - la puerta de llamadas de `workflows.test.js`;
    - el conteo de `runners-contract`;
    - el guard de claves y su tabla de pruebas.
11. hecho: cuatro pasadas independientes.
    - La primera encontró tres defectos que impedían entregar.
    - La segunda encontró uno: la ruta del repositorio.
    - La tercera no encontró nada que impida entregar. De lo opinable se aplicaron el comentario, la caída a
      `commit.repo` y la precedencia fijada en la prueba.
    - La cuarta revisó esos cambios y la prueba de `repo` que pidió el contraste, y tampoco encontró nada. Su opinable
      se aplicó: la prueba de la caída a `commit.repo`, vista en rojo con X13.
12. hecho: pasada de comentarios. El encabezado largo de la prueba repetía el del código: quedó en una línea. El
    comentario de la prueba de línea se quitó.
13. hecho: `npm run ci` exit 0, 2707 pass, con todo stageado y después del último cambio.
14. hecho: este cierre recorre el fix propuesto, las decisiones y los tradeoffs. El tradeoff de `upgrade` estaba mal y
    se corrigió.
15. hecho: «Probado», «Sin probar» y lo que el enunciado no preveía.
16. hecho: estado `resuelto` en los dos lugares, `resuelto-en: 0.125.0` y entrada en «Agregado» de 0.125.0.

