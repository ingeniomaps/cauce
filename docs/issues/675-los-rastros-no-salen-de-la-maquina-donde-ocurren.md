---
caso: 675
titulo: los rastros no salen de la máquina donde ocurren
estado: aplazado
prioridad: baja
version-detectada: 0.125.0
reabrir-si: se decide construir la web de coordinación, o una empresa pide auditar los rastros de todo un equipo
---

# 675 — Los rastros no salen de la máquina donde ocurren

**⏸ aplazado** · detectado en 0.125.0 · prioridad **baja**: es un pedido, no un defecto. Los rastros de una instancia
viven en la máquina donde pasó cada cosa, a propósito, y una auditoría de equipo necesita verlos juntos. Se hace cuando
se decida construir algo que los consuma.

## Resumen

`template/gitignore` ignora `.verify-log`, `.push-log` y `.grant-log` con su razón: «se pregunta en la máquina donde
corrió la sesión» y versionarlos sería «historia que nadie lee y un conflicto por commit». Esa decisión es correcta para
lo que existe hoy. Deja sin respuesta dos preguntas:

1. **Un equipo de ocho personas** tiene ocho rastros en ocho máquinas, y nadie puede contestar «qué autorizó el equipo
   este mes» sin pedírselos uno por uno.
2. **Una web de coordinación**, como la que muestra la maqueta del panel, no tiene de dónde leerlos: no entra a la
   máquina de nadie, y el repositorio no los tiene.

## Reproducción

No hay comportamiento que reproducir: es lo que el diseño declara. El dato que lo sostiene se lee en
`template/gitignore` (los tres rastros ignorados, cada uno con su razón) y en `engine/core/trails.js` (`LOCAL`, con el
aviso cuando git no los ignora).

## Fix propuesto

La forma, para decidir cuando se reabra:

- **Publicar, no recolectar.** Que el rastro salga por un acto de la propia instancia —un comando `ops trail export` que
  produce un archivo, o un paso de la CI que lo sube—, nunca que un servicio entre a buscarlo. Es lo que mantiene la
  promesa de que la web no ejecuta nada en la máquina de nadie.
- **Mismo formato que el local**, una línea JSON por entrada, con la máquina y la persona de cada una.
- **Sin el texto de la persona ni el comando entero**, por lo mismo que hoy no entran.

## Tradeoffs

- Cambia lo que «local» promete: hoy un rastro no sale nunca. Al publicarlo, una ruta o una rama que se anotó para la
  persona queda a la vista del equipo.
- Pide decidir dónde se guarda y cuánto tiempo, que es la pregunta de seguridad que la maqueta de la web todavía tiene
  como marcador.

## Contexto de descubrimiento

El mismo que el 674: la maqueta de la web promete auditoría exportable y un panel con frenos y autorizaciones, y al
comprobar en el motor de dónde saldrían, los rastros resultaron locales por diseño.

## Relacionados

- 674: los frenos y las aprobaciones por diálogo, que hoy no se registran ni siquiera localmente. Va primero: exportar
  un rastro incompleto entrega una auditoría que parece completa.
- 445, 513 y 555: cómo se mantienen fuera del repositorio, y el aviso cuando uno ya está versionado.
