---
caso: 615
titulo: ningún runner dispara ops tasks sync al cerrar la sesión ni al terminar un turno
estado: abierto
prioridad: alta
version-detectada: 0.125.0
---

# 615 — No hay hook que despegue `sync`: ni el cierre del día ni las `urgent` tienen quién los dispare

**🔴 abierto** · detectado en 0.125.0 · prioridad **alta**: es el punto 9 de la fase 1c (`docs/plans/large-teams.md:640-641`;
§8 «Cómo se dispara», `:454-469`). El plan descartó un temporizador del sistema (§14, 2026-11-23), así que sin este
hook el cierre del día del 610 corre sólo cuando alguien escribe `ops tasks sync`.

## Resumen

§8 dispara `sync` en dos momentos:

- **al cerrar la sesión**, en el evento de fin de sesión de cada runner;
- **al fin de turno**, en segundo plano, como respaldo y donde no hay fin de sesión, si pasaron 30 minutos desde el
  último o hay una `urgent` pendiente.

El hook despega `sync` y vuelve, porque Claude Code cancela un hook de fin de sesión a los 1.500 ms y Gemini no deja
salir mientras corre (§2, punto 5, medido). No es un guard: deja el último error donde `ops context` lo muestra.

Hoy no existe ningún hook que lance `sync`. Además, de los cuatro adaptadores, **dos no instalan el evento de fin de
sesión**: Gemini, que el plan nombra (punto 9), y **también Claude Code, que el plan no nombra**. §8 dice que
`SessionEnd` está documentado en su referencia, y el adaptador de Cauce instala sólo `Stop`.

## Reproducción

Sin banco: son los adaptadores y el registro de hooks del fuente, en `HEAD` `a3ff0210`.

```
$ for f in claude/settings.json gemini/settings.json codex/hooks.json antigravity/hooks.json; do …; done
claude/settings.json: PreToolUse PostToolUse UserPromptSubmit Stop
gemini/settings.json: BeforeTool BeforeAgent AfterAgent
codex/hooks.json: PreToolUse UserPromptSubmit SessionEnd
antigravity/hooks.json: PreToolUse PreInvocation Stop
$ grep -rn "tasks sync" engine/hooks automatization/hooks automatization/runners | grep -v README
engine/hooks/machine-lock.js:34:// quien lo tiene. No frena: `ops tasks sync` no es un guard y no tiene a quién bloquear.
```

El único `SessionEnd` instalado, el de Codex, corre `guard-planning-drift.sh`
(`automatization/runners/codex/hooks.json:24-30`). Los `Stop` y `AfterAgent` corren el mismo guard o el puente de
Antigravity.

## Síntoma

Lo propio pendiente no sale al cerrar la sesión ni al terminar un turno en ningún runner. La firma desde un proceso
despegado, que el 598 dejó para acá, no se puede medir porque no hay proceso despegado.

## Causa raíz

Abierto en `HEAD` `a3ff0210`:

- `automatization/runners/claude/settings.json:45`: `Stop` con `guard-planning-drift.sh`, y ningún `SessionEnd`.
- `automatization/runners/gemini/settings.json:51`: `AfterAgent`, y ningún `SessionEnd`.
- `automatization/runners/codex/hooks.json:24`: `SessionEnd`, sólo con el guard.
- `automatization/runners/antigravity/hooks.json:26`: `Stop`, con `node hook.js stop`, el puente de guards.
- `engine/hooks/run.js:108-121`: los grupos de hooks son de guards. `stop` es `['planning-drift']`. Un guard no puede
  escribir en el repositorio (R26, `engine/hooks/approval.js:15-16`), y el error de uno de `stop` no frena
  (`run.js:369-372`, `CANNOT_STOP`). Por eso `sync` no puede ir ahí (§8, `:467-469`).

## Fix propuesto

Lo decidido (§8; §14, «El fin de sesión despega `sync` y vuelve», «Gemini sincroniza en `SessionEnd`» e «Intervalos
iniciales»):

