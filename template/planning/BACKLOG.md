# Backlog promovido

Solo contiene trabajo aprobado y listo. Las ideas viven en `INBOX.md`.

La aceptación se escribe en la línea o se hereda del criterio que la tarea cita. La forma entera de una línea, con
lo que es opcional, está en `PROTOCOL.md`, «Contratos»; una sin lane ni cast es la que toma el clasificador.

`(depende: slug)` declara qué tiene que estar en DONE antes de que esta tarea se pueda tomar. El orden de
la lista alcanzaba cuando trabajaba un runner; con dos, el segundo toma la que sigue mientras el primero
construye aquella de la que depende.

Pasando de nueve tareas un hito, o de cinco criterios heredados una tarea, `check` pide decidir (R17):
o se parte, o lleva `(sin partir: <razón>)` en su línea.

<!--
## Hito primer-resultado — Primer resultado observable

- [ ] **slug-de-tarea** [full] — Resultado a construir. _Aceptación: conducta observable._ (service: ruta) (cast: quien-entrega → quien-revisa) (superficie: contrato)
- [ ] **otro-slug** [lite] — Resultado a construir. (→ C1) (epic: 001) (service: ruta) (cast: quien-entrega → quien-revisa, otro-revisor)
- [ ] **sin-clasificar** — Resultado a construir. _Aceptación: conducta observable._ (service: ruta)
- [ ] **la-que-sigue** [lite] — Resultado a construir. _Aceptación: conducta observable._ (service: ruta) (depende: slug-de-tarea)
-->
