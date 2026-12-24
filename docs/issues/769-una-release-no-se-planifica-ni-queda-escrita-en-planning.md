---
caso: 769
titulo: una release no se planifica ni queda escrita en planning
estado: aplazado
prioridad: media
version-detectada: 0.128.0
reabrir-si: la instancia del piloto (745) saca su primera release a producción; se mira en su sesión qué tuvo que decidir y dónde lo escribió
---

# 769 — Una release no se planifica ni queda escrita en planning

**⏸ aplazado** · detectado en 0.128.0 · prioridad **media**: es un pedido, no un defecto. El piloto decide si se hace:
si la web sale a producción sin que nadie eche en falta un registro de la release en `planning/`, se descarta; si hubo
que decidir qué entraba, cuándo se cortaba o qué se desplegó y eso quedó fuera del plan, se construye con esa
evidencia. Diseñarlo hoy sería infraestructura sin un uso que la pida.

## Resumen

El ciclo de una tarea termina en `done/`, y lo que importa afuera es cuándo llega a producción. Cauce no tiene la
release como algo que se planifica y queda escrito: qué hitos o tareas entran, cuándo se corta, qué servicios despliega,
en qué estado está y su nota. Hoy eso lo decide cada equipo fuera de `planning/`, y nada lo conecta con el plan.

## Qué hay hoy

Comprobado en `main` (`4643d08b`):

- **Una guía en prosa:** `template/planning/delivery/release.md` describe el corte, la promoción entre ambientes, el
  rollback y el hotfix. Dice que es el «camino recomendado»: nada lo lleva a cabo ni lo registra.
- **Una rama opcional:** `template/planning/delivery/branches.md` declara `release/vX.Y`, «solo para mantener un
  candidato congelado».
- **El aviso de hotfix** (`hotfix-return`, caso 681), que mira ramas y no releases.
- **`ops release`**, que no tiene nada que ver: suelta una tarea o un hito tomado (`engine/cli/ops.js`, la ayuda
  `ops release <planning-dir> <tarea>|<hito>`). Si entra la planificación de releases, el nombre va a confundir.

## Fix propuesto

No se escribe todavía. Si el piloto muestra que hace falta, esto es lo que el caso tiene que decidir:

1. **La forma del archivo** de una release en `planning/`: qué entra (hitos o tareas), la fecha de corte, los servicios
   que despliega y el estado (planeada, cortada, en staging, en producción).
2. **La nota:** si se arma sola desde las entradas de `done/` de lo que entró, o se escribe a mano.
3. **La promoción:** cómo se registra cada paso entre ambientes, y quién lo firma.
4. **El nombre de `ops release`:** cómo se renombra el comando que suelta un reclamo para que no choque, y cómo se
   depreca el nombre viejo (R29).

## Tradeoffs

- Es una decisión que baja a todas las instancias en su próximo `upgrade`: un archivo nuevo en el molde y, si la nota se
  arma sola, un comando nuevo.
- Renombrar `ops release` rompe a quien lo tenga en un script o en un runbook; por eso va deprecado y no cortado.
- Si la forma se fija antes de usarla, el piloto la va a encontrar corta o sobrante, y corregir un formato que ya bajó a
  las instancias cuesta más que esperar.

## Contexto de descubrimiento

Salió el 2026-12-09, al armar la maqueta del panel web: la pantalla de «Salidas a producción» sólo podía leer de GitHub,
porque `planning/` no tiene dónde decir qué release lleva qué. Se compararon el molde y los comandos del motor con una
instancia de referencia que sí planifica sus releases. Quien aprueba decidió el 2026-12-24 escribirlo como caso y
dejar que el piloto, que va a publicar la web de Cauce, decida si se hace.

## Relacionados

- 745 — el piloto en el que se mide.
- 681 — el aviso de hotfix que no volvió a las otras ramas.
