---
caso: 762
titulo: un `git push` escrito como dato dentro de un `node -e` frena como push y pide aprobar una línea que no nombra ningún remoto ni rama
estado: resuelto
resuelto-en: 0.128.0
prioridad: baja
version-detectada: 0.127.0
---

# 762 — Un `git push` escrito como dato dentro de un `node -e` frena como push y pide aprobar una línea que no nombra ningún remoto ni rama

**🟢 resuelto en 0.128.0** · detectado en 0.127.0 · prioridad **baja**: es un falso freno que una sesión real sufrió, y se esquiva escribiendo el dato desde un archivo. Lo que no tiene salida es la aprobación que propone.

## Resumen

Escribir la lista `--disallowedTools` de un lanzador (`["Bash(git push:*)", …]`) con un `node -e` frena en
`guard-shell.sh` como si fuera un push. Leer los pushes de adentro de una cadena es una decisión (696 y 697: un
`bash -c '…'` sí los corre), y frenar es la dirección segura, porque un `node -e` también puede lanzar un push. El
defecto está en lo que propone el freno: una línea de aprobación con remoto `:*)` y rama `]))`, que no sirve para
aprobar nada. Además, el mismo texto escrito con `echo` o `printf` pasa, así que la regla no es la misma para todas las
cadenas.

## Reproducción

En una instancia con 0.127.0 instalada (`ops init` + `npm install`), desde su raíz:

```bash
G=node_modules/@ingeniomaps/cauce/automatization/hooks/guard-shell.sh
for c in \
  'node -e '"'"'require("fs").writeFileSync("x.json", JSON.stringify(["Bash(git push:*)"]))'"'"'' \
  'echo "Bash(git push:*)" > x.txt' \
  'printf "%s" '"'"'["Bash(git push:*)","Bash(gh pr merge:*)"]'"'"' > x.json'; do
  printf '%s' "$c" | python3 -c 'import sys,json;print(json.dumps({"tool_name":"Bash","tool_input":{"command":sys.stdin.read()},"cwd":"'"$PWD"'"}))' \
    | CLAUDE_PROJECT_DIR=$PWD bash $G; echo "exit $?"
done
```

## Síntoma

Corrido el 2026-12-21 con 0.127.0:

```
BLOQUEADO: 'git push' publica cambios y requiere una acción humana. No hay una persona en esta sesión que lo conteste por el chat.
Lo aprueba una persona: que pegue ella tal cual en planning/.ops-approval estas líneas:
  push :*) ])) @ $BANCO/ops
El permiso permanente es runner.allowPush en ops.config.json, y lo decide una persona.
exit 2
exit 0          # echo
exit 0          # printf
```

## Causa raíz

- `engine/hooks/push.js:91` (`pushesOf`): los pushes escritos dentro de una cadena se buscan en el texto crudo y llevan
  `quoted`. Es lo que decidieron 696 y 697.
- `engine/hooks/push.js:182` (`destinationsOf`) toma `:*)"]))` como refspec, y `workMessage` (`:323`) arma con eso el
  ítem de aprobación sin comprobar que el remoto y la rama tengan forma de remoto y de rama.
- Sin medir: por qué `echo` y `printf` con el mismo texto pasan. Hay que leerlo antes de arreglar.

## Fix propuesto

No se cambia qué se lee: el freno se queda. Si el destino leído no tiene forma de remoto y de rama, el mensaje no
propone un ítem para `.ops-approval`. Dice «este push no tiene un destino legible; si es texto y no un comando,
escribilo desde un archivo». Y antes de tocar, se establece por qué `echo` y `printf` pasan: si es un hueco, va como
caso propio.

## Tradeoffs

- Es lectura de comandos: se mide contra el motor anterior sobre los comandos reales (AGENTS.md), no afinando a mano.
- Una aprobación que hoy alguien podría pegar y que no aprueba nada deja de ofrecerse. Nada que funcione se pierde.

## Contexto de descubrimiento

Lo sufrió la sesión que adaptó el lanzador de la primera instancia real para el piloto del 745, al escribir la lista
`--disallowedTools` con un `node -e`. Lo esquivó escribiendo el JSON desde un archivo.

## Relacionados

- 696 y 697: por qué se leen los pushes dentro de una cadena.
- 745: el piloto.

## Cierre

Se hizo lo que pedía el caso: no cambia qué se lee ni qué frena, sólo la aprobación que no servía.

Recorrido del caso:

