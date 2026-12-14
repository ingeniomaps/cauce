---
caso: 721
titulo: un atajo tomado a sabiendas en el código no tiene una marca que se pueda buscar ni nada que lo cruce con la Deuda del INBOX
estado: abierto
prioridad: baja
version-detectada: 0.125.1
---

# 721 — Un atajo tomado a sabiendas queda en prosa: nada lo junta ni lo cruza con «## Deuda» del INBOX

**🔴 abierto** · detectado en 0.125.1 · prioridad **baja**: no rompe nada hoy, y el valor depende de cuántos atajos sin
condición haya en código real, que no está medido. Sube a media si la medición del Fix encuentra más de un puñado sin
condición de revisión en una instancia.

## Resumen

El molde ya dice qué es deuda y dónde va: «## Deuda» de `INBOX.md` («un costo que ya estamos cargando en código
nuestro, conocido y no bloqueante»), y el `tech-lead` exige que la deuda aceptada diga qué condición la reabre y dónde
queda registrada. Lo que falta es el lado del código. Ahí el atajo queda como un comentario en prosa —R11 lo admite,
«qué quedó a medias»—, sin forma fija, así que nadie puede listarlos, ver cuáles no dicen cuándo se revisan, ni
cruzarlos con lo que el INBOX registra. «Después» se vuelve «nunca» sin que nada lo muestre.

## Reproducción

```
$ git grep -nE '(//|#) ?(TODO|FIXME|XXX|HACK)\b' -- engine automatization template | wc -l
0
$ git grep -niE '//.*(por ahora|más adelante|a medias|provisional)' -- engine automatization | wc -l
22
$ sed -n 609,610p automatization/workflows/autobuild.js
// Lo que la transcripción de quien revisó muestra leído, contra lo que declaró en `opened` (caso 549). Por ahora sólo
// se anota en el hecho: frenar por esto se decide con los números de las corridas reales.
```

Ése es un atajo bien escrito —dice el límite y qué lo reabre—, y aun así no hay forma de encontrarlo sin leer
`autobuild.js` entero. De los 22, cuántos son atajos y cuántos prosa con «por ahora» no se separó: es parte de la
medición del Fix.

## Causa raíz

- `template/planning/rules/system/code-shape.md` → R11, «Donde ningún nombre alcanza… y qué quedó a medias»: admite el
  comentario y no le da forma.
- `template/planning/INBOX.md` → «## Deuda»: registra la deuda sin un ancla al código.
- `agents/roles/system/tech-lead/SKILL.md` → paso 7: pide «dónde queda registrada» sin un formato que se pueda cruzar.

## Fix propuesto

Es una propuesta, en dos piezas que se deciden por separado.

1. **La marca.** Un atajo deliberado lleva un comentario de forma fija: `shortcut: <el límite>, <qué lo reabre>`. Va en
   R11, como la forma de «qué quedó a medias» cuando es una decisión y no un pendiente.
2. **Quién la junta.** `ops debt` recorre los repositorios de `workspaceRoots` en sólo lectura y devuelve una línea por
   marca, con dos señales: la marca sin condición de reapertura, y la marca sin una entrada en «## Deuda». Es un
   informe y no una puerta: una puerta de la instancia que opine sobre el repo del producto cruza el alcance de R26 (la
   misma razón que en el 404). Si un producto la quiere como puerta, la corre en su propio CI.

**Antes de construir (R20):** correr el grep de la marca —o de las formas en prosa de arriba— sobre una instancia real
y contar los atajos con y sin condición. Lo que lo desmiente: que sean pocos y todos con condición escrita; ahí la
prosa alcanza y el caso se cierra por decisión.

**Mutación declarada** para la pieza 2: con la comprobación de «sin condición» quitada, la prueba con una marca
`shortcut: límite` sin segunda parte pasa en vez de reportarla.

## Tradeoffs

- Otra convención que aprender. Si nadie corre `ops debt`, la marca es un comentario con otro formato.
- Cruzar con el INBOX obliga a que la entrada de Deuda cite el archivo, y eso es una línea más por deuda.
- Baja a las instancias por R11.

## Contexto de descubrimiento

2026-12-11, al comparar Cauce con Ponytail (`DietrichGebert/ponytail`), que marca sus atajos como
`shortcut: <límite>, <cuándo subirlo>` y los junta con `/ponytail-debt`. Lo que Cauce agrega es el cruce con el INBOX,
que Ponytail no tiene.

## Relacionados

- 720 — la escalera de R5; un atajo es lo que queda cuando se para antes del último escalón.
- 722 — Review: una marca `shortcut:` con su condición es una decisión, no un hallazgo, salvo que la carga declarada
  ya la cruce.
