---
caso: 646
titulo: la fila del historial corta el motivo a mitad de frase y no avisa que lo cortó
estado: abierto
prioridad: baja
version-detectada: 0.125.0
---

# 646 — La fila del historial corta el motivo a mitad de frase y no avisa que lo cortó

**🔴 abierto** · detectado en 0.125.0 · prioridad **baja**: el texto completo no se pierde —queda en el «Motivo» de la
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