- **Fix propuesto, no ofrecer un ítem sin forma de remoto y rama:** hecho en `workMessage` (`engine/hooks/push.js`,
  `nameable`). La rama sigue las reglas principales de `git check-ref-format` (`UNNAMEABLE`), con `--tags` exento. El remoto puede
  ser una URL o una ruta, aun con espacios o paréntesis, así que lleva una regla más estrecha (`UNREACHABLE`): no puede
  empezar con `:` ni tener controles ni `*?[\`. El ítem se corta en el último espacio, que la rama no puede tener, y la raíz
  en el último ` @ `, porque la rama puede ser `@`. Con el 765, `@` se lee como la rama actual y ya no llega como rama;
  el corte en el último ` @ ` se quedó porque un remoto que es una ruta también puede tenerlo, y la prueba lo fija.
  - El contraste probó 22 nombres contra `git check-ref-format --branch` y encontró cinco que git rechaza y la regla
    dejaba pasar: `x.lock/y`, `a//b`, `a.`, `/a` y `a/b.`. Quedaron cubiertos al saldar lo pendiente, antes de publicar.
    Comparada después con `git check-ref-format` de git 2.53.0 sobre 3.510 nombres generados, ninguno que git rechaza
    pasa la regla (antes, 49). Los 43 que la regla rechaza y git acepta empiezan con `-`, que en `git push` es una
    opción y no una rama.
  - Bordes que anotó la revisión de lo pendiente, sin arreglar porque ninguno lo vive un push de esta máquina: una
    raíz de repo que contiene ` @ ` corta mal y pierde la línea; un remoto con barra invertida o corchete —una ruta de
    Windows, `ssh://[::1]/r`— también la pierde; y `git push origin main:-a` la pierde, aunque `refs/heads/-a` sea válida.
- **Fix propuesto, el mensaje:** cuando había pushes pero no queda ninguna línea, dice que lo que el comando da como
  remoto y rama no tiene forma de remoto y rama, y que si es texto y no un push, se escriba desde un archivo.
- **Fix propuesto, por qué `echo` y `printf` pasan:** medido. No es un hueco: `DATA_ONLY` (`engine/hooks/git-globals.js`)
  lee como dato lo citado de lo que sólo muestra o busca (`sed grep egrep fgrep rg echo printf jq`), y cualquier otro
  programa, `node` incluido, sigue leyéndose como orden. Es el lado que frena (R27), y a propósito. No sale caso.
- **Tradeoffs, medir contra el motor anterior:** hecho, abajo.
- **Tradeoffs, nada que funcione se pierde:** dos revisiones encontraron que sí se perdía.
  - La primera versión aplicaba la regla de git también al remoto y a `--tags`. Así, `git push origin --tags`, un remoto
    URL (`git@github.com:a/b.git`) y una ruta (`../other`) se quedaban sin su línea, aunque pegarla los aprobaba.
  - La segunda le negaba al remoto espacios y paréntesis, y con eso perdía la línea una ruta como `"../my repo(1)"`.
  - El contraste encontró una tercera: `git push origin @` desde una rama que no es la viva. La regla negaba `@`, que
    git acepta, y `fullNameOf` cortaba el ítem `push origin @ @ <raíz>` en el primer ` @ `. Se sacó `@` de la regla y se
    corta en el último ` @ `.
  - Quedó como se describe arriba, y los seis están en la prueba. La segunda revisión probó 34 pushes legítimos: URL
    https, ssh y file, rutas, `--tags`, `--delete`, refspecs, etiquetas, ramas con unicode. Todos ofrecen su línea y,
    pegada, aprueba.
- **Lo que no se preveía:**
  - `git push origin @` publica la rama viva y el guard no lo reconoce, así que pasa con `allowPush`. Es anterior a este
    cambio y no es lo que el caso pide: sale como **caso 765**, escrito en este mismo cambio.
  - Con un destino legible y otro no (`git push origin feat/x feat/a..b`), se ofrece sólo la línea del primero, y
    pegarla no destraba el push. Es un borde: git rechaza `a..b` igual. Queda anotado.
  - La regla no cubre las formas vecinas: `)`, `]` y `{` son válidos en una rama, así que
    `node -e 'x=["Bash(git push origin main)"]'` sigue ofreciendo `push origin main)` y `push origin ]`. Esa línea aprueba, pero aprueba un
    texto que no era un push. Queda como límite conocido: afinar la regla es lo que AGENTS.md pide no hacer sin un
    incidente.

**Probado:**

- **Línea de base:** la prueba nueva, en rojo con el código anterior. Ofrecía `pegue ella tal cual` con el `node -e` del
  caso.
- **Banco real**, el guard instalado `guard-shell.sh` de una sidecar, con los comandos de la reproducción:

  | Comando | Motor de `main` | Motor final |
  |---|---|---|
  | `node -e` con `Bash(git push:*)` | exit 2, `push :*) ])) @ …` | exit 2, «no tiene forma de remoto y rama» |
  | `echo "Bash(git push:*)" > x.txt` | exit 0 | exit 0 |
  | `printf … > x.json` | exit 0 | exit 0 |
  | `git push origin --tags` | exit 2, `push origin --tags @ …` | igual |
  | `git push ../other feat/x` | exit 2, `push ../other feat/x @ …` | igual |

