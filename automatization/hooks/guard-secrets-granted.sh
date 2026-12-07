#!/usr/bin/env bash
# Shim del grupo que corre después de leer: la lista está en engine/hooks/run.js → hookGroups['post-read'].
exec "$(dirname "$0")/run-hook.sh" post-read