1. **Un lanzador que no es un guard**: `automatization/hooks/tasks-sync.sh`, que llama a `engine/hooks/sync-launch.js`
   con el evento (`session-end` o `turn-end`). Hace esto:
   - sale con 0 en silencio si la instancia no tiene la clave `tasks` o el árbol no está montado;
   - en `turn-end`, si el último lanzamiento fue hace menos de 30 minutos y no hay una `urgent` propia pendiente (611),
     sale sin lanzar nada;
   - si no, lanza `ops tasks sync <ops-root> --background` despegado (un `spawn` de node con `detached: true` y
     `unref()`, con `stdio` a `<git-dir>/cauce-sync.log`) y sale con 0. La bandera le dice a `sync` que corre
     despegado, que es cuando espera al azar (610, decisión 1);
   - no lee la entrada del runner más que para el evento, y nunca frena ni pregunta.

   `sync` decide si publica con `due` del 610, y la espera al azar es suya. El candado ordena dos fines de sesión a la
   vez en un worktree (§8, `:462`).
2. **Los cuatro adaptadores:**
   - Claude Code: `SessionEnd` y `Stop`;
   - Gemini: `SessionEnd` y `AfterAgent`;
   - Codex: `SessionEnd`;
   - Antigravity: `Stop`, por su puente.

   `automation install`, `uninstall` y `doctor` los tienen que conocer. Que lo hagan con un evento nuevo se comprueba
   al construir. `engine/automation/config.js:126-136` (`hasHooks`) trae `SessionEnd` entre sus eventos, pero es el
   detector con que `automation check` ve si un runner tiene hooks, no lo que se instala.
3. **El último resultado queda escrito** (R28), en `<git-dir>/cauce-sync.last`: cuándo corrió, con qué evento, qué
   devolvió (`outcome`, `reason`, el commit) y si firmó. `ops context` lo muestra cuando no salió bien: «SYNC  el
   cierre de las 17:42 no se publicó: la firma falló (gpg: …); corré ops tasks sync --now en una terminal». Es el
   «deja el último error donde `ops context` lo muestra» de §8.
4. **La firma desde el proceso despegado se mide** (598, Tradeoffs; plan, punto 9), y lo que salga decide el texto del
   aviso. Las cuatro formas que hay que correr, en una sesión real con terminal:
   - gpg con la frase en caché del agente;
   - gpg sin caché, con `pinentry-curses`;
   - gpg sin caché, con un pinentry gráfico;
   - firma SSH con `ssh-agent`.

   Lo esperable, todavía **hipótesis** (no se midió): la caché y el agente SSH firman, porque el socket no depende de
   la terminal; `pinentry-curses` falla, porque el proceso despegado no tiene terminal; el gráfico depende de que
   `DISPLAY` o `WAYLAND_DISPLAY` lleguen en el entorno. Si falla, no se publica nada (598: caer a un commit sin firma
   apagaría lo que la configuración pide), y el aviso de `context` lo dice.

Sin la clave `tasks`, el lanzador sale con 0 antes de leer nada, y la salida de cada runner es la de hoy.

**Pruebas y mutaciones declaradas (R29):**

| Se rompe | Se pone roja |
|---|---|
| el lanzador espera a `sync` | «con un sync que tarda 5 s, el hook vuelve en menos de 1,5 s y el sync termina después» |
| el lanzador no despega (sin `detached`) | «el sync sobrevive a que el proceso del hook muera con SIGHUP» |
| el fin de turno no respeta los 30 minutos | «dos fines de turno en 30 minutos lanzan un solo sync» |
| la `urgent` espera los 30 minutos | «con una `urgent` pendiente, el fin de turno lanza aunque no pasaron 30 minutos» |
| `cauce-sync.last` no se escribe | «un sync despegado que falla deja su error, y context lo muestra» |
| un adaptador pierde el evento | las pruebas de `automation install` por runner |
| sin la clave, el lanzador lee algo | «sin la clave tasks, el hook sale con 0 y no crea ningún archivo» |

**Lo que pide una sesión real**, y se pregunta antes de correrlo porque tiene costo:

- `SessionEnd` en Claude Code y en Gemini con el adaptador instalado (`-p`, y una sesión interactiva cerrando la
  terminal);
- `Stop` en Antigravity;
- las cuatro formas de la firma.

Codex no está en esta lista: medirlo pide una sesión de Codex iniciada, y si su `SessionEnd` corre fuera del sandbox
sigue abierto en §14. Se pregunta aparte, cuando haya una.

## Decisiones

