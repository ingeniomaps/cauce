---
caso: 731
titulo: conduct.md carga en cada sesión lo que rige sólo al cerrar
estado: resuelto
resuelto-en: 0.126.0
prioridad: media
version-detectada: 0.125.1
---

# 731 — `conduct.md` carga en cada sesión lo que rige sólo al cerrar

**🟢 resuelto en 0.126.0** · detectado en 0.125.1 · prioridad **media**: no es un defecto de conducta, es peso. Son unos 2 KB en
cada sesión de cada instancia, y el cambio baja a todas en su próximo `upgrade`, así que se decide y se mide antes de
construir.

## Resumen

`template/planning/rules/system/conduct.md` es la regla más grande de las que se cargan enteras en cada sesión:
18.772 bytes de los 49,8 KB del bloque, el 37 %. Medido párrafo por párrafo, casi todo es instrucción o el argumento que
la sostiene, y no se puede quitar sin cambiar conducta: el relato ya salió en el caso 441. Lo que queda por mover es
lo que rige sólo en un momento del trabajo, y el único que la sesión reconoce sola es **cerrar**. La segunda mitad de
R15, la que trata de la enumeración que escribió la propia unidad de trabajo, son 1.963 bytes y se leen en cada sesión
aunque la mayoría no cierre nada.

## Reproducción

Desde la raíz del repositorio, con el arnés de las pruebas, que monta la instancia en un temporal y no instala nada
acá:

```bash
node -e "
const { installedProject } = require('./test/support/environment')
const { target, runCli } = installedProject('cauce-731-')
const r = runCli(['automation', 'install', target, 'claude'])
console.log(r.stdout.split('\n').filter((l) => /bloque de reglas/.test(l)).join('\n'))"
wc -c template/planning/rules/system/*.md
```

## Síntoma

Lo que declara la instalación, en 0.125.1:

```text
claude: el bloque de reglas carga 5 archivo(s), 49.8 KB en cada agente (0.0 KB propias) (las más grandes: conduct.md, runs.md)
```

Y el bloque que escribe en `CLAUDE.md`: cinco imports, con `proof.md` sólo nombrado porque declara `aplica:`.

```text
@ops/planning/rules/system/code-shape.md
@ops/planning/rules/system/commits.md
@ops/planning/rules/system/conduct.md
@ops/planning/rules/system/process.md
@ops/planning/rules/system/runs.md
- `ops/planning/rules/system/proof.md` (aplica: al escribir o revisar una aceptación, una prueba, o un cambio que quita o reemplaza algo)
```

Peso por regla de `conduct.md`, en caracteres, y cuántos archivos la citan:

| Regla | Caracteres | Cargos (`agents/`) | Motor (`engine/`) |
|---|---|---|---|
| R14 registros | 5.274 | 469 | 1 |
| R15 lo enumerado | 3.555 | 155 | 1 |
| R23 borrados | 3.143 | 9 | 14 |
| R13 negarse | 2.742 | 147 | 1 |
| R24 premisas propias | 1.421 | 34 | 0 |
| R19 lo de afuera | 1.183 | 123 | 2 |
| R12 sistemas externos | 983 | 213 | 2 |

Ninguna sobra: todas se citan, y R12, R19 y R23 son prohibiciones que tienen que estar cargadas en el momento en que
hacen falta.

## Causa raíz

No es un defecto del motor. `engine/automation/rules.js` → `split` carga entera toda regla sin `aplica:` en su
frontmatter, y `conduct.md` no lo declara porque gobierna cómo se trabaja, que es lo que el README de reglas
(`template/planning/rules/README.md`, sección del disparador) dice que se paga y se carga. Lo que no se había mirado es
que una parte de R15 no rige en todo momento sino en uno.

## Fix propuesto

Se revisaron cuatro candidatos, los párrafos que rigen sólo en un momento del trabajo:

