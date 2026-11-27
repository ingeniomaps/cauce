---
caso: 582
titulo: las decisiones de no cubrir algo viven sólo en cierres de casos, y falta pasar a la instancia las que puede chocar
estado: resuelto
resuelto-en: 0.125.0
prioridad: baja
version-detectada: 0.124.0
---

# 582 — Las decisiones de alcance que una instancia puede chocar siguen sólo en cierres

**🟢 resuelto en 0.125.0** · detectado en 0.124.0 · prioridad **baja**: el mecanismo ya existe —la sección «Lo que Cauce no cubre»
de `planning/OPERATING.md`, desde el 578—, y lo que falta es llenarlo. Cada límite que falta puede volver como un caso
que repite una decisión, que es lo que mostró el 578. Sube a **media** si llega otro caso así.

## Resumen

El 578 creó la sección con una sola entrada, la de los repos de producto (393), y pedía además recorrer las decisiones
de alcance que hoy viven sólo en cierres de casos y en la memoria de la sesión de Cauce, para pasar las que una
instancia puede chocar. Ese recorrido es lectura y no cambia el mecanismo, así que salió aparte, por decisión de la
persona el 2026-11-26.

## Reproducción

Desde la raíz del repositorio, el tamaño del recorrido:

```bash
grep -l 'se decidió que no' docs/issues/*.md | wc -l      # casos con una decisión de no hacer
grep -c 'se decidió que no' docs/issues/*.md | awk -F: '{s+=$2} END{print s}'
grep -l '^estado: descartado' docs/issues/*.md | wc -l
```

## Síntoma

Corrido el 2026-11-26, antes de escribir este caso: 134 casos traen la frase, 173 veces en total, y 24 están
`descartado`. Con este caso escrito los dos primeros números suben, porque su reproducción cita la frase. No todos son límites que
una instancia choque —muchos son decisiones internas del motor—: separarlos pide leer cada cierre.

## Causa raíz

No hay una: es el trabajo que el 578 dejó por hacer. Lo que lo vuelve necesario está en el 578.

## Fix propuesto

- Leer los 134 cierres y los 24 descartados, y quedarse con los que una instancia puede chocar haciendo su trabajo: un
  comando que no existe a propósito, un runner o una forma de sesión que no se cubre, una conducta del guard que no se
  va a cambiar.
- Por cada uno, una entrada en «Lo que Cauce no cubre», con su salida y el caso. Cada una se contrasta con su caso antes
  de escribirla, y `test/repo/operating.test.js` exige que el caso citado exista y esté cerrado.
- Lo que sale de la memoria de la sesión de Cauce se trae sólo si tiene un caso que lo respalde.

## Tradeoffs

- Cada entrada pesa en un documento que la instancia lee entero cuando lo abre: una línea por límite.
- La lista envejece si nadie la compara con las decisiones nuevas. La prueba mira que cada entrada apunte a un caso
  cerrado; lo inverso —que cada decisión nueva llegue acá— no tiene puerta, y se dice en esa prueba.

## Contexto de descubrimiento

Al construir el 578, el 2026-11-26.

## Relacionados

- 578: la sección y su primera entrada.
- 393: el límite que ya está.

## Cierre

Lo que el caso pedía, ítem por ítem:

- **Leer los cierres y los descartados, y quedarse con lo que una instancia choca**: se hizo, en cuatro tandas leídas
  por subagentes. Los resultados, con citas y con la razón de cada descarte, quedaron en el scratchpad de la sesión
  (`582/resultado-00..03.md`).
  - Se leyeron 151 casos: la unión de los 134 con «se decidió que no» y los 24 `descartado`, menos los que están en las
    dos listas y menos este caso.
  - Salieron 46 candidatos firmes y 17 débiles.
