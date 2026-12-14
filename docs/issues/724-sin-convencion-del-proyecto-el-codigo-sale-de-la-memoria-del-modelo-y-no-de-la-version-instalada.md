---
caso: 724
titulo: sin una convención del proyecto, el código sale de la memoria del modelo y no de la documentación de la versión instalada
estado: abierto
prioridad: media
version-detectada: 0.125.1
---

# 724 — Sin convención del proyecto, el agente escribe la API y el patrón que aprendió, no los de la versión instalada

**🔴 abierto** · detectado en 0.125.1 · prioridad **media**: no está medido cuántas veces pasa. Sube a alta si la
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
