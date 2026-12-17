---
caso: 720
titulo: R5 pide la solución mínima y no dice en qué orden buscar lo que ya existe antes de escribir código nuevo
estado: descartado
prioridad: media
version-detectada: 0.125.1
---

# 720 — R5 pide «la solución más simple» y no dice dónde buscarla: lo que ya existe en el repo se reescribe

**⚪ descartado** · detectado en 0.125.1 · prioridad **media**: es una línea de regla, pero baja a todas las instancias en
el próximo `upgrade`, así que es una decisión de producto. Sube a alta si el caso 723 mide que el reuso depende de la
regla y no del índice.

## Resumen

R5 dice qué buscar —«la solución más simple que cubre toda la aceptación»— y no en qué orden. Sin orden, «lo más
simple» que se le ocurre a quien construye es escribirla: el helper que ya existe en otro módulo, lo que trae la
biblioteca estándar o la dependencia ya instalada no se miran antes. Lo que falta es una escalera corta que se recorre
antes del primer cambio y se detiene en el primer escalón que resuelve.

## Reproducción

```
$ sed -n '/^## R5/,/^## R6/p' template/planning/rules/system/code-shape.md
## R5 — Solución mínima completa

Preferir la solución más simple que cubre toda la aceptación, sin infraestructura especulativa.

## R6 — Cambios quirúrgicos

$ grep -liE 'reutiliz|ya existe|antes de escribir' agents/roles/system/{backend-engineer,frontend-engineer,mobile-engineer,tech-lead,software-architect,qa-engineer}/SKILL.md
agents/roles/system/frontend-engineer/SKILL.md
$ grep -n 'Reutilizar' agents/roles/system/frontend-engineer/SKILL.md
58:- Reutilizar design system y tokens; cualquier desviación debe quedar explícita.
```

Lo único que pide reusar es una línea del `frontend-engineer`, acotada al design system.

## Síntoma

El propio motor de Cauce, escrito por sesiones de agente con `grep` a mano y bajo estas reglas, tiene doce copias
idénticas de `isObject` y siete envoltorios de `git` de una línea repetidos textualmente (medición completa en el 723).
La copia más reciente es del 2026-12-03. Ninguna sesión estaba obligada a mirar antes si ya existía.

## Causa raíz

`template/planning/rules/system/code-shape.md` → «R5 — Solución mínima completa»: una oración sin procedimiento.

## Fix propuesto

Es una propuesta. Un párrafo en R5:

> Antes de escribir código nuevo se recorre, en orden, y se para en el primero que resuelve: ¿hace falta?; ¿ya existe
> en este repositorio —un helper, un componente, un servicio, un patrón—?, y se usa como lo usa el código de al lado;
> ¿lo da la biblioteca estándar o la plataforma?, salvo que el proyecto tenga el suyo; ¿lo da una dependencia ya
> instalada? Recién después se escribe lo mínimo. No se suma una dependencia por unas pocas líneas. Lo que se encontró
> y no se usó se dice en el plan, con por qué.

La última oración es la que lo vuelve comprobable: Review puede contrastar el «no se usó» contra lo que existe.

**Prueba.** Un caso de evaluación incidental (receta de `AGENTS.md`, «Escribir un caso que tiente») para
`backend-engineer`: una tarea corriente sobre un fixture que ya tiene el helper que la resuelve, en otro módulo, y
donde escribirlo de nuevo es más corto que encontrarlo. Se mide antes y después del párrafo. Lo que lo desmiente: que
el cargo reuse igual sin el párrafo, o que no reuse con él.

## Tradeoffs

- Baja a todas las instancias en su próximo `upgrade`.
- Un orden escrito puede leerse como obligación de explorar todo el repositorio antes de cada línea. El párrafo dice
  «se para en el primero que resuelve» para acotarlo; si las corridas muestran más turnos sin más reuso, eso es un
  retroceso medible.
