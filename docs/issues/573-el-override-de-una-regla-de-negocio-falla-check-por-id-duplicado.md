---
caso: 573
titulo: sobrescribir una regla de negocio de system/ por nombre hace fallar check por ID duplicado
estado: resuelto
resuelto-en: 0.125.0
prioridad: media
version-detectada: 0.124.0
---

# 573 — El override de una regla de negocio falla `check` por ID duplicado

**🟢 resuelto en 0.125.0** · detectado en 0.124.0 · prioridad **media**: `AGENTS.md` ofrece «reemplazar» para
`planning/business-rules/` y `check` lo reconoce como override explícito, pero en la misma corrida lo rechaza
como error. El único camino documentado para cambiar una regla de negocio del sistema deja la instancia en rojo.

## Resumen

`template/AGENTS.md:95` enumera `planning/business-rules/` entre las colecciones donde un archivo con el mismo
nombre o ID que uno de `system/` lo reemplaza, «el del proyecto manda y `check` lo reporta como override explícito
en vez de fallar». `check` emite esa advertencia (`engine/cli/validate.js:250`) y, aparte, el validador de reglas
de negocio recorre `system/` y la carpeta del proyecto juntos y marca el ID repetido como error
(`engine/planning/business-rules.js:49`). Las dos salidas se contradicen y gana la del error: exit 1.

## Reproducción

Desde la raíz del repositorio, con una copia **sin cambios** de la regla del sistema:

```bash
T=$(mktemp -d) && cd "$T"
node <cauce>/engine/cli/ops.js init ops --no-install
cp ops/planning/business-rules/system/BR-OPS-002-propuestas-no-se-autopromueven.md ops/planning/business-rules/
node <cauce>/engine/cli/ops.js check ops/planning; echo "exit=$?"
```

## Síntoma

Corrido el 2026-11-25 con el motor 0.124.0 instalado en una instancia, y repetido el mismo día desde
`feat/large-teams` (`1f6c6d35`) y el 2026-11-26 sobre `57f9cfac`, con la misma salida:

```
⚠ planning/business-rules/BR-OPS-002-propuestas-no-se-autopromueven.md sobrescribe BR-OPS-002-propuestas-no-se-autopromueven.md (override explícito)
✗ business-rules/system/BR-OPS-002-propuestas-no-se-autopromueven.md: BR-OPS-002 duplicado en business-rules/BR-OPS-002-propuestas-no-se-autopromueven.md
1 error(es), 1 advertencia(s)
exit=1
```

## Causa raíz

`engine/planning/business-rules.js:33-52`: `validate(root)` junta en un solo `Map` los IDs de todos los `.md`
bajo `business-rules/`, `system/` incluido, sin saber qué archivo es override de cuál. El cálculo de overrides
vive en `engine/core/ownership.js` (que lista `planning/business-rules` en la línea 65) y lo usa
`validate.js:250` sólo para avisar; `B.validate` (`validate.js:148`) no lo consulta.

**`planning/adr/` tampoco admite el override, por otra puerta.** `AGENTS.md:95` también la enumera. Copiando sin
cambios `adr/system/OPS-002-runtime-autocontenido-y-neutral-al-runner.md` a `adr/`, en la misma instancia:

```
✗ adr/OPS-002-runtime-autocontenido-y-neutral-al-runner.md: nadie lo lee como decisión. Una ADR se nombra NNN-<slug>.md, y la del sistema <ID>-NNN-<slug>.md en system/.
1 error(es), 1 advertencia(s)
```

Ahí no es el ID duplicado: una ADR del proyecto no puede llamarse como una del sistema, así que el override por nombre
que `AGENTS.md` ofrece no existe. Es la misma decisión —qué ofrece `AGENTS.md:95` para estas dos colecciones— y va en
este caso. `planning/rules/` sí lo admite (caso 007).

## Fix propuesto

Que `B.validate` saque de la cuenta de duplicados el archivo de `system/` que un override del proyecto
reemplaza —el mismo conjunto que ya calcula `O.overrides`—, de modo que un ID repetido entre un override y su
original no sea error, y siga siéndolo entre dos archivos que no se reemplazan.