- **Una entrada por límite, con su salida y su caso, contrastada antes de escribirla**: se hizo. Un borrador de 33
  entradas pasó por un contraste independiente entrada por entrada (`582/contraste.md`). Ese contraste abrió el cierre
  de cada caso y el código de hoy, y corrió sondas.
  - 7 pasaron tal cual, 25 con corrección y 1 no va.
  - La que no va es la del commit en la rama viva (caso 255), porque el 284 la revirtió: hoy `live-commit.js` frena ese
    commit y `runner.commitToLiveBranch` lo abre. Ni el 255 ni el 284 se citan entre sí, y por eso la lectura no lo vio.
  - Las correcciones que cambiaron el sentido:
    - `| /bin/sh` y `eval` ya los lee un guard;
    - `docker volume rm` y borrar una prueba commiteada sí tienen salida;
    - `ops.config.json` protege tres campos, no dos;
    - `.ops-approval` aprueba sólo rutas absolutas desde el 445;
    - lo del 202 es la lectura de un secreto, no leer fuera de las raíces;
    - cualquier negación del mensaje frena el push;
    - sumar un repo a una línea lo aprueba la persona desde el 551;
    - `/agent-eval` sí da salida;
    - el `.env.schema` sí se comprueba, aunque no se lee.
  - Quedaron 33 entradas nuevas en `template/planning/OPERATING.md`, agrupadas por tema, más la del 393.
- **Lo que sale de la memoria de la sesión de Cauce, sólo con un caso que lo respalde**: no se trajo nada que no tuviera
  caso. Toda entrada cita uno, y `test/repo/operating.test.js` exige que cada caso citado exista y esté cerrado.
- **Tradeoff, el peso**: una viñeta por límite, en un documento que no se carga en cada sesión.
- **Tradeoff, la lista envejece**: sigue como el 578 lo dejó. La prueba mira que cada entrada apunte a casos cerrados, y
  lo inverso no tiene puerta, como dice la propia prueba.

Lo que quedó afuera, con su razón:

- **315** (el aviso de reglas nuevas sólo en Claude): el caso lo da por sin hacer porque no se midió, no por decidido.
- **547** (el `verify` declarado no corre en el árbol de una línea): es un hueco anotado, no una decisión.
- **556** (un guard del proyecto con `HOW` se aprueba con cualquier «sí»): lo explica el encabezado de
  `project-guards.js` (caso 575).
- **514**, en la entrada de las ramas de línea: está `aplazado`, y la sección lleva sólo decisiones cerradas.
- Los 17 débiles: la mayoría entró agrupada en la entrada de formas de comando (456, 476, 528), y el resto es diseño o
  es interno.

Lo corrido:

- La prueba de la sección pasa con las 34 entradas, y la de subcomandos también. Cambiar una cita a un caso aplazado la
  pone roja («el caso 514 está aplazado»), en una copia.
- La prueba, tal como la había dejado el 578 en esta misma tanda, aceptaba un solo caso por entrada. Se extendió a «(casos 187, 192 y 197)», también con un salto de línea en
  el medio.
- La revisión de la sección final contra el contraste no encontró nada que impida entregar; su resultado quedó en
  `review-1.md` del scratchpad, escrito tarde, al contrastar este cierre. Comprobó 13 entradas
  contra el código, cada salida nombrada (comando o clave del esquema) y el número del CHANGELOG. Pidió precisar la de
  `ops.config.json`, que se hizo: escribirlo por shell lo destraba la persona en el turno.

Lo que el enunciado no preveía, anotado:

- El cierre del **392** dice que el README del adaptador de Antigravity explica «qué hacer si no» descubre el plugin.
  El README no lo dice. La entrada no nombra una salida que no existe, y esa inconsistencia queda anotada acá, sin caso:
  es una frase de un cierre viejo, y corregirla pide medir qué hacer con un `agy` viejo.
- Las lecturas de las tandas no vieron la reversión del 255 porque los casos no se citan entre sí. Para una tanda así,
  el contraste contra el código de hoy es lo que la encuentra.

Las entradas del chat, por la entrada real de los hooks (`run-hook.sh prompt` y `pre-shell`, `permission_mode:
dontAsk`), en el banco `suelto` con un repo y un `origin` propios, una sesión con id único por secuencia (2026-11-26,
después del cierre; scripts y salidas en `582/real-chat*.sh` del scratchpad):

