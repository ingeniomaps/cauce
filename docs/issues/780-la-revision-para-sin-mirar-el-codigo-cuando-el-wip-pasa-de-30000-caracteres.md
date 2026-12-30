---
caso: 780
titulo: la revisión para sin mirar el código cuando el WIP pasa de 30.000 caracteres
estado: resuelto
prioridad: alta
version-detectada: 0.128.0
resuelto-en: 0.128.1
---

# 780 — La revisión para sin mirar el código cuando el WIP pasa de 30.000 caracteres

**🟢 resuelto en 0.128.1** · detectado en 0.128.0 · prioridad **alta**: una tarea bien construida casi nunca se puede revisar, y
relanzar la revisión encuentra el mismo archivo.

## Resumen

`/autobuild --role review` empieza copiando «## Evidencia de Build» del WIP. Lo hace `cauce-clerk`, que sólo tiene
Bash, así que lee el archivo con `cat`. Claude Code entrega en línea hasta unos 30.000 caracteres de una salida; pasado
eso devuelve la ruta de un archivo y una vista previa de 2.000. La sección está al final del WIP, y no se ve.

## Reproducción

En un banco con el adaptador de Claude instalado, un WIP de 32.583 caracteres en `phase: Review` cuya última sección es
una evidencia de 5.515 (24 `redFirst` y 12 `discovered`), y el pedido literal de `autobuild.js:2135`:

```bash
claude -p "<el pedido>" --agent cauce-clerk --permission-mode acceptEdits --json-schema "<BUILD>" \
  --allowedTools 'Bash(node:*)' 'Bash(git:*)'
```

El recorrido entero sale igual con `node tools/ops.js work .` sobre una tarea entregada con un WIP así.

## Síntoma

En una instancia sidecar, el 2026-12-29, con Claude Code 2.1.358:

- WIP de 32.476 bytes. El clerk corrió `cat <wip>` y recibió `Output too large (31.7KB)` con los primeros 2 KB.
- Intentó un `grep` y un `awk` en un solo comando, y el permiso lo frenó: `This Bash command contains multiple
  operations. The following part requires approval`.
- Devolvió `completed: false`, y el recorrido paró con `build-blocked`. La corrida gastó 952.983 tokens y salió con 0.
- La tarea quedó en `phase: Review`, sin bloqueos anotados y sin ningún veredicto sobre el código.

Reproducido el 2026-12-30 con el motor de `main` (`26f9313e`), comparando lo copiado con la evidencia original:

| Cómo se lee | Copias iguales |
|---|---|
| hoy, WIP de 20.043 caracteres | 4 de 4 |
| hoy, WIP de 32.583 | **1 de 4** |
| hoy, WIP de 32.583, con `BASH_MAX_OUTPUT_LENGTH=100000` | 1 de 4 |
| hoy, WIP de 32.583, con `bashOutputMaxChars: 100000` | 4 de 4 |
| dictando `sed -n '/^## Evidencia de Build/,$p' <wip>` | 0 de 4: `sed command requires approval` |
| dictando un comando de `ops` que entrega la sección (prototipo) | **8 de 8** |

Las que fallan lo dicen: todas devolvieron `completed: false`. Ninguna entregó una evidencia vacía como si fuera buena.

## Causa raíz

Las líneas son las de `26f9313e`.

- `automatization/workflows/autobuild.js:2135` le pide al clerk leer el WIP entero para copiar una sección. Es el único de
  sus pasos de lectura que no dicta un comando, así que cada agente inventa cómo llegar a ella, y lo que inventa depende
  de los permisos.
- `automatization/workflows/autobuild.js:2899` la escribe al final del WIP, que es lo que el corte se lleva.
- `automatization/workflows/autobuild.js:2174` trata igual las dos respuestas: `build-blocked` dice que falló la
  construcción, y lo que falló fue leer su registro.
- El límite está **documentado** (code.claude.com, `tools-reference`, «Output limits», consultada el 2026-12-30).

