---
caso: 580
titulo: cómo se opera una instancia —verify, rojo conocido, guards propios, adopt, promote, checkpoints— sólo está escrito en el motor
estado: resuelto
resuelto-en: 0.125.0
prioridad: media
version-detectada: 0.124.0
---

# 580 — Operar una instancia exige leer el motor por dentro

**🟢 resuelto en 0.125.0** · detectado en 0.124.0 · prioridad **media**: no rompe nada, pero una instancia que no encuentra el
mecanismo arma uno propio y apaga el de Cauce. La instancia donde apareció tenía `verify` apagado con
`OPS_SKIP_VERIFY=1`, un `gate-known-red` y un script de cierre propios, y cuatro guards fuera de `guards`. Todo eso
tenía su forma soportada en 0.124.0. Sube a **alta** si una segunda instancia llega con `verify` apagado por la misma
razón.

## Resumen

Las preguntas que hace quien opera una instancia tienen respuesta en el motor, pero no en un documento que la instancia
lea:

- cómo se acota `verify`;
- dónde se declara un rojo que ya estaba;
- qué entra en `guards` y con qué plazo;
- cuándo conviene `ops promote` y qué perdona `ops adopt`;
- dónde va la medición del cierre de un hito.

Las respuestas viven en comentarios de cabecera (`verify.js`, `known-red.js`, `project-guards.js`, `adoption.js`,
`done-entry.js`), en el CHANGELOG y en cierres de casos. El CHANGELOG sí viaja en el paquete (`files` de `package.json`), pero son
7.176 líneas por versión y no por mecanismo: `ops adopt` aparece en 5 entradas y `gate-known-red` en 3. El 2026-11-25, contestar siete preguntas de una
instancia pidió recorrer el motor archivo por archivo.

## Reproducción

Desde la raíz del repositorio, cuántas veces nombran los documentos que recibe una instancia cada mecanismo que preguntó:

```bash
for t in 'gate-known-red' 'gateTimeoutMinutes' 'ops adopt' 'ops promote' 'checkpoints/' 'pre-mcp' '20 s'; do
  printf '%-18s AGENTS=%s PROTOCOL=%s README=%s\n' "$t" "$(grep -c -- "$t" template/AGENTS.md)" \
    "$(grep -c -- "$t" template/planning/PROTOCOL.md)" "$(grep -c -- "$t" README.md)"
done
```

## Síntoma

Corrido el 2026-11-25 desde `feat/large-teams` (`1f6c6d35`), y repetido el 2026-11-26 sobre `57f9cfac` con la misma
salida. La columna `README` mide el de la raíz, que es el del paquete; el `template/README.md` que recibe la instancia
da 0 en los cuatro primeros:

```
gate-known-red     AGENTS=0 PROTOCOL=0 README=0
gateTimeoutMinutes AGENTS=0 PROTOCOL=0 README=0
ops adopt          AGENTS=0 PROTOCOL=0 README=0
ops promote        AGENTS=0 PROTOCOL=0 README=0
checkpoints/       AGENTS=0 PROTOCOL=2 README=0
pre-mcp            AGENTS=1 PROTOCOL=0 README=0
20 s               AGENTS=0 PROTOCOL=0 README=0
```

Las siete preguntas, y dónde estaba cada respuesta:

| Pregunta | Dónde estaba la respuesta |
|---|---|
| Cerrar sin perder la medición del hito | `checkpoints/<hito>.md` (PROTOCOL paso 14, sin decir que ahí va la medición) y el encabezado de `engine/planning/checkpoints.js` |
| Acotar `verify` en vez de apagarlo | `verify.js:264` (`gatePlaces`) y `runner.gateTimeoutMinutes`, sólo en `config/validate.js` |
| Declarar un rojo que ya estaba | `core/known-red.js`, encabezado |
| Guards de una sesión en un repo de producto | cierre del 393 (lo cubre el 578) |
| Qué entra en `guards` | `config/validate.js:13` y el plazo en `project-guards.js:32` |
| `ops promote` con hitos ya escritos | CHANGELOG de 0.108.0 |
| Avisos de DONE que no se cierran | comentario de `doneCeremonyWarnings` y CHANGELOG de 0.61.0 |

## Causa raíz

