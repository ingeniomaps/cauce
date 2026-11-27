---
caso: 579
titulo: verify sólo corre al commitear, cada commit paga la suite, y la salida que encuentra una instancia es apagarlo
estado: aplazado
prioridad: baja
version-detectada: 0.124.0
reabrir-si: una segunda instancia pone OPS_SKIP_VERIFY=1 en el entorno del runner por lo que tarda el gate
---

# 579 — `verify` no se puede correr al empujar

**⏸ aplazado** · detectado en 0.124.0 · prioridad **baja**: es una mejora, no un defecto que rompa algo. Sube a
**media** si una segunda instancia reporta `OPS_SKIP_VERIFY=1` puesto en el entorno del runner por el costo del gate,
porque ahí verify deja de medir en todas sus raíces y `ops evidence` se queda sin gates que contrastar.

**Aplazado por la persona el 2026-11-26**, con estos datos: lo pidió una sola instancia, y esa instancia ya lo resolvió
con un guard propio al empujar que escribe en `planning/.verify-log`. Además, `engine/hooks/verify.js` tiene 436 líneas
con tope de 500, y el modo push suma resolver los repositorios del push, frenar con el árbol sucio y sellar el árbol:
casi seguro obliga a partir el archivo. Cómo se acota `verify` hoy (raíces tocadas, `gate-known-red`,
`runner.gateTimeoutMinutes`) lo documenta el 580.

## Resumen

El guard `verify` corre en cada `git commit` que trae código staged (`engine/hooks/verify.js:207-210`, `isCommit`), y
en ningún otro momento. Una forma de trabajar común —commits chicos como checkpoints locales, correcciones como
`fixup!` y `git rebase --autosquash` antes de publicar— paga la suite entera por cada uno de esos estados, que nadie va
a revisar porque se funden antes de salir. Lo que sí se publica, la rama al empujar, no lo mide nadie.

El costo de frenar en cada commit ya está escrito en el motor: el caso 241 nació porque eso «empujaba a apagar
`verify` entero» (`engine/core/known-red.js:3-5`). Con un rojo heredado la salida fue `gate-known-red`; con una suite
que simplemente tarda, la salida que queda hoy es `OPS_SKIP_VERIFY=1` en el entorno del runner, que lo apaga para
todo y para siempre, y un guard propio al push que el motor no conoce y cuyos gates `ops evidence` no ve.

## Reproducción

Una instancia sidecar con una raíz cuyo `verify` cuenta las corridas. Con el motor en `$E`:

```bash
W=$(mktemp -d); mkdir -p $W/api && cd $W && node $E/engine/cli/ops.js init ops --name t --mode sidecar --no-install
git init -q api && git -C api -c user.name=t -c user.email=t@t commit -q --allow-empty -m init
node -e "const f='ops/ops.config.json',c=JSON.parse(require('fs').readFileSync(f));
c.workspaceRoots=[{name:'api',path:'../api',verify:'echo corrida >> $W/gates.txt'}];
require('fs').writeFileSync(f,JSON.stringify(c,null,2))"
cd api
run() { printf '{"tool_name":"Bash","tool_input":{"command":"%s"},"cwd":"%s"}' "$1" "$PWD" \
  | CLAUDE_PROJECT_DIR=$W OPS_ROOT=$W/ops node $E/engine/hooks/run.js verify; \
  echo "«$1» → corridas: $(wc -l < $W/gates.txt 2>/dev/null || echo 0)"; }
c() { git -c user.name=t -c user.email=t@t commit -q "$@"; }
echo 'export const a = 1' > a.js; git add a.js; run "git commit -m feat-a"; c -m "feat: a"
echo 'export const b = 2' >> a.js; git add a.js; run "git commit --fixup HEAD"; c --fixup HEAD
echo 'export const d = 3' >> a.js; git add a.js; run "git commit --fixup HEAD~1"; c --fixup HEAD~1
run "git push origin feat/a"
```

## Síntoma

Corrido el 2026-11-25 con 0.124.0, y repetido el 2026-11-26 sobre `57f9cfac` con la misma salida:

```
«git commit -m feat-a» → corridas: 1
«git commit --fixup HEAD» → corridas: 2
«git commit --fixup HEAD~1» → corridas: 3
«git push origin feat/a» → corridas: 3
```

Tres corridas para dos estados que se funden antes de salir, y ninguna sobre lo que se publica. En la instancia donde
apareció, el gate de una raíz Node tarda entre 30 y 40 s, y el de una raíz Go, 21 s.

## Causa raíz

`engine/hooks/verify.js:210`: `if (!isCommit(command)) return`. No hay ningún otro disparador, ni un campo de
`ops.config.json` que lo cambie (`runner.gateTimeoutMinutes` y `runner.gateMinFreeMb` acotan cuánto cuesta, no
cuándo corre).

## Fix propuesto

Un campo `runner.verifyOn: "commit" | "push"`, con `commit` por defecto para no cambiar nada a quien no lo declare.

Con `push`:

- el guard corre en `git push`, sobre `HEAD` de cada repositorio que el push publica (el guard de push ya los
  resuelve) y no sobre el índice, porque lo que sale es lo commiteado;
- frena si el árbol tiene cambios sin commitear en esa raíz, porque mediría algo que no es lo que se publica;
- sella el árbol que pasó (por el hash de `HEAD^{tree}`), así el mismo árbol no se vuelve a medir en el próximo push;
- escribe en `planning/.verify-log` lo mismo que hoy, así `ops evidence` sigue contrastando.

`gate-known-red`, el candado de máquina, `gateTimeoutMinutes` y las raíces que el cambio toca valen igual.

## Tradeoffs

- Un commit en rojo entra en la rama local. Es lo que se busca —un checkpoint barato—, pero quien esperaba el freno al
  commitear lo pierde: el campo tiene que ser explícito y la guía de entrega tiene que decir qué cambia.
- Un push con varias raíces paga el gate de todas de una vez: más largo que cualquier commit, aunque menos en total.
- Sin medir: si conviene además frenar el push de un `fixup!` sin fundir. Es una política de historia, no del gate,
  y probablemente va aparte.

## Contexto de descubrimiento

Auditoría de una instancia sidecar multi-repo contra 0.124.0 (2026-11-25). La instancia había apagado verify con
`OPS_SKIP_VERIFY=1` en el entorno del runner y corría sus gates en un guard propio al empujar, una vez por árbol y
sellando lo que pasó. Desde el 2026-10-01 `ops evidence` no veía ningún gate, hasta que ese guard empezó a escribir en
`planning/.verify-log` con la función del motor.

## Relacionados

241 (el rojo heredado, que nació del mismo costo), 333 (verify corre en las raíces que el commit toca), 156 (el índice
se materializa aunque el cambio no lo alcance).