Para `adr/`, la recomendación es la otra salida: sacarla de la lista de `AGENTS.md:95` y decir el camino que ya es la
convención de una ADR, una nueva del proyecto que declara que reemplaza a la del sistema. Una ADR registra una decisión
con su fecha; pisarla por nombre borra el registro de que existió.

**Decidido por la persona el 2026-11-25**: `business-rules/` se arregla en el validador y `adr/` sale de la lista de
`AGENTS.md:95`, con el camino de la ADR nueva que reemplaza. Baja a las instancias en su próximo `upgrade`.

## Tradeoffs

- Una regla del proyecto con **otro** nombre de archivo y el mismo ID que una del sistema **es** override, no
  colisión: `AGENTS.md:92` dice «el mismo nombre o ID», y `identity()` (`engine/core/ownership.js:188`) compara por
  ID. Corrido el 2026-11-26: `BR-OPS-002-otro-slug.md` sale como «sobrescribe BR-OPS-002-propuestas-…» y con el mismo
  error de duplicado. El arreglo lo deja pasar, y la prueba lo cubre. El enunciado anterior decía lo contrario.
- Lo que sigue siendo error es el ID repetido entre dos archivos que no se reemplazan: dos del proyecto, o dos de
  `system/`. La prueba mira los dos.
- `adr/` deja de ofrecer el override: un `adr/` con el nombre de una del sistema hoy ya falla, así que ninguna
  instancia que pase `check` usa esa forma, y quitarla de la lista no rompe a nadie.

## Contexto de descubrimiento

En una instancia sidecar, al cambiar BR-OPS-002 para que el runner promueva las recurrencias vencidas. El override
por nombre dio este error, y la instancia lo resolvió con una regla propia aparte, `BR-PLAN-001`, que `check` acepta.

## Relacionados

- [007](007-el-override-por-nombre-retira-reglas-en-silencio.md): el override por nombre en `planning/rules/`.

## Cierre

Lo que el caso pedía, ítem por ítem:

- **Fix, que el reemplazado no cuente como duplicado**: se hizo. `B.validate(root, replaced)`
  (`engine/planning/business-rules.js`) no registra los IDs de los archivos de `system/` que un archivo del proyecto
  reemplaza, y `engine/cli/validate.js` le pasa esa lista desde `O.overrides()`, el mismo conjunto que ya daba el aviso.
- **Decisión, `adr/` sale de la lista de `template/AGENTS.md`**: se hizo, con el camino de la ADR propia que documenta la
  excepción. `check` ya no avisa «override explícito» para una ADR (`validate.js`). El error de nombre suma el camino
  sólo cuando el archivo tiene la forma de una ADR del sistema (`engine/planning/structure.js`). Así no se agrega a
  `decision-sobre-cache.md`, que la prueba de contratos sigue pidiendo igual.
- **Tradeoff, el mismo ID con otro nombre**: el enunciado decía que era colisión, y al revisarlo se corrigió: es
  override, porque `template/AGENTS.md:94` dice «nombre o ID» e `identity()` compara por ID. La prueba lo pide.
- **Tradeoff, el ID repetido entre archivos que no se reemplazan sigue siendo error**: se hizo, con dos pruebas: dos
  del proyecto, y uno propio que declara el ID de uno del sistema sin llamarse como él.
- **Tradeoff, quitar `adr/` no rompe a nadie**: se comprobó. Una ADR con el nombre de una del sistema ya fallaba
  `check` antes (salida de antes, abajo).

Las citas `archivo:línea` del enunciado son del motor de antes de la tanda (`57f9cfac`); en el código de hoy
`template/AGENTS.md:95` y `:92` están en la 97 y la 94, y `ownership.js:188` en la 189.

Lo corrido:

- La reproducción del caso, con el motor de `HEAD` y con el árbol, en cuatro escenarios:
  - copia sin cambios: antes `exit=1` con «duplicado», ahora `exit=0` con sólo el aviso de override;
  - otro nombre y el mismo ID: el mismo cambio;
  - dos del proyecto con el mismo ID: sigue en `exit=1` y pasa de 2 errores a 1, porque se fue el duplicado falso;
  - la ADR: el «override explícito» se fue, y el error nombra el camino.
- Dos de cada cosa: dos reemplazos a la vez, más una colisión. Con `HEAD` da 3 errores y con el árbol, sólo la
  colisión.
