---
caso: 765
titulo: `git push origin @` publica la rama viva y el guard no la reconoce, así que `allowPush` la deja pasar
estado: resuelto
resuelto-en: 0.128.0
prioridad: alta
version-detectada: 0.127.0
---

# 765 — `git push origin @` publica la rama viva y el guard no la reconoce, así que `allowPush` la deja pasar

**🟢 resuelto en 0.128.0** · detectado en 0.127.0 · prioridad **alta**: abre la rama viva a un push sin confirmar, que es lo que
`pushToLiveBranches` existe para cerrar. Nadie lo sufrió todavía; lo encontró la revisión del 762.

## Resumen

Para git, `@` sola es `HEAD`. El guard de push resuelve `HEAD` a la rama actual, pero no `@`. Por eso, desde `main`, con
`runner.allowPush: true` y sin `pushToLiveBranches`, `git push origin HEAD` y `git push origin main` frenan como push a
la rama viva, y `git push origin @` pasa y publica `main`.

## Reproducción

```bash
node -e '
const { pushRoot } = require("./test/support/hooks-harness")
const { execute } = require("./engine/hooks/run")
const { execFileSync } = require("node:child_process")
const root = pushRoot("ops-probe-at-", { allowPush: true })
execFileSync("git", ["init", "-q", "-b", "main", root])
execFileSync("git", ["-C", root, "-c", "user.name=t", "-c", "user.email=t@t", "commit", "-q", "--allow-empty", "-m", "x"])
for (const command of ["git push origin HEAD", "git push origin @", "git push origin main"]) {
  let r; try { execute("destructive", { cwd: root, tool_input: { command } }); r = "PASA" }
  catch (e) { r = "FRENA: " + String(e.message).split("\n")[0].slice(0, 60) }
  console.log(command, "=>", r)
}'
```

Y lo que hace git (2.53.0), contra un remoto local:

```bash
git init -q --bare remote.git && git init -q -b main work
git -C work -c user.name=t -c user.email=t@t commit -q --allow-empty -m x
git -C work remote add origin "$PWD/remote.git" && git -C work push origin @
```

## Síntoma

Corrido el 2026-12-21 con el motor de la rama `fix/cases-759-762` (el código de `refspecOf` es el mismo que en 0.127.0):

```
git push origin HEAD => FRENA: 'git push' publica cambios en main, la rama viva —origin main
git push origin @ => PASA
git push origin main => FRENA: 'git push' publica cambios en main, la rama viva —origin main
```

y git:

```
 * [new branch]      HEAD -> main
```

## Causa raíz

`engine/hooks/push.js:230` (`refspecOf`): `one(remote, destination === 'HEAD' ? current : destination)`. `@` no se
resuelve a la rama actual, así que el ítem queda `push origin @`, y `@` no es ninguna rama viva.

## Fix propuesto

Resolver `@` igual que `HEAD` como destino del refspec, y probarlo desde `main` con `allowPush`, viendo el rojo antes.
Antes, revisar si hay otros lugares que comparan con `'HEAD'` (`@:x` como origen ya funciona: el destino es `x`).

## Tradeoffs

- Es lectura de comandos: se mide contra el motor anterior sobre los pushes reales (AGENTS.md). Debería cambiar sólo
  los que escriben `@` como destino.

## Contexto de descubrimiento

La primera revisión del 762 notó que `git push origin @` armaba el ítem `push origin @`. Se comprobó con el guard y con
git el 2026-12-21.

## Relacionados

- 762: donde apareció.

## Cierre

Se hizo lo que pedía el caso, y una forma vecina que encontró la revisión: `git push origin heads/main`.

Recorrido del caso:

- **Fix propuesto, resolver `@` igual que `HEAD`:** hecho en `refspecOf` (`engine/hooks/push.js`). Un destino `@` se lee
  como la rama actual, así que `@`, `"@"`, `\@`, `@:@`, `@:main` y `@:refs/heads/main` frenan desde `main` como
  `HEAD`. `+@` ya frenaba por la regla de force.
- **Fix propuesto, otros lugares que comparan con `'HEAD'`:** revisados. `engine/hooks/runtime.js` (`gitTouched`) compara
  el origen de `checkout` y `restore` con `'HEAD'`; ahí `@` cuenta como un commit ajeno, que es la dirección que mira de
  más, no la que deja pasar. No se toca: la memoria del proyecto pide no pulir la lectura de comandos sin un freno falso
  sufrido.
- **Tradeoff, medir contra el motor anterior:** hecho. Sobre los 778 pushes reales de las transcripciones de esta
  máquina, en proceso y con los dos motores corridos uno detrás del otro: ninguno cambia, tampoco después de la
  corrección del contraste. Ninguno escribía `@` ni `heads/` como destino.
