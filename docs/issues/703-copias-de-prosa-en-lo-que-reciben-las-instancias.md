---
caso: 703
titulo: copias de prosa en lo que reciben las instancias, registradas sin decidir cuál texto queda
estado: abierto
prioridad: baja
version-detectada: 0.126.0
---

# 703 — Copias de prosa en lo que reciben las instancias, registradas sin decidir cuál texto queda

**🔴 abierto** · detectado en 0.126.0 · prioridad **baja**: nada falla hoy. Son razones escritas en dos documentos,
y R11 dice que una de las dos se pudre sin que nada lo avise. Ya pasó con una de ellas.

## Resumen

La puerta de duplicados del markdown (`test/repo/prose-duplicates.test.js`) entró como trinquete: lo que había
quedó registrado en `test/repo/prose-duplicates-baseline.json`, y desde ahí una repetición nueva falla. Las
entradas de clase `pending` son copias que viajan a las instancias, por `template/` o por `automatization/`, o
que salen del plan `docs/plans/large-teams.md` hacia un documento del molde o un comentario del motor:
41 pares de párrafos y 144 lugares con doce palabras repetidas, contados por cada dos archivos. Arreglarlas cambia lo que cada empresa recibe en su próximo
`upgrade`, así que no se tocaron en el cambio que trajo la puerta: cada una pide decidir cuál de los dos textos es
el vigente.

Las más grandes:

- **`docs/plans/large-teams.md` y `template/planning/delivery/tasks.md`**: 4 pares de párrafos y 28 lugares con doce palabras
  repetidas. El plan
  se transcribió al documento que leen las instancias, y el plan sigue cambiando por su lado.
- **`automatization/AGENTS.md` y `template/automatization/AGENTS.md`**: ya se arregló (ver «Avance»).
- **Dentro de `template/planning/OPERATING.md`**, desde el caso 704: lo que se mudó de `AGENTS.md` repetía lo que la
  guía ya decía en «Lo que Cauce no cubre» y en «Aprobar por el chat». Ya se arregló (ver «Avance»).
- Documentos del molde que se repiten entre sí: ya se resolvieron, arreglados o reclasificados (ver «Avance»).

## Reproducción

La lista entera son las entradas `pending` del registro:

```bash
node -e "const b = require('./test/repo/prose-duplicates-baseline.json'); for (const g of ['pairs', 'sequences']) for (const [k, v] of Object.entries(b[g])) if (v.kind === 'pending') console.log(g, v.count, k)"
```

Para ver el texto que se repite, se saca una entrada del registro y se corre
`node --test test/repo/prose-duplicates.test.js`: el rojo nombra los lugares y la secuencia.

## Fix propuesto

Por cada entrada: decidir cuál de los dos lugares es donde la razón nació, dejarla ahí entera y, en el otro, una
referencia. Bajar el conteo del registro, o sacar la entrada, en el mismo cambio. Para el plan y `tasks.md` lo
probable es que el documento del molde mande, porque es lo que se entrega, y que el plan lo cite.

## Tradeoffs

- Cada arreglo cambia un documento que las instancias reciben, y va al CHANGELOG como cualquier cambio del molde.
- El par de los dos `automatization/AGENTS.md` podía pedir un solo documento con una sección por público. Quedaron
  dos, porque la instancia no tiene casi nada de lo que describe el del toolkit (ver «Avance»).

## Contexto de descubrimiento

Al extender la puerta de duplicados al markdown, el 2026-12-13. Con cada ítem de lista como párrafo propio, el
registro quedó en 100 pares de párrafos y 347 lugares con doce palabras repetidas, en 183 entradas por cada dos
archivos. Las clases por forma (los archivos de cada runner, las
reglas de negocio de plantilla) y los resúmenes a propósito (`AGENTS.md`, que se carga en cada sesión, con los
procedimientos de `docs/agents/`) se aceptaron con su razón. Esto es lo que quedó.

## Avance

- **2026-12-14, el mensaje del chat que no nombra PR.** Las dos copias de `OPERATING.md` no sólo se repetían: cada una
  contaba la mitad. Arriba decía «pasan los de ese turno»; «Aprobar por el chat», «deja mergear, cerrar o reabrir
  cualquiera». Las dos son ciertas según `ordersPull` de `engine/hooks/orders.js` —sin número, el mensaje deja pasar
  cualquier PR, y no cruza un aviso del runner (`relayed`), que es lo que ninguna decía—. La regla queda entera en
  «Aprobar por el chat», con el aviso y los casos 280, 281 y 520, y el párrafo de arriba remite ahí. El texto viejo
  no tiene que bajar ningún conteo: dos lugares del mismo archivo no estaban en el registro. Lo fija
  `test/repo/operating.test.js`, «qué PR deja pasar el chat se dice una vez…», en rojo contra el texto anterior y
  contra la regla sin el aviso. La conducta del guard ya la fijaba `test/hooks/delivery.test.js` y no cambia.