El molde tiene dos documentos de uso: `AGENTS.md`, que carga cada sesión y por eso se mantiene corto, y `PROTOCOL.md`,
el recorrido de una tarea. No hay un tercero para quien opera la instancia, y lo que se aprende de cada mecanismo queda
donde nació: en el código y en el CHANGELOG.

## Fix propuesto

- Un documento nuevo en el molde para quien opera la instancia, que no se carga en cada sesión: `AGENTS.md` lo nombra
  en una línea y se abre cuando hace falta. Una sección por mecanismo, cada una con la forma concreta (campo, comando
  o archivo), su límite y desde qué versión existe:
  - `verify` y `gate-known-red`;
  - `guards` y su plazo;
  - checkpoints y cierre de hito;
  - `promote` y `adopt`;
  - avisos de `check` que se dejan como deuda.
- Que `check`, en los avisos que hoy obligan a leer el motor, nombre la sección de ese documento.
- Cada afirmación se contrasta con el fuente al escribirla (R14), y el documento se mira desde `test/repo/` para que
  un comando o un campo que nombra exista. Ya hay una prueba que hace eso para los subcomandos citados en documentos, y
  se extiende a éste.

**Decidido por la persona el 2026-11-26**: un solo documento nuevo en el molde, fuera de lo que carga cada sesión. Iba a ser
`template/OPERATING.md`, al lado de `AGENTS.md`; la revisión mostró que `upgrade` pisaría sin avisar uno propio de la
raíz (`collisions()` mira sólo el runtime), y la persona lo pasó a `template/planning/OPERATING.md` el mismo día. `AGENTS.md` lo nombra en una línea. Tiene una sección por mecanismo
(580) y una sección «Lo que Cauce no cubre» (578). Los dos casos siguen separados.

## Tradeoffs

- Un documento más que mantener: una sección cuyo mecanismo cambia y nadie actualiza enseña lo viejo. La prueba de
  arriba cubre los nombres, no lo que dicen.
- Baja a todas las instancias con el próximo `upgrade`. Es un cambio de producto; dónde vive y cómo se llama se decide
  antes de escribirlo.
- Riesgo de duplicar el CHANGELOG. El documento dice cómo se usa hoy; el CHANGELOG, qué cambió y cuándo.

## Contexto de descubrimiento

Siete preguntas de adopción de una instancia sidecar, el 2026-11-25. Se contestaron leyendo el motor, y la persona pidió
abrir el hueco como caso.

## Relacionados

- 578: lo que Cauce decidió no cubrir, que tampoco llega a la instancia.
- 575: lo que es API para un guard propio, decidido en el cierre del 556 y sin escribir en el contrato.
- 579: pide que `verify` pueda correr al empujar; la parte de documentar cómo se acota hoy cae acá.

## Cierre

Lo que el caso pedía, ítem por ítem:

- **Un documento nuevo en el molde, que no se carga en cada sesión, con una sección por mecanismo**: se hizo,
  `template/planning/OPERATING.md`. Cada mecanismo trae su forma concreta, su límite y desde qué versión existe:
  - `verify` y `gate-known-red`;
  - guards propios y su plazo;
  - checkpoints y cierre de hito;
  - `promote` y `adopt`;
  - avisos de `check` que se dejan como deuda.

  `AGENTS.md` lo nombra en una línea, y el `README.md` de `planning/` también, porque su prueba lo pide.
- **Que `check` nombre la sección en los avisos que obligan a leer el motor**: se hizo en los tres avisos de `done/`
  que cuentan entradas viejas (`engine/planning/done-entry.js`). Ésos eran los que el caso encontró sin salida
  escrita. Los demás avisos ya dicen qué hacer.
- **Cada afirmación contrastada con el fuente (R14), y una prueba que mire que lo que nombra exista**: se hizo.
  `ops-commands.test.js` ya recorría `template/` y cubre sus comandos, y `operating.test.js` mira:
  - que los campos `runner.*` existan en el esquema;
  - que los eventos sean los de `GUARD_EVENTS`;
  - que los archivos sean los que lee el motor;
  - que `upgrade` lo trate como del toolkit;
  - que la sección a la que remiten los avisos exista con ese nombre.

  Cuatro revisiones contrastaron el documento contra el fuente.