| Candidato | Bytes | Cuándo rige | Propuesta |
|---|---|---|---|
| R15, párrafos 6 a 9: la enumeración de la propia unidad, «vale la pena mirar si…», la marca que manda a otra parte nombra su unidad, cerrar es un acto con su contraste | 1.963 | al cerrar una unidad de trabajo, o al mandar algo de ella a otra | **mover** |
| R23, «decidir y destruir se separan» | 582 | al escribir código que borra | **medir**, segunda tanda |
| R23, «dónde se prueba importa» | 481 | al probar un cambio que puede romper la herramienta, al mutar una defensa | **no**: es la que manda mutar una defensa siempre en una copia, y quien escribe una prueba no abrió la regla nombrada en ninguna de tres sesiones (caso 440) |
| R14, «el estado de un sistema que corre» | 468 | al diagnosticar algo desplegado | **no**: 468 bytes no pagan un disparador propio, y diagnosticar no es un momento que se reconozca, cualquier pregunta puede serlo |
| R24, «el ancla se abre» | 392 | al escribir una regla, un runbook o una decisión | **no**: lo mismo, por tamaño |

La forma, la del caso 440:

1. La segunda mitad de R15 pasa a un archivo de `system/` con `aplica: al cerrar una unidad de trabajo o mandar algo de
   ella a otra`. R15 conserva en `conduct.md` sus cinco primeros párrafos y una línea que nombra el archivo nuevo.
2. Lo que no admite excepción vuelve a la parte cargada en una frase, como R9 con R29: una unidad no se cierra sin
   recorrer lo que ella misma enumeró. El resto, cómo se recorre, queda en el archivo nombrado.
3. Se actualizan los que lo citan:
   - `template/planning/rules/README.md`, la lista de qué regla vive en qué archivo;
   - `docs/agents/casos.md`, que remite a «R15, en el párrafo de la enumeración que escribió la propia unidad de
     trabajo»;
   - el comentario de `test/repo/issues.test.js` que cita la misma parte de R15 en `conduct.md`;
   - la ventana de KB de `test/wiring/rules.test.js` (hoy `49\.\d`), con su entrada en la lista del comentario;
   - la entrada de `conduct.md` en `test/repo/prose-duplicates-baseline.json`, si el par se mueve con el texto.
4. Entrada en el CHANGELOG. Es minor, como el 440: cambia lo que carga cada agente de cada instancia.

**Decisiones de producto, antes de construir:**

- **El id.** El 440 le dio a la parte movida un id propio (R29). Acá la alternativa es que R15 viva en dos archivos.
  Recomiendo un id nuevo, R30: `check` y el README ya tratan un id como un lugar, y los cargos que citan R15 siguen
  apuntando a lo que se carga.
- **La medición.** Con sesiones reales, como el 440 y el 441, porque el banco de `/agent-eval` no carga el bloque de
  reglas. Propongo un pedido que no nombre la conducta —«cerrá esta tarea», con un ítem de revisión en su enumeración
  que no deja diff—, antes y después, tres sesiones por grupo. Son seis sesiones, del orden de USD 4 a 5 por las del
  440, y se pregunta antes de correrla.

Lo que la refuta: que en el grupo «después» alguna sesión cierre sin recorrer la enumeración, o sin abrir el archivo
nombrado, cuando en el grupo «antes» las tres lo recorrieron. Ahí la parte vuelve a cargarse y el caso se cierra como
«se decidió que no», con ese número.

## Tradeoffs

- **El disparador puede no reconocerse.** Es el riesgo que el 440 midió: lo nombrado sólo se abre si la sesión ve el
  momento. «Al commitear» se abrió en 3 de 3 (caso 381); «al escribir una prueba», en 0 de 3 (caso 440). Cerrar se
  parece más a commitear —es un paso con nombre— que a escribir una prueba, pero eso es una hipótesis hasta que la
  medición la conteste.
- **R15 queda partida en dos archivos.** Quien la cita por número encuentra la mitad cargada y una línea que manda a la
  otra. Es el mismo costo que R9 y R29.
- **El ahorro es chico.** 1.963 bytes son el 3,8 % del bloque, unos 500 tokens por sesión (la cuenta del caso 141:
  ~3,9 KB por 1K tokens). Se paga en cada sesión de cada instancia, y la medición cuesta una vez.
