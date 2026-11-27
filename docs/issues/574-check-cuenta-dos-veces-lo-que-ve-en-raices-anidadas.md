---
caso: 574
titulo: con una raíz que contiene a otras, el inventario lista dos veces cada servicio y check duplica los avisos
estado: resuelto
resuelto-en: 0.125.0
prioridad: baja
version-detectada: 0.124.0
---

# 574 — El inventario escanea dos veces los servicios de una raíz anidada

**🟢 resuelto en 0.125.0** · detectado en 0.124.0 · prioridad **baja**: no esconde nada, pero infla el número y obliga a
deduplicar a mano para saber cuántas credenciales faltan de verdad.

## Resumen

Un sidecar multi-repo suele declarar la raíz del workspace (`main`, en `..`) y además cada repo (`api`, `bff`…). El
inventario escanea cada raíz por separado, y la del workspace encuentra los mismos servicios que las otras: cada uno
aparece dos veces, como `main/bff` y como `bff`. El aviso de credenciales sin dueño de `check` cuenta las dos.

## Reproducción

Un workspace con un repo `bff` y una instancia sidecar al lado. Con el motor en `$E`:

```bash
W=$(mktemp -d) && mkdir -p $W/bff && git init -q $W/bff
printf '{"name":"bff"}\n' > $W/bff/package.json && printf 'METRICS_TOKEN=\n' > $W/bff/.env.example
cd $W && node $E/engine/cli/ops.js init ws-ops --name ws --mode sidecar --no-install && cd ws-ops
node -e "const f='ops.config.json',c=JSON.parse(require('fs').readFileSync(f));
c.workspaceRoots=[{name:'main',path:'..'},{name:'bff',path:'../bff'}];require('fs').writeFileSync(f,JSON.stringify(c,null,2))"
printf '# Empresa\n\nWs hace cosas.\n' > organization/company.md
node $E/engine/cli/ops.js scan
node $E/engine/cli/ops.js check planning 2>&1 | grep credenciales
```

`organization/company.md` escrito es precondición: con la instancia recién creada `orphanCredentials()` no avisa
nada (`engine/core/onboarding.js:120`, `guide(root).fresh`).

## Síntoma

Corrido el 2026-11-25 desde `feat/large-teams` (`1f6c6d35`), y repetido el 2026-11-26 sobre `57f9cfac` con la misma
salida, recortado:

```
main/bff [node] — sin comandos declarados
    espera METRICS_TOKEN (.env.example)
bff [raíz] — sin comandos declarados
    espera METRICS_TOKEN (.env.example)
2 candidato(s). Cuál es el producto y cuál quedó muerto lo decide una persona.
⚠ credenciales por nombre sin dueño (2, en main/bff, bff): METRICS_TOKEN (main/bff), METRICS_TOKEN (bff) — no aparecen en el mapa ni en las
```

Un servicio y una credencial, contados dos veces. En la instancia donde apareció, con once repos más la raíz del
workspace, el aviso decía diez y eran cinco: al nombrarlas en `organization/workspace.md` pasó a 0.

## Causa raíz

`engine/core/scan.js:219-226`: `inventory()` hace `roots.flatMap(… candidates(dir, root) …)` sin sacar de cada escaneo
los directorios que son, a su vez, otra raíz declarada. `orphanCredentials()` (`engine/core/onboarding.js:141`) recorre
ese inventario tal cual.

El duplicado además cambia lo que `scan` aconseja: «2 candidato(s). Cuál es el producto y cuál quedó muerto lo decide
una persona» invita a declarar muerto a uno de los dos, que son el mismo. Y `onboard` dice «esto es lo que hay:
main/bff, bff». Los dos salen del mismo `inventory()` y se arreglan con él.

## Fix propuesto

En `inventory()`, cuando una raíz contiene a otra declarada, saltear en su escaneo el subárbol de esa otra (comparando
rutas reales), de modo que cada servicio aparezca una sola vez y con el nombre de su propia raíz.

## Tradeoffs

`inventory()` tiene tres consumidores, buscados el 2026-11-25: `ops scan` sin argumento (`engine/cli/wiring.js:147`),
`ops onboard` (`wiring.js:175`, que además le pasa la lista a `OB.guide` para contar servicios) y `orphanCredentials()`
(`engine/core/onboarding.js:141`). Los tres hoy muestran el servicio dos veces (arriba, `scan` lista `main/bff` y `bff`),
así que el arreglo les cambia el listado y el conteo: es lo que se quiere, y la prueba lo mira en los tres. `ops scan
<carpeta>` usa `candidates()` directo y no cambia.

Una raíz que contiene a otra pero no la declara —la del workspace sin la de `bff`— no se toca: ahí el servicio aparece
una sola vez, como `main/bff`.

## Contexto de descubrimiento

Auditoría de una instancia sidecar contra 0.124.0 (2026-11-25), al darle dueño a las credenciales que `check` marcaba.

## Relacionados