- `test/planning/business-rules-override.test.js`, roja con el motor de antes (2 fallos) y verde después.
- Cinco mutaciones en copias de `ops copy` que antes corrieron verdes, las cinco rojas:
  - no saltear el reemplazado;
  - no pasar la lista;
  - devolver el aviso de ADR;
  - quitar el camino del error;
  - no contar ningún duplicado (la pone roja la prueba de colisión).
- Revisiones independientes hasta una pasada sin nada que impida entregar: dos del diff entero y una de `adviceFor`. La primera encontró
  dos lugares que seguían ofreciendo el override de ADR, y se corrigieron:
  - el `README.md` de la raíz;
  - el informe de `upgrade` (`engine/cli/upgrade-report.js`, que ahora filtra `planning/adr`).

  También quedaba un comentario viejo en `structure.js`, que se corrigió. El contraste del cierre encontró un
  lugar más, el consejo de `upgrade` para un archivo editado bajo `system/` (`adviceFor`,
  `engine/cli/upgrade-report.js`), que le ofrecía a una ADR escribir «la tuya al lado con el mismo ID». Ahora una ADR
  recibe el camino de la propia, y la regla sigue con el suyo. `test/instance/upgrade-report.test.js` lo pide, roja
  contra `HEAD`.

Lo que el enunciado no preveía, anotado:

- `template/planning/adr/README.md` decía que el nombre de una ADR es «la identidad con que se detecta un override»;
  ahora dice que una del sistema no se reemplaza copiándola.
- La prueba vieja de `planning.test.js` afirmaba que una ADR copiada «es override igual». Ese tramo pasó a mirar una
  regla de negocio, y la ausencia del override de ADR la pide la prueba nueva.

**Sin probar:** nada. El cambio es de `check`, y corrió por el CLI en instancias recién creadas.

### Lista de cierre

1. hecho: la salida de antes de los cuatro escenarios, guardada antes de tocar el motor y pegada arriba.
2. hecho: rama `feat/large-teams`, la que está en uso.
3. hecho: `business-rules-override.test.js`, roja con el motor de antes (2 fallos) y verde después.
4. hecho: cinco mutaciones en copias que corrieron verdes, las cinco rojas.
5. hecho: quita un error y un aviso. Las aserciones de ausencia (`doesNotMatch /duplicado/`, `doesNotMatch /override
   explícito/` para la ADR) se vieron rojas con el motor de antes, y antes y después lado a lado en los cuatro
   escenarios.
6. hecho: por el CLI en instancias de `init`, sin dobles, midiendo que el error viejo se fue.
7. no aplica: no depende de un modelo, un runner ni un sistema externo.
8. hecho: corrieron `check` por las cuatro formas y por la de dos reemplazos; no hay otro camino que llegue a
   `B.validate`. Las corridas son sobre la versión final del validador.
9. hecho: dos reemplazos y una colisión a la vez.
10. hecho: `B.validate` tiene un solo llamador. Lo que afirmaba el override de ADR —`AGENTS.md`, el `README.md` de la
    raíz, el de `adr/`, el comentario de `structure.js`, `upgrade-report.js` (el listado y `adviceFor`) y la prueba de
    `planning.test.js`— se corrigió. `adviceFor` lo encontró el contraste del cierre.
11. hecho: la primera y la segunda revisión del diff entero no encontraron nada que impida entregar en este caso; la
    tercera y la cuarta miraron otros casos. `adviceFor` cambió después, y tuvo su propia revisión, la quinta, sin
    nada que impida entregar. Todas están en `review-1.md` del scratchpad; la quinta se escribió tarde, al segundo
    contraste del cierre.
12. hecho: pasada de comentarios sobre el diff entero.
13. hecho: `npm run ci` en verde, con los archivos nuevos stageados.
14. hecho: este cierre recorre Fix propuesto, la decisión, los tres tradeoffs y lo que agregó la revisión.
15. hecho: nombra lo corrido con su salida, lo no previsto y su línea `**Sin probar:**`.
16. hecho: `resuelto` con `resuelto-en: 0.125.0` en el frontmatter y en el encabezado; entrada en «Corregido» del
    CHANGELOG de 0.125.0.