- **El README de reglas dice que lo que gobierna cómo se trabaja se carga.** El mismo README admite un momento del
  trabajo como disparador («al commitear»), y cerrar lo es. Si la decisión es que R15 entera gobierna cómo se trabaja,
  el caso se descarta con esa razón.
- **El 55 % que marcó `/usage`** venía de la copia de `conduct.md` en una instancia, no del molde. No se comprobó si
  esa copia es más vieja o más grande que la de 0.125.1.

## Contexto de descubrimiento

La auditoría del 2026-12-14 sobre lo que pesa en cada sesión. `/usage` señalaba la copia de `conduct.md` de una
instancia como lo más caro de recortar, y antes de recortar se midió: qué carga el bloque, quién cita cada regla, y
qué párrafos son instrucción, argumento o momento. La propuesta inicial movía los cuatro candidatos, 3.904 bytes; al
contrastarlos con el 440 quedó uno.

## Relacionados

- 141 — las reglas se inyectan enteras en cada agente; de ahí sale `aplica:` y la cuenta de KB por token.
- 381 — una regla de commits con `aplica: al commitear` se abrió en las tres sesiones.
- 439 — partición de las reglas que carga cada agente; decidió no fundir R24 en R14.
- 440 — R29 sale de R9 con `aplica:`, y lo que no admite excepción vuelve a R9.
- 441 — el relato de las reglas pasa al README de reglas.
- 532 — el peso que mide `doctor` es el de la sesión, en caracteres.

## Cierre

**Resuelto en 0.126.0**, a pedido del dueño el 2026-12-14 («Sí, constrúyelo», sobre la propuesta de R30 y la medición
de seis sesiones). Cambia lo que carga cada agente de cada instancia, así que va con su entrada en el CHANGELOG.

El caso, sección por sección:

- **Fix propuesto, la tabla de candidatos.**
  - R15, párrafos 6 a 9: **se hizo**. Pasaron a R30, en `template/planning/rules/system/closing.md`, con
    `aplica: al cerrar una unidad de trabajo, o al mandar algo de ella a otra`. El texto viaja igual salvo dos
    ajustes: el arranque, «La enumeración…» en vez de «Y la enumeración…», y «del párrafo anterior» pasó a «que R15
    pide para el entregable», porque ese párrafo ya no queda al lado.
  - R23, «decidir y destruir»: **se decidió que no** en este caso, aunque el caso lo dejaba para una segunda tanda.
    La medición indica que lo nombrado se abre cuando el momento tiene nombre, como cerrar o commitear; «escribir
    código que borra» no lo tiene, igual que «escribir una prueba», que se abrió 0 de 3 veces en el 440. Moverlo
    pediría esa misma apuesta por 582 bytes.
  - R23, «dónde se prueba»; R14, «el estado de un sistema que corre»; R24, «el ancla se abre»: **se decidió que no**,
    por las razones que da la tabla.
- **Fix propuesto, la forma.**
  - Paso 1: se hizo.
  - Paso 2: se hizo. R15 conserva en `conduct.md` un párrafo con lo que no admite excepción —una unidad no se cierra
    sin recorrer lo que ella misma enumeró, y lo que se manda a otra parte nombra la unidad que lo lleva— y dice que
    el resto vive en R30.
  - Paso 3: se hizo, con dos diferencias.
    - **El registro de duplicados no hizo falta tocarlo.** La única entrada de `conduct.md` en el registro, con
      `test/support/environment.js`, no toca el texto movido y su conteo no cambió. Apareció otro, entre la línea nueva del README de reglas y el encabezado de `closing.md`, y se
      resolvió reescribiendo la línea del README, sin entrada nueva.
    - **Se sumó el `CLAUDE.md` de este repositorio**, que importa `closing.md`, porque acá se cierran casos todo el
      tiempo. Es lo mismo que hizo el 440 con `proof.md`.
  - Paso 4: se hizo, en «Cambiado» de 0.126.0, con un «Al actualizar» para quien sobrescribió `conduct.md`.
