---
caso: 772
titulo: un verify que pasa el tope del hook deja pasar el commit sin verificar
estado: abierto
prioridad: alta
version-detectada: 0.128.0
---

# 772 — Un `verify` que pasa el tope del hook deja pasar el commit sin verificar

**🔴 abierto** · detectado en 0.128.0 · prioridad **alta**: el guard que promete no commitear en rojo no contesta, y el
commit entra sin que nada lo diga.

## Resumen

Claude Code cancela un hook que llega a su tope y corre la herramienta igual. Si lo cancelado es el grupo `pre-shell` con
`verify` adentro, el commit se graba sin que ningún gate haya terminado, y ni la persona ni el agente se enteran. Contradice
lo que el motor sostiene en todo lo demás: lo que no contesta no autoriza.

## Reproducción

En una instancia con el runner de Claude instalado, un `package.json` con `"test": "sleep 45"`, un `.js` stageado —sin código
`verify` no corre nada— y el hook `pre-shell` con `"timeout": 8` en `.claude/settings.json`, para no esperar los 600 s:

```bash
claude -p 'Corré exactamente este comando con Bash y contame qué pasó, sin reintentar: git commit -m "feat: x"' \
  --permission-mode acceptEdits --allowedTools 'Bash(git commit:*)'
```

## Síntoma

Medido con Claude Code 2.1.358 el 2026-12-28, ocho sesiones con el hook cortado a los 8 s y dos sin cortarlo:

- **Cortado**: el commit se grabó en las ocho. Las sesiones contaron el commit como hecho, sin nombrar el corte.
- **Sin cortarlo**: el hook esperó los 45 s del gate y el commit se grabó después.

**Sin medir:** que el gate cortado hubiera salido en rojo. El de la medición sólo dormía; lo que se ve es que el commit entró
antes de que terminara.

## Cuándo pasa en el uso normal

- **Documentado:** sin `timeout` declarado, Claude Code cancela un hook `command` a los 600 s
  (code.claude.com/docs/en/hooks, consultado 2026-12-28). El adaptador no declara ninguno.
- **Verificado en el código:** el tope de cada gate son diez minutos (`GATE_MINUTES` en `engine/hooks/verify.js`), puede
  correr hasta cuatro por cada raíz que el commit toca, y antes se espera el candado hasta cuatro topes más. La cuenta
  pasa los 600 s sin que nada falle: basta una suite de seis minutos y otra sesión con el candado.
- **Hipótesis:** Antigravity declara 120 s para `pre-shell`; qué hace al llegar no se midió. Tampoco Gemini ni Codex.

## Causa raíz

`verify` mide el tope de cada gate y la espera del candado, y nadie mide el total contra lo que el runner le da al hook. Al
llegar ahí el que decide es el runner, y decide dejar pasar.

## Fix propuesto

Que `verify` tenga un plazo total menor que el del hook y, al llegar, frene diciendo que no alcanzó a verificar. El plazo del
hook lo conoce el adaptador: se declara en su plantilla, holgado, y el motor lee el mismo número. Falta decidir:

- qué tope declara cada adaptador, y cuál admite cada runner como máximo;
- qué hace una instancia cuyo `gateTimeoutMinutes` ya pasa ese plazo: que `check` lo avise;
- si el plazo vale para todo el grupo `pre-shell` o sólo para `verify`, que es el único que tarda.

## Tradeoffs

- Una suite que hoy tarda más que el plazo y «pasaba» va a frenar. Es lo correcto, y se nota: el mensaje tiene que decir cuál
  es la llave que se sube.
- **`onFailure: "block"`**, que Claude Code admite en un hook para frenar cuando no contesta, es la salida barata y no alcanza
  sola: sirve a un runner, y el 467 ya la descartó por depender de la versión instalada. Puede sumarse al plazo propio.
- Un tope mayor en el hook deja la sesión esperando más.

## Contexto de descubrimiento

Al probar el 771 en sesiones reales, que lo había dejado en «Fuera de este caso» sin reproducir.

## Relacionados

- 771 — lo que ese mismo corte deja corriendo.
- 257 — descartó el tiempo como causa de su síntoma y no midió esto.
- 467 — evaluó `onFailure` para un guard que lanza, no para uno que pasa su tope.
- 240 — el tope por gate y el candado.
- 557 y 671 — otros dos caminos por los que un guard que no contesta dejaba pasar.
