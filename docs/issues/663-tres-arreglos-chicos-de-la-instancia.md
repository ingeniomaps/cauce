---
caso: 663
titulo: las acciones del CI sembrado no se actualizan, el Makefile no admite atajos propios y check exige una tabla vacía
estado: resuelto
resuelto-en: 0.125.0
prioridad: baja
version-detectada: 0.125.0
---

# 663 — Las acciones del CI sembrado no se actualizan, el Makefile no admite atajos propios y `check` exige una tabla vacía

**🟢 resuelto en 0.125.0** · detectado en 0.125.0 · prioridad **baja**: son tres pedidos chicos de una instancia, cada uno
resuelto ahí a mano. Van juntos porque ninguno pide una decisión distinta y los tres son de lo que `init` siembra.

## Resumen

1. `init` siembra un CI con las acciones fijadas por SHA y nada que las actualice: el pin no recibe nunca un
   arreglo de seguridad.
2. El `Makefile` de la instancia es del toolkit: un atajo propio agregado ahí lo congela —`upgrade` lo conserva y
   deja de traerle los atajos nuevos—, y con `--force` se pierde. El aviso decía que no había adónde mudarlo.
3. `check` exige `HUMAN_ACTIONS.md` aunque las filas ya vivan en `human/` y la tabla esté vacía.

## Reproducción

En un banco `suelto`:

    ls .github                       # sólo workflows
    tail -2 Makefile                 # termina en doctor-antigravity
    rm planning/HUMAN_ACTIONS.md && node tools/ops.js check planning

## Síntoma

Con el motor de `HEAD`:

    ✗ falta HUMAN_ACTIONS.md
    1 error(es), 0 advertencia(s)        exit=1

`human`, `context` y `tree` sobre ese mismo banco salen con exit 0: nadie más necesita la tabla.

## Causa raíz

- `template/.github/` trae sólo `workflows/ci.yml`; el `dependabot.yml` de este repositorio no viaja.
- `template/Makefile` no incluye ningún archivo, y `engine/core/ownership.js` lo declara del toolkit.
  `engine/cli/upgrade-report.js`, `adviceFor`, lo lista en `NO_COUNTERPART`.
- `engine/cli/validate.js`, `check`: `required` lista `HUMAN_ACTIONS.md` sin mirar si existe `human/`.

## Fix propuesto

1. `template/.github/dependabot.yml` con el ecosistema `github-actions`, mensual y agrupado, sembrado por `init`
   igual que el CI: sidecar sí, embedded no.
2. `-include Makefile.local` al final del `Makefile` del molde, y el aviso de `upgrade` manda los atajos ahí.
3. `check` exige la tabla sólo si no existe la carpeta `human/`.

## Tradeoffs

- **El archivo de Dependabot llega sólo por `init`**: una instancia que ya existe no lo recibe. Dárselo por
  `upgrade` haría que su repositorio empiece a recibir pull requests que nadie pidió.
- **Fuera de GitHub**, o si la instancia no es la raíz de su repositorio, el archivo no hace nada.
- **Un atajo de `Makefile.local` con el nombre de uno del molde lo pisa**, con un aviso de make, y `help` lo lista
  dos veces. El CI sembrado llama a `ops` y no a `make`, así que la puerta no depende de eso.
- **`Makefile.local` se versiona**: no es el `.local` de una sola máquina, como sí lo es `ops.config.local.json`.
- **`init` sigue sembrando la tabla vacía**, y borrar una tabla con filas pendientes ya no pone a `check` en rojo:
  esas tareas se destraban. Desde el 351 nadie la escribe.
- **`INBOX.md` y `BACKLOG.md` siguen exigidos** aunque existan `inbox/` y `backlog/`: nadie lo pidió.
- **Una instancia sin la tabla y sin `human/`** sigue en error, que es lo que había.

## Contexto de descubrimiento

Auditoría de una instancia sidecar, 2026-12-06.

## Relacionados

- 231: el CI que siembra `init`.
- 351: las acciones humanas en un archivo por fila.

## Cierre

**Fix propuesto.** Los tres se hicieron. El segundo se hizo distinto en una cosa: la revisión independiente midió
que `upgrade` no pierde el atajo sino que congela el `Makefile`, y que su aviso seguía diciendo que no había adónde
mudarlo. `adviceFor` ya no lista el `Makefile` entre los que no tienen contraparte y manda los atajos a
`Makefile.local`. El tercero mira que `human` sea una carpeta.

**Tradeoffs.** Dependabot sólo por `init`: se decidió así, y una prueba afirma que `upgrade` no lo agrega. Fuera de
GitHub: declarado. `INBOX.md` y `BACKLOG.md`: no se tocaron. Sin tabla y sin `human/`: sigue en error, con prueba.
El atajo que pisa a uno del molde, que `Makefile.local` se versiona y lo que deja de frenar la tabla ausente los
sumó la revisión y quedan declarados.

**Lo que anotó la revisión y no se tocó.** El README dice que `/onboard` manda credenciales a `HUMAN_ACTIONS.md` y
las escribe en `human/`; y un comentario de `test/instance/delivery.test.js` dice que `.github` se siembra en
embebido. Los dos son anteriores. Ningún documento del molde dice que la tabla ya se puede borrar.