1. **Decidido el 2026-11-29: Codex queda sólo con `SessionEnd`** hasta comprobar, con la referencia de la versión
   instalada, si Codex CLI tiene un evento de fin de turno. En esta corrida no se pudo, porque la tarea prohibía la
   red. Mientras tanto, quien usa Codex publica al cerrar la sesión, y lo que el cierre no alcanza lo cubre el sync
   siguiente (§8, `:439-441`).

**Se decidió acá, como construcción: se despega con `spawn` de node, `detached: true`, y no con `setsid(1)`.** El plan
dice `setsid` (`:460`), y `setsid(1)` es de util-linux, que no existe en macOS ni en Windows. En Linux, con Node 24.18,
un hijo con `detached: true` queda con pid = pgid = sid: líder de una sesión propia, que es lo que hace `setsid`. Se
comprobó con `spawn('sleep', …, { detached: true })` y `ps -o pid=,pgid=,sid=`, que dio `3475425 3475425 3475425` contra
`3475418 3475418 3475417` del padre. El motor ya lo usa (`engine/hooks/shell.js:405`,
`engine/automation/runners.js:155`). La frase del plan se corrige. macOS y Windows quedan sin medir.

## Tradeoffs

- **Un proceso que nadie mira**: si `sync` se cuelga, lo corta su tope de red (590, 120 s por comando), y el candado
  se libera por pid muerto (`engine/hooks/machine-lock.js:38-50`). Lo que muera sin escribir `cauce-sync.last` deja
  el anterior. Por eso el archivo guarda la hora: un resultado viejo se lee como viejo.
- **Procesos huérfanos en las pruebas**: un hijo despegado sobrevive a la prueba. La prueba lo espera por su pid con un
  tope y lo mata si sigue vivo. Un hijo despegado que nadie mata queda huérfano y nadie lo ve.
- **El fin de sesión con `SIGKILL`** no corre (§2, punto 5). Lo cubre el sync siguiente, y el registro del 610 conserva
  la fecha de lo pendiente.
- **Retroceso posible**: agregar `SessionEnd` en Claude Code y Gemini cambia la superficie instalada de toda instancia
  en su próximo `upgrade`. Sin la clave, el hook sale con 0 sin hacer nada. Se comprueba con `automation doctor` en un
  banco instalado antes y después, y con la salida del hook sin la clave.

## Contexto de descubrimiento

Redacción de los casos de la fase 1c, 2026-11-29, sobre `a3ff0210`, leyendo los adaptadores contra §8. Que el
adaptador de Claude Code no tenga `SessionEnd` no estaba en el plan.

## Relacionados

- 610, la decisión de publicar que este hook dispara; 611, la `urgent` que salta los 30 minutos.
- 613 (cierre del 2026-11-30): el registro del sync despegado, el que `context` muestra, lleva el aviso de más de 3
  commits del día cuando lo publicado lo trae (`pace` en el resultado de `publishOwn`, texto de `PACE.warning`).
- 598, la firma (Tradeoffs) y `--no-verify`.
- 590, los topes y el candado del worktree.
- 622, `context` que integra antes de listar: comparte el estado de cuándo se integró por última vez.
- 610 y 622 (construidos el 2026-11-30, todavía `abierto`), lo que este caso recibe hecho y lo que le toca cambiar:
  - `ops tasks sync --background` existe: espera al azar fuera del candado, deja `waiting` en `cauce-sync.pending`,
    que `context` muestra como «LOCAL  el cierre del día sale a las HH:MM:SS», y no va con `--now` ni con `--resolve`
    (USAGE). El hook sólo tiene que lanzarlo.
  - `<git-dir>/cauce-sync.last` ya existe con otra forma: lo escribe cada `integrate` (`ST.stamp`,
    `engine/cli/tasks-state.js:129`) con `{ integrated, tried, failure }`, y `context` lo lee para su intervalo y su
    línea `ÁRBOL`. El registro del sync despegado (paso 3) se suma a ese archivo sin pisar esos campos, o va a otro.
  - Los textos de `done`, `claim` y el aviso de más de 3 dicen que el cierre lo hace «el primer ops tasks sync» pasada
    la hora (`nextClosing`, `tasks-state.js:143-146`), y el comentario de `tasks-state.js:141-142` dice que hasta este
    caso nada lo corre solo. Con el disparo, cambian.
