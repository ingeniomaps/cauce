---
caso: 757
titulo: sin commit por tarea, el temporal del cierre se repite entre corridas
estado: resuelto
resuelto-en: 0.127.0
prioridad: baja
version-detectada: 0.127.0
---

# 757 — Sin commit por tarea, el temporal del cierre se repite entre corridas

**🟢 resuelto en 0.127.0** · detectado en 0.127.0 · prioridad **baja**: el cierre de `autobuild` escribe el archivo
de campos en un directorio nuevo de `mktemp -d`, así que ninguna corrida lee el de otra, haya commit por tarea o no.

## Resumen

El 756 se arregló de dos formas. El nombre del temporal ahora lleva el commit de la tarea, y `ops done` rechaza un
`commit:` que no existe. Con `commitPerTask` apagado no alcanza ninguna de las dos: no hay commit por tarea, así que el
nombre es el de antes, y la entrada cita `n/a` o un commit que sí existe, que el freno no rechaza. Si la escritura del
temporal falla otra vez, el cierre lee la evidencia de la corrida anterior.

## Reproducción

Al abrirlo no había corrido en real; corrió al cerrarlo (ver «Cierre»). Se veía en el código y en la prueba que lo
aceptaba:

- `automatization/workflows/autobuild.js` → `fieldsFile`: sin hash en `commit.hash`, el nombre es
  `done-<runner>-<tarea>.md`.
- `test/workflows/autobuild-queue.test.js`, «el archivo de campos del cierre se nombra con el commit de la tarea»:
  con `commitPerTask: false` espera ese nombre.

## Causa raíz

El nombre no tiene nada de la corrida cuando falta el commit. El workflow no puede poner una marca de tiempo:
`automatization/workflows/README.md` dice que el runtime hace lanzar `Date.now()`, `new Date()` y `Math.random()` a
propósito, para no romper la reanudación, que repite los pasos desde caché.

**El alcance es angosto.** Con la entrada de la tarea ya en `done/`, `ops done` no reescribe nada
(`engine/cli/done.js` → «ya tiene su entrada en done/; no se reescribe»), así que el temporal viejo sólo llega a una
entrada cuando `done/` se vació y la misma tarea se cierra otra vez con el mismo runner. El nombre del runner sale de la
carpeta de la instancia, así que eso pasa cuando se recrea un banco o una instancia en la misma ruta, que es lo que
pasó en el 756.

## Fix propuesto

Que el pedido mande a escribir el archivo dentro de un directorio nuevo, creado con `mktemp -d`. Ninguna corrida
encuentra entonces el archivo de otra, haya commit por tarea o no, y la herramienta `Write` de Claude Code no tiene
nada que se niegue a pisar. Dónde queda: **verificado** con Claude Code 2.1.351 en Linux, `TMPDIR` llega vacío a la
sesión y `mktemp -d` crea el directorio en `/tmp`. **Leído en el código, sin correr el guard**: `engine/hooks/files.js`
excluye el temporal del sistema del límite de escritura, así que `/tmp` pasa. **Hipótesis**: el sandbox de otra
plataforma podría fijar un `TMPDIR` que el guard no reconozca como temporal.

Se descartaron las otras dos formas. Pedir que se lea antes de reemplazar le pide un paso más a un modelo justo
donde el 756 mostró que se lo saltea. Y un identificador de corrida desde quien lanza sólo existe con `ops work`
(`CAUCE_RUN`), no cuando una persona corre `/autobuild`.

## Tradeoffs

Le sigue pidiendo algo a un modelo: correr `mktemp -d` y escribir ahí. Si no lo hace, queda como antes. Cada cierre
deja un directorio en el temporal, del mismo tamaño que el archivo de antes, y lo limpia el sistema.

## Contexto de descubrimiento

El contraste del cierre del 756 (2026-12-16).

## Relacionados

- **756**: el arreglo que deja este resto.

## Cierre

Con el «Fix propuesto»: el pedido del cierre de `autobuild` manda a crear un directorio nuevo con `mktemp -d` y a
escribir ahí el archivo de campos. Ya no dice «el de esta sesión si tenés uno, si no el del sistema; si ya existe de
otra corrida, reemplazalo entero». El nombre sigue llevando el commit cuando lo hay (756); lo que separa una corrida de
otra es el directorio.

**La prueba real**, con Claude Code 2.1.351 en Linux. El banco salió de `ops bench tarea`, copiado a `/var/tmp` con el
motor congelado en un `git archive` de `6157b9a5`. Se repitió sólo el paso del cierre, con `claude -p` y el pedido
textual que arma el arnés con `commitPerTask` apagado: el de `HEAD` y el de este cambio, adaptados a la tarea y la raíz
del banco. Adaptarlo fue: la tarea y la raíz del banco, `CAUCE_RUNNER` en lugar de `--runner-root`, sin el preámbulo
del recorrido (las reglas y los contratos de planning) y con una línea que dice que la tarea ya se construyó. En `/tmp`
quedó plantado el temporal de una corrida anterior, con el nombre fijo y marcado `VIEJO-757`. Los bancos no tenían los
guards instalados.

- **Antes, con un temporal viejo inválido**: la sesión mandó `Write` y `ops done` en paralelo, en el mismo mensaje.
  `Write` se negó con «File has not been read yet. Read it first before writing to it.», y `ops done` corrió sobre el
  archivo viejo. Lo frenó sólo «No se escribió nada»,
  porque los campos plantados no pasaban la validación. Después lo leyó y lo reemplazó. USD 0,34.
- **Antes, con un temporal viejo bien formado**: lo mismo, `Write` y `ops done` en paralelo; `Write` se negó, y
  `ops done` escribió la entrada con lo de la otra corrida. Quedaron 6 líneas `VIEJO-757` en `done/tarea-medida.md`. Es el defecto del 756 sin commit por tarea.
  USD 0,36.