**Lo que el enunciado no preveía.** El resumen afirmaba que el atajo se perdía, y no era así. Y el dependiente del
segundo arreglo estaba en el aviso de `upgrade`, no en el `Makefile`.

**Qué se corrió.**

- En un banco `suelto`, con el motor de `HEAD`: `check` sin la tabla, `✗ falta HUMAN_ACTIONS.md`, exit 1. Con el
  arreglo, `✓ planning válido`, exit 0; un atajo de `Makefile.local` corre y sale en `make help`.
- Las pruebas nuevas, tres rojas antes del arreglo y verdes después.
- Diez mutaciones en una copia, nueve rojas: la tabla nunca y siempre exigida, sin el `-include`, `include`
  obligatorio, embedded recibe el archivo, Dependabot por `upgrade` —que sobrevivió hasta sumar su caso—, `human`
  que no es carpeta, el `Makefile` de vuelta entre los sin contraparte, y sin su consejo. Quitar la declaración
  de dueño del archivo nuevo sobrevive en una copia sin `.git`, donde la prueba que la mira se saltea, y la
  segunda pasada la vio roja con `git init` en la copia.
- La segunda pasada corrió diecisiete mutaciones. Sobrevivían dos frases del consejo de `upgrade`, que ya tienen
  aserción, y un `upgrade` que fallara sin hacer nada dejaba verde la prueba de Dependabot, que ahora mira el exit.
  Quedan dos que no se fijan: «que se versiona» en el consejo, y `lstatSync` en vez de `statSync`, porque ninguna
  prueba usa un enlace.
- Que el YAML de Dependabot sea válido está documentado, no corrido: sus claves figuran en docs.github.com,
  «Dependabot options reference», leída el 2026-12-06, y `directory: /` es la forma que esa página da para las
  acciones de `.github/workflows`. PyYAML lo lee con la forma esperada.
- `destroy --force` en embedded deja `Makefile` y `Makefile.local`; el `Makefile` ya quedaba antes.
- `upgrade` real sobre una instancia nueva con un atajo agregado al `Makefile`: lo conserva, y el consejo dice
  «los atajos del proyecto van en `Makefile.local`» y ya no «no tienen contraparte».
- La revisión independiente, con el motor de `HEAD` y el nuevo lado a lado: `human`, `context`, `tree`, `inbox`,
  `archive`, `claim` y `release` sin la tabla, con y sin filas en `human/`; y `upgrade` de una instancia de `HEAD`,
  que recibe el `-include`, deja `Makefile.local` intacto y no agrega el archivo de Dependabot.

**Sin probar:** Dependabot corriendo en GitHub. Un `make` que no sea GNU 4.4.1. El modo de tareas sin la tabla. Un
`human` que sea un enlace en bucle hace fallar a `check` con `ELOOP` en vez de su informe: hay que armarlo a
propósito, y queda anotado sin caso.

### Lista de cierre

1. hecho: el banco `suelto` con el motor de `HEAD`: `falta HUMAN_ACTIONS.md`, exit 1.
2. hecho: rama `feat/instance-audit-defects`.
3. hecho: tres pruebas rojas antes del arreglo y verdes después; las que sumó la revisión, rojas por mutación.
4. hecho: diez mutaciones en una copia, nueve rojas, y la décima roja con `git init` en la copia; la segunda pasada corrió diecisiete, y de las que sobrevivían dos sumaron su aserción y dos quedan dichas.
5. hecho: `check` deja de exigir la tabla, el aviso deja de decir «sin contraparte» y `upgrade` no agrega Dependabot: las tres tienen aserción de ausencia, vista en rojo por mutación, y la de `upgrade` mira además su exit.
6. hecho: banco `suelto`, instancias de `init` reales y `upgrade` real, sin dobles.
7. no aplica: no depende de un modelo; Dependabot en GitHub va en «Sin probar» y el caso no pide correrlo.
8. hecho: corrieron sidecar y embedded, con y sin tabla, con y sin `human/`, `human` como archivo, y `upgrade` sobre instancia nueva y sobre una de `HEAD`; no corrieron el modo de tareas ni otro `make`.
9. no aplica: no coordina nada.
10. hecho: lectores de la tabla recorridos por la revisión, todos degradan a vacío y nadie la escribe; el dependiente del `Makefile` era el aviso de `upgrade`, corregido.
11. hecho: dos pasadas de revisión independiente; la segunda, sobre lo que cambió la primera, sin nada que impida entregar, y sus menores —dos aserciones, el exit de `upgrade`, tres comentarios y un nombre— se aplicaron.
12. hecho: pasada de comentarios sobre los del diff: el de `validate.js`, `ownership.js`, el `Makefile`, `dependabot.yml`, el consejo de `upgrade-report.js`, el encabezado de `instance-ci.test.js` y el de `upgrade-report.test.js`; se quitó uno que repetía el de `dependabot.yml`.
13. hecho: `npm run ci` con lo nuevo stageado sobre la versión final del código, 2633 de 2633, exit 0.
14. hecho: recorre los tres arreglos y los Tradeoffs.
15. hecho: nombra lo corrido con su salida y lleva `**Sin probar:**`.
16. hecho: `resuelto` con `resuelto-en: 0.125.0` en los dos lugares; entrada en «Agregado» de 0.125.0.
