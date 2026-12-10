---
caso: 699
titulo: el mensaje de un push que expande el shell ofrece salidas que no lo destraban
estado: resuelto
prioridad: baja
version-detectada: 0.125.0
resuelto-en: 0.125.0
---

# 699 — El mensaje de un push que expande el shell ofrece salidas que no lo destraban

**🟢 resuelto en 0.125.0** · detectado en 0.125.0 · prioridad **baja**: el freno es correcto, y el mensaje le dice al agente que
`main` «puede ser» la rama viva, que la persona lo destraba nombrando el remoto y la rama, y que pegue una línea que
deja frenado al resto. El agente sigue esas salidas y vuelve a frenar.

## Resumen

`liveMessage` y `workMessage` (`engine/hooks/push.js:233` y `:259`) suman al mensaje de la rama viva lo que expande el
shell (caso 692) sin separar las dos cosas:

- Con `$B main`, «origin $B, que expande el shell, main, que puede ser la rama viva»: `main` lo es.
- Sin persona, ofrecen `runner.pushToLiveBranches` y pegar `push origin main`. Con eso `main` pasa y `$B` sigue
  frenado, porque lo que expande el shell no se aprueba con una línea.
- Con persona, «A una rama de trabajo también pasa si lo pide nombrando el remoto y la rama», cuando ningún destino de
  este push se destraba así: los vivos y los que expande el shell piden el sí de la persona.

## Reproducción

`run.js pre-shell`, banco `sidecar` con `allowPush`, desde `app` en `feat/x`, motor `eb5582f5`. Sin mensaje de la
persona en la sesión:

    $ B=feat/x; git push origin $B main
    BLOQUEADO: 'git push' publica cambios en origin $B, que expande el shell, main, que puede ser la rama viva —origin $B
    de app, origin main de app—, y requiere una acción humana que acá no se confirma por el chat ni con un clic: no hay una
    persona en esta sesión que lo conteste. Decile a la persona qué se frenó y esperá. También lo da ella nombrando la
    rama en runner.pushToLiveBranches de ops.config.json, que la deja como una rama de trabajo, o pegando ella tal cual
    en …/ops/planning/.ops-approval estas líneas:
      push origin main @ …/app

Con un `prompt` de la persona antes, en la misma sesión:

    $ B=feat/x; git push origin $B
    BLOQUEADO: 'git push' publica cambios en origin $B, que expande el shell, que puede ser la rama viva —origin $B de
    app—, y requiere una acción humana. Decile a la persona qué se frenó y pedile que lo confirme con sus palabras: si lo
    que contesta es un sí, reintentá el mismo push y pasa; si duda, pregunta o dice que no, no reintentes. A una rama de
    trabajo también pasa si lo pide nombrando el remoto y la rama, como «subí feat/x a origin». Sin remoto y rama que se
    puedan leer del comando no hay línea que aprobar: nombralos.
    El permiso permanente para la rama viva es nombrarla en runner.pushToLiveBranches de ops.config.json, y lo decide una
    persona.

## Causa raíz

`engine/hooks/push.js:235-248`: un solo `names` y un solo «que puede ser» para todos los destinos, y la salida de
`pushToLiveBranches` y las líneas para pegar en cuanto hay uno que no expande. `push.js:271`: la frase de la orden por
el chat va siempre. Y el permiso permanente nombra `pushToLiveBranches` también cuando ningún destino se puede nombrar
ahí.

## Fix propuesto

- Nombrar aparte la rama viva («main, la rama viva») y lo que expande el shell («origin $B, que expande el shell y puede
  ser la rama viva»).
- Cuando hay algo que expande el shell, decir su salida —escribir la rama tal cual— junto a la de los demás.
- La frase de la orden por el chat, sólo si algún destino se destraba así.
- El permiso permanente, sólo el que corresponde a lo que se frenó: ninguno para lo que expande el shell.

## Tradeoffs

- **Sólo cambia el texto**: ningún push pasa a pasar ni a frenar. Se comprueba con el motor anterior sobre los pushes
  reales, comparando el veredicto.
- **Las pruebas que miran el texto** se ajustan a la frase nueva.

## Contexto de descubrimiento

Las revisiones del caso 692 lo anotaron en su cierre.

## Relacionados

692 (los nombres que expande el shell), 522 (la rama viva que se confirma).

## Cierre

- **Nombrar aparte la rama viva y lo que expande el shell:** se hizo, con `liveNames`.
- **Decir la salida de lo que expande el shell:** se hizo: «se reintenta escribiendo el remoto y la rama tal cual, y ahí
  se decide como cualquier push». La primera versión decía «sale», y la primera revisión marcó que sin `allowPush` el
  push reescrito vuelve a frenar.
- **La frase de la orden por el chat, sólo si algún destino se destraba así:** se hizo.
- **El permiso permanente que corresponde:** se hizo; ninguno para lo que expande el shell.
- **Tradeoff, sólo cambia el texto:** se comprobó, abajo.
- **Tradeoff, las pruebas que miran el texto:** se ajustaron la del 692 y una de `push-live.test.js`.

Lo que el enunciado no preveía:

- **`--all`** tenía el mismo defecto: decía «todas las ramas, la rama viva» y ofrecía `pushToLiveBranches`, que no lo
  destraba porque `push-destination.js` lo deja siempre en `unlisted`. Lo anotó la segunda revisión como previo; entró
  acá porque es el mismo defecto: dice «entre ellas la rama viva» y ofrece publicar rama por rama.
