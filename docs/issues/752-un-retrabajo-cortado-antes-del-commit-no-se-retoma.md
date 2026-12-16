---
caso: 752
titulo: un retrabajo cortado antes del commit no se retoma
estado: abierto
prioridad: media
version-detectada: 0.127.0
---

# 752 — Un retrabajo cortado antes del commit no se retoma

**🔴 abierto** · detectado en 0.127.0 · prioridad **media**: si la máquina se apaga después de que quien construye
corrigió una devolución y antes del commit, la corrida siguiente no lo entrega: Verify frena con el arreglo en el árbol.

## Resumen

Quien revisa devuelve la tarea y `handBack` agrega al plan el paso «Corregir los hallazgos de ## Bloqueos». Quien
construye corrige, tilda el paso y, antes de que llegue Commit, la corrida se corta. Al retomar, el WIP no tiene pasos
pendientes, así que `autobuild` se saltea Build (`reusedBuild`) y va directo a Verify. Verify ve `HEAD` roto y el arreglo
sin commitear, y para con `verify-failed`. La tarea queda en Build, con el arreglo hecho y nadie que lo commitee: la
destraba una persona.

`ops work` hace su parte. Cierra la corrida cortada, despierta a quien construye por `returned` (caso 744), anota
`blocked` y sale con 1. Lo que no se retoma es la corrida del runner.

## Reproducción

Con el banco del 744: una instancia sidecar con `ops work`, quien construye y quien revisa en la misma máquina, y el
lanzador real de Claude Code 2.1.348.

1. Construir una tarea con quien revisa apartado y plantar un defecto que una prueba ve, en un commit propio encima del de
   la tarea.
2. `ops work`. La revisión devuelve (`returned` en `planning/.run-log`) y quien construye arranca el retrabajo.
3. Un minuto después de que arranca, matar el grupo entero del worker (`kill -TERM -<pgid>`, después `-KILL`).
4. `ops work` otra vez, con `wakeOn: ["returned"]` o sin `wakeOn`.

## Síntoma

Pasó dos veces, la segunda con el defecto commiteado con la misma identidad que usa quien construye, para que un autor
ajeno no explicara la parada. Lo que quedó después del corte:

```
$ git -C app status --short
 M src/math.js
$ grep -n "Corregir" ops/planning/wip/work-maq-banco-744.md
4. [x] Corregir los hallazgos de ## Bloqueos
```

El encendido siguiente lanzó la sesión, y el workflow corrió `contract-digest`, `planning-context`, `verify` y
`planning-block`, sin Build. Verify devolvió:

```
"passed": false … "En el árbol de trabajo hay un cambio sin commitear en src/math.js que lo revierte a `a - b`, y con
ese cambio salen 10/10 (exit 0). Ese arreglo no está en ningún commit, así que el hash que quedaría como evidencia de
la tarea entrega un sub roto. Hasta que el arreglo se commitee, quien construye debe tratarlo como un defecto"
```

Y el runner terminó preguntando: «No sé de quién es el arreglo: `git status` no lo dice. ¿Lo commiteo y relanzo?».

## Causa raíz

- `automatization/workflows/autobuild.js` → `resumed`: un WIP con `pending === 0` y `complete > 0` se toma como
  construido. Para el retrabajo eso es cierto (el paso de los hallazgos está tildado y el arreglo está en disco), pero
  el commit todavía no se hizo.
- `reusedBuild` dice que «lo que sigue revisa lo que ya estaba en disco», y el prompt de Verify (`VERIFY_ASK`) no dice si
  se juzga el árbol o `HEAD`. Verify leyó el paso que pedía «un commit nuevo», vio el arreglo sin commitear y lo trató
  como un defecto. **Hipótesis**: sin Build en la misma corrida, nada le dice que el arreglo es de esta tarea. En la
  devolución sin corte del 744, con Build en la misma corrida, Verify aceptó el arreglo sin commitear y Commit lo
  commiteó.

## Fix propuesto

Que la corrida que retoma sepa que el árbol trae trabajo de la tarea sin commitear. Dos formas:

- Que Build tilde el paso de los hallazgos sólo después del commit, o que Commit lo tilde. Así un corte entre el arreglo
  y el commit deja el paso pendiente, y la corrida siguiente vuelve a pasar por Build, que encuentra el arreglo en disco.
- O que, al retomar con el árbol sucio en el servicio de la tarea, Verify reciba que ese diff es de esta tarea y se juzga
  el árbol, como en la vuelta sin corte.

La primera no le pide nada a un modelo.

## Tradeoffs

Tildar después del commit cambia qué significa un paso tildado en el WIP: hoy significa «hecho en disco». Lo leen el
resumen de `ops context` (`complete`, `pending`) y `mark` de `ops work`, que mide el avance con esos números.

## Contexto de descubrimiento

Lo encontraron las pruebas reales que faltaban del 744 (2026-12-16). Al primer corte el defecto plantado tenía otro
autor, y la parada podía venir de ahí; el segundo lo descartó.

## Relacionados

- **744**: `ops work`, que acá hizo su parte.
- **753**: la misma tarea, después de que la persona commiteó el arreglo.
- **154**: el `resumed` que se saltea Build sobre lo que ya está en disco.
