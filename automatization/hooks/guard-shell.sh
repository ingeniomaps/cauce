#!/usr/bin/env bash
# Shim: qué guards corre el grupo y qué bloquea cada uno están en
# engine/hooks/run.js → hookGroups['pre-shell'].
# El argumento es el tope que el adaptador le declaró a este hook, en segundos: `engine/hooks/deadline.js`.
export CAUCE_HOOK_TIMEOUT="${1:-}"
exec "$(dirname "$0")/run-hook.sh" pre-shell
