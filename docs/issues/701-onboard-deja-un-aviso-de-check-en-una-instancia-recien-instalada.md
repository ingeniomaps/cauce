---
caso: 701
titulo: onboard deja un aviso de check en una instancia recién instalada
estado: abierto
prioridad: baja
version-detectada: 0.125.0
---

# 701 — `onboard` deja un aviso de `check` en una instancia recién instalada

**🔴 abierto** · detectado en 0.125.0 · prioridad **baja**: cuando el proyecto no declaró excepciones de autonomía,
`onboard` escribe en esa sección dos párrafos de relleno y `check` los cuenta como límites que no llegan a los
agentes. Es lo primero que ve quien acaba de instalar, y es un aviso falso.

## Resumen

La orden de `onboard` para `## Excepciones de autonomía` es escribirla «sólo si el proyecto declaró alguna», y dejar
«Por definir» lo que nada sostiene. El agente lo cumple escribiendo prosa: una línea que dice que no hay excepciones
y un «Ninguno declarado.» bajo `### Límites`. `check` descuenta los párrafos del molde y las viñetas, pero no esos
dos, así que avisa de dos límites perdidos que nadie escribió como límite. No frena nada: `check` sale con 0.

## Reproducción

En un banco con el motor de `main` (pasa igual con cualquier versión desde 0.92.0):

1. `git init` y `node <cauce>/engine/cli/ops.js init .` en un directorio vacío.
2. `ops check planning`: ningún aviso de esa sección.
3. Reemplazar la sección por lo que escribió `onboard` en la corrida a ciegas del 2026-12-10 (caso 494):

       ## Excepciones de autonomía

       Los límites que rigen sin escribir nada están en `AGENTS.md`. El proyecto no declaró excepciones: Por definir.

       ### Límites

       Ninguno declarado.

4. `ops check planning` otra vez.

## Síntoma

Paso 4, corrido el 2026-12-10:

    ⚠ organization/workspace.md: 2 párrafo(s) de "## Excepciones de autonomía" no llegan a los agentes. El que sea un límite va como viñeta bajo `### Límites`: "Los límites que rigen sin escribir nada están en `AGENTS.md`…", "Ninguno declarado.…"
    ✓ planning válido: 0 épica(s), 0 tarea(s) en cola, 0 terminada(s)

Exit 0. Borrando esos dos párrafos y dejando `### Límites` vacío, el aviso no sale. En la instancia de la corrida a
ciegas (`ops/organization/workspace.md`, líneas 40 a 46) el texto es exactamente ése, y `check` da el mismo aviso
con el motor del paquete 0.125.0 y con el de `main`.

## Causa raíz

- `automatization/workflows/onboard.js:177` le pide la sección «sólo si el proyecto declaró alguna: lo que nada
  sostiene queda "Por definir" con su pregunta en openQuestions». No dice que, sin excepciones, la sección se deja
  como viene del molde.
- `engine/cli/contract.js:175-200` cuenta como perdido todo párrafo de la sección que no sea del molde, ni viñeta, ni
  empiece con «El runner», «Debe» o «Nunca» (`STATES_A_LIMIT`). Hace bien: es la defensa del caso 157 contra un límite
  escrito en prosa que la lista no levanta.

La orden de `onboard` está desde 0.60.0 (`ddc0b68d`) y el aviso desde 0.92.0 (`9bf41edb`): el caso no lo trae 0.125.0. Las corridas a ciegas
anteriores no lo anotaron: en la del 2026-11-24 la sesión no llegó a correr `/onboard` con esa sección escrita así, o
no lo nombró (no se contrastó).

## Fix propuesto

Cambiar la orden de `onboard`: sin excepciones declaradas, la sección no se toca —queda como la deja el molde— y la
pregunta va a `openQuestions`. El aviso de `check` queda como está.

La alternativa, que `check` reconozca frases como «Ninguno declarado», es una lista de palabras que siempre queda
corta y que podría tapar un límite real escrito en prosa: es lo que el 157 cuida.

## Tradeoffs

- La orden es texto que lee un modelo: el arreglo se prueba corriendo `onboard` de verdad y mirando la sección que
  queda, no con una prueba en proceso. `onboard` es un workflow y no un recorrido de `flows/`, así que no tiene casos de `flow-eval`: se prueba con una
  corrida de `onboard` en un banco instalado, sin `/autobuild`.
- Si el modelo igual escribe relleno, el aviso sigue saliendo, que es la dirección segura.

## Contexto de descubrimiento

Corrida a ciegas antes de 0.125.0 (caso 494, sección del 2026-12-10), punto 5 de su informe: «Recién instalado,
`check` ya da un warning sobre el `organization/workspace.md` que escribió el propio onboard». Es el camino principal:
todo proyecto nuevo sin excepciones pasa por ahí.

## Relacionados

- 157: la forma declarada de un límite (`### Límites`) y el aviso de los que se pierden.
- 159: el aviso contaba entera una lista declarada; el mismo aviso, otra causa.
- 494: la corrida a ciegas que lo encontró.
