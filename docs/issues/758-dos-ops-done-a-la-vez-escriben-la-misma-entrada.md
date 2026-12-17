---
caso: 758
titulo: dos ops done a la vez sobre la misma tarea escriben los dos o se niegan con un motivo falso
estado: resuelto
resuelto-en: 0.127.0
prioridad: baja
version-detectada: 0.127.0
---

# 758 — Dos `ops done` a la vez sobre la misma tarea escriben los dos o se niegan con un motivo falso

**🟢 resuelto en 0.127.0** · detectado en 0.127.0 · prioridad **baja**: dos `ops done` lanzados a la vez sobre la misma tarea a
veces escriben los dos la entrada de `done/`, y lo más común es que el segundo se niegue diciendo que la entrada «no
cierra» la tarea, cuando sí la cierra.

## Resumen

`ops done` decide si la entrada ya existe y después la escribe, en pasos separados y sin candado. Dos procesos que
llegan a la vez pueden pasar los dos la comprobación: queda el último y nadie avisa. Si el segundo llega cuando el
primero ya escribió pero después de leer el estado, cae en el freno de entrada ajena, con un mensaje falso.

## Reproducción

Banco `ops bench tarea`, copiado fuera del árbol, con el motor de `6157b9a5`, y dos procesos a la vez:

```
for i in 1 2; do (node tools/ops.js done <banco>/planning tarea-medida --fields fields-$i.md; echo "exit $?") & done
wait
```

Medido el 2026-12-17, sin modelo. Con el mismo archivo de campos, una vuelta: los dos imprimieron `✓
done/tarea-medida.md` y `exit 0`. Con dos archivos distintos, 30 vueltas:

- 1 de 30: los dos `✓` con `exit 0`; queda el último, sin aviso.
- 17 de 30: el segundo sale con `exit 1` y «planning/done/tarea-medida.md existe y no cierra tarea-medida.», que es
  falso.
- 12 de 30: quedaron en serie, y el segundo dice «ya tiene su entrada en done/; no se reescribe».

## Causa raíz

`engine/cli/done.js`:

- `already` sale de `state.done.set.has(slug)`, leído al arrancar.
- `writeEntry` comprueba `fs.existsSync(target)` y, si existe, falla con «existe y no cierra»: da por hecho que una
  entrada que no estaba al leer el estado es de otra tarea.
- Después escribe con `fs.writeFileSync(target, …)`, sin `wx`.

## Fix propuesto

Escribir la entrada con `{ flag: 'wx' }`, que falla con `EEXIST` si otro la creó en el medio, y en ese caso releer la
entrada: si cierra la tarea, es el «ya tiene su entrada» de siempre; si no, el rechazo de entrada ajena. Lo que hace
después —sacar de la cola, el WIP en IDLE, soltar el reclamo— lo hace sólo quien escribió.

## Tradeoffs

El que pierde la carrera tiene que salir sin tocar la cola, el WIP ni el reclamo. Hay que mirar si alguno de esos
pasos falla cuando el otro ya lo hizo.

## Contexto de descubrimiento

La prueba real del 757. Leyendo mal el orden de las llamadas de una sesión creí ver dos `ops done` en paralelo; no los
hubo, pero la sonda sin modelo que armé para comprobarlo mostró la carrera. El contraste del cierre del 757 la midió
con 30 vueltas. Un agente sí manda a veces dos llamadas en el mismo mensaje (en el 757, la escritura y el cierre), así
que dos cierres en paralelo son posibles.

## Relacionados

- **757**: la prueba donde apareció.
- **538**: el temporal de los campos, que es lo que puede diferir entre los dos.

## Cierre

`writeEntry` (`engine/cli/done.js`) escribe la entrada en un temporal de `done/` y lo enlaza con `fs.linkSync`: el enlace
falla con `EEXIST` si otro cierre ya la creó, y quien la lee nunca la encuentra a medio escribir. Ante `EEXIST`
relee `done/` con el parser de siempre:

- si la entrada cierra esta tarea, la escribió otro cierre que corrió a la vez: devuelve `null`, y quien llama sale sin
  tocar nada y lo dice;
- si no, es la evidencia ajena de siempre y el rechazo es el de antes.

**Se hizo distinto al «Fix propuesto» en un punto.** El `wx` que proponía deja una ventana: crea el archivo vacío y
después escribe. Un perdedor que relee en ese hueco vuelve al «existe y no cierra» falso. Lo encontró la primera
revisión, con 1 de cada 300 perdedores en un microbanco. El enlace de un temporal ya escrito no tiene esa ventana.

**El «Tradeoffs» se recorrió y fallaba.** El segundo cierre que llega con la entrada ya escrita entra por el camino
`already` y compite con el ganador por la cola. Cuando el ganador borra el hito que quedó sin tareas, el segundo caía
con `ENOENT`. Ahora `dequeue` saca la tarea de la cola y `removed` borra el hito y el reclamo, y los dos toleran lo que
el otro ya hizo.