- **2026-12-14, las otras tres copias que trajo el 704.** La ruta entera de `.ops-approval` y la lectura permanente
  con `read <ruta>` se decían en la guía de bloqueos y otra vez en «Lo que Cauce no cubre». La guía se queda con el
  cómo y el porqué; cada entrada de límites dice sólo su límite —que no se normaliza la ruta, que leer un secreto no
  tiene una clave durable en `ops.config.json`— y remite a la guía. La del `push --force` estaba mal anotada acá: no
  se repetía dentro de `OPERATING.md` sino entre su «Sin salida, a propósito», `delivery/branches.md` y R10, que es
  la regla dueña. En `branches.md` la oración queda y nombra R10; el catálogo de límites también se queda, porque es
  la lista de lo que se frena siempre. Lo fija `test/repo/operating.test.js`, «los límites de `.ops-approval` remiten a
  la guía…», en rojo contra los dos textos anteriores.
- **2026-12-14, los dos `automatization/AGENTS.md`.** No eran el mismo documento para dos públicos sino uno solo
  recortado: el del molde describía `runners/`, `workflows/` y `shared/`, que la `automatization/` de una instancia
  no recibe (`RETIRED_SHARED` en `engine/core/ownership.js`; tiene sólo `AGENTS.md`, `README.md` y `hooks/`),
  explicaba cómo agregar un runner y mandaba a correr `test/hooks.test.js`, `test/runners.test.js` y
  `test/workflows.test.js`, que no existen. El del toolkit apuntaba además a `../planning/PROTOCOL.md`, que acá no
  existe. Decidió la persona: el del toolkit queda completo, con las rutas corregidas y la autorización en R10, y dice
  que la instancia recibe otro documento; el del molde se reescribió corto, con lo que la instancia tiene. Las dos
  entradas del registro de duplicados (13 pares y 30 lugares) salieron porque ya no comparten nada. Lo fija
  `test/wiring/wiring.test.js`, «las reglas de automatization nombran rutas que existen…», en rojo contra cada uno de
  los dos archivos anteriores; la puerta de duplicados, sin entrada, frena una copia nueva.
- **2026-12-14, los grupos chicos.** Eran 22, fuera del plan `large-teams.md`. Se leyó cada par en su lugar y cada
  uno tuvo uno de dos destinos.

  Se arreglaron los que eran copia sin razón y con un texto claramente oficial: los README del toolkit de
  `automatization/runners/` e `integrations/` remiten a los del molde (y el de integraciones atribuye a Jira
  `maxPages`, `timeoutMs` y `fetchImpl`, que el contrato no exige: el núcleo llama a `fetchItems` sin `options`);
  `teamwork.md` remite a `tasks.md` para revisar desde otra máquina y a su propia sección para los recursos por
  agente; `done/README.md`, `BACKLOG.md` y la entrada de `LESSONS.md` en `OPERATING.md` remiten a quien lo explica.
  Diez entradas salieron del registro, una de rebote (`runners/README.md` con el de gemini).

  Se reclasificaron los que son copia a propósito, con dos clases nuevas en `prose-duplicates.test.js`: `decision`,
  un ADR (OPS-002, OPS-006, OPS-007) que registra la decisión que una guía viva explica y no se reescribe con ella; y
  `carried`, una regla que se carga en cada agente y lleva lo esencial de otra que lo declara —R9 con R29, R17 con
  R7—. `summary` y `form` se ampliaron para lo que `AGENTS.md`, `PROTOCOL.md` y `rules/README.md` resumen
  nombrando al documento entero, el `README.md` del paquete, el aviso «Camino recomendado» y los ejemplos del
  backlog. El `README.md` raíz no se tocó: cambiarlo obliga a repetir la corrida a ciegas antes de publicar.

  Quedan pendientes sólo las 27 entradas del plan `large-teams.md`. Devolver `teamwork.md` o el README de
  integraciones a su texto anterior pone la puerta en rojo.

## Relacionados

- `test/repo/comments.test.js`: la misma puerta entre comentarios del código, con el mismo tokenizador.
