---
caso: 745
titulo: el plan de cargos autónomos no tiene un piloto que mida si el tope protege la cuota de la persona
estado: abierto
prioridad: media
version-detectada: 0.126.0
---

# 745 — El plan de cargos autónomos no tiene un piloto que mida si el tope protege la cuota de la persona

**🔴 abierto** · detectado en 0.126.0 · prioridad **media**: es la fase 3. Se abre cuando el 744 esté publicado y una instancia real tenga su lanzador adaptado al contrato.

## Resumen

Una fase del plan de cargos autónomos (`docs/plans/autonomous-roles.md`, sección 7) que no se construye en la primera
tanda: lo decidió quien aprueba el 2026-12-15.

## Fix propuesto

Dos semanas en una instancia real, en modo intermitente. Se mide: tokens por tarea cerrada y por función, parte de la
cuota diaria que usaron las funciones, devoluciones por tarea, interrupciones retomadas bien y mal, reclamos huérfanos,
horas humanas por tarea y paradas por guard y por tope. La declaración real de la instancia piloto pasa `check`: es la
primera de una empresa real (742). Sale con una decisión fechada de seguir, ajustar o parar, y con los topes por defecto.
El piloto lo corre la sesión de esa instancia; acá se escribe el resultado.

## Piloto en curso

La preparación arrancó el 2026-12-21, en una instancia sidecar real que no tiene árbol de tareas. Lo que sigue lo
reportó la sesión de esa instancia, con comandos y exit codes:

- **Versión:** 0.127.0. `check` dio exit 0, y ninguno de sus avisos es de staffing. No hay «equipo sin líder» porque la
  instancia no tiene `organization/people.json`, y `staffing.js` no evalúa líderes sin ese registro.
- **Funciones:**
  - una toma `Ready`: `backend-engineer`, nivel 3, despierta con `task` y `returned`;
  - otra toma `Review`: `tech-lead`, nivel 4, despierta con `task`;
  - las dos tienen `limit` de 4 corridas por día y 400.000 tokens de reserva.
- **Máquina y cuenta:** máquina `intermittent`; cuenta `plan` con 4M de tokens diarios y `share` 0.4. Los números son
  supuestos que aprobó quien aprueba.
- **Lanzador:** `claude -p` con `--permission-mode acceptEdits`, `--strict-mcp-config`, `--allowedTools`, y
  `--disallowedTools` para `git push`, `gh pr create`, `gh pr merge`, `gh pr review` y `gh api`. La lista cierra con
  `--output-format json` por el 760.
- **Contraste de `check`:** sobre una copia, rechazó un nivel 5 y una máquina que no estaba declarada.
- **Lo que salió al prepararlo:** 759 (el id de máquina), 760 (el pedido al final del lanzador), 761 (instrucciones
  propias duplicadas) y 762 (un `git push` escrito como dato).
- **Hipótesis para medir dentro del piloto:** que `--disallowedTools "Bash(git push:*)"` frene un push dentro de
  `claude -p`. La prueba la bloqueó el clasificador del modo automático de la sesión y no se repitió. Hasta que se
  mida, lo que frena el push en la instancia son sus guards.
- **Sin instrumento:** las horas humanas por tarea van a mano. Las paradas por guard no las ve `ops work`; eso es el
  747.

## Medición, desde el 2026-12-24

La medición vuelve a empezar con 0.128.0, que trae los arreglos de 759 a 762. Lo decidió quien aprueba el 2026-12-24.

- **Versión fija:** `0.128.0` exacta, sin `^`, con el motor resuelto desde `node_modules` y no desde un enlace al
  repositorio de Cauce (R22). No se sube durante el piloto.
- **Cierre:** cuando se cumplan las dos cosas, dos semanas (2027-01-07) y al menos 15 tareas cerradas por las funciones.
  Si al 2027-01-07 no llegó a 15, se extiende: con tres o cuatro tareas la mediana no estima nada, y las fiestas bajan
  el ritmo.
- **Lo que desmiente la hipótesis** (R20), escrito antes de la primera corrida:
  - un día en que las funciones gastan más de su parte (`share` 0.4 de 4M, o sea 1,6M);
  - una corrida que se lanza con una reserva que no cabía;
  - que el trabajo de la persona en el chat se quede sin cuota mientras corren las funciones.
- **Durante:**
  - toda corrida autónoma va por `ops work`, y `planning/.run-log` no se borra ni se edita;
  - al cerrar cada día se guarda `ops runs --json`;
  - a mano, una línea por tarea con las horas humanas, las devoluciones, las interrupciones (retomada bien o mal) y las
    paradas por guard;
  - el push con `--disallowedTools` se mide una vez, en una copia.
- **Entrega:** el `.run-log`, los `ops runs --json` diarios y el registro a mano, en una carpeta fuera de git, con un
  resumen donde cada número lleva el comando que lo dio. Acá se recalculan los números desde el registro y no desde el
  resumen, y se escribe la decisión fechada (seguir, ajustar o parar) con los topes por defecto.

## Relacionados

- 727 — el pedido.
- `docs/plans/autonomous-roles.md` — el plan.