- **Tradeoff, una sección que envejece**: la prueba cubre los nombres, no lo que dicen, como el caso preveía.
- **Tradeoff, dónde vive y cómo se llama se decide antes**: lo decidió la persona el 2026-11-26. Lo movió a
  `planning/` después de que la revisión mostrara que, en la raíz, `upgrade` pisaría uno propio.
- **Tradeoff, duplicar el CHANGELOG**: el documento dice cómo se usa hoy y remite al CHANGELOG para qué cambió.

Lo que las revisiones corrigieron del documento, todo contrastado otra vez:

- La deuda de `done/`: la primera versión mandaba a corregir entradas viejas, y el motor dice que completarlas
  fabricaría el registro (`done-entry.js:195-197`). Ahora dice que se dejan como están.
- El `ask` de un guard y la aprobación por chat (ver el 575).
- Qué corre `verify` en una raíz sin comando declarado: npm, Go, Python, y en qué orden.
- La fecha de `#~`: 0.65.0, no 0.61.0.

Lo corrido:

- La reproducción del caso. Antes, 0 en `AGENTS.md`, `PROTOCOL.md` y los README para los siete mecanismos; ahora cada
  uno tiene su sección.
- `init` de una instancia nueva: `planning/OPERATING.md` llega con «# Operar la instancia».
- `upgrade` de una instancia creada con `HEAD`: la guía aparece en `planning/`, un `OPERATING.md` propio de la raíz
  queda intacto, y `check` pasa.
- `check` sobre una entrada vieja sin `lane:` ni `review:`: los dos avisos terminan en «(qué hacer con este aviso:
  planning/OPERATING.md, «Avisos de `check` que se dejan como deuda»)».
- `operating.test.js`, roja contra `HEAD` y verde después. Las mutaciones del 578 corren sobre el mismo archivo.

Lo que el enunciado no preveía, anotado:

- Un cuarto aviso cuenta entradas viejas, el de `done:`/`qa:` sin un resultado pegado (`unprovenWarnings`). No remite al
  documento, porque ya dice en su texto que esas entradas quedan como están. Lo vio la última revisión; se deja así.

**Sin probar:** nada que el caso pida. Que el documento se lea bien lo dice quien lo use.

### Lista de cierre

1. hecho: la salida de antes, los conteos en 0 de la reproducción, pegada en «Síntoma».
2. hecho: rama `feat/large-teams`, la que está en uso.
3. hecho: `operating.test.js`, roja contra `HEAD` y verde después.
4. hecho: mutaciones en copias, todas rojas: un campo mal nombrado, fuera de `SYSTEM_FILES`, la entrada del límite
   ausente, la sección de deuda renombrada, y la remisión del aviso «sin lane:» quitada. Esta última sobrevivía a la
   suite entera, como encontró el contraste del cierre, porque la prueba miraba sólo dos de los tres avisos; ahora
   mira los tres.
5. no aplica: no quita ni reemplaza nada; los avisos de `done/` suman una remisión al final.
6. hecho: `init`, `upgrade` y `check` en instancias reales, sin dobles.
7. no aplica: no depende de un modelo ni de un sistema externo.
8. hecho: corrieron `init`, `upgrade` desde `HEAD` y `check` con una entrada vieja, sobre la versión final.
9. hecho: una instancia nueva y una actualizada desde `HEAD`.
10. hecho: dependen `AGENTS.md`, el README de `planning/`, `ownership.js`, los avisos de `done/` y el 578. Todos
    nombran `planning/OPERATING.md`.
11. hecho: cuatro revisiones independientes; las dos últimas, sin nada que impida entregar. Sus hallazgos están en el
    scratchpad de la sesión (`review-1.md`); los de la tercera y la cuarta se escribieron al contrastar el cierre, no
    al volver, que es cuando R16 pide escribirlos.
12. hecho: pasada de comentarios sobre el diff entero.
13. hecho: `npm run ci` en verde, con los archivos nuevos stageados.
14. hecho: este cierre recorre el Fix, los tres tradeoffs y lo que agregaron las revisiones.
15. hecho: nombra lo corrido con su salida, lo no previsto y su línea `**Sin probar:**`.
16. hecho: `resuelto` con `resuelto-en: 0.125.0` en el frontmatter y en el encabezado; entrada en «Agregado» del
    CHANGELOG de 0.125.0.
