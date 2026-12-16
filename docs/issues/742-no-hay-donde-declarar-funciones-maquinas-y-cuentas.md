---
caso: 742
titulo: no hay dónde declarar las funciones, las máquinas y las cuentas de los cargos que trabajan solos
estado: resuelto
resuelto-en: 0.127.0
prioridad: media
version-detectada: 0.126.0
---

# 742 — No hay dónde declarar las funciones, las máquinas y las cuentas de los cargos que trabajan solos

**🟢 resuelto en 0.127.0** · detectado en 0.126.0 · prioridad **media**: era la fase 0 del plan de cargos autónomos; ahora una instancia puede declarar sus funciones y `check` las valida.

## Resumen

Para que una función despierte sola hace falta saber qué cargo es, qué fase toma, en qué máquina corre y de qué
cuenta gasta. Hoy no hay dónde escribirlo: `people.json` dice personas, equipos y roles, y nada más.

## Reproducción

```
$ ls template/organization/
README.md  company.md  domains.md  product.md  roles  workspace.md
$ git grep -n "organization/functions\|organization/machines\|organization/accounts" -- engine | wc -l
0
```

## Fix propuesto

Lo que dicen las secciones 4 y 7 (fase 0) del plan:
- `organization/functions/`, `organization/machines/` y `organization/accounts/`, un JSON por cosa;
- `check` las valida con las siete reglas de la fase 0.

Una instancia sin esas carpetas sigue igual: nada las exige.

**Mutación declarada:** con la comprobación de que la máquina de una función existe quitada, la prueba que declara
una función en una máquina inexistente pasa en vez de fallar.

## Tradeoffs

- Tres carpetas más en `organization/`, que es del proyecto: `upgrade` no las toca.
- Los niveles quedan fijos en Cauce; una instancia que quiera otros abre su caso: el plan no lo prevé.

## Relacionados

- 727 — el pedido.
- 743 — el registro y el tope, que leen esto.

## Cierre

- **Las tres carpetas** (`engine/planning/staffing.js`): `organization/functions/`, `machines/` y `accounts/`, un JSON
  por cosa, leídos sin prototipo. `check` las valida desde `engine/cli/validate.js`, al lado de `people.json`. Sin las
  carpetas no valida nada: la prueba lo fija con una instancia de `init` limpia.
- **Las siete reglas de la fase 0**, cada una con una prueba de rechazo en al menos uno de sus lugares:
  - la función en una sola máquina (una lista se rechaza) y la máquina declarada;
  - la máquina con una cuenta declarada;
  - el cargo existente, en el catálogo o en `agents/`;
  - el nivel del 1 al 4;
  - `takes` y `leaves` fases del ciclo, y `leaves` una lista no vacía;
  - `share` entre 0 y 1, y los topes números mayores que 0;
  - el dueño en `people.json` (probado en la cuenta; la máquina usa la misma comprobación).

  Además, sin regla propia en el plan: el `mode` de la máquina es `intermittent` u `on` (con prueba), los nombres de
  funciones y cuentas van en minúsculas, dígitos y guiones, y cada archivo es un objeto. `runner` y `kind` de la cuenta
  quedan libres, como dice el plan, §4: los lee el lanzador. Sin prueba quedan un `reserveTokens` inválido y un cargo
  propio de `agents/` que pasa.
- **La revisión sumó dos reglas.** El nombre de una máquina tiene la forma del id que genera `engine/config/machine.js`
  (`SHAPE`): con otra, ninguna máquina lo tendría nunca. Y un `__proto__.json` se valida como cualquier otro.
- **Las fases que se pueden tomar** son las de `autobuild` que son trabajo de un cargo: de `Ready` a `Done`. Quedan
  afuera `Triage`, `Pick`, `Classify`, `Commit`, `Milestone review` y `Closing`. Una prueba lee las fases de
  `automatization/workflows/autobuild.js` y falla con una fase nueva hasta que se decide de qué lado va (R27).
- **El Fix pedía «una declaración de ejemplo»**: está en las pruebas y en el banco de abajo. El 727 pedía la de una
  instancia real: va con el piloto, y el 745 la nombra.
- **Los Tradeoffs**: las carpetas son de `organization/` y `upgrade` no las toca (comprobado en el banco). Los niveles
  quedan fijos; ajustarlos es del 746.

**Probado en un banco instalado** (`/var/tmp`, instancia de `init` con el paquete enlazado): la declaración de la
sección 4 del plan pasó `check`. Con la función apuntando a una máquina que no existe, y con nivel 5, `check` sale 1
con el error que nombra el archivo.

**Sin probar:** la declaración de una empresa real. Las instancias de otros proyectos no se tocan desde esta sesión, y
la primera real llega con el piloto (745).

### Lista de cierre

1. hecho: la línea de base es la reproducción del caso. Antes del código ninguna de las 14 pruebas iniciales pasaba,
   salvo la de «sin carpetas pasa».
2. hecho: en la rama `fix/cases-740-to-727`.
3. hecho: 13 de 14 en rojo antes del código. Las 4 que agregó la revisión (forma del nombre, `__proto__`, `leaves`
   ausente, las fases de `autobuild`) dieron rojo contra la versión anterior de `staffing.js`. Todas verdes.
4. hecho: la mutación declarada, sin la comprobación de que la máquina existe, da 1 en rojo («check rechaza una función
   en una máquina que no existe»), en una copia de `ops copy` corrida antes en verde (14 de 14). El contraste la
   repitió con las 18 pruebas finales: el mismo rojo.
5. no aplica: no quita nada.
6. hecho: banco instalado en `/var/tmp`, sin dobles: `init`, el paquete enlazado en `node_modules` y `check` del CLI.
7. no aplica: `check` no depende de un modelo ni de un runner.
8. hecho: después del último cambio de código se repitieron `check` en el banco y la suite entera.
9. hecho: dos rechazos en el banco (máquina inexistente y nivel 5) y dos formas que pasan (con y sin carpetas).
10. hecho: dependían `check` (`validate.js`), `isObject`, que ahora se exporta de `people.js` en vez de escribirse una
    copia más (741 junta las demás), y la lista de palabras inglesas (`staffing`, `account`).
11. hecho: revisión independiente. Encontró el `__proto__.json` que no se validaba, el nombre de máquina sin forma y
    `leaves` ausente con un mensaje confuso; los tres se corrigieron con su prueba.
12. hecho: los comentarios de `staffing.js` dicen por qué se lee sin prototipo, por qué una sola máquina, por qué la
    forma del nombre y qué fases quedan afuera.
13. hecho: `GIT_CONFIG_GLOBAL=/dev/null GIT_CONFIG_NOSYSTEM=1 npm run ci` con todo stageado, exit 0, 2908 en verde.
14. hecho: recorre el Fix (las tres carpetas y las siete reglas), la mutación y los dos Tradeoffs.
15. hecho: nombra lo corrido y lleva su línea `**Sin probar:**`.
16. hecho: `resuelto` con `resuelto-en: 0.127.0`; entrada en «Agregado» de 0.127.0, compartida con el 743.
