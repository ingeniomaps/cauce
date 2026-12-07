---
caso: 656
titulo: el pedido de review-read lleva la raíz del repositorio sin resolver y el paso no corre
estado: resuelto
resuelto-en: 0.125.0
prioridad: media
version-detectada: 0.125.0
---

# 656 — El pedido de `review-read` lleva la raíz del repositorio sin resolver y el paso no corre

**🟢 resuelto en 0.125.0** · detectado en 0.125.0 · prioridad **media**: el contraste de lo que leyó quien revisa (caso 549) no
corre cuando el servicio se declara por nombre, y la entrega sale con «opened declarado, no comprobado».

## Resumen

Después de Review, `autobuild` le pide al agente de oficina que corra `ops review-read` para comprobar, en la
transcripción, qué archivos del diff abrió quien revisó. El pedido no trae la raíz del repositorio: trae el texto
`<raíz del repositorio git dueño de app>` para que el agente lo resuelva, y en la misma oración le prohíbe correr
otra cosa. El agente no puede resolverlo sin romper el pedido, así que no corre el comando.

## Reproducción

Un `/autobuild` real de carril completo o lite en un banco sidecar instalado, con `(service: app)` en la tarea y
`workspaceRoots: app → ../app`. El paso se lee en el diario de la corrida, en el resultado de `review-read`.

## Síntoma

