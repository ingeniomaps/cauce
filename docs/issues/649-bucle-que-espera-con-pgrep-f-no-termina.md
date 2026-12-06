---
caso: 649
titulo: un bucle que espera con pgrep -f se encuentra a sí mismo y no termina
estado: resuelto
resuelto-en: 0.125.0
prioridad: media
version-detectada: 0.125.0
---

# 649 — Un bucle que espera con `pgrep -f` se encuentra a sí mismo y no termina

**🟢 resuelto en 0.125.0** · detectado en 0.125.0 · prioridad **media**: es un pedido, no un defecto de algo que Cauce prometa. Una
instancia perdió 4 h 30 min en una corrida desatendida, con la trampa ya escrita en prosa en sus reglas.

## Resumen

Para esperar a que termine una corrida, un agente arma `until ! pgrep -f "<comando>"; do sleep 5; done`. El runner le
pasa el comando entero a un shell como argumento, así que el patrón está en la línea de comando del shell que espera:
`pgrep -f` lo encuentra siempre y el bucle no sale. No hay error ni salida; la sesión queda esperando hasta su tope.

Ningún guard de Cauce lo mira.

## Reproducción

Desde una sesión de Claude Code, con un patrón que no corre en ningún lado:

    if pgrep -f "qqz-otro-patron-9917" >/dev/null; then echo "se encuentra"; else echo "no se encuentra"; fi
    if pgrep -f "[q]qz-otro-patron-9917" >/dev/null; then echo "se encuentra"; else echo "no se encuentra"; fi

Y el bucle, por la entrada del grupo de shell:

    echo '{"cwd":"<repo>","tool_name":"Bash","tool_input":{"command":"until ! pgrep -f \"npm run ci\" >/dev/null; do sleep 5; done"}}' \
      | bash automatization/hooks/guard-shell.sh; echo "exit=$?"

## Síntoma

    se encuentra
    no se encuentra

Medido el 2026-12-06 en Claude Code, con procps-ng 4.0.4. El guard devuelve `exit=0`: el bucle pasa.

## Causa raíz

No hay código que lo cause: `grep -rn pgrep engine automatization template` no devuelve nada. Es una forma de
comando que ningún guard de `pre-shell` (`engine/hooks/run.js`, `hookGroups`) reconoce.

## Fix propuesto

Un guard `wait-loop` en el grupo `pre-shell`: frena un `while` o `until` en posición de comando cuya condición, hasta
su `do`, llama a `pgrep` con `-f` o `--full`. Pasa `pgrep` sin `-f` y el patrón que no coincide con su propio texto:
una clase entre corchetes (`[n]pm run ci`), un ancla (`^`, `$`), el exacto de `-x`, o una variable, que en la línea de
comando va sin expandir. El bloqueo dice las salidas: segundo plano del runner, espera por PID, o el corchete.

No lleva aprobación: las formas que sí terminan pasan solas, y la que queda no termina.

## Tradeoffs

- **Lee comandos**, que es la superficie cara. Es una sola forma, con incidente medido, y decide sólo para frenar.
- **Falso freno**: el texto de un bucle así dentro de comillas y después de un `;` —un mensaje de commit que lo cite
  entero— se frena. La salida es sacarlo del comando.
- **No ve** el bucle dentro de `bash -c '…'`, de un script ni de un heredoc, ni el `pgrep -f` que está en el cuerpo
  del bucle y no en su condición.
- **La exención mira todos los argumentos del `pgrep`**, no sólo el patrón: un `$`, un `^` o un `-x` en cualquiera
  lo deja pasar, y también una variable asignada en el mismo comando, que sí queda en la línea con su valor. Esos
  bucles cuelgan como antes de que existiera el guard.
- **Otros runners**: el mecanismo está medido en Claude Code. En uno que no pase el comando como argumento, el freno
  cuesta reescribir la espera y no evita nada.

## Contexto de descubrimiento

Auditoría de una instancia sidecar: tiene su propio guard para esto, escrito después del incidente. La misma forma
está anotada en la memoria de trabajo de este repositorio como causa de esperas colgadas.

## Relacionados

- 232: el otro guard de `pre-shell` que cuida la máquina y no los datos.
- 464 a 479: lo que cuesta leer comandos, y por qué éste no intenta más.