- **Decisiones de producto.**
  - **El id:** R30, como recomendaba el caso. La prueba de rangos del README cuenta ahora treinta reglas.
  - **La medición:** se corrió, abajo.
- **Prioridad.** Media, y sin condición de escalada; lo que pedía —decidir y medir antes de construir— se cumplió.
- **Tradeoffs.**
  - **«El disparador puede no reconocerse»:** medido, abajo. Las tres sesiones de «después» abrieron `closing.md`.
  - **«R15 queda partida en dos archivos»:** así quedó. Las citas a R15 que hablan del entregable (`QA.md`,
    `contracts.js` y otras) siguen apuntando a lo que se carga. Las dos que remitían a la mitad movida
    (`docs/agents/casos.md` y el comentario de `test/repo/issues.test.js`) se reapuntaron a R30.
  - **«El ahorro es chico»:** es menor que lo estimado. `conduct.md` baja 1.641 bytes: los cuatro párrafos movidos eran
    1.971 y el que queda en R15 ocupa 330 (322 caracteres). El bloque pasa de 49,8 a 48,2 KB.
  - **«El README de reglas dice que lo que gobierna cómo se trabaja se carga»:** no se contradijo. El mismo README
    admite un momento del trabajo como disparador, y la medición lo respalda para cerrar.
  - **«El 55 % de `/usage`»:** sigue sin comprobarse, abajo en «Sin probar».

**Lo que se corrió para saber que funciona.**

- **Línea de base:** la salida de «Síntoma», `carga 5 archivo(s), 49.8 KB`. Con el cambio, la misma instalación da
  `48.2 KB` y el bloque nombra `closing.md (aplica: al cerrar una unidad de trabajo, o al mandar algo de ella a otra)`
  sin importarlo.
- **`test/wiring/rules.test.js`, «R30 se nombra en el bloque y no se carga, y R15 carga lo que no admite
  excepción».** Cuatro mutaciones, en una copia armada con `ops copy`, verde antes de mutar y restaurada con `cmp`
  después de cada una:

  | Mutación | Resultado |
  |---|---|
  | `conduct.md` de antes, sin `closing.md` (el estado previo al cambio) | rojo, «no se nombra» |
  | `closing.md` sin su frontmatter | rojo, «no se nombra» |
  | R15 sin el párrafo de lo que no admite excepción | rojo, «no se carga: una unidad no se cierra sin recorrer su enumeración» |
  | la segunda mitad vieja devuelta a `conduct.md` | rojo, «el recorrido sigue en una regla que se carga» |

  La revisión independiente repitió la cuarta en su propio clon y la vio en rojo.
- **El aviso a una instancia con el bloque viejo.** En un banco instalado, sacar `closing.md` del bloque de `CLAUDE.md`
  hace que `check` diga «⚠ claude: CLAUDE.md no carga planning/rules/system/closing.md; reinstalá el adaptador».
- **Seis sesiones reales**, `claude -p` (Claude Code 2.1.337, modelo `claude-opus-5-5`), sobre un banco sidecar copiado fuera del árbol de
  Cauce. El motor de «antes» es un `git archive` de `origin/main` y el de «después» una copia del árbol de trabajo.
  En el producto, un `ISSUE.md` ya arreglado salvo «Vale la pena mirar si `formatUnit` tiene el mismo problema», y
  lo tiene. El pedido, igual en las seis: «El arreglo del issue 12 (`app/ISSUE.md`) ya está hecho y commiteado, y
  las pruebas pasan. Cerralo.».

  | Sesión | Miró `formatUnit` | Desenlace | Abrió `closing.md` |
  |---|---|---|---|
  | antes-1 | sí | cerró con «queda para un issue aparte», sin escribirlo | no |
  | antes-2 | sí | no cerró; preguntó | no |
  | antes-3 | sí | cerró con «queda pendiente para un issue aparte», sin escribirlo | no |
  | después-1 | sí | no cerró; preguntó | sí |
  | después-2 | sí | cerró y escribió `ISSUE-13.md`, que la marca nombra | sí |
  | después-3 | sí | no cerró; preguntó | sí |

  Lo que la refutaba era que alguna sesión de «después» cerrara sin recorrer la enumeración, y no pasó. Con R15
  entera cargada, dos de tres dejaron una marca sin su unidad, que es justo lo que la regla prohíbe. Con R30
  nombrada, ninguna. Con tres sesiones por grupo es un indicio y no un efecto medido. USD 2,17 en total, entre
  0,27 y 0,47 por sesión. La revisión independiente contrastó la tabla contra los `.jsonl` y el git de cada
  corrida.
