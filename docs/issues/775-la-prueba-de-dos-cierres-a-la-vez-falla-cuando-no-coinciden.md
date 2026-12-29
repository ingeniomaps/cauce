---
caso: 775
titulo: la prueba de dos cierres a la vez falla cuando los dos no coinciden
estado: resuelto
prioridad: baja
version-detectada: 0.128.0
resuelto-en: 0.128.1
---

# 775 — La prueba de dos cierres a la vez falla cuando los dos no coinciden

**🟢 resuelto en 0.128.1** · detectado en 0.128.0 · prioridad **baja**: no hay defecto en lo que recibe una instancia; cuesta una
corrida de CI repetida, y un rojo que no significa nada enseña a no mirar los demás.

## Resumen

«dos ops done a la vez» lanza dos `ops done` sobre la misma tarea, diez veces, y exige que en alguna choquen. Que choquen
depende de cómo los reparta la máquina. Cuando en diez vueltas no pasa, la prueba sale en rojo con el código sano.

## Reproducción

Con el segundo proceso saliendo un poco después del primero, que es lo que hace una máquina cargada, nunca chocan:

```bash
node --test --test-name-pattern="dos ops done a la vez" test/planning/done-command.test.js
```

## Síntoma

En `main`, el 2026-12-24, corrida 51623226932, `suite (current, 2/3)`:

```
en diez vueltas la carrera no se dio nunca: la prueba no midió nada
```

## Causa raíz

- `test/planning/done-command.test.js`: la última aserción de la prueba pide que la coincidencia se haya dado.
- `engine/cli/done.js` → `writeEntry` no tiene defecto: `link` decide quién escribe, y el que pierde lo dice.

## Fix propuesto

Provocar el choque en vez de esperarlo: los dos procesos se esperan justo antes del `link`, con un doble en
`test/support/fakes.js`, cargado por `NODE_OPTIONS` como el reloj quieto. En esa vuelta tiene que haber un perdedor, siempre.
Las vueltas libres se quedan, sin exigir la coincidencia: son las que ejercitan también la carrera por la cola.

## Tradeoffs

- El doble depende de que `writeEntry` use `fs.linkSync`. Si cambia de mecanismo, la barrera no se cruza y la prueba tiene
  que fallar diciéndolo, no pasar sin medir.

## Contexto de descubrimiento

El rojo apareció en `main` después de mergear cambios que no tocaban ese código.

## Relacionados

- [758](758-dos-ops-done-a-la-vez-escriben-la-misma-entrada.md): el arreglo que esta prueba cuida.

## Cierre

**La carrera ya no se espera: se provoca.** En la primera vuelta los dos procesos se juntan justo antes del `link`, con el doble
`fakeRace` de `test/support/fakes.js`, y uno pierde siempre. Las otras nueve corren libres y no exigen la coincidencia.

**Medido el 2026-12-29**, con el segundo proceso saliendo 400 ms después del primero: la prueba de antes sale en rojo con el mismo
mensaje que en el CI, y la nueva pasa. El revisor la corrió además con la máquina cargada, y pasó.

**El fix y el tradeoff, uno por uno:**

- El choque se provoca con un doble cargado por `NODE_OPTIONS`: hecho.
- Las vueltas libres se quedan, sin exigir la coincidencia: hecho.
- Si `writeEntry` deja de usar `fs.linkSync`, la prueba falla diciendo que no llegaron juntos. Se comprobó cambiándolo por una
  comprobación y una copia.

**La prioridad**: baja, y se mantiene.

**Lo que queda abierto a sabiendas:** si un proceso tarda más de 30 s que el otro en llegar, la prueba sale en rojo y lo dice. No
pasó ni con la máquina cargada.

**Sin probar:** macOS y Windows.

### Lista de cierre

1. hecho: el rojo del CI, y el mismo mensaje reproducido acá con la demora de 400 ms.
2. hecho: rama `fix/773-hook-paths-and-gates`, junto con el 773 y el 774.
3. hecho: es la prueba misma; la de antes en rojo con la demora, y la nueva en verde con la misma demora.
4. hecho: dos mutaciones de `engine/cli/done.js`, en copia: comprobar y después escribir, y que el que pierde escriba igual. Las
   dos en rojo.
5. hecho: reemplaza la aserción de que la coincidencia se diera; la de ahora exige un perdedor en la vuelta provocada.
6. no aplica: no cambia nada que se instale; se corrió la prueba, que lanza dos `ops done` reales.
7. no aplica: no depende de ningún runner.
8. hecho: la prueba se repitió con el código final, también con la demora.
9. hecho: dos cierres a la vez, que es el caso.
10. hecho: `fakeRace` lo usa sólo esta prueba.
11. hecho: el mismo revisor del 773, en dos pasadas; pidió que la ruta del doble tolerara un espacio, y se corrigió.
12. hecho: pasada sobre el diff entero.
13. hecho: `npm run ci` con todo stageado y sin la configuración global de git: 3.030 en verde, exit 0.
14. hecho: resumen, causa, fix, tradeoff y prioridad, arriba.
15. hecho: arriba, con su línea «Sin probar».
16. hecho: resuelto en el frontmatter y en el encabezado, `resuelto-en: 0.128.1`. No lleva entrada en el CHANGELOG porque
    `test/` no viaja en el paquete.
