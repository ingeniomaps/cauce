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
- **`automatization/AGENTS.md` y `template/automatization/AGENTS.md`**: el mismo documento para dos públicos, el que
  mantiene Cauce y el que recibe la instancia. Ya se separaron: la tabla de rutas y la lista de campos del manifest
  dicen cosas distintas en cada uno.
- **Dentro de `template/planning/OPERATING.md`**, desde el caso 704: lo que se mudó de `AGENTS.md` repite lo que la
  guía ya decía en «Límites» y en «Aprobar por el chat». Son cuatro: la ruta entera que aprueba `.ops-approval`, la
  lectura permanente con `read <ruta>`, el `push --force` sin salida y el mensaje que no nombra PR. La puerta compara
  entre archivos y no las ve, así que no tienen entrada en el registro. La del mensaje que no nombra PR ya se
  arregló (ver «Avance»): quedan tres.
- Documentos del molde que se repiten entre sí: `PROTOCOL.md` con `delivery/teamwork.md`, con `done/README.md` y con
  el ADR OPS-006; `delivery/tasks.md` con `teamwork.md`; las reglas de `rules/system/` entre ellas y con
  `rules/README.md`.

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
- El par de los dos `automatization/AGENTS.md` puede pedir un solo documento con una sección por público, en vez de
  dos documentos.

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

## Relacionados

- `test/repo/comments.test.js`: la misma puerta entre comentarios del código, con el mismo tokenizador.
