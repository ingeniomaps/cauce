---
caso: 613
titulo: nadie avisa cuando una persona pasa de 3 commits en el día en el árbol de tareas
estado: abierto
prioridad: baja
version-detectada: 0.125.0
---

# 613 — Con cinco commits propios en el día, `ops` no dice nada: el aviso de más de 3 no existe

**🔴 abierto** · detectado en 0.125.0 · prioridad **baja**: es «el aviso de más de 3» del punto 8 de la fase 1c
(`docs/plans/large-teams.md:625-627`; §8, `:444-445`). No frena nada a propósito: es la señal con la que el piloto ve
quién dispara de más y por qué (§2, «una mediana de más de 3 commits por persona» refuta la hipótesis).

## Resumen

§8: «Sin tope que frene: lo que otro espera no puede quedar retenido, así que con más de 3 commits en el día `ops`
sólo avisa, para que se vea quién dispara de más y por qué». §14 lo repite: «sin tope que frene, con aviso desde el
cuarto». Hoy nadie cuenta.

## Reproducción

Banco de dos máquinas, receta de `test/support/tasks-bench.js`, `HEAD` `a3ff0210` (la base común del 610). `ana`
cierra una tarea que `beto` espera (1 commit) y después hace cuatro `ops tasks sync --now`, cada uno con una nota
cambiada.

## Síntoma

```
$ ana: cuarto ops tasks sync --now del día
✓ publicado en el árbol de tareas: 50699a4e, 1 ruta(s)
(exit 0)
commits de ana en el bare hoy: 5
publish ana: 1 note
publish ana: 1 note
publish ana: 1 note
publish ana: 1 note
publish ana: 1 done
```

El quinto commit del día sale sin aviso.

## Causa raíz

No hay conteo. Lo más parecido es `MANY = 3` en `engine/cli/claims-tree.js:22`, que avisa de más de 3 **hitos
reclamados a la vez** (`warnTooMany`, `:120-126`). Es otra cosa, del 592.

## Fix propuesto

- **Contar sobre lo publicado, no sobre lo local.** Después de una publicación que salió, `publishOwn` cuenta los
  commits de la rama del árbol desde la medianoche local cuyo mensaje es de esta persona:
  - `publish <persona>: …`;
  - `claim … (<persona>)`;
  - las formas nuevas del 618 y el 619 con `(<persona>)`.

  El autor de git no sirve, porque es el email de la máquina y no la clave (§3). El mensaje lo escribe el motor, así
  que su forma es contrato: depende del 612.
- **Desde el cuarto, la salida del comando que publicó lo dice**: «⚠ es tu 4.º commit del día en el árbol (2 reclamos,
  1 cierre esperado, 1 a pedido): si no esperaba nadie, lo propio sale en el cierre del día». Lo dicen `claim`, `done`,
  `--now` y el registro del sync despegado del 615, que `context` muestra.
- **El desglose sale del mensaje**, con el formato que decidió el 612: cada commit cae en una de cuatro clases, reclamo,
  alguien espera (`(someone waits)`), cierre del día (`(day close)`) y a pedido (sin sufijo).
- **Quien lidera lo ve en su `context`** (decisión 2): una línea por persona del alcance que pasó de 3 en un día de los
  últimos 7, leída del mismo `git log` que el conteo de `urgent` del 611.
- **Lo cuenta cada máquina sobre la rama integrada**, así que dos máquinas de la misma persona suman. Es lo que pide
  §8, que habla de la persona.

**Mutaciones declaradas (R29):** contar desde el quinto en vez del cuarto pone roja «el cuarto commit del día avisa y
el tercero no». Quitar la línea de quien lidera pone roja «carla ve que ana pasó de 3; beto no». Contar por autor de git en vez de por clave pone roja «los commits de beto no cuentan para ana».

## Decisiones

1. **Decidido el 2026-11-29: el cierre del día y lo pedido a mano se distinguen en el mensaje**, con ` (day close)`. Es
   la decisión 1 del 612, tomada junto con ésta: sin ella el desglose no puede separar lo pedido a mano.
2. **Decidido el 2026-11-29: lo ven también quienes lideran, en su `context`.** El plan dice «para que se vea quién
   dispara de más», y el aviso a la propia persona se ve sólo desde adentro. Va junto al conteo de `urgent` del 611 y
   lee el mismo `git log`, así que cuesta lo mismo.

## Tradeoffs

- **Leer el `git log` del día** después de cada publicación: decenas de commits con sesenta personas (§2, 139 a 145
  por día). Cuesta un `git log --since` local, sin red.
- **La medianoche local**: dos personas en zonas distintas cuentan días distintos sobre la misma rama. Es lo que pide
  «el día de cada persona es el suyo» (§8, `:436-437`).
- **Retroceso**: ninguno. Agrega una línea a una salida, y sólo desde el cuarto commit.

## Contexto de descubrimiento

Redacción de los casos de la fase 1c, 2026-11-29, sobre `a3ff0210`.

## Relacionados

- 612, la forma del mensaje que este conteo lee.
- 610 y 615: el commit del cierre del día cuenta como uno más.
- 611, el conteo semanal de `urgent`, que lee el mismo `git log`.
