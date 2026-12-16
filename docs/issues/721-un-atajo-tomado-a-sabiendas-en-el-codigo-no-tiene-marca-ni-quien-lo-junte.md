---
caso: 721
titulo: un atajo tomado a sabiendas en el código no tiene una marca que se pueda buscar ni nada que lo cruce con la Deuda del INBOX
estado: resuelto
resuelto-en: 0.127.0
prioridad: media
version-detectada: 0.125.1
---

# 721 — Un atajo tomado a sabiendas queda en prosa: nada lo junta ni lo cruza con «## Deuda» del INBOX

**🟢 resuelto en 0.127.0** · detectado en 0.125.1 · prioridad **media**: no rompe nada hoy, y el valor depende de cuántos atajos sin
condición haya en código real, que no está medido. Sube a media si la medición del Fix encuentra más de un puñado sin
condición de revisión en una instancia.

## Resumen

El molde ya dice qué es deuda y dónde va: «## Deuda» de `INBOX.md` («un costo que ya estamos cargando en código
nuestro, conocido y no bloqueante»), y el `tech-lead` exige que la deuda aceptada diga qué condición la reabre y dónde
queda registrada. Lo que falta es el lado del código. Ahí el atajo queda como un comentario en prosa —R11 lo admite,
«qué quedó a medias»—, sin forma fija, así que nadie puede listarlos, ver cuáles no dicen cuándo se revisan, ni
cruzarlos con lo que el INBOX registra. «Después» se vuelve «nunca» sin que nada lo muestre.

## Reproducción

```
$ git grep -nE '(//|#) ?(TODO|FIXME|XXX|HACK)\b' -- engine automatization template | wc -l
0
$ git grep -niE '//.*(por ahora|más adelante|a medias|provisional)' -- engine automatization | wc -l
22
$ sed -n 609,610p automatization/workflows/autobuild.js
// Lo que la transcripción de quien revisó muestra leído, contra lo que declaró en `opened` (caso 549). Por ahora sólo
// se anota en el hecho: frenar por esto se decide con los números de las corridas reales.
```

Ése es un atajo bien escrito —dice el límite y qué lo reabre—, y aun así no hay forma de encontrarlo sin leer
`autobuild.js` entero. De los 22, cuántos son atajos y cuántos prosa con «por ahora» no se separó: es parte de la
medición del Fix.

## Causa raíz

- `template/planning/rules/system/code-shape.md` → R11, «Donde ningún nombre alcanza… y qué quedó a medias»: admite el
  comentario y no le da forma.
- `template/planning/INBOX.md` → «## Deuda»: registra la deuda sin un ancla al código.
- `agents/roles/system/tech-lead/SKILL.md` → paso 7: pide «dónde queda registrada» sin un formato que se pueda cruzar.

## Fix propuesto

Es una propuesta, en dos piezas que se deciden por separado.

1. **La marca.** Un atajo deliberado lleva un comentario de forma fija: `shortcut: <el límite>, <qué lo reabre>`. Va en
   R11, como la forma de «qué quedó a medias» cuando es una decisión y no un pendiente.
2. **Quién la junta.** `ops debt` recorre los repositorios de `workspaceRoots` en sólo lectura y devuelve una línea por
   marca, con dos señales: la marca sin condición de reapertura, y la marca sin una entrada en «## Deuda». Es un
   informe y no una puerta: una puerta de la instancia que opine sobre el repo del producto cruza el alcance de R26 (la
   misma razón que en el 404). Si un producto la quiere como puerta, la corre en su propio CI.

**Antes de construir (R20):** correr el grep de la marca —o de las formas en prosa de arriba— sobre una instancia real
y contar los atajos con y sin condición. Lo que lo desmiente: que sean pocos y todos con condición escrita; ahí la
prosa alcanza y el caso se cierra por decisión.

**Mutación declarada** para la pieza 2: con la comprobación de «sin condición» quitada, la prueba con una marca
`shortcut: límite` sin segunda parte pasa en vez de reportarla.

## Tradeoffs

- Otra convención que aprender. Si nadie corre `ops debt`, la marca es un comentario con otro formato.
- Cruzar con el INBOX obliga a que la entrada de Deuda cite el archivo, y eso es una línea más por deuda.
- Baja a las instancias por R11.

## Contexto de descubrimiento

2026-12-11, al comparar Cauce con Ponytail (`DietrichGebert/ponytail`), que marca sus atajos como
`shortcut: <límite>, <cuándo subirlo>` y los junta con `/ponytail-debt`. Lo que Cauce agrega es el cruce con el INBOX,
que Ponytail no tiene.

## Relacionados

- 720 — la escalera de R5; un atajo es lo que queda cuando se para antes del último escalón.
- 722 — Review: una marca `shortcut:` con su condición es una decisión, no un hallazgo, salvo que la carga declarada
  ya la cruce.

## Cierre

**La medición de antes (R20).** En los repositorios de producto de una instancia real hay 91 `TODO`/`FIXME`/`HACK`/
`XXX` y unas 152 formas en prosa («por ahora», «temporal», «for now», «workaround»). En una muestra de 25 marcas, casi
ninguna dice qué la reabre: la mayoría son «TODO: Implement X», y una está atada a una fase. Lo que desmentía el caso
(«pocos y todos con condición») no se cumplió. La persona decidió construir las dos piezas el 2026-12-15.