- **Contra los pushes reales** de las transcripciones de esta máquina, en proceso y comparando las líneas ofrecidas con
  los dos motores, sobre el código final: de 778 comandos, 775 iguales. De los tres distintos, uno deja de ofrecer
  `push docs/issues/*.md …`, que salía de un `grep … | xargs` y no aprobaba nada. Los otros dos son sondas de esta misma
  sesión, que dejan de ofrecer `push origin foo.lock`. La segunda revisión lo
  repitió por su cuenta con 475 comandos y llegó a lo mismo: ningún push real pierde su línea. Repetida al saldar lo
  pendiente contra la corrida anterior: 770 iguales. Los ocho distintos son `git push -q` sin rama después de un `cd` a
  otro repo, que toma la rama en la que ese repo está hoy: cambió el repo, no la regla.
- **Mutaciones**, en una copia hecha con `ops copy` que corría en verde, con respaldo y `diff`:
  - Dan rojo diez: ofrecer todas las líneas; no dar el mensaje nuevo; no mirar la rama; no mirar el remoto; aplicarle al
    remoto la regla de la rama; no exentar `--tags`; cortar en el primer espacio; sacar `.lock`; sacar el punto o el guion
    inicial; y cortar la raíz en el primer ` @ `.
  - Sobrevive una: sacar `:` y `*` de la regla de la rama. Es equivalente por las entradas posibles. Una rama con `:` nunca
    llega a `nameable`, porque el refspec se queda con lo de después de los dos puntos. Una con `*`, aunque vaya citada, va
    por lo que expande el shell. Medido con `git push origin 'feat*x'` y `node -e 'x("git push origin a:b:c")'`.
  - Al saldar lo pendiente, cuatro más, las cuatro en rojo: sin la barra inicial, sin la doble barra, sin el punto
    final, y `.lock` sólo al final del nombre.

- **En otros runners** (2026-12-23), con el motor congelado en `849f43d8` y el `node -e` del caso. El guard directo:
  `guard-shell.sh` de Gemini, exit 2; el `hook.js pre-shell` de Antigravity, `decision: deny`; los dos con «no tiene
  forma de remoto y rama». En sesión real, Gemini 0.63.0 pasó el texto entero al modelo en el `functionResponse`
  («Tool execution blocked: BLOQUEADO: …»), y agy 1.5.31 lo mostró como «tool call denied by pre-tool hook: Cauce: …».
  Ninguno ofreció «pegue ella tal cual» ni creó el archivo.

**Sin probar:** Codex, que no se corre en esta máquina; lo reabre una instancia que lo use.

### Lista de cierre

1. hecho: línea de base: la prueba nueva, en rojo con el código anterior; y el banco con el motor de `main`.
2. hecho: rama `fix/cases-759-762`.
3. hecho: la prueba nueva se vio en rojo antes del cambio, y las mutaciones la pusieron en rojo por cada regla.
4. hecho: quince mutaciones en una copia en verde —once del cierre y cuatro al saldar lo pendiente—. Catorce dan rojo;
   la que sobrevive es equivalente y se dice por qué. Todas quedaron restauradas con `diff`.
5. hecho: quita la línea inútil. La prueba afirma su ausencia (`doesNotMatch /pegue ella tal cual/`), y la mutación que
   la devuelve la pone roja. Las líneas que funcionan siguen ofreciéndose: `feat/x`, `--tags`, una URL y tres rutas (`@` pasó al 765).
6. hecho: banco real con el guard instalado, con los dos motores lado a lado.
7. no aplica: no depende de un modelo ni de un sistema externo.
8. hecho: «Probado» enumera el banco, la comparación sobre los pushes reales y las mutaciones; lo que no, está en «Sin
   probar».
9. no aplica: el mensaje es por comando; no coordina entre runners ni raíces.
10. hecho: `nameable` sólo la usa `workMessage`. `CHAT.hold`, el diálogo nativo y `allowPush` no cambian: el sí por chat
    y el diálogo se siguen ofreciendo cuando no hay línea. Las pruebas de chat, runtime, aprobación delegada y
    antigravity siguen en verde.
11. hecho: dos pasadas independientes, con sus hallazgos recorridos en este cierre. La primera encontró que se
    perdían líneas que funcionaban, y lo de `@` en `main`. La segunda encontró la ruta con espacio y no tuvo bloqueos.
    El contraste encontró `@` fuera de `main`, que también perdía su línea, y dos partes de la regla sin prueba.
12. hecho: un comentario nuevo, encima de las dos reglas. Dice por qué el remoto lleva otra regla y por qué se corta en
    el último espacio y en el último ` @ `, y nombra el caso. Y tres en la prueba: el que nombra el caso, el de la rama que
    git no acepta y el de los destinos que no pierden la línea.
13. hecho: `npm run ci` con todo stageado y las variables del job.
14. hecho: este cierre recorre las tres partes del fix, los dos tradeoffs y lo que no se preveía, con el 765 escrito.
15. hecho: lo corrido, lo que no se preveía y la línea «Sin probar».
16. hecho: resuelto en el frontmatter y en el encabezado, `resuelto-en: 0.128.0`, y entrada en el CHANGELOG.
