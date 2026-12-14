---
caso: 733
titulo: las pruebas de la firma dependen de la configuración global de git
estado: resuelto
resuelto-en: 0.126.0
prioridad: baja
version-detectada: 0.125.1
---

# 733 — Las pruebas de la firma dependen de la configuración global de git

**🟢 resuelto en 0.126.0** · detectado en 0.125.1 · prioridad **baja**: no toca el motor ni lo que recibe una instancia. Rompe la
puerta local de quien firma con SSH, y eso es lo que hacía parecer inestable a `tasks-launch.test.js`.

## Resumen

Tres pruebas simulan una firma rota o una que funciona poniendo un programa falso en `gpg.program`:

- `test/cli/tasks-launch.test.js`, «un sync despegado que falla deja su error…»;
- `test/cli/tasks-sync.test.js`, «un commit local con commit.gpgsign se rehace firmado…»;
- `test/cli/tasks-publish.test.js`, «con commit.gpgsign el commit sale firmado…».

`gpg.program` sólo rige el formato `openpgp`. En una máquina con `gpg.format=ssh` en la configuración global, git firma
con `ssh-keygen` y la clave real, nunca llama al programa falso, y las tres salen rojas. En el CI y en la puerta corrida
con `GIT_CONFIG_GLOBAL=/dev/null` pasan.

## Reproducción

En una máquina con `gpg.format=ssh` y `commit.gpgsign=true` en `~/.gitconfig`:

```sh
node --test test/cli/tasks-launch.test.js test/cli/tasks-sync.test.js test/cli/tasks-publish.test.js
```

Medido el 2026-12-14: 50 en verde y 3 en rojo, las tres de arriba. La de `tasks-launch` dice
`expected 'refused', actual 'published'`, con `"signed":true` en el registro del sync: el commit salió firmado con la
clave de la persona. Con `GIT_CONFIG_GLOBAL=/dev/null GIT_CONFIG_NOSYSTEM=1`, `tasks-launch` pasó entera, y las otras dos
pasan en el CI, que no tiene esa configuración.

## Síntoma

`tasks-launch.test.js` figuraba en la lista de auditorías como prueba inestable. Corrida veinte veces sin la
configuración global, diez de ellas con los 8 núcleos ocupados, no falló ninguna vez (300 ejecuciones de prueba). Con
la configuración global, en cambio, falló en las dos corridas que se hicieron, y el mecanismo es determinista. La inestabilidad era esto: roja con un `npm run ci` a secas y verde
con la puerta corrida como pide AGENTS.md.

## Causa raíz

Las pruebas configuran en el repositorio del banco `commit.gpgsign` y `gpg.program`, y nada más. Lo que no fijan lo
toma git de la configuración global:

- `gpg.format`: si es `ssh`, `gpg.program` no se usa.
- `commit.gpgsign`: la de `tasks-launch` apaga la firma con `git config --unset commit.gpgsign`, que borra el valor
  local y deja regir el global. Con `commit.gpgsign=true` global, el commit «sin firma» sigue firmándose.

## Fix propuesto

- Un helper `signWith(dir, program)` en `test/support/tasks-bench.js`, que ya comparten las tres pruebas, que fija
  `commit.gpgsign`, `gpg.format openpgp` y `gpg.program`, con la razón escrita una vez.
- La de `tasks-launch` apaga la firma con `commit.gpgsign false` y no con `--unset`.
- Comprobación: las tres en verde con y sin la configuración global; quitar `gpg.format` del helper o volver al
  `--unset` las pone rojas con la configuración global.

## Tradeoffs

Se podría aislar todo el banco con `GIT_CONFIG_GLOBAL=/dev/null` en el entorno de las pruebas. Es más ancho y cambia
qué ve cada prueba de las tareas, incluidas las que no firman; lo que falta acá son dos claves. Lo ancho queda para
cuando aparezca otra prueba que dependa de la configuración global.

Y lo que queda es real: el resto de la suite sigue leyendo la configuración global, así que en una máquina que firma
por defecto cada commit de un banco y cada `commit-tree` del motor firma con la clave de quien corre. Hoy pasa porque
esa clave firma sin pedir nada; con una clave con frase y el agente bloqueado, fallarían muchas pruebas de tareas.

## Contexto de descubrimiento

La última auditoría de la tanda previa a 0.126.0: «correr en bucle bajo carga `tasks-launch.test.js`, que falla a
veces». La primera corrida, sin `GIT_CONFIG_GLOBAL`, falló; la misma sin la configuración global pasó.

## Relacionados

- AGENTS.md, «La puerta local tapa lo que el CI no tiene»: pide correr la puerta sin la configuración global. Este caso
  hace que estas tres no lo necesiten.
- Caso 585: su cierre registró que `tasks-launch` falló una vez en la puerta y pasó sola.

## Cierre

**Resuelto en 0.126.0**, a pedido del dueño el 2026-12-14 («Sí, arréglalo»).

El caso, punto por punto:

- **Fix propuesto, `signWith`: se hizo.** Está en `test/support/tasks-bench.js` y lo usan las tres pruebas. El
  `gpg.program` que firma, que sync y publish ponen después, sigue valiendo porque `gpg.format` quedó en `openpgp`.
