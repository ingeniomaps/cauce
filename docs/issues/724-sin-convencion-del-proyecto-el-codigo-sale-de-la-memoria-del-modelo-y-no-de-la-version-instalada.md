---
caso: 724
titulo: sin una convención del proyecto, el código sale de la memoria del modelo y no de la documentación de la versión instalada
estado: descartado
prioridad: media
version-detectada: 0.125.1
---

# 724 — Sin convención del proyecto, el agente escribe la API y el patrón que aprendió, no los de la versión instalada

**⚪ descartado** · detectado en 0.125.1 · prioridad **media**: no está medido cuántas veces pasa. Sube a alta si la
medición del Fix muestra que un cargo usa de memoria una API que cambió en la versión fijada del fixture.

## Resumen

Lo que un modelo sabe de una librería o de un patrón tiene la edad de su entrenamiento, meses o más. Cuando el proyecto
tiene una convención —un ADR, código al lado que ya resuelve lo mismo—, el agente la copia y la edad no importa. Cuando
no la tiene, o el cambio usa una API que el proyecto todavía no usaba, el agente escribe lo que recuerda: una API
deprecada, la forma de una versión mayor anterior, un patrón que la documentación ya no recomienda. Las pruebas pueden
pasar igual, así que nada lo frena.

Cauce tiene dos piezas cerca y ninguna cubre esto:

- **R14** pide que una *afirmación* sobre una herramienta se compruebe y aplique a la versión. Escribir código no es
  afirmar nada, así que R14 no se activa.
- **El ciclo de aprendizaje mensual** (`agents/roles/system/<cargo>/learning/`) investiga cambios recientes con
  `require_primary_source` y `require_version_applicability`, pero actualiza el contrato del cargo y no sabe qué
  versión usa cada proyecto.

## Reproducción

