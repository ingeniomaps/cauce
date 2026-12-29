---
caso: 777
titulo: una corrida más cara que el tope deja a su función sin lanzar para siempre
estado: resuelto
prioridad: alta
version-detectada: 0.128.0
resuelto-en: 0.128.1
---

# 777 — Una corrida más cara que el tope deja a su función sin lanzar para siempre

**🟢 resuelto en 0.128.1** · detectado en 0.128.0 · prioridad **alta**: la función queda apagada todos los días siguientes, y el mensaje se
lee como si fuera el tope de hoy. Con los números del ejemplo de la guía le pasa a casi cualquier construcción real.

## Resumen

Con corridas terminadas, la reserva es su mediana y `reserveTokens` deja de contar. Si la primera corrida gasta más que el
tope diario, su reserva no cabe ni en un día sin gasto. Como la función no vuelve a correr, la mediana no cambia nunca.

## Reproducción

`dailyTokens` 4000000, `share` 0.4 y `reserveTokens` 400000. Con una única corrida cerrada de 4604505 tokens, de ayer:

```bash
node tools/ops.js runs start . --function <función> --task <tarea>
```

## Síntoma

Medido el 2026-12-29, en una copia de la instancia con el registro fechado un día antes:

```
limit-reached: la cuenta <cuenta> gastó 0 de 1600000 tokens hoy, y <función> reserva 4604505. No se lanza; la corrida en curso, si hay, termina igual.
exit 1
```

Reproducido el mismo día en una instancia de prueba con esos números: la misma salida en `runs start`, y `ops work` para con
`limit-reached` sin lanzar nada. `check` da exit 0 y no avisa.

**Pasa también sin ninguna corrida**: con `reserveTokens` 400000 y un tope de 200000, o con `share` en 0, la función no se lanza
nunca, y `check` tampoco dice nada.

## Causa raíz

- `engine/cli/runs.js` → `start`: `reserve = past.length ? median(past) : limit.reserveTokens`, y después
  `used + reserve > budget`. Nada compara la reserva con el tope entero, y sólo una corrida nueva puede mover la mediana.
- La primera corrida pasa porque su reserva es la declarada: se lanzó con 400000 y gastó 4604505. Subir `reserveTokens` después no
  cambia nada, porque ya no se lee.
- **El ejemplo de la guía lleva a esto.** `template/planning/delivery/autonomous.md` propone `dailyTokens` 4000000 con `share`
  0.4, o sea 1,6 M para las funciones, y `reserveTokens` 150000. Las corridas medidas en el 744 gastaron 2,12 M, 0,15 M, 1,66 M y
  3,71 M: tres de cuatro no caben en un día entero.

## Fix propuesto

1. **`runs start` distingue «hoy no cabe» de «no cabe ningún día»**, y en el segundo caso dice a cuánto tiene que llegar
   `dailyTokens × share`. Sigue saliendo con 1 y con `limit-reached`, que es API pública. Probado en una copia, con
   `runs.test.js` en verde:

   ```
   limit-reached: la cuenta <cuenta> gastó 0 de 1600000 tokens hoy, y <función> reserva 4604505 · no cabe ningún día: hace falta
   que dailyTokens × share llegue a 4604505. …
   ```

2. **`check` avisa cuando `reserveTokens` pasa el tope de su cuenta**, salvo con `share` en 0, que es una forma de apagarla a
   propósito. Sólo eso: la mediana sale de `planning/.run-log`, que no se
   versiona, así que en el CI o en otra máquina `check` no la ve.
3. **`ops runs` lo muestra** en el listado, junto a la función, porque ahí sí está el registro.
4. **El ejemplo de la guía usa números con los que una construcción entra**, y dice de dónde salen.

Con el caso medido, `share` no alcanza: ni en 1 entran 4,6 M en 4 M. Hay que subir `dailyTokens` a 11,6 M con `share` 0.4.

## Decisión tomada

Los números del ejemplo, decididos el 2026-12-29: `dailyTokens` 40000000 y `reserveTokens` 4000000, con `share` 0.4. Son 16 M para las
funciones, unas cuatro corridas como las medidas. Son provisorios: los definitivos los da el piloto (745).

## Tradeoffs

