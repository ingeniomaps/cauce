---
caso: 770
titulo: una corrida de la suite cortada por una señal deja su temporal y nadie lo barre
estado: resuelto
resuelto-en: 0.128.1
prioridad: media
version-detectada: 0.128.0
---

# 770 — Una corrida de la suite cortada por una señal deja su temporal y nadie lo barre

**🟢 resuelto en 0.128.1** · detectado en 0.128.0 · prioridad **media**: no cambia ningún veredicto, pero donde `/tmp` es un tmpfs lo
que queda es RAM, y se juntaron 4 GB. Muerde a quien desarrolla Cauce, no a una instancia.

## Resumen

Las pruebas y la cobertura limpian su temporal sólo si el proceso termina por su cuenta. Cuando a la corrida la corta una
señal, quedan los bancos `cauce-test-<pid>-*` (en el temporal y en `/var/tmp`) y, con SIGKILL, también el
`node-coverage-*` de Node. Ninguna corrida posterior los barre.

## Reproducción

Desde un directorio vacío. La prueba arma su banco igual que `test/support/environment.js`:

```bash
mkdir t
cat > t/a.test.js <<'JS'
const { test } = require('node:test')
const os = require('os'), fs = require('fs'), path = require('path')
const ROOT = fs.mkdtempSync(path.join(os.tmpdir(), `cauce-test-${process.pid}-`))
process.on('exit', () => fs.rmSync(ROOT, { recursive: true, force: true }))
test('w', async () => { await new Promise((r) => setTimeout(r, 6000)) })
JS
for s in INT TERM KILL; do
  mkdir -p tmp/$s
  TMPDIR=$PWD/tmp/$s setsid node --test --experimental-test-coverage t/a.test.js >/dev/null 2>&1 & p=$!
  sleep 2; kill -$s $p; wait $p; sleep 1; echo "$s: $(ls tmp/$s | tr '\n' ' ')"
done
```

## Síntoma

La corrida que termina sola no deja nada. Las cortadas, con Node 26.15.0:

```
INT:  cauce-test-3928640-f5e8hX
TERM: cauce-test-3928643-j5Jwjf
KILL: cauce-test-3928641-9TngWQ node-coverage-CYhPF1
```

Con TERM y KILL da lo mismo en Node 24.18.0, y con la señal al grupo entero en vez de al proceso, también. Un `npm test`
cortado con SIGKILL al grupo, que es como corta el gate, deja el `cauce-test-*` y ningún `node-coverage-*`: ese comando no
mide cobertura.

En la máquina donde se encontró, el 2026-12-24, con `/tmp` en un tmpfs de 15 GB:

| Resto | Cantidad | Tamaño | Dónde pesa |
|---|---|---|---|
| `/tmp/node-coverage-*` de días anteriores | 3 | 2.887 MB, 1.259 MB y uno casi vacío | RAM |
| `/tmp/cauce-test-*` con el proceso muerto | 171 | 365 MB | RAM |
| `/var/tmp/cauce-test-*` con el proceso muerto | 202 | 3.526 MB | disco |

Los dos primeros ya no estaban al revisar el caso, así que esas dos filas son de quien lo encontró; la tercera se volvió a
medir.

## Causa raíz

- `test/support/environment.js:38` y `:82` borran los dos bancos en `process.on('exit')`, que no corre cuando una señal
  mata al proceso.
- `test/tools/coverage.sh:108` corre `node --test --experimental-test-coverage` y Node pone la cobertura cruda en
  `node-coverage-*` del temporal. La limpia con SIGINT y SIGTERM, y no con SIGKILL.
- `engine/hooks/shell.js:421` corta con SIGKILL al grupo entero un gate que pasa su tope. Es deliberado (caso 240). En este
  repositorio ese gate es `.claude/hooks/tests.js`, que corre `npm test` o `node --test <carpetas>`, **no**
  `coverage.sh`. **Hipótesis:** no se sabe qué cortó las corridas de la tabla; también pudo ser la falta de memoria.
- Nada barre después: `ops copy --sweep` mira sólo `cauce-copy-*` (`engine/cli/copy-sweep.js:15`).

## Fix propuesto

Son dos restos y cada uno pide lo suyo. Todo queda en `test/` y `package.json`; el motor no cambia.

1. **Los bancos: `test/tools/sweep.js`, al empezar `npm test` y `coverage.sh`.** Borra de `os.tmpdir()` y de `/var/tmp` cada
   `cauce-test-<pid>-*` y `cauce-suite-<pid>-*` que cumpla todo esto: es una carpeta y no un enlace, es del usuario, cuelga
   directo de esa base, su pid está muerto y no se toca desde hace una hora. En `coverage.sh` solo no alcanzaba: el gate no
   pasa por ahí. Lo que deja un `node --test` suelto lo recoge la corrida siguiente de cualquiera de los dos.
