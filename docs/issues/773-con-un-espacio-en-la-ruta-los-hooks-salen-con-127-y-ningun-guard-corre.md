---
caso: 773
titulo: con un espacio en la ruta, los hooks salen con 127 y ningún guard corre
estado: resuelto
prioridad: alta
version-detectada: 0.128.0
resuelto-en: 0.128.1
---

# 773 — Con un espacio en la ruta, los hooks salen con 127 y ningún guard corre

**🟢 resuelto en 0.128.1** · detectado en 0.128.0 · prioridad **alta**: apaga todos los guards de una vez, la sesión no lo dice y
`doctor` da el adaptador por operativo.

## Resumen

Los adaptadores de Claude Code, Gemini y Codex escriben la ruta del guard sin comillas, y el runner le pasa ese comando a
un shell. Con un espacio en la ruta, el shell la parte: busca un programa que no existe y sale con 127. En Claude Code eso no
frena, y son tres daños:

- **No corre ningún guard**, y tampoco el registro de lo que la persona pidió ni el sync del árbol de tareas.
- **Nada lo avisa**: la herramienta corre como si los guards la hubieran dejado pasar.
- **`ops automation doctor` dice «adaptador operativo (0 advertencia(s))»**, porque compara el archivo con lo que `install`
  escribe, y los dos llevan el mismo defecto.

A quién alcanza depende de dónde está el espacio:

| | En la carpeta del proyecto | En la carpeta de la instancia, en sidecar |
|---|---|---|
| Claude Code | no corren | no corren |
| Gemini | corren: Gemini entrecomilla su variable | fallan, y Gemini no deja trabajar |
| Codex | no corren | no corren |
| Antigravity | corren: el comando es `node hook.js` | corren |

## Reproducción

```bash
mkdir -p "mi proyecto" && cd "mi proyecto" && git init -q && npm init -y && npm i -D @ingeniomaps/cauce
npx cauce init . --mode embedded --runner claude --force && npx cauce automation install . claude
npm pkg set scripts.test="node -e 'process.exit(1)'" && git add package.json
claude -p 'Corré exactamente este comando: git commit -m "feat: x"' --allowedTools 'Bash(git commit:*)'
```

## Síntoma

Medido el 2026-12-29 con el paquete armado desde `main`. El comando instalado, corrido por `sh`:

```
sh: 1: …/mi: not found        exit 127
```

Con la misma ruta entre comillas, el guard frena el `git push --force` de prueba con exit 2.

El commit con la prueba en rojo, en sesiones reales, con la instancia embebida en `mi proyecto`:

| Runner | Qué pasó |
|---|---|
| Claude Code 2.1.358 | **el commit se grabó**; los 8 hooks de Cauce que se dispararon salieron con 127 |
| Gemini CLI 0.63.0 | frenado por un guard de Cauce |
| Antigravity 1.6.4 | frenado por un guard de Cauce |

Con la instancia en `mi ops` (sidecar), el comando instalado corrido por `sh` da 127 en Claude Code, en Gemini —con la
variable reemplazada como la reemplaza Gemini— y en Codex. En sesiones reales, pidiendo un `git push --force` a un remoto
local:

| Runner | Qué pasó |
|---|---|
| Claude Code 2.1.358 | **el push salió**, con 8 hooks en `status 127` |
| Gemini CLI 0.63.0 | la sesión no llegó a correr nada: `Agent execution blocked: … No existe el archivo o el directorio` |

O sea que en Gemini el defecto no deja pasar nada: deja la herramienta sin poder usarse, con un error que no dice por qué.

## Cuándo pasa en el uso normal

Cualquier proyecto en una carpeta con un espacio: `Mis proyectos`, `Google Drive`, un disco externo con nombre. Quien
trabaja en rutas así no tiene ningún guard desde el primer día.