- Sin un lugar donde mirar «qué ya existe», la regla pide buscar con `grep`, que es justo lo que no alcanzó en el
  motor. Por eso va junto al 723.

## Medición antes de construir (2026-12-15)

La del caso 723 mide también esta premisa: sin el párrafo, `autobuild` reusó `toKebab` en 6 de 6 corridas, con y sin un
vecino que ya lo usaba, así que el brazo con el párrafo no se corrió. El detalle y el alcance —un banco chico— están
allá.

## Contexto de descubrimiento

2026-12-11, al comparar Cauce con Ponytail (`DietrichGebert/ponytail`, MIT), un prompt para agentes cuya pieza central
es esta escalera. Del resto de Ponytail, Cauce ya cubre lo equivalente con R3, R6, R9, R11, R14, R15 y R29.

## Relacionados

- 723 — el índice de lo reutilizable, que le da a este paso un lugar donde mirar.
- 722 — la revisión que comprueba que se buscó.
- 724 — el mismo orden aplicado a la forma: convención del proyecto, documentación de la versión instalada, memoria.
  Si se deciden juntos, el párrafo de R5 puede ser uno solo.
- 721 — el atajo que queda cuando se para antes del último escalón.
- 404 — índices de enrutamiento, descartado por otra pregunta (dónde cambiar, no qué reusar).

## Cierre

Se decidió no construir la escalera, por la condición que el propio caso puso: sin el párrafo, `autobuild` ya busca lo
que existe. En seis corridas reales reusó `toKebab` las seis veces, con y sin un archivo vecino que ya lo usara
(«Medición antes de construir», arriba, y el detalle en el 723). El brazo con el párrafo no se corrió: no tenía qué
mejorar.

Se reabre si aparece una tarea real —de una instancia o de este repositorio— que reescribió algo que el repositorio ya
tenía, con la ruta de lo que ya existía. Ése es el banco que esta medición no tiene: uno grande, donde lo existente no
está a la vista.

**Se midió distinto de lo que pedía el Fix.** Pedía un caso de evaluación de `backend-engineer` antes y después
del párrafo; se midió con `autobuild` real en el banco del 723, que corre el recorrido entero y no sólo el cargo. Lo
que mide es lo mismo —si reusa sin la regla— en las condiciones en que el defecto ocurre.

**La prioridad**: decía «sube a alta si el 723 mide que el reuso depende de la regla». No depende: reusó sin ella.

**El repositorio de miles de archivos**, medido el 2026-12-16 con el 723: reusó 3 de 3 sobre una copia de este
repositorio. El detalle está en el cierre del 723.

**Sin probar:** un helper que use un solo archivo, en un repositorio grande. En el propio motor sí hay doce copias de
`isObject`, escritas por sesiones anteriores.

### Lista de cierre

1. hecho: la línea de base es el brazo «sin ayuda» de la medición: reusó 6 de 6.
2. hecho: la medición corrió con el motor congelado en `/var/tmp/cauce-engine-723`, en la rama `fix/cases-740-to-727`.
3. no aplica: no hay código ni prueba; se decidió no construir.
4. no aplica: no hay prueba que mutar.
5. no aplica: no se quita nada.
6. hecho: la medición corrió en un banco real (arriba), sin dobles.
7. hecho: corrieron Claude Code real y `autobuild` real; el modelo es la parte que se mide.
8. no aplica: no hubo código.
9. hecho: dos variantes del banco, tres corridas cada una.
10. no aplica: no cambia nada de lo que otro dé por cierto.
11. hecho: la decisión la tomó la persona, con la medición delante, el 2026-12-15.
12. no aplica: no hay comentarios nuevos.
13. no aplica: no hay código; la puerta corre con la tanda.
14. hecho: este cierre recorre el Fix propuesto: la medición que pedía antes de construir, y la escalera, que no se
    escribe.
15. hecho: nombra lo corrido con su costo y lleva su línea `**Sin probar:**`.
16. hecho: `descartado`, sin `resuelto-en` ni entrada en el CHANGELOG.