```
C1  «mergeá el #69 de o/api» → close 69 pasa, reopen 69 pasa ; «cerrá el #69 de o/api» → merge 69 pasa
    «revisá el estado del repo» → merge 69 pasa, close 69 pasa ; «¿cómo va el CI?» → merge 69 frena
    «mergeá el #70 de o/api» → merge 69 frena, close 69 frena
C2  «borrá test/a.test.js, test/b.test.js y test/c.test.js» → rm a pasa, rm b frena, rm c frena ; «dale» → b y c pasan
    «borrá test/a.test.js y test/c.test.js» → rm c pasa
C3  «subí feat/x a origin» → push pasa
    «subí feat/x a origin, no main» → frena ; «dale» → pasa
    «subí feat/x a origin sin esperar al ci» → frena ; «dale» → frena
C4  «corré terraform apply» → pasa ; «gracias, seguí con lo otro» → frena
    «corré gh workflow run deploy.yml --repo o/api» → pasa ; «gracias» → frena
    «corré gh release create v1 --repo o/api» → pasa ; «Para, no publiques nada» → frena
    «corré docker compose down» → pasa ; «ok, pará» → pasa ; en otra sesión, «Para, esperá» → frena
    «mergeá el #69 de o/api» → pasa ; «gracias» → pasa ; «Para, no sigas» → frena
```

Las cuatro se sostienen, y dos se precisaron. A la del 520 le faltaba lo más ancho: un mensaje que no nombra ningún PR,
no pregunta ni niega deja mergear o cerrar cualquiera (`ordersPull`, `engine/hooks/orders.js:71`, el modelo del 280); la
entrada lo dice ahora y cita el 280. Y el ejemplo de la del 522, «…, no main», era el de otra frase —la coma ya la
separa—, no el de la misma; la entrada lleva ahora un ejemplo de cada una. La primera tanda usó `rm` de archivos
commiteados para el 521, y ahí no frena nada: la segunda usó pruebas commiteadas, que es lo que el guard cuida.

**Sin probar:** nada de lo que pedía el caso. Las sondas del chat son por la entrada real de los hooks y sin modelo, que
es donde se decide.

### Lista de cierre

1. hecho: la línea de base es la sección con su única entrada (393) y los conteos de «Síntoma».
2. hecho: rama `feat/large-teams`, la que está en uso.
3. hecho: la prueba de la sección, verde con las 34 entradas. En `HEAD` no existen ni el documento ni la prueba, así que
   su rojo es el de la mutación del punto 4.
4. hecho: la mutación de la cita, roja en una copia.
5. no aplica: agrega entradas; no quita ni reemplaza nada.
6. hecho: cada entrada contrastada contra su caso y contra el código de hoy, con sondas del guard de shell y de
   `ops claim` en un banco, y las cuatro del chat por la entrada real de los hooks.
7. no aplica: el contenido no depende de un modelo; las del chat corrieron por la entrada real de los hooks.
8. hecho: se contrastaron las 33 del borrador; la revisión final, 13 contra el código y las salidas de todas.
9. no aplica: es documentación; no coordina nada.
10. hecho: dependen la prueba de la sección (extendida a varios casos) y la de subcomandos, que marcó un `ops index`
    nombrado como inexistente; se reescribió la frase.
11. hecho: el contraste del borrador y la revisión de la sección final, los dos sin nada que impida entregar. La
    revisión final quedó escrita tarde, al contrastar este cierre.
12. hecho: pasada de comentarios: la prueba suma uno, que dice por qué una entrada cita varios casos.
13. hecho: `npm run ci` en verde, con los archivos nuevos stageados.
14. hecho: este cierre recorre el Fix, los dos tradeoffs, lo que quedó afuera y lo que encontró el contraste.
15. hecho: nombra lo corrido, lo no previsto y su línea `**Sin probar:**`.
16. hecho: `resuelto` con `resuelto-en: 0.125.0` en el frontmatter y en el encabezado; entrada en «Agregado» del
    CHANGELOG de 0.125.0.