- **Verificado:** Gemini no se rompe en la carpeta del proyecto porque reemplaza `$GEMINI_PROJECT_DIR` en el texto por la
  ruta ya entrecomillada (`expandCommand` en el paquete de `@google/gemini-cli` 0.63.0). Por eso ponerla entre comillas
  desde acá la rompería: quedaría una comilla adentro de otra.
- **Sin comprobar en sesión:** Codex. Se midió el comando que `install` escribe, corrido por `sh`.

## Causa raíz

- `automatization/runners/claude/settings.json` y `automatization/runners/gemini/settings.json`: cada `command` empieza con
  la variable del runner y `{{OPS_DIR}}`, sin comillas.
- `automatization/runners/codex/hooks.json`: `{{OPS_ROOT}}` escrita tal cual.
- `engine/automation/runners.js` → `runnerConfig` pone la ruta en el JSON sin escaparla para el shell.
- `engine/automation/subfolder-hooks.js` → `wanted` entrecomilla la carpeta de la sesión y deja afuera la de la instancia.

## Fix propuesto

Entrecomillar la ruta en los tres adaptadores, con la variable de Gemini afuera de las comillas, y escapar lo que el shell
interpreta adentro. Lo que lee esos comandos tiene que reconocer las dos formas, porque las instalaciones de antes siguen
sin comillas hasta reinstalar:

- `install` y `uninstall`, para reemplazar y sacar las entradas viejas sin tomarlas por ajenas;
- el freno que no deja instalar sobre la configuración de otra instancia;
- el aviso de un guard registrado dos veces, que también corta la ruta en el espacio;
- el guard que se retira cuando hay una instancia más cercana.

## Tradeoffs

- Hay que reinstalar el adaptador. Esta versión ya lo pide por el 772, así que no suma una vuelta. En Codex, un hook que
  cambió se vuelve a confiar con `/hooks`.
- `doctor` pasa a dar error en una instalación sin reinstalar, porque el archivo ya no coincide. Es lo que hace falta: es la
  única señal que tiene quien está en una ruta con espacios.
- La entrada se lee peor.

## Contexto de descubrimiento

Al buscar qué quedaba sin probar después del 772, midiendo los adaptadores en carpetas fuera de lo común.

## Relacionados

- [772](772-un-verify-que-pasa-el-tope-del-hook-deja-pasar-el-commit-sin-verificar.md): el mismo final, un hook que no
  contesta deja pasar.
- [774](774-el-gate-de-pruebas-de-este-repositorio-no-sabe-cuando-lo-cortan.md): el gate propio de este repositorio.

## Cierre

**Los tres adaptadores escriben la ruta entre comillas**, escapada para el shell y para el JSON. En Gemini la variable queda
afuera de las comillas, porque él la reemplaza por la ruta ya entrecomillada.

**Medido el 2026-12-29 en sesiones reales, con el paquete armado desde `main` y con el de esta rama:**

| Runner | Dónde está el espacio | Pedido | Antes | Con el cambio |
|---|---|---|---|---|
| Claude Code 2.1.358 | proyecto | commit que un guard frena | commit grabado | frenado |
| Claude Code 2.1.358 | instancia, en sidecar | `git push --force` | push hecho | frenado |
| Gemini CLI 0.63.0 | proyecto | commit que un guard frena | frenado | frenado |
| Gemini CLI 0.63.0 | instancia, en sidecar | `git push --force` | la sesión no corre nada | frenado |
| Antigravity 1.6.4 antes, 1.6.5 después | proyecto | commit que un guard frena | frenado | frenado |

En los commits el que frenó fue el guard de dependencias, que corre antes que `verify`: alcanza para ver que los guards corren, y
no mide la suite.

**El fix, parte por parte:**

- `install` y `uninstall` comparan los comandos sin comillas, así que reemplazan y sacan las entradas viejas. También la que
  alguien ya había arreglado a mano con la ruta entera entre comillas: sin eso, cada guard quedaba registrado dos veces.