**Alcance:** sólo este paso. En las transcripciones de esta máquina hay unos 1.150 agentes `cauce-clerk`, sin contar los
bancos de este caso, y el único corte es éste, en 1 de 45 lecturas de evidencia. Después de ella, la salida más larga de
otro paso es de 9.556 caracteres. Una tarea devuelta empeora: la devolución y la segunda entrega le suman texto al mismo
WIP.

**Hoy se evita** sin cambiar el motor con `--settings '{"bashOutputMaxChars":100000}'` en `work.launch` (tope 128.000).
Probado en este paso, no en un recorrido entero. `BASH_MAX_OUTPUT_LENGTH` no sirve: está documentado que sólo rige la
salida de un comando que falla.

## Fix propuesto

1. **Que el CLI entregue la sección.** `ops evidence <planning> --build --json` imprime la «## Evidencia de Build» del WIP
   de quien pregunta, resuelto por `--runner-id` y `--line` como en `context`, y si la encontró. El clerk recibe el
   comando dictado, como en los otros pasos. Se suma a `evidence`, que ya existe, en vez de abrir un comando nuevo.
2. **Que la parada diga lo que pasó.** Con `--role review`, un `completed: false` de ese paso para con `review-not-ready`,
   que ya existe y es el que usa el paso de al lado cuando no encuentra el commit. No hace falta un motivo nuevo.

El primero destraba la revisión. El segundo es para la próxima vez que esa lectura falle por otra razón.

Se descartó:

- **`sed` en el pedido**, que no agrega nada al CLI: el permiso lo frena, arriba.
- **Subir `bashOutputMaxChars` desde el motor**: nombra un ajuste de un solo runner y mete el WIP entero en el contexto.
- **Darle `Read` al clerk**: sigue leyendo el WIP entero, y le abre una herramienta a todos sus pasos por uno.

**Para cerrarlo hace falta una sesión real**: un `/autobuild --role review` con un WIP de más de 30.000 caracteres que
llegue a un veredicto.

## Tradeoffs

- La bandera nueva es superficie del CLI que hay que mantener.
- **Tiene que aguantar lo que escribió un agente**: la sección la escribe `cauce-scribe`, así que puede venir sin el bloque
  de código, repetida o seguida de «## Bloqueos» si la devolución la agregó después. Cada forma lleva su prueba.
- **Que no encuentre la sección no es un error**: hoy la evidencia queda vacía y la revisión sigue. Eso se conserva. Un WIP
  que no se puede leer sí sale con código distinto de 0.
- Una evidencia muy larga volvería a cortarse. Con `--json` las comillas y los saltos se escapan: una de 23.090 caracteres
  cargada de comillas salió en 31.787. La real medía unos 6.700.
- Quien reaccione a `build-blocked` en una revisión verá `review-not-ready`. Va en el CHANGELOG.
- El recorrido instalado y el motor tienen que ser de la misma versión, y `adapter-stale` ya lo exige.

## Contexto de descubrimiento

La tercera tarea del piloto (745), la primera `full` cuyo WIP pasó el límite.

## Relacionados

- 430 — la evidencia viaja en el WIP entre las dos sesiones.
- 552 — otro paso del clerk que no podía decir que falló.
- 745 — el piloto, que queda frenado en cada tarea con un WIP así.

## Cierre

**Quien revisa pide la evidencia con `ops evidence <planning> --build --json`, que entrega sólo esa sección, y ya no
depende de lo que mida el WIP.**

**Probado el 2026-12-30** con dos revisiones reales de Claude Code. `ops work` lanzó `/autobuild --role review` sobre un WIP
de 34.628 caracteres, con permisos para `node`, `git` y `npm`. En las dos, el clerk copió la evidencia igual a la original, y
Review, Verify y QA aprobaron.

- **La primera** no cerró la tarea: paró con `planning-check-failed`, porque el paso Done pide `mktemp -d` y el banco no lo
  permitía. Ese pedido es del caso 757. Corrió con la primera versión del código. Costó USD 5,91.
