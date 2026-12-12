# Casos

Un archivo por problema encontrado en Cauce, con su estado. Es la cola de trabajo local: lo que ya se
sabe que está mal, escrito con suficiente detalle para que alguien lo arregle sin volver a
investigarlo.

Los [issues de GitHub](https://github.com/ingeniomaps/cauce/issues) son la puerta de entrada de
terceros, que es lo que nombra `CONTRIBUTING.md`; esta carpeta es el registro del proyecto. **Son dos
cosas distintas y no se sincronizan**: un reporte externo llega como issue y, si se toma, nace su caso
acá. Un caso puede publicarse allá cuando convenga —para que alguien lo siga o lo tome—, y no hace
falta que lo haga.

Antes decía que un caso «puede publicarse allá tal cual», y eso pedía mantener dos lugares al día. No
se hizo nunca: al escribir esta línea había dieciocho casos y ningún issue abierto. Un contrato que
nadie cumple envejece peor que uno que no promete nada, y lo que la carpeta aporta no dependía de esa
promesa: que el detalle no se pierda entre encontrar el problema y arreglarlo, y que quede a la vista
de quien abra el repositorio con un agente.

No viaja en el paquete —`files` de `package.json` no la incluye—, así que no le cuesta nada a quien
instala Cauce.

## Cómo se nombra

`NNN-slug-corto.md`, correlativo. El próximo número es el siguiente al más alto que haya acá: los
casos resueltos **no se borran**, se marcan, así que `ls` alcanza y no hace falta un contador aparte.
Slug en español, como el resto de la documentación del repositorio.

El número **es** el identificador: lo citan los cierres, los mensajes de commit, los cuerpos de los PR y
el CHANGELOG. Por eso `issues.test.js` comprueba que no haya dos casos con el mismo, y que el número del
nombre y el del frontmatter digan lo mismo — igual que con el estado, el que se lee sin abrir el archivo
es el del nombre.

Y esa colisión ocurre: dos sesiones que trabajan a la vez ven árboles distintos, así que las dos leen el
mismo «más alto». Pasó el 2026-09-16 con el 164. Cuando la puerta la reporta, **el que se mueve es el que
todavía no se publicó**: si un número ya está citado en un CHANGELOG o en un PR mergeado, renumerarlo
rompe referencias que están afuera.

## Estado

El frontmatter lo declara y el cuerpo lo repite en la primera línea, para que se vea sin abrir el
archivo y sin parsearlo:

| `estado` | Encabezado | Qué significa |
|---|---|---|
| `abierto` | `**🔴 abierto**` | Reproducido y sin arreglar. |
| `resuelto` | `**🟢 resuelto en <versión>**` | Arreglado y cerrado. `resuelto-en` dice en qué versión sale. |
| `descartado` | `**⚪ descartado**` | Se decidió no arreglarlo. El cuerpo dice por qué; no se borra. |
| `aplazado` | `**⏸ aplazado**` | Se hace cuando se cumpla una condición, y todavía no. `reabrir-si` dice cuál. |

`aplazado` no es un `abierto` con otro nombre ni un `descartado` blando. Un abierto se lista cada vez que alguien
pregunta qué queda, y uno que se decidió no hacer todavía es ruido en esa lista: aparece en cada conversación sin que
haya nada que decidir. Un descartado dice que no, y éste dice que sí, pero no ahora. Lo que lo separa de los dos es la
condición: `reabrir-si` en el frontmatter, con el hecho que lo reabre y cómo se mira —un número en los diarios de las
corridas, un caso que llega de una instancia—. `issues.test.js` la exige. Cuando la condición se cumple, el caso vuelve
a `abierto` con lo que se midió; mientras no, no se lista entre lo que queda.

Son los cuatro que hay, y la columna del medio es parte del contrato y no una sugerencia de formato:
`test/repo/issues.test.js` la comprueba, y rechaza además un `estado` que no esté en esta tabla. Sin
eso, inventar uno dejaba al caso afuera de todas las comprobaciones —las demás preguntan por
`resuelto`— sin que nada avisara. El cuarto, `aplazado`, entró en 0.113.0 con el 391. El glifo de `descartado` nació en el 046 pidiendo que se declarara
acá; hasta 0.87.0 no estaba, y era convención de hecho.

Un caso se marca `resuelto` **en su rama, con la versión abierta del CHANGELOG**: el cierre viaja junto con el arreglo, y
marcarlo después pediría un commit más por cada release sólo para cambiar estados. Mientras esa versión no salga, el
defecto sigue mordiendo a todo el que instale: si `resuelto-en` es más nuevo que `package.json`, todavía no se publicó.
`issues.test.js` comprueba que ese número sea el de la versión abierta.

Y no se marca sin haberlo probado corriendo. El `## Cierre` nombra qué se corrió y qué devolvió —la
salida, la mutación vista en rojo, el número medido—; «la suite pasa» no cuenta, porque dice que nada de
lo que ya había se rompió y no que esto funcione. Vale igual si se decidió no arreglarlo: ahí se prueba
el dato que sostiene la decisión. El porqué vive en el `AGENTS.md` de la raíz.

Desde 0.118.0 el cierre lleva además una línea propia, `**Sin probar:** …`, aunque diga `nada`. Y desde el caso 464, el
bloque `### Lista de cierre`, con los 16 puntos que enumera `docs/agents/casos.md`. Se escribe antes de cambiar el estado.

## Qué lleva adentro

Las secciones del molde, en este orden. La que no aplique se saca; ninguna se deja vacía.

- **Resumen** — qué está mal, en dos o tres líneas.
- **Reproducción** — los comandos exactos, desde un directorio vacío. Sin esto el caso no está listo.
- **Síntoma** — la salida real, pegada. No narrada.
- **Causa raíz** — `archivo:línea` del motor. Si no se encontró, se dice.
- **Fix propuesto** — el diff, o la forma que tendría. Es una propuesta, no una decisión.
- **Tradeoffs** — qué se rompe o se vuelve más ruidoso al arreglarlo.
- **Contexto de descubrimiento** — dónde apareció y qué se estaba haciendo. Es lo que permite juzgar
  si el caso es un borde raro o el camino principal.
- **Relacionados** — otros casos que comparten causa.

## Si lo escribís desde otra sesión

Una sesión que trabaja en una instancia y encuentra algo de Cauce escribe acá sólo el `.md`, en el checkout como está:
sin rama, commit ni PR. Numerarlo de nuevo si choca, priorizarlo, unirlo con otro o descartarlo lo hace la sesión de
Cauce, y el número puede cambiar mientras el caso no esté commiteado. Antes de escribirlo, cuatro cosas:

1. **Sin nombres de la instancia.** El repositorio es público. Nada de empresa, repos, rutas de sesión, ramas, hashes de
   commits ni claves de ticket: se escribe «una instancia sidecar», «el repo `api`», y el home como `$HOME`. La puerta
   que lo comprueba (`test/repo/foreign-names.test.js`) mira sólo lo trackeado, así que un caso sin commitear no la
   dispara.
2. **Buscá si ya se decidió.** Un caso `descartado` y el `## Cierre` de uno `resuelto` guardan decisiones de no hacer
   algo, con su razón: `grep -ril '<tema>' docs/issues/` antes de escribir. Si lo que encontrás ya está decidido y traés
   un hecho nuevo, el caso es ese hecho, y nombra al anterior en **Relacionados**.
3. **Defecto o necesidad.** Un caso es algo de Cauce que no hace lo que dice: un comando, un guard o un documento que
   promete lo que el motor no cumple. Lo que tu proceso necesita y Cauce no ofrece es otra cosa. Antes, preguntá dónde lo
   pone Cauce (el cierre de un hito va en `checkpoints/<hito>.md`, una exención en su archivo declarado). Si de verdad no
   tiene dónde, escribilo diciendo que es un pedido, con qué hace hoy tu instancia en su lugar.
4. **Comprobá lo que afirmás del motor.** «Es interna», «no existe», «nadie lo lee»: se abre el archivo y se cita la
   línea, en la versión que está instalada. `docs/public-api.md` dice qué es API, y una decisión posterior puede estar en
   el cierre de un caso: el punto 2 cubre las dos cosas.

## Contra qué se recorre el cierre

`docs/agents/casos.md` dice por qué cerrar es un acto con su propio contraste; acá está contra qué. **El recorrido
es contra el caso entero, no contra su «Fix propuesto».** Esa sección se lee como la lista de cosas por
hacer, así que es la que uno tacha y da por completa, y lo que falta queda en las otras tres:

- **Tradeoffs** suele traer una predicción —«esto puede empezar a fallar», «no está medido»—, y una
  predicción sin comprobar es una dimensión abierta, no un comentario.
- **Prioridad** suele traer una condición de escalada —«sube a alta el día que…»—. Un arreglo que la
  vuelve imposible cerró algo, y decirlo es parte del cierre.
- **Resumen** suele enumerar más de un daño. Cerrar el primero y probar sólo ése deja los otros adentro.

No es una hipótesis: de los cuatro casos cerrados el 2026-09-07, los tres ítems que se dieron por
cerrados sin estarlo en el 045, y los dos del 044, vivían todos fuera de «Fix propuesto». Los dos casos
que se recorrieron por las cuatro secciones desde el principio salieron completos a la primera.

Y al revés, buscar huecos con un grep sobre los cierres —«no está medido», «sin probar»— propone y no
decide. Un cierre honesto cita cada tradeoff antes de contestarlo, así que cuanto mejor está escrito, más
coincidencias da que ya están saldadas. Cada una se lee en su contexto.

## Uno por archivo

Aunque dos bugs compartan área o causa raíz, van separados: se arreglan, se prueban y se cierran por
separado. La relación se declara en **Relacionados**.