2. **La cobertura: un temporal propio en `coverage.sh`.** `node-coverage-*` no lleva pid, así que no se sabe de quién es. Con
   `mktemp -d` en `cauce-suite-$$-*` y `TMPDIR` apuntando ahí queda adentro, y se va con el `trap 0` que ya existe o con el
   barrido de la corrida siguiente.
3. **`trap 'exit 143' TERM HUP` en `coverage.sh`.** Sin esa línea, un SIGTERM sólo al `bash` corre el `trap 0` enseguida y
   borra el temporal con la suite todavía viva: medido, el hijo siguió 4 s y su `mkdtemp` dio `ENOENT`. Con ella, `bash`
   espera a que la suite termine y borra después.

Decidir y borrar van separados (R23): la función que decide recibe la ruta y devuelve un motivo. `alive` se reusa de
`engine/hooks/machine-lock.js`. `refusal` de `engine/cli/copy-sweep.js` comprueba casi lo mismo, pero lleva fijo el prefijo
de `ops copy`: o se le pasa el prefijo, o el decisor es propio.

Probado en chico, con la prueba de arriba y los tres puntos juntos:

```
corrida sana:            exit 0, no queda nada
SIGTERM sólo a bash:     exit 143, la suite termina (1 pass) y no queda nada
SIGTERM al grupo:        exit 143, no queda nada
SIGINT al grupo:         exit 1, no queda nada
SIGKILL al grupo:        queda cauce-suite-18205-9UTaWm
la corrida siguiente:    lo barre (envejecido dos horas con touch), exit 0, no queda nada
```

El barrido, sobre un banco: borró los dos de pid muerto, y dejó el de pid vivo, el enlace, un `cauce-copy-*` y el tocado hace
menos de una hora. Sobre los restos reales de `/var/tmp`, en sólo lectura, elige los 202.

**Lo que no sirve:** poner `NODE_V8_COVERAGE` en una carpeta propia, como hace el modo `--shard`. Con SIGKILL quedó igual un
`node-coverage-*`.

## Tradeoffs

- **Cambia el `TMPDIR` de la suite entera: probado.** `coverage.sh` completo con `TMPDIR` en un `/tmp/cauce-suite-<pid>-*`:
  exit 0, 2.989 pruebas, 0 fallas, pisos de cobertura en su lugar, 259 s. Probado en Linux; en macOS, donde el temporal ya
  es una ruta larga, no.
- **El pico no cambia.** Esa corrida llegó a 3.178 MB en el temporal, 3.167 de cobertura cruda. El arreglo evita que se
  acumule, no que haga falta mientras corre.
- **Otro espacio de procesos** —un contenedor o una caja que comparte el temporal— hace ver muerto un pid vivo. Por eso la edad
  mínima de una hora: la suite tarda unos cinco minutos y el tope del gate es diez. No se probó desde un contenedor.
- **Un pid reusado** hace que un resto parezca vivo: se queda hasta otra corrida, que es el lado seguro.
- **Lo recién cortado no se barre en la hora siguiente.** Varios cortes seguidos se juntan hasta que pase.
- **Dos corridas que barren a la vez** borran lo mismo; con `force` no falla.
- **`test/repo/coverage-floors.test.js` ejecuta `coverage.sh` con un `node` falso**, que delega al real todo lo que no es
  `--test`. El barrido va a correr de verdad ahí, sobre el temporal y `/var/tmp`: es la prueba a mirar primero.
- **La limpieza del sistema no alcanza:** en esa máquina `systemd-tmpfiles` saca lo de `/tmp` a los 10 días y lo de
  `/var/tmp` a los 30, y se juntaron antes.

De paso, el temporal propio se lleva lo que una corrida sana deja hoy suelto en `/tmp`: 15 `tmp.*` y estado de guards
(`cauce-chat`, `cauce-line`, `cauce-asked-*`, `cauce-drift-*`).

## Contexto de descubrimiento

Limpiando la memoria de una máquina de desarrollo con 28 GB de RAM: `/tmp` ocupaba 9,3 GB y el swap estaba lleno. Dos
corridas viejas de cobertura explicaban 4,1 GB.

## Relacionados

- 771 — `verify` cortado deja su copia y el gate corriendo. Es del motor y llega a las instancias.
- 651 — `ops copy --sweep`, el mismo problema con las copias de `ops copy`.
- 240 — el tope del gate y el corte del grupo entero.
- 550 — el candado de gates mira la memoria libre antes de arrancar, y estos restos la bajan.
- 767 — el gate de este repositorio, que corre `npm test` y no `coverage.sh`.

## Cierre

`test/tools/sweep.js` corre al empezar `npm test` y `coverage.sh`, y `coverage.sh` deja todo lo suyo en un `cauce-suite-<pid>-*`.

