#!/usr/bin/env bash
# Shim: qué bloquea el guard está en engine/hooks/run.js → guards['wait-loop'].
exec "$(dirname "$0")/run-hook.sh" wait-loop
