---
caso: 669
titulo: la evidencia se guarda recortada y sin el comando que la regenera
estado: resuelto
resuelto-en: 0.125.0
prioridad: media
version-detectada: 0.125.0
---

# 669 — La evidencia se guarda recortada y sin el comando que la regenera

**🟢 resuelto en 0.125.0** · detectado en 0.125.0 · prioridad **media**: una salida cortada dice el resultado y esconde justo lo
que el criterio afirma, y sin el comando nadie puede rehacerla para revisarla.

## Resumen

`QA.md` manda guardar lo que se vio, pero no dice que se guarde entero ni con qué se regenera. Lo que se ve en una
entrega —una línea resaltada, una captura, un resumen— suele armarse recortando la salida antes de guardarla, y ahí
se pierde el dato: el que prueba un criterio está muchas veces al final, como el `redirect=` de una URL.

## Reproducción

    grep -n "salida entera\|crudo\|regenera" template/planning/QA.md

## Síntoma

Con el molde de `HEAD`, el comando no devuelve nada.

En la instancia de origen, un guión de QA cortaba el encabezado `Location` a 60 caracteres, y las imágenes de un
criterio mostraron el cuerpo de la respuesta en una línea cortada a 160 caracteres o un resumen calculado a partir de
él, en vez de la respuesta.

## Causa raíz

No hay código: falta la regla. El paso 5 de `QA.md` (`template/planning/QA.md:17` en `HEAD`) pide guardar la salida, y nada distingue la salida cruda de lo
que se muestra a partir de ella.

## Fix propuesto

El paso de `QA.md` que va por el camino real pide guardar la salida entera, como salió y con el comando que la
regenera; lo que se muestra se arma desde ese crudo; un `cut`, un `head` o un `slice` antes de guardar no; y lo único
que se cambia es lo que hay que enmascarar, sin cortarlo.

## Tradeoffs

- **Baja a todas las instancias** con `upgrade`, igual que el 683, y no se carga en cada agente.
- **Sin puerta.** En texto libre un corte no siempre se nota, y un chequeo automático daría una seguridad que no
  tiene; la instancia de origen llegó a lo mismo. Lo sostiene quien revisa: que ninguna línea termine a mitad de un
  valor, y que el guión no corte lo que va al crudo.
- **`autobuild` no lo aplica todavía**, por lo mismo que el 683: su QA no lee `QA.md`. Es el caso 670, y **desde él,
  también en 0.125.0, sí lo aplica**.
- **Enmascarar no es cortar.** Cauce no trae una herramienta que enmascare: la regla dice qué se puede cambiar y qué
  no, y cómo se enmascara queda en manos de quien prueba.

## Contexto de descubrimiento

Ítem 29 de la auditoría de lo que una instancia con equipos tiene y Cauce no (2026-12-06).

## Relacionados

- 683: el tipo de evidencia lo elige el criterio; mismo paso de `QA.md`.
- 670: el QA de `autobuild` no lee `QA.md`.

## Cierre

**Fix propuesto.** Se hizo. El paso 6 nuevo de `QA.md` pide la salida entera, como salió y con el comando que la
regenera. Lo que se muestra se arma desde ese crudo, y no se recorta antes de guardar. Se suavizó una frase que
decía que un corte siempre esconde el dato: dice que puede llevárselo, y que suele estar al final.

**Tradeoffs.**
- **Baja con `upgrade`.**
- **Sin puerta:** lo sostiene quien revisa.
- **Enmascarar no es cortar:** Cauce no trae una herramienta que enmascare; la marca a una que no existía se quitó.
- **`autobuild` no lo aplica:** salió como el caso 670, abierto.

**Lo que el enunciado no preveía.** El hueco de `autobuild`, compartido con el 683: su QA no lee `QA.md`.

**Qué se corrió.**
- **Reproducción:** sobre el `QA.md` de `HEAD`, el `grep` sale con exit 1 y sin salida; sobre el nuevo, encuentra el
  paso 6 (`base668-669.txt`).
- **Las mismas cuatro pasadas de revisión que el 683:** la cuarta no encontró nada que impida entregar.
- **Las pruebas de casos, idioma, nombres ajenos y documentos del molde:** 20 de 20.

**Sin probar:** que un agente deje de recortar la salida con el texto nuevo; no corrió ninguna sesión.

### Lista de cierre

1. hecho: la reproducción sobre el `QA.md` de `HEAD` no encuentra nada (`base668-669.txt`).
2. hecho: rama `feat/instance-audit-defects`.
3. no aplica: es prosa del molde, sin prueba que la mire; la reproducción se vio vacía antes y con el paso después.
4. no aplica: no hay código que mutar.
5. no aplica: amplía el paso que ya guardaba la evidencia; no quita nada.
6. no aplica: no cambia el motor; que un agente lo siga va en «Sin probar».
7. no aplica: el caso no pide correr nada con un modelo.
8. hecho: corrió la reproducción antes y después; no corrió ninguna sesión.
9. no aplica: no coordina nada.
10. hecho: lo mismo que el 683. Nadie cita por número el paso movido, y nada del molde lo contradice.
11. hecho: cuatro pasadas de revisión independiente compartidas con el 683; la cuarta, sin nada que impida entregar.
12. no aplica: no hay comentarios de código.
13. hecho: `npm run ci` con todo stageado, 2660 de 2660 y exit 0 (`ci-42.log`).
14. hecho: recorre el Fix y los Tradeoffs.
15. hecho: nombra lo corrido y lleva `**Sin probar:**`.
16. hecho: `resuelto` con `resuelto-en: 0.125.0` en los dos lugares; entrada en «Agregado» de 0.125.0. La persona vio el texto final de `QA.md`, con el supuesto en `qa:` en vez de frenar, y lo aprobó (2026-12-08).
