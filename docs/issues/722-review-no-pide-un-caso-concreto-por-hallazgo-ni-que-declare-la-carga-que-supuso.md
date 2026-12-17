---
caso: 722
titulo: Review no pide un caso concreto por hallazgo, ni que declare la carga que supuso, ni que mire si lo nuevo ya existía
estado: descartado
prioridad: media
version-detectada: 0.125.1
---

# 722 — Un hallazgo de Review puede ser una preocupación sin caso, y la escala se juzga sin decir contra qué carga

**⚪ descartado** · detectado en 0.125.1 · prioridad **media**: no está medido cuántos hallazgos de las corridas reales
no traen caso. Sube a alta si la medición del Fix encuentra hallazgos `blocking` sin caso, porque ésos mandan a tocar
código.

## Resumen

El pedido de la fase Review dice qué revisar y cómo dar el veredicto, pero no le pide tres cosas a cada hallazgo:

1. **Un caso concreto**: «esta entrada o situación lleva a este resultado incorrecto». Sin caso, un hallazgo es una
   preocupación, y una preocupación `blocking` gasta una vuelta de corrección por algo que nadie mostró que pase. Es
   R14 aplicado a la revisión.
2. **La carga que supuso**: un script de una persona o muchos procesos a la vez. Una condición de carrera o una lista
   que sólo crece son un defecto en el segundo caso y nada en el primero, y quien recibe el veredicto no sabe cuál se
   juzgó.
3. **Si lo nuevo ya existía**: el diff que escribe un helper que el repo ya tiene es el hallazgo que R5 (y el 720)
   cuidan, y nadie lo busca.

## Reproducción

```
$ grep -niE "concret|carga|escala|ya exist|reutiliz" automatization/workflows/autobuild.js | grep -viE '^[0-9]+:\s*//'
14:    { title: 'Ready', detail: 'Aceptación concreta y sin decisiones pendientes' },
506:    + 'pasate a la rama de trabajo de planning que ya exista —la '
1025:  + `motor bloquea la tarea. El archivo se llama ${slug}.md, o ${slug}-2.md si ése ya existe. El motivo, la `
1676:        `${asRole(OWNERS.ready)}Revisá que ${task.id} tenga aceptación concreta, dependencias resueltas y ` +
2874:    `temporal —el de esta sesión si tenés uno, si no el del sistema; si ya existe de otra corrida, reemplazalo ` +
```

Ninguna es del pedido de Review: dos son de Ready y tres hablan de archivos y ramas. El pedido de Review (`automatization/workflows/autobuild.js` → `phase('Review')`,
el `run(` que arma `review`) y los fragmentos que le suma —`VERDICT`, `RULED`, `MANIFEST`— no nombran ninguna de las
tres cosas.

## Causa raíz

`automatization/workflows/autobuild.js` → el pedido de Review y el schema `REVIEWED`: el hallazgo no tiene campo de
caso ni el veredicto uno de carga supuesta.

## Fix propuesto

Es una propuesta.

- En el pedido de Review: «Cada hallazgo nombra un caso concreto —qué entrada o situación lleva a qué resultado—; el
  que no lo tiene no es hallazgo. Declará la carga que supusiste, sacada del repositorio (README, configuración de
  despliegue), y juzgá la escala contra ésa. Si el diff escribe algo que el repositorio ya tiene, es un hallazgo, con
  la ruta de lo que ya existía».
- En `REVIEWED`: un campo `case` por hallazgo y un `load` en el veredicto. Viajan al hecho de revisión de `done/`.
- Opcional, decidido aparte: que un hallazgo `blocking` sin `case` vuelva como no válido, igual que `grounded` hace hoy
  con lo consultado.

**Antes de construir (R20):** leer los hallazgos de las revisiones en los `journal.jsonl` disponibles y contar
cuántos `blocking` no traen un caso concreto. Lo que lo desmiente: que casi todos ya lo traigan; ahí el campo es
formato y no cambia nada.

**Mutación declarada:** con la exigencia de `case` quitada del pedido, la prueba sobre los prompts de `runFlow()` que
busca esa oración en el de Review pasa en vez de fallar.

## Tradeoffs

- Cambia el schema del hecho de revisión: lo que lea `done/` tiene que aceptar los dos campos nuevos sin romper con
  los hechos viejos, que no los traen.
- El pedido de Review ya es largo, y cada oración se reenvía en cada revisión (R16).
- «Declarar la carga» puede volverse una línea de relleno; vale sólo si después se juzga contra ella.

## Contexto de descubrimiento

2026-12-11, al comparar Cauce con `/ponytail-review` (`DietrichGebert/ponytail`), que exige «no case, no finding» y
que el revisor diga la carga que supuso. La separación entre lo que impide entregar y lo que no, que Ponytail también
hace, Cauce ya la tiene en R3 y en `VERDICT`.

## Relacionados

- 720 — la escalera de R5; el tercer punto es su comprobación.
- 723 — el índice que le da a Review dónde mirar si algo ya existía.
- 652 — `impact`/`callers`: los llamadores que Review ya busca.
- 724 — la forma que el plan declara sacada de memoria se revisa como hipótesis.
- 721 — una marca `shortcut:` con su condición no es hallazgo, salvo que la carga declarada ya la cruce.

## Cierre

Se decidió no construirlo, por la condición que el propio caso puso: casi todos los hallazgos ya traen su caso.

**La medición.** Busqué el 2026-12-15, antes de las corridas de esta tanda, en los 47 `journal.jsonl` de workflows de esta máquina
(`~/.claude/projects/*/*/subagents/workflows/*/journal.jsonl`) los veredictos de Review con hallazgos `blocking`:
hubo 7, y los 7 nombran un caso concreto —qué entrada lleva a qué resultado—, comprobado con `node -e` en la
revisión. El campo `case` sería formato.

- **«La carga que supuso»**: no se midió. Ninguno de los 7 hallazgos es de escala o de concurrencia, así que no hubo
  ninguno donde la carga cambiara el veredicto.
- **«Si lo nuevo ya existía»**: en las seis corridas del 723 nadie reescribió nada, así que no hubo qué buscar. El
  defecto que lo motivaba (720) no se reprodujo.

Se reabre si una revisión real manda a corregir un `blocking` sin caso, o uno de escala sin decir qué carga supuso.

**Sin probar:** la muestra es chica y de bancos de juguete. Es un indicio, no un censo.

### Lista de cierre

1. hecho: la línea de base es la cuenta de los diarios: 7 de 7 con caso.
2. hecho: la medición se hizo en la rama `fix/cases-740-to-727`, sin tocar el motor.
3. no aplica: no hay código ni prueba; se decidió no construir.
4. no aplica: no hay prueba que mutar.
5. no aplica: no se quita nada.
6. hecho: se leyeron diarios de corridas reales, no fixtures.
7. no aplica: no corrió ningún modelo nuevo; se leyó lo que ya había corrido.
8. no aplica: no hubo código.
9. no aplica: es un conteo sobre todo lo disponible, no una corrida que repetir.
10. no aplica: no cambia nada de lo que otro dé por cierto.
11. hecho: la decisión la tomó la persona, con la medición delante, el 2026-12-15.
12. no aplica: no hay comentarios nuevos.
13. no aplica: no hay código; la puerta corre con la tanda.
14. hecho: recorre las tres piezas del Resumen (caso, carga, ya existía) y la opcional del Fix, que no se construye.
15. hecho: nombra lo leído y lleva su línea `**Sin probar:**`.
16. hecho: `descartado`, sin `resuelto-en` ni entrada en el CHANGELOG.
