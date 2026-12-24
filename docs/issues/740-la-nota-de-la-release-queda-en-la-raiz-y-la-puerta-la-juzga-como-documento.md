---
caso: 740
titulo: la nota de la release queda en la raíz y la puerta la juzga como documento propio
estado: resuelto
resuelto-en: 0.127.0
prioridad: media
version-detectada: 0.126.0
---

# 740 — La nota de la release queda en la raíz y la puerta la juzga como documento

**🟢 resuelto en 0.127.0** · detectado en 0.126.0 · prioridad **media**: frenó la publicación de 0.126.0 después del merge del
PR de release, y lo destrabó reescribir una frase del CHANGELOG. La próxima entrada que cite algo que una prueba del
repositorio no acepta la vuelve a frenar.

## Resumen

`release.yml` escribe la entrada de la versión en `notes.md`, en la raíz del checkout, y después corre `npm publish`,
cuyo `prepublishOnly` corre `npm run ci`. Las pruebas que recorren los `.md` de la raíz leen `notes.md` como un
documento más, aunque es una copia del CHANGELOG, que esas mismas pruebas eximen. El 2026-12-15 la entrada de 0.126.0
decía «`ops help` lista `--line`», y `test/repo/ops-commands.test.js` la rechazó como cita de un subcomando que no
existe: la corrida 49598652429 falló en «Publish to npm» y npm siguió en 0.125.1.

## Reproducción

Con el CHANGELOG de `4e9aeaf5` (el merge de la release), en la raíz del repositorio:

```
awk -v head="## [0.126.0]" 'index($0, head) == 1 { on = 1; next } on && /^## \[/ { exit } on { print }' \
  CHANGELOG.md > notes.md
node --test test/repo/ops-commands.test.js   # fail 1: 'notes.md: ops help'
```

Sin `notes.md`, la misma prueba pasa. Con la frase reescrita a «la ayuda de `ops`», también pasa con `notes.md`.

## Causa raíz

- `.github/workflows/release.yml` → paso «Extract changelog entry»: `… CHANGELOG.md > notes.md`, en el directorio de
  trabajo, que es la raíz del repositorio.
- `test/repo/ops-commands.test.js` → `cited()`: recorre `fs.readdirSync(ROOT)` y revisa todo `.md` salvo
  `CHANGELOG.md`, sin distinguir lo trackeado de lo que generó el job.

El CI de los PR no lo ve porque ahí no existe `notes.md`: sólo lo escribe la release, después del merge.

## Fix propuesto

Escribir la nota fuera del checkout, en `$RUNNER_TEMP/notes.md`, y pasarle esa ruta a `gh release create
--notes-file`. Toca `.github/workflows/`, así que el merge lo hace quien aprueba (regla de la máquina). **Prueba:** una
que lea `release.yml` y falle si la nota se escribe dentro del repositorio; y comprobar que ninguna otra prueba de la
raíz lea archivos sin trackear.

## Tradeoffs

Eximir `notes.md` en la prueba también destraba, pero es una lista que hay que acordarse de ampliar (R27): el próximo
archivo que el job deje en la raíz cae igual.

## Contexto de descubrimiento

Publicando 0.126.0, el 2026-12-15. El destrabe fue reescribir la frase del caso 709 en el CHANGELOG y relanzar
`release.yml`.

## Relacionados

- Caso 425: la release que reconoce lo que ya salió.
- Caso 709: la entrada del CHANGELOG que trajo la cita.

## Cierre

- **El arreglo** (`930887a8`): `release.yml` escribe la nota en `$RUNNER_TEMP/notes.md`, comprueba ahí que no esté
  vacía y se la pasa a `gh release create --notes-file`. El checkout queda como lo dejó el clon, así que la puerta que
  corre antes de `npm publish` ya no ve un `.md` que no es del repositorio.
- **La prueba**: `test/repo/ci-release.test.js`, «la release extrae su entrada del CHANGELOG y se detiene si falta».
  Corre el paso del workflow con `RUNNER_TEMP` apuntando a un temporal, comprueba que en el checkout quede sólo
  `CHANGELOG.md` y que la nota esté en el temporal. Además comprueba que `gh release create` lea esa ruta.