- La función sigue apagada hasta que una persona suba el tope: el arreglo la avisa, no la destraba. Topar la reserva al
  presupuesto la destrabaría, pero lanzaría corridas que se sabe que se van a pasar, y el tope dejaría de proteger la cuota.
- Un ejemplo con un tope más alto deja gastar más a quien lo copie sin pensarlo.
- El texto de `limit-reached` cambia. El exit y el evento no; quien compare el texto entero lo notaría.

## Contexto de descubrimiento

La primera corrida del piloto (745). De los 4,6 M, la gran mayoría son lecturas de caché, que `tokensOf` cuenta igual que el
resto a propósito.

## Relacionados

- 743 — el tope y la reserva.
- 745 — el piloto. Esa corrida gastó 4,6 M contra los 1,6 M de las funciones: es la primera de las tres cosas que el piloto
  escribió como lo que desmiente su hipótesis.
- 776 — la corrida que dejó esa mediana, cortada antes de terminar: entera habría gastado más.

## Cierre

**`runs start`, `ops work` y `ops runs` dicen que la reserva no cabe ningún día y a cuánto subir el tope; `check` avisa cuando ya
no cabe la declarada.** El exit y el evento son los mismos.

**Medido el 2026-12-29**, con el registro real de una revisión de 2,4 M fechado un día antes y los números del ejemplo viejo:

```
limit-reached: la cuenta <cuenta> gastó 0 de 1600000 tokens hoy, y revisor reserva 2385647; no cabe ningún día: dailyTokens × share de la cuenta tiene que llegar a 2385647. …
exit 1
```

- `ops runs` lo muestra junto a la función, y su `--json` agrega `reserve` y `never`.
- `check` sale con 0 y avisa: «reserva 4000000 tokens y su cuenta <cuenta> le deja 1600000 por día (dailyTokens × share): no se va a
  lanzar nunca».

**El fix, parte por parte:** los cuatro puntos, hechos. El ejemplo cambió en `autonomous.md` y en el plan. En el banco del 776, las
siete corridas gastaron entre 0,2 y 3,5 M, así que con los números nuevos entran.

**Lo que se decidió al construirlo:** con `share` en 0 ni `check` ni `ops runs` avisan, porque es una forma de apagar las funciones a
propósito.

**Los tradeoffs, uno por uno:** la función sigue apagada hasta que una persona suba el tope, y la guía lo dice; el ejemplo deja
gastar más, y dice que es provisorio; y el texto de `limit-reached` sólo se alarga al final.

**Sin probar:** nada que dependa de un runner. El número definitivo del ejemplo lo da el piloto (745).

### Lista de cierre

1. hecho: la reproducción de arriba, y contra el motor anterior 4 pruebas de `runs.test.js` y una de `staffing.test.js` en rojo.
2. hecho: rama `fix/776-work-ceiling-and-reserve`, junto con el 776.
3. hecho: tres pruebas nuevas en `runs.test.js`, la del listado ampliada, y una nueva en `staffing.test.js`.
4. hecho: nueve mutaciones, cada una en su copia: el mensaje que no sale, el que sale siempre, el que sale con la reserva igual al
   tope y el que sale con `share` en 0; el listado sin el dato; y `check` sin aviso, con `share` en 0, con la reserva igual al tope y
   con una máquina mal declarada. Las nueve en rojo.
5. no aplica: agrega un aviso y no quita nada.
6. hecho: los tres comandos sobre una copia del banco, con el registro de corridas reales.
7. no aplica: no depende de un runner.
8. hecho: se corrió con el código final.
9. hecho: dos funciones con reservas distintas en la misma cuenta.
10. hecho: quien lee el texto de `limit-reached`: `ops work`, que lo repite, y dos pruebas que siguen en verde.
11. hecho: el mismo revisor del 776, en dos pasadas; de este caso salieron tres hallazgos que no impedían entregar, corregidos.
12. hecho: pasada sobre el diff entero.
13. hecho: `npm run ci` con todo lo del cambio stageado y sin la configuración global de git: 3.040 en verde, exit 0.
14. hecho: salida, fix, tradeoffs y decisión, arriba.
15. hecho: arriba, con su línea «Sin probar».
16. hecho: estado en los dos lugares, y su entrada en el CHANGELOG de 0.128.1.
