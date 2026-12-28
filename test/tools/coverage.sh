#!/usr/bin/env bash
set -euo pipefail

# Tres modos. Sin argumentos (o con `--update`) corre la suite entera y la juzga: es lo que corre `npm run ci`. En el
# CI la suite va partida (caso 700): `--shard i/n <dir>` corre una parte y deja en `<dir>` su cobertura cruda y su
# rastreo de lecturas, sin juzgar nada, y `--merge <dir>...` junta lo que dejaron los shards y lo juzga igual que una
# corrida entera.
mode=check
case "${1:-}" in
  --update) mode=update ;;
  --shard) mode=shard; shard=${2:?falta el shard, como 1/3}; part=${3:?falta el directorio de salida} ;;
  --merge)
    mode=merge; shift; parts=("$@")
    [ "${#parts[@]}" -gt 0 ] || { echo "falta al menos un shard" >&2; exit 2; } ;;
esac

# Lo que se mide, una sola vez: los shards guardan la cobertura de estas carpetas y la mezcla la filtra con lo mismo.
zones=(engine automatization)
measured=()
for zone in "${zones[@]}"; do measured+=(--test-coverage-include="$zone/**/*.js"); done
measured+=(--test-coverage-exclude='**/.ops/**')

# Los pisos van unos puntos debajo de lo real: suficiente para que el trabajo normal no los toque, y
# para absorber el ~0.1 que varía entre corridas. El de ramas es la excepción y va pegado a lo medido,
# porque ahí el margen ya se lo come la varianza entre corridas. Se suben cuando lo real se despega, no
# se bajan cuando algo no llega — quedaron en 45 de ramas mientras lo real rondaba 62, y un piso así no
# protege de nada.
floors=(--test-coverage-lines=88 --test-coverage-functions=92 --test-coverage-branches=62)

node test/tools/sweep.js
# Todo lo temporal de la corrida cuelga de una carpeta con su pid (caso 770). Con SIGKILL Node deja su cobertura cruda
# —gigas, y donde `/tmp` es un tmpfs es memoria— en un `node-coverage-*` que no dice de quién es; acá adentro se va con
# la carpeta, ahora o en el barrido de la corrida siguiente.
suite=$(mktemp -d "${TMPDIR:-/tmp}/cauce-suite-$$-XXXXXX")
export TMPDIR="$suite"
# Con `|| true`: lo que una prueba dejó sin permisos no puede cambiar el código con que sale la suite.
trap 'rm -rf "${suite:?}" || true' 0
# Sin esto, una señal sólo a este `bash` corre la limpieza con la suite viva, y le saca el temporal de abajo. Con un
# `trap` propio, `bash` espera a que el comando en curso termine.
trap 'exit 143' TERM HUP

[ "$mode" = shard ] || bash test/tools/hooks-smoke.sh
# Al registrar un piso se mide tres veces y se toma el mínimo: una sola corrida deja subir el piso por
# suerte —hay archivos que se mueven varios puntos según cómo caigan los tests en paralelo— y el gate
# queda fallando al azar. Comprobar sí necesita una sola.
runs=1
recording=''
[ "$mode" = update ] && { runs=3; recording=1; }

lcovs=()
# Qué pruebas abren lo que el CI deja pasar con un alcance menor que la suite: se anota acá y se juzga al final.
reads=$(mktemp "$suite/XXXXXX")
export CAUCE_READ_TRACE="$reads"
# El rastreo va prendido salvo donde el CI lo apaga: con la versión más nueva de Node suma unos cuatro minutos a la
# suite, y para saber qué carpeta lee cada zona alcanza con rastrear en una versión.
preload="--require \"$PWD/test/support/read-trace.js\""
[ "${CAUCE_SKIP_READ_TRACE:-}" = 1 ] && preload=''

# Las pruebas esperan a `git` y al CLI más de lo que calculan, así que entran más archivos a la vez que núcleos
# hay: en cuatro núcleos, ocho a la vez bajaron esta corrida de 546 a 426 s. Desde diez núcleos manda el default de
# Node, que ya es mayor.
parallel=$(node -e 'console.log(Math.max(8, require("node:os").availableParallelism() - 1))')

if [ "$mode" = shard ]; then
  mkdir -p "$part"
  part=$(cd "$part" && pwd)
  # Vacío y presente aunque ninguna prueba lea una zona: en la mezcla, que falte quiere decir que el shard no llegó.
  : > "$part/reads"
  raw=$(mktemp -d "$suite/XXXXXX")
  # Sin umbrales: una parte de la suite no alcanza la cobertura de la entera. Con `NODE_V8_COVERAGE` puesto, Node
  # deja ahí la cobertura cruda de cada proceso además de su resumen.
  status=0
  NODE_V8_COVERAGE="$raw" CAUCE_READ_TRACE="$part/reads" NODE_OPTIONS="${NODE_OPTIONS:-} $preload" node --test \
    --test-shard="$shard" \
    --test-concurrency="$parallel" \
    --experimental-test-coverage \
    "${measured[@]}" \
    --test-reporter=spec --test-reporter-destination=stdout \
    "test/**/*.test.js" || status=$?
  if [ "$status" -ne 0 ]; then
    rm -rf "${raw:?}"
    echo "✗ el shard $shard terminó en $status: hay pruebas en rojo." >&2
    exit "$status"
  fi
  node test/tools/coverage-slim.js "$raw" "$part/coverage" "${zones[@]}" || status=$?
  rm -rf "${raw:?}"
  exit "$status"
fi

for _ in $(seq "$runs"); do
  lcov=$(mktemp "$suite/XXXXXX")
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
  if [ "$mode" = merge ]; then
    joined=$(printf '%s/coverage:' "${parts[@]}")
    CAUCE_COVERAGE_PARTS="${joined%:}" node --test \
      --experimental-test-coverage \
      "${measured[@]}" \
      "${floors[@]}" \
      --test-reporter=spec --test-reporter-destination=stdout \
      --test-reporter=lcov --test-reporter-destination="$lcov" \
      test/tools/coverage-gather.js || status=$?
  else
    NODE_OPTIONS="${NODE_OPTIONS:-} $preload" node --test \
      --test-concurrency="$parallel" \
      --experimental-test-coverage \
      "${measured[@]}" \
      "${floors[@]}" \
      --test-reporter=spec --test-reporter-destination=stdout \
      --test-reporter=lcov --test-reporter-destination="$lcov" \
      "test/**/*.test.js" || status=$?
  fi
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
  [ "$mode" = merge ] && for dir in "${parts[@]}"; do cat "$dir/reads" >> "$reads"; done
  node test/tools/read-scope.js "$reads"
else
  echo "rastreo de lecturas apagado por CAUCE_SKIP_READ_TRACE: esta corrida no mira qué prueba lee cada zona"
fi

# El total de arriba no ve el reparto: un módulo al 100% tapa a uno flojo. Éste pide que ninguno baje.
node test/tools/coverage-files.js "${lcovs[@]}" ${recording:+--update}