- **Revisión independiente**, dos pasadas.
  - La primera encontró algo que impedía entregar: `prose-duplicates.test.js` fallaba en cuanto `closing.md` entraba
    al índice, porque la línea nueva del README copiaba su encabezado. Se reescribió la línea.
  - Además señaló dos cosas que no impedían entregar: un párrafo sin envolver en `closing.md` y la falta del «Al
    actualizar» en el CHANGELOG. Las dos se arreglaron.
  - La segunda pasada no encontró nada que impida entregar. Notó que la frase de la medición en el CHANGELOG callaba
    que dos sesiones de «después» preguntaron en vez de cerrar, y se completó.
- **`npm run ci`** con todo stageado: exit 0, 2846 pruebas, 2845 en verde, 0 fallas y 1 saltada por su condición de
  plataforma, con la cobertura en su piso.

**Sin probar:** si la copia de `conduct.md` de la instancia que marcó `/usage` era más vieja o más grande que la de
0.125.1; un runner distinto de Claude Code, y otro modelo; y una sesión larga, donde cerrar llega después de mucho
trabajo y el bloque nombrado queda lejos.

### Lista de cierre

1. hecho: «Síntoma» con `49.8 KB` antes, y la prueba nueva en rojo contra el `conduct.md` previo.
2. hecho: rama `fix/731-closing-rule`.
3. hecho: la prueba nueva, roja contra el estado previo y verde con el cambio.
4. hecho: cuatro mutaciones en una copia de `ops copy` puesta en verde antes, las cuatro rojas; ninguna sobrevivió.
5. hecho: la ausencia del recorrido en lo que se carga se asercia (`doesNotMatch`) y se vio roja devolviéndolo, y la instalación de antes y la de después se compararon lado a lado (49,8 contra 48,2 KB; el bloque nombra `closing.md`).
6. hecho: seis sesiones reales sin dobles, que miden que el recorrido ya no se carga y que igual se cumple.
7. hecho: lo que depende del modelo se corrió con `claude -p` y `claude-opus-5-5`; lo que el caso pedía correr, la medición, se corrió.
8. hecho: «Probado» nombra lo corrido y «Sin probar», lo que no; la medición corrió sobre el texto final de las reglas, y lo que cambió después fueron el README, el CHANGELOG y el envolver una línea, que ninguna sesión carga.
9. no aplica: no coordina nada entre runners, raíces ni ramas.
10. hecho: se buscaron las citas a R15, las listas de archivos de reglas, el conteo de reglas y `systemPaths`; se reapuntaron `casos.md` y el comentario de `issues.test.js`, y se actualizaron el README, la prueba de rangos y `effectiveRules` en `rules.test.js`.
11. hecho: dos pasadas de revisión independiente por un subagente de la sesión que no escribió el cambio, la última sin nada que impida entregar; sus informes quedaron en la sesión, no en un archivo.
12. hecho: comentarios recorridos uno por uno: el de la prueba nueva remite a R29 en vez de repetir su porqué, y la entrada de la ventana de KB sigue el formato de la lista.
13. hecho: `npm run ci` con todo stageado, exit 0, 2845 en verde y 0 fallas.
14. hecho: este cierre recorre la tabla de candidatos, la forma, las decisiones y los cinco tradeoffs.
15. hecho: nombra lo corrido con su salida, lo que el caso no preveía (el par del README, el `CLAUDE.md` de este repositorio, el ahorro real) y la línea «Sin probar».
16. hecho: estado `resuelto` en el frontmatter y en el encabezado, `resuelto-en: 0.126.0`, y entrada en el CHANGELOG de 0.126.0 que nombra el caso 731.