113 (el prefijo con el `name` de la raíz, que es lo que hoy deja ver la duplicación).

## Cierre

Lo que el caso pedía, ítem por ítem:

- **Fix, saltear en la raíz de arriba el subárbol de las raíces declaradas que contiene, comparando rutas reales**: se
  hizo en `engine/core/scan.js`. `services()` acepta varias rutas a saltear, comparadas por `realpath`, e `inventory()`
  le pasa a cada raíz las otras raíces declaradas que contiene.
- **Tradeoff, los tres consumidores cambian su listado y su conteo**: se hizo y la prueba mira los tres. `scan` sin
  carpeta y `onboard --json` dan cada servicio una vez, y el aviso de `check` cuenta 2 y no 4.
- **Tradeoff, `ops scan <carpeta>` no cambia**: se comprobó. Usa `candidates()` directo, y la prueba lo nota: la
  primera versión la invocaba con carpeta y no medía nada.
- **Tradeoff, una raíz que contiene repos sin declararlos no se toca**: hay prueba. Siguen saliendo como `bff` y `api`.

Lo corrido:

- La reproducción del caso, ampliada a dos repos, con el motor de `HEAD` y con el árbol:

  | | antes | después |
  |---|---|---|
  | `scan` | `main/api`, `main/bff`, `bff`, `api`: «4 candidato(s)» | `bff`, `api`: «2 candidato(s)» |
  | aviso de credenciales | «(4, en main/api, main/bff, bff, api)» | «(2, en bff, api)» |
  | `onboard` | «main/api, main/bff, bff, api» | «bff, api» |

- `test/planning/nested-roots-inventory.test.js`, roja con el motor de antes (`[ 'api', 'bff', 'main/api',
  'main/bff' ]`) y verde después, junto con `orphan-credentials.test.js`.
- Tres mutaciones en una copia que antes corrió verde. Dos se pusieron rojas: no saltear las raíces, y comparar sin
  ruta real (la ve la prueba del enlace). La tercera sobrevivió: quitar `Boolean(relative)`. Era una condición que
  sobraba, porque `services()` compara sólo carpetas hijas y una raíz nunca se saltea a sí misma, así que se quitó.
- Tres revisiones independientes, la última sin nada que impida entregar en este caso.

Lo que el enunciado no preveía, anotado:

- El duplicado también hacía que `scan` aconsejara decidir «cuál quedó muerto» entre dos que eran el mismo, y que
  `onboard` listara de más. Se arreglan con el mismo cambio.
- Hacía falta un caso con la raíz declarada por un enlace: sin él, la comparación por ruta real no la miraba ninguna
  prueba.
- Dos raíces declaradas con la misma ruta y distinto nombre siguen listando el servicio dos veces. Ya pasaba antes, lo
  vio la primera revisión, y queda anotado sin caso: no se conoce ninguna instancia así.

**Sin probar:** nada. Es un cálculo del motor, y corrió por el CLI en instancias recién creadas.

### Lista de cierre

1. hecho: la salida de `HEAD` sobre la reproducción del caso, guardada antes de tocar el motor.
2. hecho: rama `feat/large-teams`, la que está en uso.
3. hecho: la prueba nueva, roja con el motor de antes y verde después.
4. hecho: tres mutaciones en una copia que corrió verde. Dos rojas; la que sobrevivió señalaba una condición que
   sobraba, y se quitó.
5. hecho: quita los duplicados. Antes y después lado a lado en los tres consumidores, y `deepEqual` sobre la lista
   exacta, visto en rojo con los cuatro.
6. hecho: por el CLI en instancias de `init`, sin dobles, midiendo que las entradas `main/…` se fueron.
7. no aplica: no depende de un modelo, un runner ni un sistema externo.
8. hecho: corrieron `scan`, `onboard` y `check`, con raíces anidadas, sin declarar y por enlace. `ops scan <carpeta>`
   no cambia, por construcción. Todo sobre la versión final.
9. hecho: dos repos anidados, más la raíz de arriba.
10. hecho: `inventory()` tiene tres consumidores y los tres están en la prueba. `services()` y `candidates()` aceptan
    también una ruta sola, como antes.
11. hecho: cuatro revisiones independientes; las dos últimas, sin nada que impida entregar. Sus hallazgos están en el
    scratchpad de la sesión (`review-1.md`); los de la tercera y la cuarta se escribieron al contrastar el cierre, no
    al volver, que es cuando R16 pide escribirlos.
12. hecho: pasada de comentarios sobre el diff entero.
13. hecho: `npm run ci` en verde, con los archivos nuevos stageados.
14. hecho: este cierre recorre Fix propuesto, los tres tradeoffs y lo que agregó la revisión.
15. hecho: nombra lo corrido con su salida, lo no previsto y su línea `**Sin probar:**`.
16. hecho: `resuelto` con `resuelto-en: 0.125.0` en el frontmatter y en el encabezado; entrada en «Corregido» del
    CHANGELOG de 0.125.0.