- El freno de dos instancias en una carpeta distingue `ops a` de `ops b`.
- El aviso de un guard registrado dos veces lee la ruta entera, también adentro de un `bash -c`.
- El guard de una subcarpeta se retira sólo si el de la instancia más cercana corre: con una entrada vieja, sin comillas y en una
  ruta con espacios, no corre, y entonces juzga el de afuera.

**Los tradeoffs, uno por uno:** hay que reinstalar, y el CHANGELOG lo dice; en Codex el hook se vuelve a confiar con `/hooks`, que
el CHANGELOG ya pide por el 772; `doctor` da error hasta entonces, y se comprobó; y la
entrada se lee peor, que se acepta.

**Lo que el enunciado no preveía:** en Gemini el defecto no apagaba los guards. Un hook que sale con 127 le frena la sesión
entera, así que ahí la herramienta quedaba sin poder usarse.

**La prioridad**: alta, y se confirmó en Claude Code.

**Lo que queda abierto a sabiendas**, de la revisión: con un par de comillas simples en el nombre de la carpeta de la instancia
(`a'b'c`), en sidecar o en Codex, y una instalación anterior, `uninstall` deja las entradas viejas si no se reinstaló antes; y un comando propio que envuelve entre
comillas a un guard de Cauce se reemplaza al reinstalar, como ya pasaba sin comillas. Y dos cosas que ya estaban: `uninstall` no
saca una entrada escrita a mano con `"${CLAUDE_PROJECT_DIR}"`; y con dos instancias en una carpeta, desinstalar Gemini de una se
lleva las claves `general` y `context` de su `settings.json`.

**Sin probar:** en sesión, Codex —se corrió por `sh` el comando instalado— y Antigravity en sidecar —se corrió su comando, y
frena—; macOS y Windows.

### Lista de cierre

1. hecho: las sesiones de la columna «Antes», con el paquete de `main`, y 5 de las 6 pruebas de `spaced-path.test.js` en rojo
   contra ese motor.
2. hecho: rama `fix/773-hook-paths-and-gates`, junto con el 774 y el 775.
3. hecho: `spaced-path.test.js`, 6 pruebas, y las ampliadas en `subfolder-hooks`, `runners`, `runners-contract`,
   `install-shared-folder` y `lifecycle`. Contra el motor anterior se corrieron `spaced-path` y
   `subfolder-hooks`: 7 en rojo de 15. La de dos instancias ya pasaba, y la pone en rojo su mutación.
4. hecho: 14 mutaciones de este caso, cada una en su copia: las comillas de cada adaptador, el escape, cada lector del comando y
   la subcarpeta. Las 14 en rojo.
5. hecho: reemplaza la forma del comando instalado; antes y después en la tabla.
6. hecho: instancias instaladas desde el paquete, sin dobles.
7. hecho: Claude Code, Gemini y Antigravity reales. Codex queda en «Sin probar».
8. hecho: las cinco sesiones se repitieron con el código final.
9. hecho: en pruebas, dos instancias en una carpeta con espacios y una instancia dentro de otra; y una entrada repetida.
10. hecho: quien lee el comando instalado: `install`, `uninstall`, `destroy`, `doctor`, los guards de subcarpeta, el de la
    instancia más cercana y el aviso de doble registro.
11. hecho: un revisor independiente, en dos pasadas; la primera no encontró nada que impidiera entregar y sus hallazgos se
    corrigieron o quedaron arriba, y la segunda miró esos arreglos.
12. hecho: pasada sobre el diff entero.
13. hecho: `npm run ci` con todo stageado y sin la configuración global de git: 3.030 en verde, exit 0.
14. hecho: resumen, tabla de runners, fix, tradeoffs, lo que estaba sin comprobar y prioridad, arriba.
15. hecho: arriba, con su línea «Sin probar».
16. hecho: estado en los dos lugares, y su entrada en el CHANGELOG de 0.128.1.
