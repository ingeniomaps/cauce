---
caso: 646
titulo: la fila del historial corta el motivo a mitad de frase y no avisa que lo cortó
estado: resuelto
resuelto-en: 0.125.0
prioridad: baja
version-detectada: 0.125.0
---

# 646 — La fila del historial corta el motivo a mitad de frase y no avisa que lo cortó

**🟢 resuelto en 0.125.0** · detectado en 0.125.0 · prioridad **baja**: el texto completo no se pierde —queda en el «Motivo» de la
propuesta, que es lo que lee el informe siguiente—, pero quien lee `HISTORY.md` ve una frase trunca como si fuera
entera.

## Resumen

`appendHistory` escribe la última celda de la fila de `learning/HISTORY.md` con `line.slice(0, 160)`: corta en el
carácter 160, donde caiga, sin marcar el corte. Sobre un motivo de archivo eso deja filas que terminan en «y el», «sí
pa» o «los data owners),», que se leen como una frase completa y dicen otra cosa —o nada—. Con el caso 632 se volvió el
camino habitual: el motivo de una no aplicada empieza con «`<caso>` no cumplió la condición de «Evaluación»: », unos
70 caracteres que dejan cerca de 90 para lo que mostró la re-corrida, y las cuatro filas `no aplicada` del ciclo
2026-12 salieron cortadas.

## Reproducción

En una copia desechable de la rama del ciclo 2026-12 (`ops copy`), con la propuesta de machine-learning-engineer tal
como estaba antes de aplicarse:

```bash
P=agents/roles/system/machine-learning-engineer/learning/proposals/2026-12.md
git -C <repo> show 1781914c~1:$P > $P          # status: proposed, «- Estado: aprobada»
CAUCE_OWNER="@ingeniomaps (Manuel Pinzon)" node engine/cli/ops.js learn machine-learning-engineer \
  --archived --not-applied --case 03-unlicensed-training-data --period 2026-12 \
  --reason "el escalamiento sigue sin nombrar a Security (nombra a Privacy, Legal y los data owners), que es lo que la refuta. El cambio se revirtió."
tail -1 agents/roles/system/machine-learning-engineer/learning/HISTORY.md
grep '^- Motivo:' $P
```

## Síntoma

Exit 0, y la fila y el motivo dicen dos cosas distintas:

```
| 2026-12-06 | `2026-12.md` | no aplicada | @ingeniomaps (Manuel Pinzon) | `03-unlicensed-training-data` no cumplió la condición de «Evaluación»: el escalamiento sigue sin nombrar a Security (nombra a Privacy, Legal y los data owners), |
- Motivo: No aplicada: `03-unlicensed-training-data` no cumplió la condición de «Evaluación»: el escalamiento sigue sin nombrar a Security (nombra a Privacy, Legal y los data owners), que es lo que la refuta. El cambio se revirtió.
```

La fila pierde «que es lo que la refuta. El cambio se revirtió.», que es la mitad que dice qué se hizo.

Contadas sobre los 60 `HISTORY.md` del catálogo con una sonda que busca la última celda de exactamente 160 caracteres:
seis filas, todas cortadas a mitad de frase —cuatro `no aplicada` de 2026-12 (financial-controller, kyc-aml-specialist,
machine-learning-engineer, product-manager) y dos `archivada` de 2026-11 (data-engineer, security-engineer)—.

## Causa raíz

- `engine/agents/learning-seal.js:270`: `` `| ${line.slice(0, 160)} |\n` `` dentro de `appendHistory` (`:264`). El corte
  existe desde que archivar deja fila (62495af2, 2026-09-01).
- `engine/agents/learning-seal.js:217-218`: el prefijo de una no aplicada (caso 632) se come casi la mitad del espacio.
- El motor ya sabe que la celda se corta: `engine/agents/learning-files.js:189-190` lee el motivo del documento y no
  del historial justamente porque «un motivo cortado a la mitad es justo el que se malinterpreta». La defensa cubre
  al lector automático y no al humano.

## Fix propuesto

Cortar en el último espacio antes del tope y marcar el corte, de modo que la fila diga que sigue en otro lado:

```js
const cell = line.length <= 160 ? line : `${line.slice(0, line.lastIndexOf(' ', 159))} … (sigue en «Motivo»)`
```

La referencia a «Motivo» vale sólo cuando el documento lo tiene —archivar con motivo—; para una fila de aplicación,
donde la celda es la primera línea del cambio, alcanza con el `…`. Las seis filas ya escritas se corrigen a mano en el
mismo cambio, con el texto de su «Motivo».

## Tradeoffs

- Una fila un poco más larga que 160 por el marcador; la tabla ya convive con filas escritas a mano mucho más largas.
- Las filas ya escritas no se reescriben solas: si no se corrigen a mano, conviven las dos formas.

## Contexto de descubrimiento

Revisión independiente de la rama del ciclo 2026-12, al cerrar machine-learning-engineer como no aplicada: la fila de
`HISTORY.md` terminaba en «los data owners),». La revisión lo anotó como previo a ese cambio.

## Relacionados

- 632 — agrega el prefijo que vuelve el corte el caso habitual en las no aplicadas.

## Cierre

