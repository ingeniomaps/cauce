---
caso: 578
titulo: un límite que Cauce decidió no cubrir vive en el cierre de un caso, y la instancia no lo ve
estado: resuelto
resuelto-en: 0.125.0
prioridad: media
version-detectada: 0.124.0
---

# 578 — Lo que Cauce decidió no cubrir no llega a la instancia, y vuelve como caso nuevo

**🟢 resuelto en 0.125.0** · detectado en 0.124.0 · prioridad **media**: no rompe nada, pero cada límite que una instancia no ve
termina en un caso que repite una decisión tomada, y en un arreglo propio que el motor no mantiene. Pasó el 2026-11-25.
Sube a **alta** si una instancia publica o borra algo desde una sesión que corrió sin guards creyendo que estaba
cubierta.

## Resumen

Cuando Cauce decide no cubrir algo, la decisión queda en el `## Cierre` del caso que la tomó. A veces queda además en la
memoria de la sesión de Cauce, que ninguna otra sesión lee. `docs/` no viaja en el paquete. Una instancia ve el límite,
si lo ve, como una línea de `install` que dice dónde corren los guards, sin que diga que es una decisión ni qué hacer en
su lugar.

El caso que lo mostró: guards en una sesión abierta en un repo de producto con git propio, dentro de un sidecar. Se
decidió que no en el cierre del 393 («B, puntero en cada repo de producto — se decidió que no», 0.110.0), y la persona
lo confirmó para Claude Code el 2026-11-15. El 2026-11-25 una sesión de una instancia escribió un caso nuevo pidiendo
exactamente eso, con un arreglo propio que escribe en el `settings.local.json` de cada repo de producto. El caso se
borró por repetir la decisión, y el arreglo sigue en la instancia sin que nada lo mantenga.

## Reproducción

Desde la raíz del repositorio:

```bash
grep -n 'repo de producto' template/AGENTS.md template/planning/PROTOCOL.md template/README.md   # dónde lo leería
grep -n 'producto con git propio' engine/automation/index.js                                   # el aviso de install
grep -n 'se decidió que no' docs/issues/393-*.md                                               # dónde vive la decisión
node -e "console.log(require('./package.json').files.includes('docs/'))"                       # ¿viaja docs/?
```

## Síntoma

Corrido el 2026-11-25 desde `feat/large-teams` (`1f6c6d35`). Los greps, repetidos el 2026-11-26 sobre `57f9cfac`,
dan lo mismo; `doctor` no se repitió, porque entre los dos commits `engine/automation` y `engine/cli` no cambiaron
(`git diff --stat 1f6c6d35 HEAD -- engine template` toca sólo `engine/hooks/files.js`):

- los tres archivos del molde: ninguna coincidencia;
- `engine/automation/index.js:420-421`: el aviso dice «los guards corren en una sesión abierta en <carpeta>, no en una
  subcarpeta sin git ni en un repo de producto con git propio». Es un hecho, no una decisión, y no trae salida para
  Claude Code. Para Antigravity sí la trae: `--add-dir`;
- `docs/issues/393-…md:152`: la decisión;
- `false`: `docs/` no está en `files` de `package.json`;
- y `automation doctor` sale con `0 advertencia(s)` y sin el aviso. Medido en una instancia sidecar de prueba, con un
  repo `api` con git propio al lado (`init --mode sidecar --runner claude`, el motor enlazado, `automation install` y
  `doctor`): `install` imprime la línea de arriba, y `doctor`, sólo `✓ claude: adaptador operativo (0 advertencia(s))`.

## Causa raíz

No hay en el molde un lugar para lo que Cauce no cubre a propósito. `template/AGENTS.md` dice qué hacen los guards y no
qué queda afuera. Una decisión de alcance nace en el cierre de un caso, que es el lugar correcto para tomarla y el
incorrecto para que una instancia la lea.

## Fix propuesto

- Una sección en `template/AGENTS.md`, «Lo que Cauce no cubre», con una entrada por límite decidido: qué queda afuera,
  por qué en una línea, la salida que sí existe y el caso que lo decidió. La primera entrada es ésta. Para Claude Code
  la salida es abrir la sesión en la carpeta de instalación; para Antigravity, `agy --add-dir <carpeta>`.
- Que el aviso de `install` remita a esa sección, y que `automation doctor` lo repita como advertencia mientras la
  instancia declare raíces con git propio.
- Recorrer las decisiones de alcance que hoy viven sólo en cierres y en la memoria de la sesión de Cauce, y pasar a la
  sección las que una instancia puede chocar. Cada una se contrasta con su caso antes de escribirla; nada se escribe de
  memoria.

Mutación: sacar la entrada de la sección y una prueba que compare los límites declarados con los casos que los deciden
se pone roja. Si esa prueba no se puede escribir sin una lista a mano, se dice y se deja sin puerta.

