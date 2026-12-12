# Correr un workflow acá

Se lee entero antes de correr `/flow-eval`, `/agent-eval` u otro workflow desde este repositorio. Salió de `AGENTS.md`, que lo nombra y conserva lo que vale siempre.

## Correr un workflow acá

Los workflows de `automatization/workflows/` **no se ejecutan desde el fuente**: traen `{{INCLUDE:...}}`,
que se resuelve al instalar, y acá no se instala. Correr el archivo tal cual falla con `shared is not
defined` antes del primer agente.

Expandir los includes a mano —con `render` de `engine/automation/index.js`— alcanza para mirar el
archivo, y **no alcanza para correrlo** si compone otro workflow. `flow-eval` llama a `workflow('flow',
…)`, y lo que falta no es la primitiva sino el registro: `workflow()` existe siempre, y resuelve el
nombre contra los workflows de la sesión.

Ese registro **se arma al abrir la sesión**, y sale de `.claude/workflows/`. Es todo lo que hacía falta:
no `install`, que además escribiría punteros por cargo y guards que contradicen el trabajo, y que se
niega en un root `mode: toolkit`.

`make eval-workflows` renderiza `flow`, `flow-eval` y `agent-eval` ahí. **Después hay que abrir una
sesión nueva** —si no, el registro es el de antes— y desde ella se invocan `/flow-eval` y `/agent-eval`,
sobre este repositorio y con `mode: toolkit` intacto.

**El registro es una foto de cuando se abrió la sesión**, y apunta al árbol de ese momento. Si el fuente
cambió después, o el trabajo vive en un worktree, hay una salida sin abrir otra sesión:

1. Se corre `make eval-workflows` dentro del árbol que se mide.
2. Los `.js` se copian al scratchpad y se lanzan con `Workflow({ scriptPath })`.
3. En la copia de `flow-eval`, `workflow('flow', …)` pasa a `workflow({ scriptPath: '<copia de flow.js>' }, …)`.

Un eval cortado se retoma con `resumeFromRunId`: reusa las respuestas y rehace los jueces. Que aparezcan agentes
nuevos no quiere decir que se relanzó todo, y el comienzo de cada pedido dice cuál es cuál. Si falta un solo
caso, el filtro `cases` es más barato.

La copia va **gitignoreada y se rehace a pedido**. Committearla es lo que la dejaría divergir del
fuente, que es la razón por la que acá no queremos una segunda copia de los workflows: como salida
generada no tiene cómo pudrirse.

Y lo que se ve cuando algo de esto falta no lo dice: el `.catch` de cada caso convierte el error en
«este caso no se pudo medir», así que la corrida termina en `sin-veredicto` como si el instrumento
hubiera fallado en otro lado. Cuesta dos corridas descubrirlo, y una sonda de cinco líneas que no gasta
ni un agente lo aclara en milisegundos.

**El veredicto se escribe junto al cargo o al recorrido, que es donde ya vive.**