**Los mensajes del perdedor, por camino:**

- `ops done`: «…la escribió otro cierre que corrió a la vez, y lo demás lo hace ése. Si no fue desde esta sesión, volvé
  a correr ops done: no reescribe la entrada y deja tu WIP en IDLE».
- `ops done --reviewer`: ahí volver a correrlo se niega, así que dice que pase el WIP de la revisión a `status: IDLE` a
  mano. Lo marcó la segunda revisión, porque el mensaje salía de `writeEntry` y les llegaba a los dos caminos.

**La prueba real**, en `/var/tmp`, sin modelo. Un banco de `ops bench tarea` copiado fuera del árbol, con el motor de
`HEAD` (`39d8d255`) y con el de este cambio, los dos congelados en un `git archive`. Cada vuelta corre sobre una copia
nueva del banco, con dos archivos de campos distintos.

- **Los dos a la vez, 30 vueltas.** Antes: 14 dobles escrituras y 15 «existe y no cierra» falsos, y 1 en serie. El
  contraste lo repitió y dio 2, 23 y 5: el reparto varía de corrida en corrida, las dos fallas no. Después, en tres
  corridas, ninguna doble escritura, ningún rechazo falso y siempre exit 0 en los dos. Las dos mías dieron 30 con el
  perdedor limpio. La del contraste dio 19 limpios y 11 en serie, y en esas 11 el segundo entró con la entrada ya
  escrita.
- **La cola en un hito propio, y el segundo 0–120 ms después, 60 vueltas.** Antes: 6 `ENOENT`, 2 «existe y no cierra»
  falsos y 1 doble escritura, con 51 bien; el contraste dio 7, 2 y 0, con 51 bien. Después: 60 bien en las tres
  corridas.

**Las pruebas:**

- `test/planning/done-command.test.js`:
  - «la entrada de la misma tarea escrita en el medio no se pisa ni se lee como ajena»: llama a `writeEntry` con la
    entrada de la tarea ya escrita;
  - «dos ops done a la vez: uno escribe y el otro no toca nada ni lee la entrada como ajena»: dos cierres de verdad,
    diez vueltas, y exige que la carrera se haya dado alguna vez;
  - «sacar la tarea de la cola tolera que otro cierre ya haya borrado su hito»: `dequeue` con el hito borrado;
  - «borrar el hito vacío tolera que otro cierre lo haya borrado después de leerlo»: un doble de `readBacklog` borra el
    hito en el medio, que es la intercalación que dos procesos no dejan armar a mano.
- `test/cli/done-reviewer.test.js`, «el cierre de quien revisa que pierde la carrera sale sin tocar nada»: inyecta un
  `writeEntry` que devuelve `null` —el contrato de `closeReviewed` ya lo recibe inyectado— y comprueba que no publica,
  que no anuncia nada como hecho y que dice qué hacer con el WIP. La carrera real del revisor no se dio en seis vueltas:
  cada cierre hace trabajo de git antes de escribir, y los dos no llegan a cruzarse.
- `test/support/environment.js`: `runAsync`, el `run` sin esperar, al lado de `run`.

**Mutaciones**, en el árbol, con respaldo y `diff`:

- copiar en vez de enlazar (pisa);
- no reconocer la entrada propia;
- reconocer la de cualquier tarea;
- sin el `return` del perdedor en `done`, y en `closeReviewed`;
- `dequeue` sin tolerar el hito borrado;
- `removed` sin tolerar `ENOENT`;
- el mensaje del revisor que manda a volver a correr `ops done`;
- el rechazo de la entrada ajena antes del `finally`, que deja el temporal;
- el mensaje de `done` sin «volvé a correr ops done».

Todas en rojo. Una sobrevivía, y el cierre la daba por imposible de probar sin intercalar dos procesos: que el
borrado del hito dentro de `dequeue` no tolere `ENOENT`. El contraste mostró que se arma en un solo proceso, y ahora la
prueba del doble de `readBacklog` la pone en rojo.

**Lo que el enunciado no preveía:** el camino `already` y su `ENOENT`, y que la mayoría de las carreras terminaban en
el rechazo falso y no en la doble escritura. Las dos cosas se midieron recién al revisarlo.

**El temporal en `done/`** se borra en todos los caminos. El rechazo de la entrada ajena se decide después del
`finally`, porque `fail` termina el proceso y lo dejaba suelto con la entrada entera adentro (lo marcó la tercera
revisión). La prueba de la entrada ajena comprueba ahora que no queda ningún `.tmp`, y se vio en rojo antes del
arreglo.

**Sin probar:** tres cosas.

