---
caso: 725
titulo: lo que upgrade crea si falta no se renueva nunca, y planning/backlog/README.md ya quedó viejo
estado: abierto
prioridad: baja
version-detectada: 0.125.1
---

# 725 — Lo que `upgrade` crea si falta no se renueva nunca

**🔴 abierto** · detectado en 0.125.1 · prioridad **baja**: la instancia que creó su `planning/backlog/README.md`
antes de 0.111.0 sigue leyendo una explicación de las líneas de trabajo que ya no es cierta, y nada se lo dice. No
pierde trabajo ni frena nada.

## Resumen

Los archivos de `TEMPLATE_OWN` con `'upgrade'` (`engine/core/ownership.js` → `TEMPLATE_OWN`, `addedPaths`) se crean
si faltan y no se vuelven a tocar. El 711 abrió una salida para `planning/QA.md`: `RENEWABLE`, que lo reemplaza
mientras tenga el texto de una versión publicada o el que anotó el manifiesto. Los demás siguen sin esa salida, y uno
ya cambió de una forma que deja mal a quien lo lee: `planning/backlog/README.md`.

Medido por tag (`git rev-parse <tag>:template/<archivo>`, versiones distintas entre todos los `v*`):

| Archivo | Versiones publicadas | Qué es |
|---|---|---|
| `planning/backlog/README.md` | 3: `v0.100.0`, `v0.108.0`, `v0.111.0` | sólo texto de Cauce; tiene el hueco |
| `.gitattributes` | 2: `v0.70.0`, `v0.106.0` | texto de Cauce que el proyecto edita y le suma líneas |
| `planning/inbox/README.md` | 1 | sólo texto de Cauce; sin hueco todavía, lo tiene en su primer cambio |
| `planning/LESSONS.md` | 1 | sin hueco todavía |
| `organization/workspace.md` | 5 | lo completa el proyecto |
| `planning/RECURRING.md` | 5 | lo completa el proyecto, y lleva un marcador con la fecha |

## Reproducción

En un banco fuera de `/tmp` y de `$HOME`, con el paquete publicado:

    mkdir p && (cd p && npm init -y && npm install @ingeniomaps/cauce@0.110.0)
    git init -b main app && cd app && echo a > a.txt && git add a.txt && git commit -m inicio
    node ../p/node_modules/@ingeniomaps/cauce/engine/cli/ops.js init --runner claude --install
    # commit de la instancia
    cd ops
    npm install --save-exact --save-dev @ingeniomaps/cauce@0.125.1
    node tools/ops.js upgrade .
    sha1sum planning/backlog/README.md node_modules/@ingeniomaps/cauce/template/planning/backlog/README.md
    diff planning/backlog/README.md node_modules/@ingeniomaps/cauce/template/planning/backlog/README.md

## Síntoma

    versión: 0.110.0
    2f68159f16cbc3b495a9a208411d873b535688aa  planning/backlog/README.md
    upgrade exit=0
      planning, organization y todo lo propio quedaron intactos
    2f68159f16cbc3b495a9a208411d873b535688aa  planning/backlog/README.md
    86063385d4de95cdc2708e1a462f64bb76761864  node_modules/@ingeniomaps/cauce/template/planning/backlog/README.md
    21,22c21,23
    < - **`line: <nombre>` lo hace de una línea de trabajo**: sólo lo ve el árbol en la rama `line/<nombre>` —el que
    <   arma `ops line`—, y el principal deja de ofrecerlo. Sin `line`, el hito es del árbol principal.
    ---
    > - **`line: <nombre>` lo hace de una línea de trabajo**: sólo lo ve la sesión que lleva esa línea —`/autobuild
    >   <nombre>`, o `--line <nombre>` en `context` y `claim`—, y la principal deja de ofrecerlo. Sin `line`, el hito
    >   es de la principal.

Lo que la instancia lee describe el modelo de líneas de antes de 0.111.0 (`9a7ade93`, «keep work lines inside the
session folder»).

## Causa raíz

- `engine/cli/instance.js` → `plannedAdditions`: un archivo de `addedPaths()` que ya existe se saltea, salvo que esté
  en `RENEWABLE`.
- `engine/core/ownership.js` → `RENEWABLE`: hoy sólo trae `planning/QA.md`, que es lo que decidió el 711.

## Fix propuesto

Sumar a `RENEWABLE` los que son texto de Cauce, con las huellas de sus versiones publicadas salvo la actual:

- `planning/backlog/README.md`: las de `v0.100.0` y `v0.108.0`.
- `planning/inbox/README.md` y `planning/LESSONS.md`: lista vacía hoy. Entrar ya hace que el primer cambio les exija
  la huella anterior, porque la prueba de `upgrade-renew.test.js` recorre todo `RENEWABLE`.
- `.gitattributes`: decidir si entra. Las dos versiones publicadas se reconocen igual, y un proyecto que le sumó
  líneas queda del lado del aviso, que es la dirección segura; lo que cambia es que el aviso aparece en cada
  `upgrade` hasta que el proyecto lo resuelva.

`workspace.md` y `RECURRING.md` no entran: los completa el proyecto, y el de `RECURRING.md` además no tiene una forma
publicada fija.

La prueba que recalcula las huellas desde los tags ya existe y no hay que escribir otra: recorre `RENEWABLE`.

## Tradeoffs

- Cambia lo que baja a las instancias: un archivo que hasta hoy era «del proyecto y nunca se toca» pasa a renovarse
  mientras nadie lo haya editado. Por eso se decide.
- Para `.gitattributes`, un aviso en cada corrida a quien le sumó líneas.
- La prueba de huellas mira todos los tags en cada corrida; con más archivos tarda un poco más.

## Contexto de descubrimiento

Al construir el 711 se miraron los demás archivos `'upgrade'` de `TEMPLATE_OWN`, como el caso pedía. Reproducido en
un banco propio con los paquetes publicados 0.110.0 y 0.125.1.

## Relacionados

- 711: la salida `RENEWABLE` para `planning/QA.md`, de la que éste es la extensión.
- 237: el `QA.md` como archivo del proyecto; la misma clase de archivo.
- 128: avisar sin escribir en un archivo del proyecto (`.gitignore`).