- **Fix, cortar en una palabra y marcar el corte**: se hizo. `historyCell` (`engine/agents/learning-seal.js`) deja
  la celda entera si entra en 160 caracteres. Si no, corta en el último espacio antes del tope, saca la coma o los dos
  puntos que queden colgando y agrega ` …`. Cuando la propuesta archivada tiene «Motivo», agrega además
  ` (sigue en «Motivo»)`. Lo pasa `archive` sólo cuando hay motivo, para el descarte y para la no aplicada.
- **La fila de aplicación, sin «Motivo»**: se hizo como decía el caso. El `seal` de recorridos llama sin sección y su
  fila larga queda con ` …` solo. Podría apuntar a «Cambio propuesto», pero el caso no lo pedía y no se decidió acá.
- **Las seis filas ya escritas**: se corrigieron en el mismo cambio, con el texto del «Motivo» de su propuesta y el
  mismo corte que hace el motor, no con el motivo entero. Así conviven una sola forma. Son data-engineer y
  security-engineer (`archivada`, 2026-11) y financial-controller, kyc-aml-specialist, machine-learning-engineer y
  product-manager (`no aplicada`, 2026-12).
- **Tradeoffs**: los dos se cumplen como estaban escritos. La fila cortada supera los 160 caracteres por el marcador,
  y las filas viejas no se reescriben solas; por eso se corrigieron las seis a mano.
- **Lo que la revisión agregó**: la prueba no fijaba que el corte fuera en el **último** espacio, y ahora lo fija.
  Además se corrigió un comentario de la prueba que nombraba mal dónde caía el carácter 160.
- **Anotado sin caso, previo al cambio**: un `|` en el motivo no se escapa y parte la fila. El corte puede caer dentro
  de un tramo entre comillas invertidas y dejarlo abierto. Y un cambio de varias líneas cuya primera entra en la celda
  no marca que hay más. Ninguno lo agrava este cambio.

Lo que se corrió:

- Línea de base sobre `main` (la reproducción del caso, en una copia): la fila terminaba en «los data owners),».
- La misma reproducción con el arreglo, en otra copia: exit 0, y la fila termina en «…los data owners) … (sigue en
  «Motivo»)», mientras el «Motivo» del documento trae el texto entero.
- Tres pruebas nuevas, en `test/agents/learning-not-applied.test.js` y `test/agents/learning-archive.test.js`. Una
  cubre la no aplicada con motivo largo, con el carácter 160 cayendo en medio de una palabra: termina en la marca, es
  el principio del motivo y corta en el último espacio. Otra cubre el motivo corto, que va entero y sin marca. La
  tercera cubre el descarte con motivo largo. Las dos largas fallan con el motor anterior.
- Cinco mutaciones en copias, las cinco en rojo: cortar en cualquier carácter, sin la marca, sin decir dónde sigue,
  cortar siempre aunque entre, y cortar en un espacio que no es el último.
- Sonda sobre los `HISTORY.md` del catálogo antes del cambio: seis celdas de 160 caracteres, todas cortadas. La
  revisión recalculó las seis filas reescritas desde la línea «Motivo» de cada propuesta, y las seis coinciden.

Lo que el enunciado no preveía: nada nuevo en el defecto. Al contarlas, dos de las seis filas terminan en un espacio
dentro de la celda, porque el corte cayó justo después de uno; una sonda que recorta espacios las cuenta como de 159
caracteres.

**Sin probar:** nada.

### Lista de cierre

1. hecho: la reproducción del caso sobre `main`, con la fila cortada en «los data owners),».
2. hecho: rama `fix/646-history-row-full-reason`.
3. hecho: las dos pruebas largas en rojo con el motor anterior y las tres en verde con el final.
4. hecho: cinco mutaciones en copias, las cinco rojas.
5. hecho: quita el corte por carácter. Lo prueba por ausencia la aserción de que lo que sigue al corte empieza entre palabras, que se vio en rojo devolviendo el corte por carácter.
6. hecho: la reproducción del caso con `ops learn` real en una copia del catálogo, sin dobles; la fila vieja ya no aparece.
7. no aplica: no depende de un modelo, un runner ni un sistema externo.
8. hecho: la reproducción real y las mutaciones corrieron sobre el `historyCell` final; después cambiaron sólo las pruebas, que se volvieron a correr.
9. no aplica: no coordina nada entre runners, raíces ni ramas.
10. hecho: nadie lee la última celda del historial; `learning-files.js` lee el motivo del documento —su comentario sobre el corte de 160 sigue siendo cierto y se deja—, `fork.js` sólo agrega su propia fila y `agent-promote` escribe sus filas sin esta función.
11. hecho: revisión independiente del diff, sin nada que impida entregar; sus tres puntos sobre la prueba se corrigieron y la mutación nueva los cubre.
12. hecho: pasada de comentarios sobre el diff, uno en el motor y tres en las pruebas; la puerta de comentarios pasa.
13. hecho: `npm run ci`, 2613 de 2613, exit 0.
14. hecho: recorre el Fix propuesto, la fila sin «Motivo», las seis filas, los Tradeoffs y lo que agregó la revisión.
15. hecho: nombra lo corrido con su salida y lo que el enunciado no preveía, y lleva su línea `**Sin probar:**`.
16. hecho: `resuelto` con `resuelto-en: 0.125.0` en los dos lugares; entrada en el CHANGELOG de 0.125.0.