**Decidido por la persona el 2026-11-26**: un solo documento nuevo en el molde, fuera de lo que carga cada sesión. Iba a ser
`template/OPERATING.md`, al lado de `AGENTS.md`; la revisión mostró que `upgrade` pisaría sin avisar uno propio de la
raíz (`collisions()` mira sólo el runtime), y la persona lo pasó a `template/planning/OPERATING.md` el mismo día. `AGENTS.md` lo nombra en una línea. Tiene una sección por mecanismo
(580) y una sección «Lo que Cauce no cubre» (578); el aviso de `doctor` queda en este caso. Los dos casos siguen separados.

## Tradeoffs

- `template/AGENTS.md` se carga en cada sesión de cada instancia: cada entrada suma peso al bloque. Que sean una línea
  por límite, y el detalle en el caso.
- La sección baja a todas las instancias con el próximo `upgrade`; es un cambio de producto.
- Una lista de límites envejece si nadie la compara con lo decidido: sin una prueba que la cruce, R27 la llamaría una
  defensa escrita como lista.

## Contexto de descubrimiento

Revisión de los casos abiertos del 2026-11-25. Una sesión de una instancia sidecar escribió dos casos que repetían o
pedían cosas ya resueltas por diseño, y siete preguntas de adopción cuyas respuestas no estaban en ningún documento que
la instancia lea. Al analizar por qué, la persona pidió abrir esto como caso.

## Relacionados

- 393: donde se decidió el límite de los repos de producto.
- 580: la otra mitad de lo mismo, lo que sí existe pero sólo está escrito en el código.

## Cierre

Lo que el caso pedía, ítem por ítem:

- **Una sección «Lo que Cauce no cubre», con una entrada por límite decidido**: se hizo, en `template/planning/OPERATING.md`
  y no en `AGENTS.md`, por la decisión del 2026-11-26. La primera entrada es la de este caso: qué queda afuera, la
  salida (abrir la sesión en la carpeta de instalación; en Antigravity, también `agy --add-dir`) y el caso que lo
  decidió (393).
- **Que el aviso de `install` remita a esa sección**: se hizo (`engine/automation/index.js`). Nombra la ruta desde
  donde se abre la sesión: en un sidecar, `ops/planning/OPERATING.md`.
- **Que `automation doctor` lo repita mientras la instancia declare raíces con git propio**: se hizo en
  `engine/automation/hook-gap.js`. No lo repite el `doctor` con que cierra `install`, porque lo diría dos veces; lo
  encontró la primera revisión.
- **Recorrer las decisiones de alcance que viven en cierres y memoria**: le tocaba a otro y salió como el caso **582**,
  por decisión de la persona el 2026-11-26. Son 134 casos con «se decidió que no», y leerlos no cambia el mecanismo.
- **Mutación, y una prueba que compare los límites declarados con los casos que los deciden**: se hizo en una
  dirección. `test/repo/operating.test.js` exige que cada entrada nombre un caso que existe y está cerrado. La otra
  dirección —que cada decisión nueva llegue a la sección— queda sin puerta, porque sólo se podría con una lista a mano.
  Lo dice la propia prueba, como el caso pedía.
- **Tradeoff, el peso en `AGENTS.md`**: no aplica. La sección vive en un documento que no se carga en cada sesión.
- **Tradeoff, baja a todas las instancias**: es así; `planning/OPERATING.md` está en `SYSTEM_FILES` y `upgrade` lo
  entrega.
- **Tradeoff, la lista envejece sin una prueba que la cruce**: cubierto a medias, como dice el punto de la mutación.

Lo corrido:

- La reproducción del caso. Antes, el molde no nombraba el límite y `doctor` salía con «0 advertencia(s)». Ahora el
  documento lo nombra y `doctor` avisa.
- En un banco sidecar con un repo `app` con git propio, el mismo banco con el motor de `HEAD` y con el árbol, después
  del último cambio:
  - `install` menciona el límite 0 veces y 1 vez;
  - `doctor`, «0 advertencia(s)» y «⚠ claude: una sesión abierta en ../app no corre los guards… «Lo que Cauce no
    cubre», en ops/planning/OPERATING.md», con «1 advertencia(s)».
- `test/wiring/hook-gap.test.js` (por el CLI) y `test/repo/operating.test.js`, rojas contra `HEAD` y verdes después.
- Siete mutaciones en copias, todas rojas:
  - sacar el aviso de `doctor`;
  - que `install` no remita;
  - sacar la entrada;
  - citar un caso que no existe;
  - nombrar mal un campo;
  - sacar el documento de `SYSTEM_FILES`;
  - repetir el aviso al final de `install` (la primera versión de la aserción miraba sólo `stdout` y sobrevivía; se
    corrigió).
- Cuatro revisiones independientes; las dos últimas, sin nada que impida entregar.

Lo que el enunciado no preveía, anotado:

