---
caso: 683
titulo: el tipo de evidencia se elige después de generarla, y la forma la decide la herramienta
estado: resuelto
resuelto-en: 0.125.0
prioridad: media
version-detectada: 0.125.0
---

# 683 — El tipo de evidencia se elige después de generarla, y la forma la decide la herramienta

**🟢 resuelto en 0.125.0** · detectado en 0.125.0 · prioridad **media**: una evidencia con la forma equivocada tacha un criterio
sin probarlo, y después nadie vuelve a preguntar por él.

## Resumen

`QA.md` manda guardar «el comando con su salida, la respuesta, la captura», pero no dice cuál de las tres prueba qué
criterio ni cuándo se decide. Quien prueba genera lo que su herramienta saca más fácil y después lo acomoda al
criterio. Así, la captura de una pantalla idéntica a la de antes de una subida de dependencias tacha el criterio de
que nada cambió sin probarlo, y una llamada que devuelve un cuerpo se declara salida de un comando porque la
herramienta no sabía mandar sus encabezados.

## Reproducción

    grep -n "antes de generar\|tipo de evidencia" template/planning/QA.md

## Síntoma

Con el molde de `HEAD`, el comando no devuelve nada. El paso 5 de `QA.md` dice «Ir por el camino real y guardar lo
que se vio: el comando con su salida, la respuesta, la captura», sin más.

En la instancia de origen, en una subida de runtime la captura de después era idéntica a la de antes, y adjuntarla
tacharía el criterio sin probar nada; seis imágenes de
webhooks se declararon como salida de un comando porque la herramienta no mandaba encabezados propios, y llegaron a
la puerta de subirse así; y una entrega con criterios de clases distintas se declaró entera de un solo tipo.

## Causa raíz

No hay código: falta el paso. El paso 5 de `QA.md` (`template/planning/QA.md:17` en `HEAD`) no lo pide, y nada en el
molde ata la forma de la evidencia a lo que afirma el criterio, ni pide
decidirla antes de generarla. Decidida después, la herramienta ya eligió.

## Fix propuesto

Un paso nuevo en `QA.md`, antes de ir por el camino real: una tabla de qué afirma el criterio, qué lo prueba y con
qué tipo; el tipo se escribe en una sección propia del WIP, una línea por criterio con su porqué; el porqué sale del
criterio y nunca de la herramienta; si ninguna fila encaja se usa uno marcado como supuesto en `qa:`, para que quien
revisa el cierre lo confirme; y el veredicto de `qa:` nombra el tipo de cada evidencia.

## Tradeoffs

- **Baja a todas las instancias** con `upgrade`: `planning/QA.md` es de `upgrade` en `engine/core/ownership.js`. No
  se carga en cada agente: se lee en la fase 11 del PROTOCOL.
- **Sin puerta.** El tipo y su porqué son prosa en el WIP y en `qa:`; que el porqué hable del criterio y no de la herramienta lo
  ve quien revisa. La instancia de origen tiene un guard de su carpeta de evidencia que Cauce no tiene, porque no
  impone dónde vive la evidencia.
- **La tabla es general.** La de origen nombra su propia herramienta de llamadas y sus carpetas; acá quedan las seis
  clases que no dependen de eso, y la fila de «sin cambio» sale del caso que la originó allá.
- **Si ninguna fila encaja, se sigue con un supuesto.** La instancia de origen no genera nada hasta que quien aprueba
  conteste; acá frenar la fase entera por un tipo no vale lo que cuesta (R13), así que el supuesto se marca en `qa:`,
  que es lo que sobrevive al cierre —el WIP se limpia en Done—, y lo confirma quien revisa. La tabla no crece con la
  respuesta: `QA.md` es de `upgrade`.
- **`autobuild` no lo aplica todavía.** Su subagente de QA no lee `QA.md`: el prompt no lo nombra y el preámbulo le
  dice que no vuelva a leer `PROTOCOL.md`, que es el que remite a él. Ya pasaba antes de este cambio, con todo `QA.md`;
  sale como caso propio, el 670. **Desde el 670, también en 0.125.0, sí lo aplica**: el pedido de QA nombra `QA.md`.
- **Seis tipos en vez de cinco:** la instancia trata «que algo siga igual» dentro de su prosa; acá es fila, porque es
  el caso donde la captura más engaña.

## Contexto de descubrimiento

Ítem 27 de la auditoría de lo que una instancia con equipos tiene y Cauce no (2026-12-06).

## Relacionados