**La prueba corrida.** Un shard de la suite real de este repositorio, cortado a los seis segundos, con el script de 0.128.0 y con
éste, en un temporal aparte:

```
antes, SIGKILL al grupo:   10 cauce-test-*, node-coverage-*, 2 tmp.* ; en /var/tmp, 10
ahora, SIGKILL al grupo:   1 cauce-suite-<pid> ; en /var/tmp, 11
el barrido, ya envejecidos: se lleva los 12, no queda nada
antes, SIGTERM al bash:    10 cauce-test-*, node-coverage-*, tmp.* con la suite todavía viva
ahora, SIGTERM al bash:    espera a la suite, exit 143, no queda nada; en /var/tmp, tampoco
```

Y sobre la máquina donde se encontró: la primera corrida con el arreglo barrió 203 de los 229 restos de `/var/tmp`, 3,5 GB. Se miraron
antes: bancos de prueba, con commits de prueba.

**El fix, punto por punto:**

1. Los bancos: hecho como decía. `refusal` se reusa, con el prefijo como parámetro que le agregó el 771, y además
   `undisposable`, que niega un temporal que sea el home, la raíz o una carpeta de un repositorio.
2. La cobertura: hecho. Los `mktemp` del script nombran la carpeta, sin depender de que `mktemp` lea `TMPDIR`.
3. El `trap`: hecho, con TERM y HUP.

**Lo que el enunciado no preveía:**

- Borrar la carpeta entera al salir podía cambiar el veredicto: con `set -e`, un `rm` que falla dentro del `trap` convertía una
  suite verde en exit 1. La limpieza ya no decide el código, y hay una prueba.
- El comentario del `trap` anterior decía que limpiaba «sólo en la salida sana», y `trap … 0` corre en toda salida. Se fue, con
  la aserción de `coverage-floors.test.js` que lo repetía: buscaba un texto que el script ya no tenía.
- La tabla de «Probado en chico» dice que con una señal al grupo no queda nada. Vale para el temporal: en `/var/tmp` quedan los
  `cauce-test-*`, que se lleva la corrida siguiente pasada la hora.

**Los tradeoffs:**

- El `TMPDIR` de la suite entera: `npm run ci` completo, 3.012 pruebas en verde y ningún archivo bajo su piso.
- El pico no cambia, como decía.
- Otro espacio de procesos, pid reusado, lo recién cortado: siguen igual, cubiertos por la hora de quietud.
- Dos barridos a la vez: lo que el otro ya borró se calla; hay una prueba.
- `coverage-floors.test.js`: su `node` falso saltea el barrido, para que una prueba no borre en el temporal de la máquina.
- La limpieza del sistema: no se tocó.
- Un resto con una carpeta sin permiso de escritura no se barre: se avisa en cada corrida y no frena.

**Lo que no sirve**, `NODE_V8_COVERAGE` propio: no se usó. **La prioridad** queda en media.

**Sin probar:** macOS; Windows; desde un contenedor que comparta el temporal; un resto de otro usuario.

### Lista de cierre

1. hecho: el script de 0.128.0 cortado con las dos señales, arriba.
2. hecho: la rama del 771, `fix/771-orphan-gate`; este caso usa el `refusal` que aquél cambió.
3. hecho: `test/tools/sweep.test.js` y `test/tools/coverage.test.js`; con el `coverage.sh` anterior, cuatro en rojo.
4. hecho: 16 mutaciones en copias, con la copia en verde antes, todas en rojo.
5. hecho: la limpieza de `coverage.sh` se reemplazó; salida de antes y de ahora, arriba.
6. hecho: la suite real cortada, y los restos reales de la máquina.
7. no aplica: no depende de un modelo, un runner ni un servicio.
8. hecho: entera y `--shard` de verdad, con la última versión; `--update` y `--merge`, sólo con el `node` falso de
   `coverage-floors.test.js`. El `--merge` real lo corre el CI del PR.
9. hecho: dos barridos sobre la misma base.
10. hecho: `coverage-floors.test.js` ejecuta `coverage.sh`; el CI corre `--shard` y `--merge`; `.claude/hooks/tests.js`
    corre `npm test`.
11. hecho: dos pasadas de un revisor independiente, y una tercera, de otro, sobre las tres líneas que cambiaron después.
12. hecho: pasada sobre el diff entero.
13. hecho: `npm run ci` en un clon con todo stageado y sin la configuración global de git: 3.012 en verde, exit 0.
14. hecho: los tres puntos del fix, los tradeoffs y «Lo que no sirve», arriba.
15. hecho: arriba, con su línea «Sin probar».
16. hecho: estado en los dos lugares. No lleva entrada en el CHANGELOG: no llega a una instancia.
