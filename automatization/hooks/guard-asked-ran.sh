#!/usr/bin/env bash
# Shim de lo que corre después de una pregunta de un guard: la lista está en run.js → hookGroups['post-asked'].
exec "$(dirname "$0")/run-hook.sh" post-asked
