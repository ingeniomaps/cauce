---
caso: 662
titulo: cinco reglas que una instancia escribió después de pagarlas no están en el molde
estado: resuelto
resuelto-en: 0.125.0
prioridad: media
version-detectada: 0.125.0
---

# 662 — Cinco reglas que una instancia escribió después de pagarlas no están en el molde

**🟢 resuelto en 0.125.0** · detectado en 0.125.0 · prioridad **media**: es un pedido. Cada una costó un incidente en una
instancia, y otra instancia la va a pagar de nuevo hasta que esté en lo que reciben todas.

## Resumen

La auditoría de una instancia sidecar encontró cinco reglas propias, cada una escrita después de un incidente, que
no dependen de esa empresa y que el molde no tiene:

1. El estado de un sistema que corre no se afirma leyendo su código, y la urgencia se mide por lo que está vivo.
2. Una mutación no se deshace con `git checkout -- <archivo>`.
3. En un documento que vive, el ancla es `archivo` → `símbolo` y no un número de línea.
4. El doble de un sistema externo sale de una respuesta real y no de su documentación.
5. Una verificación no se pasa fabricando la credencial.

## Reproducción

    grep -n "afirma leyendo su código\|se deshace con un respaldo\|→ .símbolo\|respuesta real guardada" \
      template/planning/rules/system/*.md
    grep -n "fabricarla" template/planning/QA.md

## Síntoma

Con el molde de `main`, los dos comandos no devuelven nada.

Lo que costó cada una en la instancia de origen: cinco tareas tratadas como urgentes sobre un servicio sin
consumidores; una mutación revertida con `git checkout` que en un archivo nuevo no hizo nada y en uno editado se
llevó el trabajo de la tarea; tres vueltas de revisión sólo para corregir números de línea corridos; 22 pruebas
verdes con el predicado roto; y decenas de temporales con un token de administrador fabricado para pasar una
verificación.

## Causa raíz

No hay código: son reglas que faltan. R14 (`conduct.md`) cubre mecanismos de terceros y no el estado de lo que
corre; R29 (`proof.md`) dice cómo se declara una mutación y no cómo se deshace; R24 (`conduct.md`) pide abrir el
ancla y no dice qué ancla aguanta; R18 (`code-shape.md`) pide justificar el doble y no de dónde sale; y `QA.md`
manda entrar por donde entra el usuario sin decir qué hacer cuando falta la credencial.

## Fix propuesto

Un párrafo en R14 y otro en R29, una oración en R24, otra en R18 y otra en el paso 2 de `QA.md`. Sin guard: ninguna
tiene una forma que un script reconozca sin interpretar.

## Tradeoffs

- **Bajan a todas las instancias** en su próximo `upgrade`, y tres de los cinco textos —R14, R24 y R18— se cargan
  en el contexto de cada agente. El de R29 se lee cuando se abre `proof.md` y el de `QA.md` en la fase 11.
- **La prueba de peso** de `test/wiring/rules.test.js` se pone roja a propósito con cualquier edición de una regla.
- **La instancia de origen** queda con cada regla dos veces después de su `upgrade`, hasta que quite la propia.
- **Son prosa sin puerta**: no está medido que cambien la conducta de un cargo.
- **La del ancla roza una costumbre de este repositorio**: los casos citan `archivo:línea`. Un caso es una medición
  con fecha y no un documento que vive, pero la frontera queda a criterio de quien lee.
- **La de la mutación convive con R23**, que ya manda correr en una copia la que apaga una defensa.

## Contexto de descubrimiento

Auditoría de una instancia sidecar, 2026-12-06. La persona leyó los cinco textos y los aprobó antes de entrar.

## Relacionados

- 648 a 656: los otros hallazgos de la misma auditoría.

## Cierre

**Fix propuesto.** Se hizo, con el texto distinto del que se propuso primero en cuatro de los cinco, por la revisión
independiente: el de R14 decía «mirando lo que corre, hasta donde R12 permite» y contradecía el «nunca conectarse a
un sistema real» de la misma regla, así que ahora mirar lo que corre lo hace o lo autoriza una persona; el de R18
pide la respuesta real de un sandbox o saneada, porque chocaba con la prohibición de volcados de producción de la
oración anterior; el de R29 nombra a R23 y dice lo que `git checkout --` hace de verdad; y el de R24 fija dónde
queda el número de línea. El de `QA.md` quedó como se propuso. Sin guard, como decía el caso.

**Tradeoffs.** Bajan a todas las instancias: se decidió que sí, con la persona leyendo los textos. Prosa sin puerta:
sigue sin medirse, va en «Sin probar». El ancla: la frontera quedó escrita en la regla. La mutación y R23: la regla
nueva lo nombra. La instancia de origen con la regla dos veces: quitar la propia es de esa instancia y no se hace
desde acá. La prueba de peso se puso roja y se actualizó: el bloque pasa de 48,7 a 49,7 KB.

**Lo que anotó la revisión y se decidió que no.** Entradas de origen para estas reglas en
`template/planning/rules/README.md`: el relato de cada incidente queda en este caso. Y dos matices opcionales de
redacción, en la urgencia de R14 y en el paso 2 de `QA.md`.

**Lo que el enunciado no preveía.** Dos de los textos propuestos contradecían a la regla donde entraban, y uno
afirmaba un mecanismo de git impreciso. El caso decía que cuatro textos se cargan en cada agente y son tres.

**Qué se corrió.**

- La reproducción: con el molde de `HEAD` los dos `grep` no devuelven nada; con el cambio devuelven las cinco líneas.
- `git checkout -- <archivo>` con git 2.53.0 en un repositorio temporal: sobre uno nuevo sin trackear, error y
  exit 1, y el archivo sigue mutado; sobre uno editado sin stagear, exit 0 y se va la edición; sobre uno nuevo
  stageado y después mutado, vuelve a lo stageado.
- La prueba de peso, roja con el primer texto (`48\.\d` contra 49.5, la vio la revisión) y verde con la ventana
  corrida; con el texto final el bloque pesa 50.845 bytes, 49.7 KB.

**Sin probar:** que estos textos cambien la conducta de un cargo: no se corrió ningún eval. Un `upgrade` real de una
instancia con estos archivos.

### Lista de cierre

1. hecho: los dos `grep` de la reproducción sobre el molde de `HEAD`, sin salida.
2. hecho: rama `feat/instance-audit-defects`.
3. hecho: la prueba de peso se vio roja con los textos y verde con la ventana corrida; los textos no tienen otra prueba.
4. no aplica: es prosa de reglas, sin código que mutar. Ninguna prueba asercia que los cinco textos estén; la de peso sólo se pone roja si el bloque sale de su ventana.
5. no aplica: agrega texto, no quita ni reemplaza conducta.
6. no aplica: no cambia comportamiento del motor; que los textos bajan por `upgrade` lo dice `ownership.js` y no se ejerció (va en «Sin probar»).
7. no aplica: el caso no pide correr nada con un modelo; que cambie conducta va en «Sin probar».
8. hecho: corrieron la reproducción, la sonda de git y la prueba de peso; no corrió un eval ni un `upgrade` real.
9. no aplica: no coordina nada.
10. hecho: dependía la prueba de peso, corregida; `PROTOCOL.md`, `OPERATING.md` y el cargo de QA citan estas reglas sin quedar desactualizados; el índice de origen de las reglas no se tocó, por decisión.
11. hecho: una pasada de revisión independiente con cuatro hallazgos que impedían entregar, aplicados; el contraste del cierre leyó el texto final contra las reglas anfitrionas, sin nada que impida entregar.
12. hecho: el único comentario que cambia es el de la prueba de peso, que sigue su serie.
13. hecho: `npm run ci` con lo nuevo stageado, 2630 de 2630, exit 0, sobre el texto final de las reglas; después se reenvolvió una línea de R14 sin cambiar su texto, cambió un número en un comentario y este cierre, y se repitieron la prueba de peso y las de casos.
14. hecho: recorre el Fix y los Tradeoffs, y lo que la revisión anotó.
15. hecho: nombra lo corrido con su salida y lleva `**Sin probar:**`.
16. hecho: `resuelto` con `resuelto-en: 0.125.0` en los dos lugares; entrada en «Agregado» de 0.125.0. La persona vio los textos corregidos y los aprobó (2026-12-06).