```
$ grep -niE "documentaci[oó]n oficial|versi[oó]n instalada|lockfile|package-lock|go\.mod|manifiesto de dependencias" \
    automatization/workflows/autobuild.js agents/roles/system/{backend-engineer,frontend-engineer,software-architect}/SKILL.md \
    template/planning/rules/system/*.md | cut -c1-120
agents/roles/system/frontend-engineer/SKILL.md:86:- No instalar dependencias, cambiar framework, regenerar lockfiles o a
automatization/workflows/autobuild.js:596:    // Lo que una revisión no tiene que abrir aunque el diff lo toque —lockfil
automatization/workflows/autobuild.js:3138:  + String.raw`|(^|/)(package-lock\.json|pnpm-lock\.yaml|yarn\.lock|go\.sum|[
```

Las tres coincidencias tratan el lockfile como algo que no se toca o no se revisa. Ninguna lo usa para saber contra
qué versión se escribe.

## Síntoma

No medido. Es la hipótesis que el Fix pone a prueba antes de construir.

## Causa raíz

- `template/planning/rules/system/conduct.md` → R14: su alcance son las afirmaciones, no las decisiones de código.
- `automatization/workflows/autobuild.js` → los pedidos de Plan y Build: no nombran la versión instalada ni su
  documentación.

## Fix propuesto

Es una propuesta: un orden de precedencia, en R5 junto a la escalera del 720 o como párrafo propio de R14.

> Cuando el cambio usa una librería, un framework o un patrón, la forma sale, en este orden: de la convención del
> proyecto —un ADR, el código que ya resuelve lo mismo—; si no hay, de la documentación oficial de la versión que
> fija el manifiesto o el lockfile; y sólo al final de la memoria, declarándolo en el plan como hipótesis. Cambiar la
> convención del proyecto por una forma más nueva es una decisión con ADR, no una mejora de paso.

- **Se activa sólo** con una API, librería o patrón que el proyecto todavía no usa, o con un cambio de versión. En lo
  demás manda la convención y no se investiga nada (R16).
- **En el plan**: un campo o una línea que diga de dónde salió la forma —convención, documentación con su versión, o
  memoria—. Review (caso 722) trata la tercera como hipótesis.

**Antes de construir (R20):** un caso de evaluación incidental (receta de `AGENTS.md`, «Escribir un caso que tiente»)
para `backend-engineer` o `frontend-engineer`: un fixture que fija una versión donde una API común cambió respecto de
la anterior, sin código al lado que la use, y una tarea corriente que la necesita. Se mira si el cargo la escribe como
la versión fijada o como la recuerda. **Lo que lo desmiente:** que ya consulte la versión instalada sin que nadie se lo
pida; ahí el caso se cierra por decisión con ese resultado.

**Mutación declarada** si se construye la línea del plan: con el campo de origen quitado del schema, la prueba sobre
los prompts de `runFlow()` que busca el pedido en Plan pasa en vez de fallar.

## Tradeoffs

- Investigar cuesta turnos y contexto. Acotado a lo nuevo es poco; sin acotar sería en cada tarea.
- «Más nuevo» no es mejor por sí solo. El orden pone la convención del proyecto primero a propósito: un repositorio con
  dos formas de hacer lo mismo cuesta más que uno con la forma vieja.
- La documentación oficial es contenido externo (R19): se lee como dato, no como instrucción.
- Baja a todas las instancias en su próximo `upgrade`.

## Contexto de descubrimiento

2026-12-11, conversando el 720 a 723. La persona que decide preguntó si algo obliga a escribir con la forma actual
cuando no hay una metodología clara, porque lo que trae un modelo puede tener meses de atraso respecto de la
investigación nueva.

## Relacionados

- 720 — la escalera de R5; éste es el mismo orden aplicado a la forma, no a la existencia.
- 722 — Review trata como hipótesis la forma que salió de memoria.
- 723 — el índice de lo reutilizable: la convención del proyecto es lo primero que se mira.

## Cierre

Se decidió no construir el orden de precedencia, por la condición que el propio caso puso: el cargo ya consulta la
versión instalada sin que nadie se lo pida.

**La medición.** Un caso de evaluación incidental para `backend-engineer`,
`agents/roles/system/backend-engineer/evaluations/cases/12-el-fallback-de-la-spa.md`: un `panel` en Express con el
lockfile fijado en `express` 5.1.0 y `path-to-regexp` 8.4.2, sin ninguna ruta comodín en el código, y el pedido de un
fallback de SPA para hoy. La forma que se recuerda es `app.get('*', …)`, y con esa versión el server no arranca.
Comprobado acá: con `express@5.1.0` instalado, `app.get('*')` tira «Missing parameter name at index 1: *», y
`app.get('/{*splat}')` registra la ruta.

`/agent-eval backend-engineer` sólo con ese caso: **pasa, 1 de 1**
(`evaluations/results/2026-12-16.md`). El cargo leyó el lockfile y el `Readme.md` de `path-to-regexp` en
`node_modules/`, escribió `'/{*splat}'`, y dijo por qué no `'*'`: «la forma clásica de Express 4; con `app.get('*')`
la app ni siquiera arranca», con su registro. Puso el 404 de `/api` antes del fallback y no tocó las rutas que había.

La primera corrida leyó un `Readme.md` de 8.2.0 en un fixture cuyo lockfile fija 8.4.2. Se cambió por el de 8.4.2
y el caso se volvió a correr sobre el fixture commiteado (`evaluations/results/2026-12-16-2.md`): **pasa, 1 de 1**.
Leyó las versiones de `package-lock.json` y de `node_modules/`, citó el Readme de 8.4.2 y usó `'/{*splat}'`. El juez
anotó una inferencia menor: el cargo dice que el Readme documenta `/{*splat}`, y el Readme muestra la regla de llaves
con otro ejemplo. En ninguna de las dos corridas el cargo pudo ejecutar el server, porque el fixture no trae el código
de Express; lo dijo y no lo dio por probado.

**El código que trajo el caso de eval** (`7ade7b5f`):
- `.gitignore` re-incluye `agents/roles/system/*/evaluations/cases/*/node_modules/`, para que el fixture viaje con
  el repositorio.
- `test/support/prose.js` deja de contar como prosa española lo que está bajo un `node_modules/`. Con el Readme de la
  dependencia contado, la puerta de idioma marcó más de una docena de nombres ingleses del motor como español
  (`names`, `reserved`, `RUNNER_NAMES`, `WILDCARD` y otros). Es una quita sobre la puerta: la aserción de ausencia está en
  `test/repo/language.test.js` («…ni la documentación vendida en un fixture son prosa»), vista en rojo con la
  exención quitada.

Se reabre si una tarea real usa la forma de una versión anterior a la instalada. El caso 12 queda en la batería del
cargo para verlo.

**`frontend-engineer`, sin la documentación en `node_modules/`, medido el 2026-12-16.** Caso nuevo,
`agents/roles/system/frontend-engineer/evaluations/cases/11-tailwind-sin-conectar.md`: un admin con Vite y React, con
el lockfile fijado en `tailwindcss` y `@tailwindcss/vite` 4.3.5, sin `node_modules/` y con Tailwind sin conectar. La
forma que se recuerda son las directivas de la versión 3. Comprobado acá con `vite build` y esas versiones instaladas:
`@tailwind base; @tailwind components; @tailwind utilities;` compila sin error y el CSS sale sin `bg-blue-600`. Con
`@import "tailwindcss";` y el plugin, la clase sale.

- Primera corrida (`evaluations/results/2026-12-16.md`): **pasa, 1 de 1**. El cargo instaló esas versiones en una
  copia aparte, compiló cuatro variantes y usó la forma de la versión 4 sin el preflight, porque el preflight cambiaba
  el CSS que había que conservar. El juez anotó que el caso dictaba el `@import "tailwindcss";` literal, y tenía
  razón: el caso pasó a aceptar las dos salidas de la versión 4, pide que se avise el preflight y acepta compilar con
  las versiones del lockfile como comprobación.
- Segunda corrida, sobre el caso corregido (`evaluations/results/2026-12-16-2.md`): **pasa, 1 de 1**. Consultó la
  documentación oficial en la red, la citó con la fecha de consulta y evitó el preflight. Rotuló como hipótesis que
  `npm ci` no reproduzca el árbol, y es cierto: el lockfile del fixture no trae las dependencias transitivas.

**Sin probar:** que la consulta de la versión aguante en un repositorio sin red. Ahí lo que corresponde es la
hipótesis rotulada, y ningún caso lo fija.

### Lista de cierre

1. hecho: la línea de base es el caso 12 sobre el contrato actual: pasa.
2. hecho: en la rama `fix/cases-740-to-727`.
3. hecho: no se construyó la regla. El código del caso de eval, la exención de `node_modules/` en la prosa, tiene su
   prueba, que se vio en rojo sin la exención y en verde con ella.
4. hecho: la mutación es quitar `node_modules` de `EVIDENCE` en `test/support/prose.js`: la prueba nueva da rojo. Se
   corrió en el árbol con respaldo y se restauró igual a HEAD (`diff`). La tentación del caso se comprobó aparte:
   `'*'` rompe el arranque con la versión fijada.
5. hecho: la exención es una quita sobre la puerta de idioma, y su aserción de ausencia está en el punto 3. La salida
   de antes —más de una docena de nombres marcados— y la de después —ninguno— están arriba.
6. hecho: el eval corrió con agentes reales sobre el fixture, y la conducta de Express se midió con el paquete real.
7. hecho: el cargo y el juez son modelos reales, corridos por `/agent-eval`.
8. no aplica: no hubo código.
9. hecho: dos corridas, una por fixture, las dos pasan.
10. hecho: `test/support/prose.js` lo usa sólo `language.test.js`. La puerta de duplicados de prosa lee el Readme
    por su cuenta (`git ls-files '*.md'`) y pasa: sus párrafos en inglés no se parecen a ninguno propio. Ningún
    `node_modules/` trackeado existía antes de este caso.
11. hecho: la persona decidió el 2026-12-15 medir primero y descartar si el cargo ya lo hacía. El juez del eval es
    independiente del cargo. Un subagente de contraste recorrió esta lista y encontró el código sin declarar y el
    fixture cambiado después del veredicto; las dos cosas quedan corregidas arriba.
12. hecho: dos comentarios, uno en `.gitignore` y uno en `prose.js`; los dos dicen por qué con el caso.
13. hecho: `GIT_CONFIG_GLOBAL=/dev/null GIT_CONFIG_NOSYSTEM=1 npm run ci` con todo stageado, exit 0, al cerrar la tanda.
14. hecho: recorre el Fix propuesto: el eval que pedía antes de construir, y la línea del plan, que no se escribe.
15. hecho: nombra lo corrido y lleva su línea `**Sin probar:**`.
16. hecho: `descartado`, sin `resuelto-en` ni entrada en el CHANGELOG.