- **Fix propuesto, `false` en vez de `--unset`: se hizo**, con la razón en la línea de `tasks-launch.test.js` que lo
  usa.
- **Fix propuesto, la comprobación: se hizo**, abajo.
- **Tradeoffs, aislar todo el banco: no se hizo**, y lo que queda sin aislar está dicho en esa sección.

**Lo que se corrió para saber que funciona.**

- **Línea de base**, con la configuración global de esta máquina (`gpg.format=ssh`, `commit.gpgsign=true`): las tres
  pruebas, 50 en verde y 3 en rojo.
- **Después**: las tres, 53 en verde con la configuración global; sin ella, dentro de la suite entera de `npm run ci`.
- **Mutaciones**, en copias de `ops copy` con la configuración global:

  | Mutación | Resultado |
  |---|---|
  | `signWith` sin `gpg.format openpgp` | rojo en las tres: 50 en verde, 3 en rojo |
  | `tasks-launch` de vuelta al `--unset commit.gpgsign` | rojo en «un sync despegado que falla…», por el aviso `SYNC` que sigue |

  De la copia de la primera no quedó una corrida en verde guardada. La segunda la repitió el contraste de esta lista:
  la copia en verde, 15 de 15, y la mutación roja en la aserción del aviso `SYNC`.

- **La inestabilidad**: `tasks-launch.test.js` corrido veinte veces sin la configuración global, diez con los 8
  núcleos ocupados por procesos de CPU: 0 fallas en 300 ejecuciones de prueba.
- **Revisión independiente**, una pasada, sin nada que impida entregar. Repitió las dos mutaciones y comprobó que
  `git help config` (2.54.0) llama a `gpg.program` «legacy synonym for gpg.openpgp.program». También probó que un
  `gpg.openpgp.program` global no le gana al `gpg.program` local. Dejó dos notas: la razón del `false`, que pasó a
  la línea que lo usa, y la dependencia que queda, que quedó escrita en «Tradeoffs». Su informe no se guardó aparte;
  lo que encontró está acá.
- **`npm run ci`** con todo stageado y `GIT_CONFIG_GLOBAL=/dev/null GIT_CONFIG_NOSYSTEM=1`: exit 0, 2846 pruebas,
  2845 en verde, 0 en rojo, 1 saltada, y la cobertura corrió. **`npm test` con la configuración global**: exit 0, con
  las mismas cuentas, así que en esta máquina ninguna otra prueba depende de ella. Después de las dos corridas
  cambiaron sólo dos comentarios y este caso, y se repitieron las puertas del repo que los leen (`issues`, `comments`,
  `prose-duplicates`, `language`, `repo`, `doubles` y `verdicts`): 41 de 41.

**Sin probar:** una máquina con una clave de firma que pide frase, donde la dependencia que queda haría fallar otras
pruebas; y un intento de reproducir la inestabilidad fuera de esta máquina, porque sólo se midió acá.

### Lista de cierre

1. hecho: las tres pruebas rojas con la configuración global, 50 en verde y 3 en rojo, antes del cambio.
2. hecho: rama `fix/733-signing-tests-global-config`.
3. hecho: rojas antes y verdes después, con la configuración global.
4. hecho: dos mutaciones en copias, las dos rojas. La segunda tiene su copia en verde antes de mutar, 15 de 15, corrida por el contraste; de la primera no se guardó ese verde, y la revisión informó haberlo visto.
5. hecho: reemplaza `--unset` por `false`. El `--unset` original nunca llegó a ejercerse, porque la prueba caía antes por la firma; el lado a lado es la mutación que lo devuelve (roja por el aviso `SYNC`) contra la versión con `false` (verde), sobre la misma prueba y con la configuración global.
6. hecho: lo real acá es la configuración de git de quien corre la suite, y se ejerció la de esta máquina sin dobles: `npm test` entero con ella, en verde. El `gpg` falso es lo que las pruebas miden y ya existía, de `fakeCommand`.
7. hecho: la causa se comprobó en esta máquina y contra `git help config` 2.54.0.
8. hecho: corrieron las tres pruebas con y sin la configuración global, y la suite entera de las dos formas; no corrió una máquina con clave que pide frase, en «Sin probar». Nada cambió en el código después de esas corridas, sólo dos comentarios.
9. no aplica: no coordina runners, raíces ni ramas.
10. hecho: no hay otras pruebas con un `gpg` falso; `git-internals.test.js` sólo nombra `gpgsign` en textos de guards. La suite entera pasó con la configuración global.
11. hecho: una pasada de revisión independiente por un subagente que no escribió el cambio, sin nada que impida entregar; lo que encontró está en este cierre.
12. hecho: pasada R11 sobre el diff entero: dos comentarios, el de `signWith` y el del `false`, cada razón en la línea que la usa y en ningún otro lugar del código.
13. hecho: `npm run ci` sin la configuración global, exit 0, y `npm test` con ella, exit 0; después de los dos comentarios, las puertas del repo que los leen, 41 de 41.
14. hecho: este cierre recorre los tres puntos del fix y los tradeoffs.
15. hecho: nombra lo corrido con su resultado y lleva «Sin probar».
16. hecho: estado `resuelto` en los dos lugares, `resuelto-en: 0.126.0` y entrada en «Corregido» de 0.126.0 que nombra el caso 733.