Dos corridas reales de dos, el 2026-12-06, con Claude Code:

    {"found": false, "unread": [], "why": "No corrí el comando: el pedido trae un marcador sin resolver,
    \"<raíz del repositorio git dueño de app>\", en lugar de una ruta concreta. Resolverlo exigiría correr otro
    comando (por ejemplo git rev-parse) o adivinar la ruta, y el pedido prohíbe ambas cosas; …"}

La entrada de `done/` queda con `opened declarado, no comprobado (…)` y el resumen de la corrida lo avisa.

## Causa raíz

`automatization/workflows/autobuild.js:2486-2490`: el pedido arma el comando con el marcador literal y cierra con
«No abras ningún archivo ni corras otra cosa». `engine/cli/review-read.js:125-134` recibe esa raíz como primer
argumento y la usa para resolver las rutas del diff contra la transcripción.

En tres corridas reales anteriores el paso devolvió `found: true`; en ésas el servicio de la tarea era una ruta
absoluta. Que ésa sea la diferencia es una hipótesis: no se midió con el mismo banco y las dos formas.

## Fix propuesto

Que la raíz la resuelva el motor y no el agente: `ops review-read --service <servicio>` la saca de donde la
instancia declara el servicio, como ya hacen `review-take` y `worktree` con `serviceDirs`
(`engine/core/repos.js:43`), y el pedido pasa el nombre del servicio, que el recorrido sí tiene. Con el árbol de
trabajo de la tarea, la raíz es la de ese árbol: hay que decidir cuál de las dos recibe.

## Tradeoffs

- **Cambia quién resuelve la raíz**, que es una quita en el sentido de R29: pide el resultado de antes y el de
  después sobre el mismo caso. El de antes, con servicio por ruta absoluta, hay que volver a medirlo.
- **El arnés no lo ve**: el paso corre sólo cuando Review devuelve archivos del diff, y lo que falla es lo que el
  agente hace con el pedido. La prueba que lo cierra es una corrida real, o el pedido suelto con `claude -p`.
- **Con el servicio en dos raíces** no hay una sola raíz que pasar.

## Contexto de descubrimiento

Las corridas reales con que se cerraron los casos 650 y 652. El recorrido no falló: avisó el paso sin comprobar.

## Relacionados

- 549: el contraste que este paso hace.
- 650, 652: sus cierres lo anotan.

## Cierre

**Fix propuesto.** Se hizo: `ops review-read --service <servicio>` resuelve la raíz con `reposFor`, desde la instancia
que contiene la carpeta en que se invoca, y fuera de una lo dice; una ruta absoluta se toma por su repositorio. Si el nombre está en
dos repositorios o en ninguno, contesta `found: false` con el motivo. La decisión que el caso dejaba abierta: con
árbol de la tarea el recorrido pasa la raíz de ese árbol, que ya tiene resuelta, y sin árbol pasa el servicio.

**Causa raíz, la hipótesis.** Sigue sin medirse si con el servicio por ruta absoluta el pedido viejo corría, que es
el «antes» que Tradeoffs pedía volver a medir. Medirlo pide un recorrido real con el motor anterior, y el arreglo
quita el marcador en las dos formas: es el punto 7.

**Tradeoffs.** La quita: antes y después sobre las transcripciones reales de las dos corridas, con la raíz puesta a
mano y con `--service app`, dan lo mismo. El arnés no lo ve: se cerró con una corrida real. Con el servicio en dos
raíces el comando se niega nombrándolas, con su prueba.

**Lo que anotó la revisión y no se tocó.** Otros dos pedidos del recorrido le dejan al agente resolver la raíz del
repositorio —la lista de archivos del diff y el de la línea 2181—; no prohíben correr otra cosa y en las corridas
reales funcionaron. El agente de oficina suele agregar `; echo "exit=$?"` al comando y el permiso del runner se lo
frena una vez. Y un `Grep` le mostró a quien revisó el contenido de un archivo que el guard de credenciales le negó
por shell: es de otro guard, anotado sin caso.

**Lo que el enunciado no preveía.** El pedido suelto con `claude -p` no reproduce el defecto: fuera del recorrido el
agente corrió el comando también con el pedido viejo, dos de dos. La negativa apareció sólo dentro de un recorrido.
Y `test/workflows/autobuild-review-coverage.test.js` afirmaba el marcador: era el dependiente, y se corrigió.

**Qué se corrió.**

- Las pruebas nuevas contra el motor anterior, en una copia: tres rojas; con el arreglo, verdes.
- Once mutaciones en una copia. Diez rojas, tres de ellas después de sumar su caso: sin exigir un solo repositorio,
  resolver también la raíz dada, y la tarea sin servicio. Sobrevive una equivalente: `task.service` en lugar del
  servicio declarado, que sin árbol son el mismo valor. La revisión corrió ocho más, todas rojas.
- El comando sobre las transcripciones reales de las dos corridas donde el paso no había corrido, desde la raíz de
  cada banco: con la raíz a mano y con `--service app`, la misma salida; `found: true` en las dos.
- Cinco sesiones reales con el pedido suelto, tres con el nuevo y dos con el viejo: las cinco corrieron el comando.
  No discrimina (USD 2,59).
- Un `/autobuild` real en un banco sidecar instalado, con el motor de este cambio y la misma tarea de la corrida
  donde el paso no había corrido: `review-read` devolvió `{"found": true, "unread": [".env.production"]}` y la
  corrida cerró la tarea (USD 18,70). El guard de credenciales le frenó a quien revisó la lectura por shell de ese
  archivo; su contenido le llegó por un `Grep`, que `review-read` no cuenta, así que el paso lo da por no leído.
  «Declarado, no comprobado» no aparece en su `done/`, y sí en los de las dos corridas anteriores. El banco llevaba
  la ruta ya aprobada en `.ops-approval`, sembrada al armarlo, para que no parara antes de Review.
- Después de esa corrida, por la revisión independiente: el comando sube hasta la instancia y dice si se lo corre
  afuera, y el pedido escapa el servicio y el árbol con `shellArg` y pasa `.` si la tarea no declara servicio. Con
  esa versión se repitió el comando sobre las transcripciones de las tres corridas reales, desde `planning/`: las
  mismas salidas. El pedido de la corrida real decía `--service 'app'` y el de ahora `--service app`.

**Sin probar:** el recorrido real con árbol de la tarea, en una línea de trabajo: su pedido corre sólo en el arnés.
Un runner que no sea Claude Code, donde no hay transcripción que leer. Un recorrido real con la versión final del
pedido. Una raíz declarada por un enlace simbólico: el comando da la ruta real, y lo abierto por el enlace saldría
como no leído. Una ruta absoluta que no es un repositorio contesta `found: true` con todo sin leer, como ya hacía
la raíz posicional.

### Lista de cierre

1. hecho: el pedido del arnés con el marcador, y los dos resultados reales con `found: false` por no correr.
2. hecho: rama `feat/instance-audit-defects`.
3. hecho: tres pruebas rojas con el motor anterior y verdes con el arreglo.
4. hecho: once mutaciones en una copia, diez rojas —tres después de sumar su caso— y una equivalente, dicha.
5. hecho: cambia quién resuelve la raíz; antes y después lado a lado sobre las dos transcripciones reales, iguales, y la prueba afirma que el pedido ya no trae el marcador.
6. hecho: el comando real sobre transcripciones reales, y un recorrido real en un banco instalado.
7. hecho: un `/autobuild` real con Claude Code corrió el paso y devolvió `found: true`. El «antes» con el servicio por ruta absoluta, que el caso pedía volver a medir, no se midió: el arreglo quita el marcador en las dos formas, y se cierra sin eso por decisión de la persona (2026-12-06).
8. hecho: corrieron el servicio por nombre en sidecar, por una subcarpeta en ruta absoluta, ausente, en dos raíces, desde `planning/` y desde fuera de la instancia, la raíz dada relativa, y el recorrido real sin árbol; la revisión corrió además embebido y raíz `..` con varios repositorios. No corrieron el recorrido real con árbol ni una raíz por enlace. El recorrido real es anterior al último cambio del pedido; el comando se repitió después sobre sus transcripciones.
9. hecho: dos raíces con el mismo nombre en el comando, que se niega nombrándolas.
10. hecho: dependían del marcador la prueba de `autobuild-review-coverage` y la línea de uso de `ops.js`; `args.js` suma la bandera. `review-read` lo llama sólo `autobuild`.
11. hecho: una pasada de revisión independiente, sin nada que impida entregar; sus tres correcciones —la carpeta de invocación, las comillas del pedido y la tarea sin servicio— se aplicaron con prueba y mutación. Esa versión no tuvo otra pasada.
12. hecho: pasada de comentarios sobre el diff: dos, uno en el comando y uno en el recorrido.
13. hecho: `npm run ci` con lo nuevo stageado, 2630 de 2630, exit 0, sobre la versión final del código; después cambió sólo el texto de este caso.
14. hecho: recorre el Fix, la hipótesis de la causa y los tres Tradeoffs.
15. hecho: nombra lo corrido con su salida y lleva `**Sin probar:**`.
16. hecho: `resuelto` con `resuelto-en: 0.125.0` en los dos lugares; entrada en «Corregido» de 0.125.0.