- 669: la evidencia sale de la salida entera; mismo paso de `QA.md`, otro defecto.
- 670: el QA de `autobuild` no lee `QA.md`.

## Cierre

**Fix propuesto.** Se hizo como dice: el paso 5 nuevo de `QA.md`, con la tabla, el tipo en una sección propia del
WIP, el porqué desde el criterio, el supuesto en `qa:` cuando ninguna fila encaja, y el tipo en el veredicto de `qa:`
(paso 9). El Fix se reescribió en un punto durante la revisión: proponía preguntar y no generar nada hasta la
respuesta, como hace la instancia de origen, y quedó en seguir con un supuesto, porque frenar la fase entera por un
tipo no vale lo que cuesta.

**Tradeoffs.** Cada uno quedó como está escrito arriba:
- **Baja con `upgrade`:** lo dice `ownership.js:295`.
- **Sin puerta:** no hay prueba que mire el texto.
- **La tabla es general:** el saneado se comprobó con un grep del diff.
- **El supuesto en `qa:`:** escrito en el paso 5; que sobreviva a la reescritura del cierre en `autobuild` es parte
  del 670.
- **`autobuild` no lo aplica:** salió como el caso 670, abierto.
- **Seis tipos:** la tabla tiene la fila `sin-cambio` con los caminos recorridos y lo que se rompería en silencio.

**Lo que el enunciado no preveía.**
- **La tabla era ambigua con un código de estado sin cuerpo.** Ahora un código solo es `salida`, y un código con su
  cuerpo es `respuesta`.
- **`autobuild` no tiene cómo aplicar el paso:** su QA no lee `QA.md`. Salió como el caso 670.
- **El ejemplo de un criterio con dos clases** invitaba a partir una misma llamada en dos tipos. Ahora el sufijo
  nombra qué parte del criterio prueba.

**Qué se corrió.**
- **Reproducción:** sobre el `QA.md` de `HEAD`, el `grep` sale con exit 1 y sin salida; sobre el nuevo, encuentra el
  paso 5 (`base668-669.txt`).
- **Cuatro pasadas de revisión independiente** (`review668/`, `review668b/`, `review668c/` y `review668d/`, con su
  `informe.md`). Cada una contrastó el texto contra la referencia y contra el motor. La cuarta no encontró nada que
  impida entregar.
- **Las pruebas de casos, idioma, nombres ajenos y documentos del molde:** 20 de 20.

**Sin probar:** que el paso cambie lo que hace un agente al probar una entrega. No corrió ninguna sesión con el texto
nuevo, ni dentro ni fuera de `autobuild`.

### Lista de cierre

1. hecho: la reproducción sobre el `QA.md` de `HEAD` no encuentra nada (`base668-669.txt`).
2. hecho: rama `feat/instance-audit-defects`.
3. no aplica: es prosa del molde, sin prueba que la mire; la reproducción se vio vacía antes y con el paso después.
4. no aplica: no hay código que mutar.
5. no aplica: agrega un paso; el viejo paso 5 sigue, ampliado, como paso 6.
6. no aplica: no cambia el motor. Que un agente lo siga va en «Sin probar».
7. no aplica: el caso no pide correr nada con un modelo. Que cambie la conducta va en «Sin probar».
8. hecho: corrió la reproducción antes y después; no corrió ninguna sesión con el texto.
9. no aplica: no coordina nada.
10. hecho: se buscó quién depende de `QA.md`:
    - nadie cita por número un paso que se haya movido;
    - `PROTOCOL.md`, el README del molde y el contrato de `qa-engineer` no lo contradicen;
    - el parser del WIP no se rompe con una sección nueva, sondeado por la segunda revisión;
    - `done-entry.js` sólo exige que `qa:` exista.
11. hecho: cuatro pasadas de revisión independiente; la cuarta, sin nada que impida entregar. Después sólo se sumaron
    citas y una salida más al caso 670.
12. no aplica: no hay comentarios de código en el cambio.
13. hecho: `npm run ci` con todo stageado, 2660 de 2660 y exit 0 (`ci-42.log`).
14. hecho: recorre el Fix, los Tradeoffs y lo que la revisión agregó.
15. hecho: nombra lo corrido con su salida y lleva `**Sin probar:**`.
16. hecho: `resuelto` con `resuelto-en: 0.125.0` en los dos lugares; entrada en «Agregado» de 0.125.0. La persona vio el texto final de `QA.md`, con el supuesto en `qa:` en vez de frenar, y lo aprobó (2026-12-08).