- **Las otras pruebas que leen la raíz**: `test/repo/ops-commands.test.js` y `test/repo/repo.test.js` siguen leyendo
  todo `.md` de la raíz, trackeado o no. En la release ya no queda ninguno: la nota va a `$RUNNER_TEMP`, y lo demás que
  escribe `release.yml` va a `mktemp`. No se tocan: fuera del CI, lo sin trackear de la raíz es trabajo de alguien, y
  revisarlo es lo que corresponde.
- **La alternativa descartada**: eximir `notes.md` en esas pruebas. Hubiera dejado la nota en el checkout que juzga la
  puerta, y una exención por nombre deja afuera al próximo archivo que escriba el workflow (R27).
- **`$RUNNER_TEMP`**: documentado por GitHub como `The path to a temporary directory on the runner.`
  `This directory is emptied at the beginning and end of each job` (docs.github.com, variables por defecto, consultado el 2026-12-15).
  La nota y la release están en el mismo job.

**Sin probar:** al cerrar, la release real de 0.127.0, la primera que corre este paso en `ingeniomaps/cauce`. Salió el
2026-12-21, en el primer intento: la procedencia que guarda npm nombra `release.yml`, el commit `c51efcb9` y la corrida
50800576960, intento 1, y el tag `v0.127.0` apunta a ese commit. El log de la corrida no se leyó.

### Lista de cierre

1. hecho: la línea de base es el fallo real de 0.126.0 (run 49598652429): `ops-commands.test.js` rechazó «`ops
   help`» en el `notes.md` de la raíz. La prueba nueva, sobre el workflow de antes, falló en «la nota no queda en el
   checkout».
2. hecho: en la rama `fix/cases-740-to-727`.
3. hecho: rojo con el workflow viejo y verde con el nuevo, 6 de 6 en `ci-release.test.js`.
4. hecho: tres mutaciones en una copia de `ops copy`, corrida antes en verde, cada una con 1 en rojo:
   - la nota escrita de nuevo en el checkout;
   - `--notes-file notes.md`;
   - la comprobación de vacío sobre la otra ruta.

   Restauradas desde el respaldo y comparadas con `diff`.
5. hecho: quita la nota de la raíz. La aserción de ausencia es «la nota no queda en el checkout», vista en rojo con la
   nota de vuelta en la raíz (punto 4).
6. hecho: los pasos del workflow, copiados tal cual, corrieron en GitHub Actions real en
   `ingeniomaps/cauce-learning-sandbox` (run 49608629097, rama `case-740`), con éxito:
   - `git status` mostró sólo `A CHANGELOG.md`;
   - `notes.md` no estaba en el checkout;
   - `RUNNER_TEMP` apuntaba al temporal del runner, fuera del checkout;
   - la release salió con el cuerpo de la entrada.

   La release, el tag y la rama del sandbox se borraron después; se verificó que no quedó ninguno.
7. no aplica: no depende de un modelo ni de un runner de agente.
8. hecho: la corrida real fue después del último cambio al workflow.
9. hecho: la prueba cubre los dos caminos, con entrada y sin entrada en el CHANGELOG.
10. hecho: dependía la ruta `notes.md` en los tres usos de `release.yml`, todos movidos. `package.json` → `files` no
    la incluía. Las pruebas que leen la raíz quedan anotadas arriba.
11. hecho: revisión independiente del código, sin nada que impidiera entregar, y un subagente de contraste sobre esta
    lista. El contraste pidió decir por qué no se eximió la nota en la prueba (arriba). Sugirió dos cosas, que no se tomaron:
    - `${RUNNER_TEMP:-…}`: en Actions la variable está siempre;
    - acortar el comentario de la prueba.
12. hecho: un comentario en `release.yml`, con el porqué. El de la prueba nombra el caso y lo que frenó.
13. hecho: `GIT_CONFIG_GLOBAL=/dev/null GIT_CONFIG_NOSYSTEM=1 npm run ci` con todo stageado, exit 0, al cerrar la tanda.
14. hecho: recorre el Fix propuesto: la nota fuera del checkout, la prueba que lee el workflow y la comprobación de las
    otras pruebas de la raíz.
15. hecho: nombra lo corrido y lleva su línea `**Sin probar:**`.
16. hecho: `resuelto` con `resuelto-en: 0.127.0`. No lleva entrada en el CHANGELOG: es un cambio del CI de este
    repositorio, que el preámbulo deja fuera.