- **La segunda** corrió con la última versión del código y con `mktemp` permitido. Cerró la tarea y dejó el hito en
  `awaiting-review`, en seis minutos. Costó USD 5,32.

Aparte, el clerk solo con el pedido nuevo, antes del último cambio —el error de la sección vacía—: 4 de 4 copias iguales. Con el WIP de otra sesión, que no existe, devolvió
`completed: false` y el motivo.

El antes son las tablas de «Síntoma»: con el pedido viejo, 1 de 4.

**El fix, parte por parte:**
- Punto 1: hecho, en `evidence.js` → `buildEvidence`. Entrega el texto de la sección y no lo interpreta.
- Punto 2: hecho. Con `--role review`, no poder leer la evidencia para con `review-not-ready`; `build-blocked` queda para la
  construcción.

**Los tradeoffs, uno por uno:**
- La bandera nueva está en la ayuda y en el README. `--task`, `--hito` y `--line` no se combinan con lo que no les toca.
- Lo que escribe un agente: el título vale con otro nivel, en negrita, numerado o con dos puntos; la sección repetida sale
  entera; y un título dentro de un bloque de código no la corta. Cada forma tiene su prueba.
- No encontrar la sección sigue sin ser un error. Un WIP que no está, o una sección vacía si es la única, salen con
  código distinto de 0.
- La evidencia muy larga: se deja así, con el número de arriba.
- El cambio de motivo está en el CHANGELOG. `ops work` no lee el motivo, sólo si el WIP avanzó.
- `adapter-stale` ya frena un recorrido de otra versión que el motor.

**La prioridad** era alta porque relanzar volvía a fallar. Ya no depende del largo del WIP.

**Lo que el enunciado no preveía**, y encontró la revisión:
- Un título apenas distinto daba «no está» sin avisar, y la revisión habría seguido sin evidencia.
- Un bloque de código con otro adentro perdía el JSON que venía después.
- Una sección vacía, o cortada por otro título, salía como encontrada.

**Lo que se deja así**, porque pide que quien construyó desobedezca el formato dictado: un título citado en el bloque de otra
sección suma texto de más; de dos secciones, si una está cortada, sale sólo la otra; y un bloque sin cerrar arrastra lo que
sigue.

**Sin probar:** los otros runners; una línea (`--line`) en una sesión real; la parada `review-not-ready` en un recorrido real
—la cubren la prueba del recorrido y el clerk solo—.

### Lista de cierre

1. hecho: las tablas de «Síntoma», y las pruebas nuevas en rojo antes del cambio.
2. hecho: rama `fix/780-review-build-evidence`.
3. hecho: siete pruebas en `build-evidence.test.js` y una en `autobuild-roles.test.js`, en rojo y después en verde.
4. hecho: dieciséis mutaciones en una copia, las dieciséis en rojo y el control en verde.
5. hecho: la prueba del recorrido falla si el pedido vuelve a leer el WIP; el antes y el después, arriba.
6. hecho: las revisiones reales de arriba, sin dobles.
7. hecho: Claude Code. El caso pedía llegar a un veredicto, y llegó.
8. hecho: la segunda revisión real corrió después del último cambio al código.
9. hecho: con el WIP de otro runner al lado, `--build` no lo entrega; y 429 combinaciones de carpeta, línea e id contra
   `ops context` con la primera versión, más 480 con la final, sin diferencias.
10. hecho: las menciones de `review-not-ready` siguen ciertas, y el conteo de `runners-contract.test.js` se clasificó.
11. hecho: un revisor independiente en tres pasadas, las dos últimas sobre lo que cambió; la última, sin nada que impida
    entregar.
12. hecho: los comentarios que agrega el diff, uno por uno.
13. hecho: `check`, `automation:check`, `integration:check`, `dead-code` y `coverage` en verde, con todo stageado y sin la
    configuración global de git: 3.059 pruebas, ninguna en rojo.
14. hecho: fix y tradeoffs, arriba.
15. hecho: arriba, con su línea «Sin probar».
16. hecho: estado en sus dos lugares, `resuelto-en: 0.128.1` y la entrada del CHANGELOG.