- `fs.linkSync` en un sistema de archivos sin hard links (FAT, exFAT, algunos montajes de red): ahí el enlace falla con
  otro código y el cierre se corta sin escribir. Es **hipótesis**: el CI corre sólo en Linux, y el árbol de tareas ya
  usa `linkSync` (`engine/cli/tasks-disk.js`).
- La carrera real de dos revisores: la cuida la prueba con `writeEntry` inyectado.
- Un `SIGKILL` entre escribir el temporal y el `finally` lo deja suelto en `done/`. Ningún lector lo toma por entrada,
  porque `doneFiles` filtra `.md`; en el árbol de tareas `ops tasks sync` lo listaría como ajeno.

**Queda anotado sin caso**, porque ya pasaba antes y no lo empeora este cambio: `dequeue` escribe el hito con
`writeFileSync`, que trunca antes de escribir. Un perdedor por el camino `already` que lo lea justo en ese hueco lo ve
vacío y lo borra con lo que quedara pendiente adentro. La ventana es de microsegundos y no apareció en 90 vueltas. Se
cierra escribiendo a un temporal y con `renameSync`, como `tasks-state.js`.

### Lista de cierre

1. hecho: la reproducción, repetida con el motor de `HEAD` en las dos formas de arriba, y las pruebas en rojo con ese
   motor. La concurrente sale roja por la conducta. La de «escrita en el medio» sale roja con «existe y no cierra
   sumar» una vez que se le agrega a `HEAD` el export de `writeEntry`; sin él, falla porque la función no está.
2. hecho: en la rama `fix/cases-741-751-744`.
3. hecho: rojo antes y verde después.
4. hecho: las mutaciones de arriba, todas en rojo, incluida la que sobrevivía, que ahora tiene su prueba.
5. hecho: el cambio quita la escritura sin candado y la negativa falsa. Las aserciones de ausencia (`doesNotMatch` de
   «existe y no cierra», de «✓» en el perdedor y de «volvé a correr ops done» en el revisor) se vieron en rojo. El antes
   y el después sobre el mismo banco y el mismo script están arriba.
6. hecho: 90 vueltas con cada motor, sin dobles, y lo viejo se fue: 0 dobles escrituras, 0 rechazos falsos, 0 `ENOENT`.
7. no aplica: no depende de un modelo ni de un runner. `ops done` es un comando, y se corrió de verdad.
8. hecho: la medición se repitió con el motor del código final, después del último cambio de código. El contraste
   la volvió a correr, y comprobó con `cmp` que el motor era el del índice.
9. hecho: es justamente lo que coordina dos de cada cosa, y se corrió con dos procesos, en las dos formas.
10. hecho: dependen de `writeEntry` `done` y `closeReviewed`, y los dos manejan el `null`. Del mensaje «existe y no
    cierra» depende la prueba de la entrada ajena, que sigue valiendo. El pedido de cierre de `autobuild` trata «hay una
    entrada que no la cierra» como negativa, y eso sigue siendo cierto. Del temporal en `done/`: `doneFiles` filtra
    `.md`; `check`, `metrics` y `own-files` no lo leen (lectura de la segunda revisión).
11. hecho: cuatro pasadas de revisión independiente; la última, sobre el código final, aprobó sin nada que impida
    entregar. Cada una cambió algo: la primera encontró el `ENOENT` del camino `already` y la ventana del `wx`; la
    segunda, el mensaje que le llegaba también a quien revisa; la tercera, el temporal que quedaba con la entrada
    ajena. La cuarta anotó que nada probaba lo que promete el mensaje de `done`, y la prueba que repite el cierre ahora
    lo comprueba con un WIP que sigue en la tarea.
12. hecho: los comentarios nuevos dicen por qué: los de `writeEntry` (su contrato con el `null` y por qué el rechazo
    va después del `finally`), el enlace, `removed`, `dequeue`, `runAsync` y las pruebas. Los dos solapes que marcaron
    las revisiones se corrigieron: la prueba del revisor apunta a la de «escrita en el medio» en vez de repetir por qué
    corre en otro proceso, y `removed` apunta a `dequeue`. También salió «ni tocar su WIP» de la prueba del revisor,
    que no lo comprueba.
13. hecho: `GIT_CONFIG_GLOBAL=/dev/null GIT_CONFIG_NOSYSTEM=1 CAUCE_SKIP_READ_TRACE=1 npm run ci`, con todo stageado,
    exit 0, y de nuevo después de la prueba del doble.
14. hecho: Resumen, Reproducción y Causa siguen valiendo. El «Fix propuesto» se hizo distinto, con la razón arriba, y
    el «Tradeoffs» se recorrió y encontró el `ENOENT`.
15. hecho: nombra lo corrido con su número, lo que no se preveía y lleva su línea `**Sin probar:**`.
16. hecho: resuelto en 0.127.0, con su entrada en «Corregido» de 0.127.0 en el CHANGELOG.