- **Pieza 1, la marca** (`9d820feb`): R11, en `template/planning/rules/system/code-shape.md`, da la forma. Es una
  línea que es sólo el comentario y empieza con `shortcut: <el límite>, <qué lo reabre>`. `template/planning/INBOX.md`
  dice que la entrada de Deuda nombra el archivo.
- **Pieza 2, `ops debt <ops-root> [--json]`** (`engine/cli/debt.js`):
  - lee con `git grep -z` lo trackeado de cada raíz de `workspaceRoots`, o de cada repositorio dentro de ella si la
    raíz es la carpeta que los contiene, sin la propia instancia;
  - señala `sin-condicion` y `sin-deuda`, contando una entrada de Deuda —de `INBOX.md` o de `inbox/deuda/`— si nombra
    la ruta entera;
  - sale 0 siempre, porque es un informe; una raíz que no se lee se dice por stderr, y un planning sin `INBOX.md` es un
    error.
- **La causa raíz del tech-lead** (paso 7 de `agents/roles/system/tech-lead/SKILL.md`, «dónde queda registrada»): no se
  tocó. La forma que pedía ahora la da R11, que el cargo lee como regla del sistema. Cambiar el SKILL.md vencería su
  eval, y no hay una conducta suya que medir distinta.

- **La prioridad**: la condición para subir a media («más de un puñado sin condición») se cumplió en la medición, y
  el frontmatter la sube. Se construyó en esta misma tanda.
- **El Tradeoff de que nadie corra `ops debt`**: es un informe, y nada lo corre solo. Una instancia que lo quiera
  como puerta lo pone en el CI de su producto. Si nadie lo corre, la marca queda como un comentario con forma fija:
  sigue siendo buscable a mano, que es más de lo que había.

**La clave `tasks`, probada el 2026-12-16.** Primero en un banco real (`ops init`, un remoto bare y `ops tasks
init`): con la entrada de Deuda en `people/ana/INBOX.md` del árbol, `ops debt` dejó la marca sin `sin-deuda` cuando
corría como ana, y la señaló cuando corría como otra persona. Después, en la prueba «con la clave `tasks`, cuenta la
Deuda de la carpeta propia y la global del árbol, no la de otra persona» de `test/cli/debt.test.js`. Con `debt.js`
leyendo sólo el `planning/` de ops (`V.inboxSections({ root: planning })`) dio 1 rojo, y verde al restaurarlo con
`diff`.

**Sin probar:** el comando sobre los repositorios de la instancia real de la medición, que no se tocan desde esta
sesión.

### Lista de cierre

1. hecho: la línea de base es la medición de la instancia real, arriba. Antes del código no existía el comando: las
   cuatro primeras pruebas fallaron las cuatro.
2. hecho: en la rama `fix/cases-740-to-727`.
3. hecho: las 4 pruebas iniciales en rojo sin el comando. Las 6 que agregó la revisión dieron rojo contra la versión
   anterior de `debt.js`. Todas verdes, 10 de 10.
4. hecho: la mutación declarada en el caso, sin la comprobación de «sin condición», da 2 en rojo sobre el código
   final, en una copia corrida antes en verde. Antes se vieron en rojo otras dos: sin el cruce con Deuda (2) y la marca
   reconocida en cualquier lugar de la línea (4).
5. no aplica: no quita nada.
6. hecho: las pruebas corren el CLI sobre repositorios git reales en un temporal. La revisión lo corrió sobre una
   instancia de `init` real con un repositorio al lado.
7. no aplica: no depende de un modelo ni de un runner.
8. hecho: la mutación declarada se repitió sobre el código final.
9. hecho: dos formas de raíz (un repositorio y la carpeta que los contiene) y dos fuentes de Deuda (`INBOX.md` e
   `inbox/deuda/`). La de `inbox/deuda/` la pidió el contraste y fija una conducta que la vista ya tenía: no se vio en
   rojo.
10. hecho: dependían el texto de R11, el de la sección Deuda del INBOX del molde, la entrada del CHANGELOG y
    `cleanEnv`, que ahora se exporta de `engine/cli/destroy.js`. La regla no nombra `tools/ops.js`, porque
    `planning-template.test.js` frena una regla que nombra un archivo del toolkit.
11. hecho: revisión independiente y un subagente de contraste sobre esta lista. La revisión encontró tres defectos,
    corregidos con su prueba:
    - la raíz por defecto del sidecar (`..`) no se leía;
    - un nombre con `:` o con acento se perdía o salía entre comillas;
    - una salida grande de `git grep` se leía como «no es un repositorio».

    Lo opinable también entró: la prosa dice «una línea que es sólo el comentario», el cruce exige la ruta entera, y un
    planning sin INBOX es un error.
12. hecho: cada comentario de `debt.js` dice un porqué que el código no dice: qué no es una marca, por qué `-z`, por
    qué la carpeta y por qué la ruta entera.
13. hecho: `GIT_CONFIG_GLOBAL=/dev/null GIT_CONFIG_NOSYSTEM=1 npm run ci` con todo stageado, exit 0, al cerrar la tanda.
14. hecho: recorre el Fix propuesto: las dos piezas, la medición previa, la mutación declarada y las tres causas raíz
    (R11, INBOX, tech-lead), con lo que pasó con cada una.
15. hecho: nombra lo corrido y lleva su línea `**Sin probar:**`.
16. hecho: `resuelto` con `resuelto-en: 0.127.0`; entrada en «Agregado» de 0.127.0.