- **Lo que no se preveía:**
  - `git push origin heads/main` y `git push origin HEAD:heads/main`: git completa `heads/main` a `refs/heads/main`,
    como origen y también como destino si el remoto ya tiene `main`, y publica `main` desde cualquier rama (verificado
    con git 2.53.0 contra un remoto local: `HEAD -> main`). El guard lo leía como una rama de trabajo. Mismo hueco,
    misma función: se arregla acá, quitando `heads/` igual que `refs/heads/`. Si el remoto todavía no tiene esa rama,
    git crea `refs/heads/heads/x` y el guard frena de más, en la dirección segura.
  - El primer arreglo quitaba `heads/` sólo sin `:`, porque se midió con un remoto vacío, donde `HEAD:heads/main` crea
    otra rama. El contraste lo repitió con un remoto que ya tenía `main` y vio que publica `main`; la prueba fijaba
    como correcto un push que publica la rama viva. Se corrigió el código, la prueba y este cierre.
  - El 762 cortaba la raíz del ítem en el último ` @ ` porque la rama podía ser `@`. Con este cambio `@` ya no llega como
    rama, y la mutación que corta en el primero sobrevivía. El corte se quedó porque un remoto que es una ruta también
    puede tener ` @ `; la prueba del 762 lo fija con `"../a @ b"`, y el comentario dice esa razón.
  - Frena de más, en la dirección segura: `@:refs/heads/@` y `HEAD:refs/heads/@`, que git publica como una rama llamada
    `@`. Raro y sin daño; queda anotado.

**Probado:**

- **Línea de base:** la prueba nueva, en rojo con el motor anterior en las dos partes (`@` y `heads/main`).
- **Banco real**, el guard de shell instalado en un repo en `main` con `allowPush` y sin `pushToLiveBranches`, con el
  paquete de 0.127.0 y el armado con `npm pack` del árbol final:

  | comando | 0.127.0 | final |
  |---|---|---|
  | `git push origin feat/x` | exit 0 | exit 0 |
  | `git push origin heads/main` | exit 0 | exit 2, rama viva |
  | `git push origin HEAD:heads/main` | exit 0 | exit 2, rama viva |
  | `git push origin HEAD` | exit 2, rama viva | igual |
  | `git push origin @` | exit 0 | exit 2, rama viva |
  | `git push origin @:@` | exit 0 | exit 2, rama viva |
  | `git push origin main` | exit 2, rama viva | igual |

  Y git sin guard, desde `main`: `git push origin @` publica `* [new branch] HEAD -> main`.
- **Revisión independiente**, con git real y el guard en proceso sobre unas 40 formas: `@` en cada posición, `@{u}`,
  `@{push}`, `@{0}`, `HEAD:HEAD`, `head`, `ORIG_HEAD`, `--repo`, sin remoto. Las que publican `main` frenan; las demás
  git las rechaza o publican otra rama. De ahí salió `heads/main`.
- **Mutaciones**, con respaldo y `diff`, las cuatro en rojo: sacar `@`, sacar `heads/` sin `:`, sacar `heads/` con
  `:` (volver al primer arreglo), y cortar la raíz en el primer ` @ `. Tres corrieron en una copia hecha con `ops copy`
  que corría en verde. La de `heads/` con `:` corrió en el árbol, con respaldo y `diff`, y no en una copia como pide
  R23: es una mutación que apaga una parte de la defensa, y el árbol quedó igual al respaldo. La segunda pasada del
  contraste la repitió en una copia: rojo.

**Sin probar:** nada de lo que el caso enumera.

### Lista de cierre

1. hecho: línea de base: la prueba nueva en rojo con el motor anterior, y el banco con 0.127.0.
2. hecho: rama `fix/cases-759-762`, la de la tanda que todavía no salió, para que entre en 0.128.0.
3. hecho: la prueba nueva se vio en rojo antes del cambio, en sus dos partes, y está en verde.
4. hecho: cuatro mutaciones, las cuatro en rojo en una copia en verde (una corrió además en el árbol, dicho en
   «Probado»). Restauradas con `diff`.
5. no aplica: no quita nada; agrega formas a lo que ya frenaba. Lo que sigue pasando, `feat/x` desde otra rama, está en
   la prueba.
6. hecho: banco real con el guard instalado y los dos motores lado a lado, más el push real de git.
7. no aplica: no depende de un modelo ni de un sistema externo.
8. hecho: «Probado» enumera la base, el banco, la revisión y las mutaciones.
9. no aplica: se decide por comando; no coordina entre runners ni raíces.
10. hecho: lo que dependía de que `@` llegara como rama —el corte del 762 en el último ` @ `— se revisó, y su razón
    se corrigió en el comentario y en el cierre del 762. `runtime.js` se revisó y no depende de esto.
11. hecho: una revisión independiente, con git real, encontró `heads/main`, arreglado acá. El contraste encontró que
    el arreglo de `heads/` dejaba pasar `HEAD:heads/main` con un remoto que ya tiene `main`; corregido, y su segunda
    pasada sobre la corrección no encontró bloqueos.
12. hecho: dos comentarios nuevos en `refspecOf`, uno por forma, y uno corregido en `nameable`. Dicen el porqué que el
    código no dice: que `@` es `HEAD` para git, y que git completa `heads/x` si la rama existe y si no frena de más.
13. hecho: `npm run ci` con todo stageado y las variables del job.
14. hecho: este cierre recorre las dos partes del fix, el tradeoff y lo que no se preveía.
15. hecho: lo corrido, lo que no se preveía y la línea «Sin probar».
16. hecho: resuelto en el frontmatter y en el encabezado, `resuelto-en: 0.128.0`, y entrada en el CHANGELOG.
