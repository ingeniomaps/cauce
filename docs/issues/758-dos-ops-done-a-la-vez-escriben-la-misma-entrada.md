---
caso: 758
titulo: dos ops done a la vez sobre la misma tarea escriben los dos o se niegan con un motivo falso
estado: abierto
prioridad: baja
version-detectada: 0.127.0
---

# 758 — Dos `ops done` a la vez sobre la misma tarea escriben los dos o se niegan con un motivo falso

**🔴 abierto** · detectado en 0.127.0 · prioridad **baja**: dos `ops done` lanzados a la vez sobre la misma tarea a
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