- `template/OPERATING.md`, al lado de `AGENTS.md`, lo pisaba `upgrade` sin avisar si la instancia ya tenía uno propio.
  En modo embebido puede ser el runbook del producto, porque `collisions()` mira sólo el runtime. La persona lo pasó a
  `planning/`, y se probó con una instancia de `HEAD` con un runbook propio en la raíz: después de `upgrade`, el
  runbook sigue y la guía está en `planning/`.
  La segunda revisión notó que eso baja la probabilidad y no cierra la clase: un `planning/OPERATING.md` propio sin
  registro en el manifiesto se pisaría igual. Es lo mismo para cualquier archivo nuevo de `SYSTEM_FILES`, ya pasaba
  antes, y queda anotado sin caso. Generalizar `collisions()` frenaría el `upgrade` de instancias viejas cuyas guías no
  están en el manifiesto.
- `docs/issues/` no viaja en el paquete, así que la sección dice dónde está el caso en vez de suponer que la instancia
  lo tiene.

`doctor` avisa por los repos declarados en `workspaceRoots`, que es lo que pedía el caso («mientras la instancia declare
raíces con git propio»). Un repo con git que cuelga de una raíz declarada sin declararse él mismo —la config que deja
`init --mode sidecar`, con `..`— no avisa en `doctor`, aunque `install` imprime igual su línea. El banco sidecar de la
prueba real declara su repo `app`. Lo midió el segundo contraste del cierre.

Con los cuatro runners (2026-11-26, después del cierre; `578/runners.sh` del scratchpad): por cada uno, un sidecar en
`/var/tmp` con un repo `app` con git propio al lado, `init --mode sidecar --runner <runner>`, el motor enlazado,
`automation install` y `automation doctor`, con `HOME` y las carpetas de los runners falsas. Con `app` declarado y sin
declarar, con el motor de hoy y con el de `57f9cfac`:

```
                 motor anterior                    motor de hoy, app declarado         app sin declarar
claude       install 0 · doctor 0 advertencias     install 1 · doctor ⚠ el límite      install 1 · doctor sin aviso
codex        install 0 · doctor sin aviso          install 1 · doctor ⚠ el límite      install 1 · doctor sin aviso
gemini       install 0 · doctor 0 advertencias     install 1 · doctor ⚠ el límite      install 1 · doctor sin aviso
antigravity  install 0 · doctor 1 advertencia      install 1 · doctor ⚠ el límite,     install 1 · doctor sin aviso
                                                   con «o desde ahí con agy --add-dir»
```

`install` cuenta las líneas que nombran «Lo que Cauce no cubre». En Codex, `doctor` da además un error que no es de este
caso: los hooks sin confiar en el `config.toml` del home falso (caso 434), igual con los dos motores. La advertencia de
más de Antigravity, también con los dos, es `agy` 1.5.14 contra el 1.4 con que se midieron sus herramientas
(`toolsMeasuredWith`).

**Sin probar:** nada de lo que pedía el caso.

### Lista de cierre

1. hecho: la salida de antes —`doctor` en «0 advertencia(s)» y el molde sin el límite— medida en el caso y repetida en
   el banco con el motor de `HEAD`.
2. hecho: rama `feat/large-teams`, la que está en uso.
3. hecho: `hook-gap.test.js` y `operating.test.js`, rojas contra `HEAD` y verdes después.
4. hecho: siete mutaciones en copias, todas rojas; la que sobrevivió al principio corrigió su aserción.
5. hecho: no quita nada. La aserción de que no se repita se vio roja devolviendo la repetición. Antes y después, lado
   a lado en el banco.
6. hecho: banco sidecar con el adaptador instalado y un repo con git propio, sin dobles, después del último cambio.
7. hecho: lo que depende del runner (`install` y `doctor`) corrió en banco con los cuatro: Claude, Codex, Gemini y
   Antigravity, con el motor de hoy y con el anterior.
8. hecho: corrieron `install` y `doctor` solos, sin git propio y con él, y una instancia de `HEAD` actualizada.
9. hecho: dos motores sobre el mismo banco, y la instancia de `HEAD` contra la actualizada.
10. hecho: dependen el aviso de `install`, `doctor` y los avisos de `done/` que remiten al documento; los tres nombran la
    ruta de `planning/`.
11. hecho: cuatro revisiones independientes; las dos últimas, sin nada que impida entregar. Sus hallazgos están en el
    scratchpad de la sesión (`review-1.md`); los de la tercera y la cuarta se escribieron al contrastar el cierre, no
    al volver, que es cuando R16 pide escribirlos.
12. hecho: pasada de comentarios sobre el diff entero.
13. hecho: `npm run ci` en verde, con los archivos nuevos stageados.
14. hecho: este cierre recorre el Fix, la mutación, los tres tradeoffs y lo que agregaron las revisiones.
15. hecho: nombra lo corrido con su salida, lo no previsto y su línea `**Sin probar:**`.
16. hecho: `resuelto` con `resuelto-en: 0.125.0` en el frontmatter y en el encabezado; entrada en «Agregado» del
    CHANGELOG de 0.125.0.