- **`git push $c`** decía «publica cambios en undefined» y la misma salida dos veces, una del motivo y otra del
  mensaje. Ahora dice «un destino que el comando no nombra», y la salida, una vez.
- **`--all` con una rama viva escrita** (`git push origin --all main`) ofrecía sólo lo que destraba `main`. Lo encontró la
  cuarta revisión; ahora agrega que todas las ramas se reintentan rama por rama.

Lo que la quinta revisión halló y ya pasaba con el motor anterior: con `--all main`, la línea para pegar y
`pushToLiveBranches` destraban `main` y no el `--all`, aunque la frase nueva lo dice; un comodín como `"feat/*"` se nombra
como «todas las ramas», porque el 692 lo lee como `--all`; y con `feat $B` sin `allowPush`, el permiso permanente que se
ofrece es `allowPush`, que cubre `feat` y no `$B`, aunque la frase de al lado dice que lo que expande el shell no tiene
ninguno. Ninguno deja pasar nada, y no salen como caso propio.

Probado:

- **Por la entrada real del hook** (`run.js pre-shell`, banco `sidecar` con `allowPush`, desde `app` en `feat/x`), motor
  `eb5582f5` contra final, sobre treinta y un comandos: ninguno cambia de veredicto por este caso —los nueve que cambian son de los
  casos 696 a 698—; `$B main`, `$B` y `--all` cambian el mensaje como dice
  arriba.
- **Con una persona en el chat**, por `run.js` en el mismo banco (`prompt` y después `pre-shell`, en la misma sesión,
  con los dos motores; lo corrió el contraste del cierre): con `$B` solo ya no aparece «nombrando el remoto y la rama»
  ni el permiso permanente, y el sí destraba `$B`, `$B feat/y` y `$B main`. Que con `$B feat/y` la frase sí aparezca
  por `feat/y` lo sostiene la prueba en proceso, sin `allowPush`: en el banco, con `allowPush`, `feat/y` ya pasa.
- **Contra los pushes reales** de las sesiones de esta máquina (880 comandos, en proceso, con `allowPush` y sin él):
  ninguno cambia de veredicto. Cambian 64 mensajes y ninguno dice «undefined».
- **Rojo y mutaciones:** las pruebas de `push-reading.test.js` que tocan los casos 692 y 696 a 699 fallan con el motor
  anterior (cinco de nueve) y pasan con el nuevo. Sobre el código final, en una copia verde, 27 mutaciones de lo que los
  casos cuidan las ponen rojas.
- **`npm run ci`**, con todo stageado y sin configuración global de git: exit 0, 2777 pruebas.

**Sin probar:** que un agente siga la salida nueva: no se corrió un modelo. Lo que el caso pide, que cada salida
ofrecida destrabe, se midió por el hook.

### Lista de cierre

1. hecho: línea de base: `run.js` con el motor `eb5582f5` sobre el banco `sidecar`, sin persona y con ella, la segunda
   por el contraste del cierre.
2. hecho: rama `fix/human-action-for-a-team`, la de la tanda.
3. hecho: `el mensaje separa la rama viva de lo que expande el shell`, roja con el motor anterior y verde.
4. hecho: las mutaciones de cada salida, del orden de los lugares, del permiso permanente, del `--all` y de la salida
   repetida y del `--all` con `main`, rojas en una copia verde.
5. hecho: cambia lo que el mensaje ofrece: los mensajes de los 880 pushes reales con los dos motores, lado a lado, y
   aserciones de ausencia de `pushToLiveBranches`, «nombralos» y el permiso permanente donde no destraban.
6. hecho: `run.js pre-shell` sobre el banco `sidecar` sin persona, y con un `prompt` antes en la corrida del contraste.
7. no aplica: el mensaje lo lee un modelo, pero lo que se cambió es que cada salida ofrecida destrabe, y eso se midió
   corriendo cada una por el hook.
8. hecho: «Probado» dice qué corrió con cada motor, después del último cambio al código.
9. no aplica: no coordina runners, raíces ni ramas.
10. hecho: las pruebas que miraban el texto viejo, la del 692 y `push-live.test.js`, se ajustaron.
11. hecho: cinco pasadas independientes, cada una sobre lo que cambió la anterior. Las tres primeras dejaron sus
    sondas en `rev/`, la cuarta en `rv696/` y la quinta en `rv/`, todas en el scratchpad de la sesión; la quinta, sobre el
    código final, sin nada que impida entregar. La segunda comprobó cada combinación con persona y sin ella; la cuarta, 162 combinaciones de
    `--all` con los dos motores, con veredictos idénticos.
12. hecho: los comentarios de `liveNames`, `WRITTEN`, `also` y `workMessage`.
13. hecho: `npm run ci` exit 0 con todo stageado y `GIT_CONFIG_GLOBAL=/dev/null GIT_CONFIG_NOSYSTEM=1`.
14. hecho: este cierre recorre el fix y los tradeoffs.
15. hecho: lo corrido, lo que no se preveía y la línea «Sin probar».
16. hecho: resuelto en el frontmatter y el encabezado, `resuelto-en: 0.125.0`, y la entrada en el CHANGELOG.