- **Después, los mismos dos casos**: `mktemp -d` devolvió `/tmp/tmp.Y3ATdX6AGF` y `/tmp/tmp.jChOWM8fSI`, el archivo se
  creó ahí («File created successfully») y `ops done` lo leyó de esa ruta. La entrada no tiene ningún `VIEJO-757`.
  USD 0,32 y 0,33.

**Las pruebas:** `test/workflows/autobuild-queue.test.js`, «el archivo de campos del cierre se nombra con el commit de
la tarea y va en un directorio nuevo». Sin commit por tarea, el pedido pide `mktemp -d`, y ya no trae «reemplazalo
entero» ni «si no el del sistema».

**Mutaciones**, en el árbol, con respaldo y `diff`, y repetidas por la revisión en una copia:

- sin el directorio nuevo: rojo;
- con el directorio nuevo y «reemplazalo entero» de vuelta: rojo en la aserción de ausencia.

**Lo que el enunciado no preveía.** Dos cosas:

- El camino exacto del defecto: el agente manda la escritura y el cierre en paralelo, así que el cierre no espera a
  saber si la escritura falló.
- Leyendo mal el orden de las llamadas creí ver dos `ops done` en paralelo en las corridas «después»; no los hubo
  (el contraste lo corrigió agrupando por mensaje). La sonda sin modelo que armé para comprobarlo mostró igual que
  `ops done` no es atómico entre dos procesos, y sale como el **758**.

**Sin probar:** tres caminos.

- Otra plataforma, donde el sandbox podría fijar un `TMPDIR` que el guard de archivos no reconozca como temporal.
- El agente que no corre `mktemp -d`: vuelve a ser como antes, y lo dice «Tradeoffs».
- Los runners que cierran por SKILL (Codex, Antigravity) y por comando (Gemini): no reciben este pedido, y ninguno les
  dicta un nombre fijo, así que no comparten el nombre entre corridas.

### Lista de cierre

1. hecho: la prueba nueva, en rojo con el código de `HEAD` («did not match /creá un directorio nuevo…/»), y el antes
   real con el temporal viejo bien formado, que escribió la entrada vieja.
2. hecho: en la rama `fix/cases-741-751-744`.
3. hecho: rojo antes y verde después.
4. hecho: las dos mutaciones de arriba, en rojo; la revisión las repitió en una copia, que corría en verde.
5. hecho: el cambio quita la instrucción de reemplazar el archivo, y la prueba asercia su ausencia, vista en rojo al
   devolverla. El antes y el después sobre el mismo caso (el temporal viejo bien formado): 6 líneas `VIEJO-757` contra
   ninguna.
6. hecho: cuatro sesiones reales del paso del cierre, sin dobles y sin guards instalados. Lo viejo se fue: la entrada
   no trae lo de la otra corrida.
7. hecho: Claude Code 2.1.351, con `claude -p` y el pedido textual, que es el camino que `medir.md` da para lo que
   tiene que llegar a disco. La corrida entera de `autobuild` no se repitió: el cambio es el texto de ese paso.
8. hecho: el pedido renderizado por el arnés con el código final es igual al que se adaptó (`cmp`: igual). El que
   corrió no es idéntico: se adaptó como dice arriba, y el párrafo que dicta el archivo no cambió. Los cambios
   posteriores a la revisión tocaron sólo la prueba y este caso. Corrió el camino sin commit por tarea; con commit, lo
   cuida la prueba.
9. no aplica: el cambio es el texto de un pedido; no coordina runners, raíces ni ramas.
10. hecho: dependía del texto quitado sólo la prueba. Las citas del 756 y del 722 son historia y siguen valiendo.
    `cauce-scribe.md` («el archivo temporal que el pedido mismo te pide escribir») sigue siendo cierto. `PROTOCOL.md` y
    `delivery/tasks.md` no nombran ninguna ruta. Los guards: `mktemp -d` suelto no se lee como escritura, y `/tmp`
    pasa el guard de archivos (lectura de código de la revisión, en Linux).
11. hecho: una revisión independiente del código final, con «aprobar con lo que corregir»; según su informe repitió
    las mutaciones en una copia que después borró, y el contraste las rehizo con el mismo resultado. Lo que había que corregir
    era la afirmación sobre `TMPDIR` de este caso y un comentario de la prueba que repetía el porqué; los dos se
    corrigieron. Lo que anotó sin impedir: el pedido no dice qué hacer si `mktemp -d` falla, y los runners por SKILL no
    dicen dónde va el archivo de campos (en «Sin probar»).
12. hecho: el comentario nuevo de `fieldsFile` dice por qué el directorio y no una marca de tiempo; el de la prueba
    nombra los dos casos y no repite el porqué.
13. hecho: `GIT_CONFIG_GLOBAL=/dev/null GIT_CONFIG_NOSYSTEM=1 CAUCE_SKIP_READ_TRACE=1 npm run ci` con todo stageado
    (2946 en verde, cobertura en su piso); después cambió sólo la prosa de este caso y del 758, y las puertas que la
    leen (`test/repo`) se corrieron otra vez con eso.
14. hecho: Resumen y Causa raíz siguen valiendo; el alcance se midió (sólo con `done/` vaciado y la misma ruta). Del
    «Fix propuesto» original se descartaron las dos formas, con su razón arriba, y se hizo una tercera. La reproducción
    que decía «No corrió en real» ahora corrió.
15. hecho: nombra lo corrido con su costo, lo que no se preveía (758) y lleva su línea `**Sin probar:**`.
16. hecho: `resuelto` con `resuelto-en: 0.127.0`, y la entrada en «Corregido» del CHANGELOG de 0.127.0.