## Cierre

**Fix propuesto.** Se hizo: guard `wait-loop` en `engine/hooks/wait-loop.js`, registrado en `guards`, `hookGroups`
y `hookMetadata` de `engine/hooks/run.js`, con su shim y su renglón en el README de hooks. Se hizo distinto en una
cosa: además del corchete pasan el patrón anclado, el exacto de `-x` y la variable. La revisión independiente midió
que ninguno se encuentra a sí mismo, y frenarlos era un falso freno sin salida.

**Tradeoffs.** Leer comandos: se quedó en una forma. El falso freno entre comillas se confirmó y queda declarado. Lo
que no ve quedó ampliado con lo que la revisión halló: el `pgrep -f` en el cuerpo del bucle, y que la exención mira
todos los argumentos. Otros runners: sin medir, queda en «Sin probar».

**Lo que anotó la revisión y se decidió que no.** Un renglón de `wait-loop` en `template/planning/OPERATING.md`: el
bloqueo ya dice las salidas, y una línea ahí baja a todas las instancias.

**Lo que el enunciado no preveía.** La frase «no hay un caso en que ese bucle sirva» era falsa y se corrigió. Y la
exención por `$`, `^` o `-x` en cualquier argumento deja pasar bucles que cuelgan; se decidió no angostarla, porque es
volver a leer el patrón dentro del comando, y lo que pasa queda como antes de existir el guard.

**Qué se corrió.**

- `pgrep -f` real con un patrón que no corre en ningún lado: plano «se encuentra»; con corchete, con `^`, con `$` y
  con `-xf` «no se encuentra».
- Por la entrada real, `guard-shell.sh`, el bucle del incidente: con el motor de `main` `exit=0`, con la rama `exit=2`
  y el mensaje con las salidas; `while kill -0 …` `exit=0`.
- Seis mutaciones en una copia, las seis rojas: sin exigir `-f`, sin la salida del corchete, sin posición de comando
  —ésta sobrevivió hasta que se sumó el caso del `echo`—, guard apagado, sin la salida del ancla, sin la de `-x`.
- La revisión independiente corrió 25 y después 21 comandos contra el guard y contra `pgrep` real.

**Sin probar:** Codex, Gemini y Antigravity: que pasen el comando al shell como argumento es una hipótesis. Una sesión
real de agente topándose con el bloqueo.

### Lista de cierre

1. hecho: el bucle del incidente por `guard-shell.sh` con el motor de `main`, `exit=0`.
2. hecho: rama `feat/instance-audit-defects`.
3. hecho: sin el guard la prueba no puede correr; el rojo se vio con el guard apagado por mutación, y verde con él.
4. hecho: seis mutaciones en una copia, las seis rojas; la que sobrevivió sumó un caso.
5. no aplica: agrega un freno, no quita nada.
6. hecho: sonda por el script real del grupo de shell y `pgrep` real, sin dobles.
7. hecho: medido en Claude Code, que es el runner del incidente; los otros runners van en «Sin probar» porque el caso no pide correrlos.
8. hecho: corrieron cinco formas que frena y once que pasan; no corrió una sesión de agente. La sonda real se repitió después del último cambio.
9. no aplica: no coordina nada.
10. hecho: lo que enumera guards —`hookGroups`, `hookMetadata`, el README de hooks, `automation:check` (34 guards)— quedó al día; las pruebas de cableado pasan.
11. hecho: dos pasadas de revisión independiente; la segunda sin nada que impida entregar. Después sólo cambiaron dos nombres de constantes y se quitó un export sin uso; el contraste del cierre repitió las seis mutaciones sobre esa versión, las seis rojas.
12. hecho: pasada de comentarios sobre el diff.
13. hecho: `npm run ci` con este caso ya marcado resuelto y lo nuevo stageado, 2614 de 2614, exit 0.
14. hecho: recorre el Fix propuesto y los Tradeoffs, y lo que la revisión corrigió del propio caso.
15. hecho: nombra lo corrido con su salida y lleva `**Sin probar:**`.
16. hecho: `resuelto` con `resuelto-en: 0.125.0` en los dos lugares; entrada en «Agregado» de 0.125.0.
