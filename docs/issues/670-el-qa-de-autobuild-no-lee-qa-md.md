---
caso: 670
titulo: el QA de autobuild no lee QA.md
estado: abierto
prioridad: media
version-detectada: 0.125.0
---

# 670 — El QA de autobuild no lee QA.md

**🔴 abierto** · detectado en 0.125.0 · prioridad **media**: lo que `QA.md` pide para probar una entrega —el ambiente
por donde entra el usuario, comprobar que el cambio está desplegado, el tipo de evidencia, la salida entera— no le
llega al subagente que hace QA en `autobuild`, que es donde más QA se corre sin una persona al lado.

## Resumen

`PROTOCOL.md` manda probar «como dice `QA.md`» (fase 11). En `autobuild`, el subagente de QA no lo lee: su prompt no
lo nombra, el preámbulo le dice que no vuelva a leer `PROTOCOL.md`, y las reglas que se le pasan son sólo las de
`planning/rules/`.

## Reproducción

    grep -n "QA\.md" automatization/workflows/autobuild.js

## Síntoma

El comando no devuelve nada. El prompt de QA (`automatization/workflows/autobuild.js:2733-2745` en `HEAD`) pide
ejercitar el comportamiento real y nada más; `SCOPE` (`:931`) dice «no vuelvas a leer … `PROTOCOL.md`»; y `governing`
sale de `effectiveRules` (`engine/core/ownership.js`), que lista sólo `planning/rules/`.

Además, al cerrar, el prompt que escribe la entrada reformula `qa` («done y qa no van textuales», `:2872`) y no dice
que conserve un `[supuesto: …]`, como sí lo dice para `decisions`: un tipo de evidencia marcado como supuesto en el
QA puede perderse al escribir la entrada.

## Causa raíz

El preámbulo ahorra contexto dándole al subagente el contrato ya resuelto (`SCOPE`, `autobuild.js:931`), y `QA.md`
quedó afuera de ese contrato: no es una regla de `planning/rules/` —lo único que lista `effectiveRules`,
`engine/core/ownership.js:224`— ni lo nombra el prompt de la fase. Tampoco el contrato del cargo, que el subagente sí
lee (`asRole`, `autobuild.js:1529`): `agents/roles/system/qa-engineer/SKILL.md` no nombra `QA.md`.

## Fix propuesto

Sin decidir. Tres salidas: nombrar `QA.md` en el prompt de QA, para que lo lea antes de probar —cuesta contexto en
cada QA—; pasarle sólo los pasos que aplican a un subagente; o nombrarlo en el contrato de `qa-engineer`, que vence su
veredicto y pide su eval en el mismo PR. En cualquiera de las tres, el prompt del cierre conserva el
`[supuesto: …]` de `qa`. Pide una prueba que mire el prompt armado, y una corrida de `autobuild` que lo muestre usado.

## Tradeoffs

- **Costo de contexto** en cada fase de QA, si se lo hace leer entero.
- **Cambia lo que hace un subagente**: se mide con una corrida real, que gasta modelo y se pregunta antes.

## Contexto de descubrimiento

La tercera revisión independiente de los casos 668 y 669 (2026-12-08), al buscar si `autobuild` aplicaba los pasos
nuevos de `QA.md`.

## Relacionados

- 668 y 669: los pasos de `QA.md` que no le llegan.
