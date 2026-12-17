---
caso: 725
titulo: lo que upgrade crea si falta no se renueva nunca, y planning/backlog/README.md ya quedó viejo
estado: resuelto
resuelto-en: 0.127.0
prioridad: baja
version-detectada: 0.125.1
---

# 725 — Lo que `upgrade` crea si falta no se renueva nunca

**🟢 resuelto en 0.127.0** · detectado en 0.125.1 · prioridad **baja**: la instancia que creó su `planning/backlog/README.md`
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

## Cierre

- **El arreglo** (`80ee19bb`, `3da4e2a3`, `243181f4`):
  - `planning/backlog/README.md` entra en `RENEWABLE` con las huellas de v0.100.0 (`bb0d537393938d09`) y v0.108.0
    (`299ccea13d6cbda7`).
  - `planning/inbox/README.md` entra con lista vacía.
  - `.gitattributes`, `organization/workspace.md` y `planning/RECURRING.md` quedan en `KEPT`, con su razón.
  - Una prueba nueva recorre lo que `upgrade` crea si falta y exige que cada archivo esté en uno de los dos lados, y en
    uno solo.
- **`planning/LESSONS.md` no entra, y el Fix propuesto lo mandaba a entrar.** El cierre de `autobuild` le escribe
  filas al «Registro», así que como renovable salía «conservado… no recibió lo nuevo» en cada `upgrade` de toda
  instancia que cerró una lección. Lo encontró la revisión independiente, midiéndolo con los dos motores. Queda en
  `KEPT`, como `RECURRING.md`.
- **La alternativa descartada**: no avisar cuando el manifiesto anota el molde actual. Choca con `init --force`, que
  anota el molde aunque conserve el archivo propio, y ahí el aviso tiene que salir: se probó y rompió dos pruebas.
- **`.gitattributes`**: no entra. Un proyecto que le suma líneas tendría el aviso en cada `upgrade` sin que nada esté
  mal.
- **La corrida real**: instancia creada con 0.110.0 publicada (`backlog/README.md` con sha `2f68159f…`). El control con
  0.126.0 publicada dejó el texto viejo; el motor de la rama imprimió `↻ planning/backlog/README.md…` y lo dejó igual al
  molde (`86063385…`).

- **El Tradeoff de las huellas**: la prueba recalcula las huellas desde todos los tags en cada corrida. Con dos
  archivos más tarda unos 4,4 s; se revisa si pasa de diez.

**Sin probar:** una instancia real de un equipo que haya editado su `backlog/README.md`. La prueba cubre que se
conserve y avise.

### Lista de cierre

1. hecho: la línea de base es la instancia de 0.110.0 actualizada con 0.126.0 publicada: el texto viejo se quedó.
2. hecho: en la rama `fix/cases-740-to-727`.
3. hecho: «upgrade renueva el backlog/README.md…» en rojo antes del arreglo y verde después. «las lecciones que
   escribió el cierre de autobuild no hacen avisar a upgrade» en rojo con `LESSONS.md` de vuelta en `RENEWABLE`.
4. hecho: mutaciones en una copia, corrida antes en verde, todas en rojo:
   - sacar `backlog/README.md` de `RENEWABLE` (2);
   - una huella de 0.108.0 equivocada (1);
   - sacar `inbox/README.md` (1).

   Además, `LESSONS.md` de vuelta en `RENEWABLE` (2), corrida en el árbol con respaldo y restaurada igual al índice.
5. hecho: quita `LESSONS.md` de la renovación. La aserción de ausencia es la prueba de las lecciones: que `upgrade` no
   nombre `LESSONS.md`. Se vio en rojo devolviéndolo.
6. hecho: la instancia real de 0.110.0, con el motor publicado de control y el de la rama, sin dobles.
7. no aplica: no depende de un modelo ni de un runner.
8. hecho: después del último cambio de código se repitió el escenario de la revisión. Con `LESSONS.md` e
   `inbox/README.md` editados y dos `upgrade` seguidos, `LESSONS.md` no se nombró y el inbox editado avisó, que es lo
   correcto.
9. hecho: dos archivos renovables nuevos y tres que se conservan, cada uno con su prueba o su razón.
10. hecho: el párrafo del README que lista lo que `upgrade` renueva se corrigió. La entrada del CHANGELOG ya no nombra
    `LESSONS.md`.
11. hecho: dos revisiones independientes. La primera encontró el aviso de `LESSONS.md`, y la segunda, que faltaba
    su aserción de ausencia. Un subagente de contraste recorrió esta lista y pidió el Tradeoff de las huellas
    (arriba).
12. hecho: los comentarios de `RENEWABLE` y de `KEPT` dicen por qué entra o no cada archivo; el fixture lleva su
    origen y su fecha.
13. hecho: `GIT_CONFIG_GLOBAL=/dev/null GIT_CONFIG_NOSYSTEM=1 npm run ci` con todo stageado, exit 0, al cerrar la tanda.
14. hecho: recorre el Fix propuesto ítem por ítem: `backlog/README.md`, `inbox/README.md`, `LESSONS.md` (que no entra,
    con su razón), `.gitattributes`, y `workspace.md` y `RECURRING.md`.
15. hecho: nombra lo corrido y lleva su línea `**Sin probar:**`.
16. hecho: `resuelto` con `resuelto-en: 0.127.0`; entrada en «Corregido» de 0.127.0.
