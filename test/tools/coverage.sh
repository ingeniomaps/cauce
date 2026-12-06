#!/usr/bin/env bash
set -euo pipefail

# Los pisos van unos puntos debajo de lo real: suficiente para que el trabajo normal no los toque, y
# para absorber el ~0.1 que varía entre corridas. El de ramas es la excepción y va pegado a lo medido,
# porque ahí el margen ya se lo come la varianza entre corridas. Se suben cuando lo real se despega, no
# se bajan cuando algo no llega — quedaron en 45 de ramas mientras lo real rondaba 62, y un piso así no
# protege de nada.
bash test/tools/hooks-smoke.sh
# Al registrar un piso se mide tres veces y se toma el mínimo: una sola corrida deja subir el piso por
# suerte —hay archivos que se mueven varios puntos según cómo caigan los tests en paralelo— y el gate
# queda fallando al azar. Comprobar sí necesita una sola.
runs=1
recording=''
[ "${1:-}" = "--update" ] && { runs=3; recording=1; }

lcovs=()
# Qué pruebas abren lo que el CI deja pasar con un alcance menor que la suite: se anota acá y se juzga al final.
reads=$(mktemp)
export CAUCE_READ_TRACE="$reads"
# El rastreo va prendido salvo donde el CI lo apaga: con la versión más nueva de Node suma unos cuatro minutos a la
# suite, y para saber qué carpeta lee cada zona alcanza con rastrear en una versión.
preload="--require \"$PWD/test/support/read-trace.js\""
[ "${CAUCE_SKIP_READ_TRACE:-}" = 1 ] && preload=''
cleanup() { rm -f "${lcovs[@]}" "$reads"; }
# Sólo en la salida sana. Al abortar, esto se llevaba los lcov ya medidos, que son el único material con
# el que se podría reintentar desde donde murió: quien quedaba a mitad tenía que regenerarlos enteros.
trap cleanup 0

# Las pruebas esperan a `git` y al CLI más de lo que calculan, así que entran más archivos a la vez que núcleos
# hay: en cuatro núcleos, ocho a la vez bajaron esta corrida de 546 a 426 s. Desde diez núcleos manda el default de
# Node, que ya es mayor.
parallel=$(node -e 'console.log(Math.max(8, require("node:os").availableParallelism() - 1))')

for _ in $(seq "$runs"); do
  lcov=$(mktemp)
  lcovs+=("$lcov")
  # **Al registrar** (`--update`) el veredicto de estas corridas no decide: existen para producir el
  # lcov. Con `set -e` gobernándolas como si fueran una puerta, registrar un piso era imposible mientras
  # la puerta de pisos estuviera en rojo —que es justo cuando hace falta, al agregar un archivo—, y el
  # mensaje mandaba a correr el comando que ese mismo rojo impedía completar (caso 144).
  #
  # **Al comprobar, sí decide**, y el `|| true` estaba en los dos caminos: por eso `npm run ci` salía en
  # verde con la suite en rojo —seis pruebas fallando y exit 0— y ninguna prueba roja frenaba un PR ni
  # una publicación (caso 148). La tolerancia es del modo que la necesita, no del script.
  #
  # Lo que decide en los dos modos es el contenido. Ignorar el exit a secas dejaría pasar una suite que
  # no arrancó —un error de sintaxis— con un lcov vacío detrás, y un lcov vacío no se distingue de uno
  # sano mirando el código de salida: hay que mirar si trajo algo.
  status=0
  NODE_OPTIONS="${NODE_OPTIONS:-} $preload" node --test \
    --test-concurrency="$parallel" \
    --experimental-test-coverage \
    --test-coverage-include='engine/**/*.js' \
    --test-coverage-include='automatization/**/*.js' \
    --test-coverage-exclude='**/.ops/**' \
    --test-coverage-lines=88 \
    --test-coverage-functions=92 \
    --test-coverage-branches=62 \
    --test-reporter=spec --test-reporter-destination=stdout \
    --test-reporter=lcov --test-reporter-destination="$lcov" \
    "test/**/*.test.js" || status=$?
  if [ ! -s "$lcov" ]; then
    echo "✗ la corrida no dejó cobertura en $lcov: la suite no llegó a arrancar." >&2
    exit 1
  fi
  if [ -z "$recording" ] && [ "$status" -ne 0 ]; then
    echo "✗ la suite terminó en $status: hay pruebas en rojo. La cobertura no se mira hasta que pasen." >&2
    exit "$status"
  fi
done

if [ -n "$preload" ]; then
  node test/tools/read-scope.js "$reads"
else
  echo "rastreo de lecturas apagado por CAUCE_SKIP_READ_TRACE: esta corrida no mira qué prueba lee cada zona"
fi

# El total de arriba no ve el reparto: un módulo al 100% tapa a uno flojo. Éste pide que ninguno baje.
node test/tools/coverage-files.js "${lcovs[@]}" ${1:+"$1"}
