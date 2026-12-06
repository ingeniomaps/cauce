#!/usr/bin/env bash
# Lanza `ops tasks sync` despegado al fin de sesión o de turno (caso 615): `tasks-sync.sh session-end|turn-end`. No es
# un guard y sale siempre con 0; qué hace y por qué, en `engine/hooks/sync-launch.js`.
set -u

hook_dir=$(CDPATH= cd -- "$(dirname -- "$0")" && pwd) || exit 0
ops_root=$(CDPATH= cd -- "$hook_dir/../.." && pwd) || exit 0

# Copia de `packagePath`; su porqué vive allá. Son cuatro los que la repiten y el motor los nombra.
launcher=""
for candidate in \
  "$ops_root/node_modules/@ingeniomaps/cauce/engine/hooks/sync-launch.js" \
  "$ops_root/engine/hooks/sync-launch.js" \
  "$ops_root/../node_modules/@ingeniomaps/cauce/engine/hooks/sync-launch.js"
do
  if [ -f "$candidate" ]; then launcher="$candidate"; break; fi
done
# Sin motor no hay sync que lanzar, y un hook de fin de sesión no tiene a quién frenar.
[ -n "$launcher" ] || exit 0

node "$launcher" "${1:-}" "$ops_root" </dev/null
exit 0
