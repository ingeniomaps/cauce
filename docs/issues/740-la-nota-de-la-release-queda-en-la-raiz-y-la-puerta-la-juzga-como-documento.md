---
caso: 740
titulo: la nota de la release queda en la raíz y la puerta la juzga como documento propio
estado: abierto
prioridad: media
version-detectada: 0.126.0
---

# 740 — La nota de la release queda en la raíz y la puerta la juzga como documento

**🔴 abierto** · detectado en 0.126.0 · prioridad **media**: frenó la publicación de 0.126.0 después del merge del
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
