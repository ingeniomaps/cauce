---
caso: 782
titulo: el motor corre y dicta npm en proyectos que usan pnpm, yarn o bun
estado: resuelto
prioridad: media
version-detectada: 0.128.0
resuelto-en: 0.128.1
---

# 782 — El motor corre y dicta `npm` en proyectos que usan pnpm, yarn o bun

**🟢 resuelto en 0.128.1** · detectado en 0.128.0 · prioridad **media**: `init --install` deja un segundo lockfile en un proyecto que no
usa npm, y desde ahí el guard de Verify corre las pruebas con npm. Se evita instalando a mano.

## Resumen

Cauce necesita Node y git. El gestor de paquetes es del proyecto, y ahí el motor supone npm: lo corre al instalar, lo dicta
en sus mensajes y, fuera de pnpm, lo usa para correr las pruebas de un commit.

## Reproducción y síntoma

El 2026-12-30, en bancos propios, con pnpm 10.30.2, bun 1.3.14, yarn 1.22.22 y yarn 4.19.0.

- **`ops scan`** escribe `npm run test` en el mapa de un proyecto con `pnpm-lock.yaml`, `bun.lock`, `yarn.lock` o
  `packageManager`.
- **`init --install --mode embedded --force`** en un proyecto de pnpm o de bun corre `npm install` y deja un
  `package-lock.json` al lado del suyo. Desde ahí el guard de Verify deja de usar pnpm, porque `package-lock.json` gana, y el
  de dependencias frena por tener dos lockfiles.
- **El guard de Verify** corre `npm run test` en un proyecto de yarn o de bun, y en el servicio de un monorepo de pnpm, cuyo
  lockfile está en la raíz.
- **`make upgrade`** corre `npm install` siempre.
- **El CI que siembra `init`** y el ciclo mensual de los cargos propios corren `npm ci` con `cache: npm`, que falla si no hay
  `package-lock.json`.
- **El guard de dependencias** frena, en un proyecto de yarn o bun, cambios de `package.json` que no mueven el lockfile, como
  un script.
- **El guard que cuida el motor** no ve la carpeta donde pnpm y bun lo guardan de verdad: la ruta que cuida es un enlace.

## Causa raíz

En 0.128.0:

- `engine/core/scan.js:68` arma `npm run` fijo.
- `engine/hooks/verify.js:463` elige entre npm y pnpm mirando sólo la copia del índice.
- `engine/cli/ops.js:56` y `engine/cli/bootstrap.js:91` corren y dictan `npm install`.
- `template/Makefile:34` y los mensajes de `upgrade-report.js`, `check.js`, `runners.js`, `files.js` y `template/tools/ops.js`
  nombran npm.
- `template/.github/workflows/ci.yml:29` y los cuatro `npm ci` de `automatization/github/cauce-learning.yml`.
- `engine/hooks/dependencies.js:18` conoce qué clave es inerte para npm y para pnpm, y para ninguno más.
- `engine/hooks/files.js` → `engineWrites` compara contra `node_modules/@ingeniomaps/cauce` sin resolver el enlace.

## Fix propuesto

1. **Un solo lugar que dice el gestor**, `engine/core/package-manager.js`: primero `packageManager`, después el lockfile,
   subiendo hasta la raíz del repositorio; si nada lo dice, npm. `init` mira sólo la carpeta y, si no dice nada, quién lo
   lanzó (`pnpm dlx`, `bunx`, `npx`).
2. **Que lo usen todos** los de la causa raíz. Los dos workflows corren antes de que haya motor: llevan el mismo criterio
   escrito en el shell, y una prueba los compara.
3. **Medir qué claves de `package.json` son inertes en yarn y en bun**, y declararlas en el guard de dependencias.
4. **Que el README y `OPERATING.md` digan** qué hace falta —Node y git— y qué queda a elección.

Se descartó agregar una clave a `ops.config.json`: repetiría lo que `packageManager` y el lockfile ya dicen.

## Tradeoffs

- `make upgrade` le pregunta el comando al motor, así que en un clon sin `node_modules` pide instalar primero. Con npm
  antes andaba igual.
- El `ci.yml` de una instancia que ya existe es suyo y `upgrade` no lo toca: quien no usa npm lo cambia a mano.
- Un proyecto que hoy corre sus pruebas con npm por tener yarn o bun va a correrlas con su gestor. Si la máquina no lo tiene,
  el commit se frena.
- Yarn con Plug'n'Play no deja `node_modules`, que es de donde se carga el motor. No se soporta: hay que declarar
  `nodeLinker: node-modules`.
- El motor sigue siendo de Node: correrlo con bun o deno no es parte de este caso.

## Contexto de descubrimiento

Lo pidió quien mantiene el toolkit al construir el 781.

## Relacionados

- 781 — el otro supuesto sobre lo que hay en la máquina, un permiso para `mktemp`.
- 068 — pnpm dentro de la copia del índice, que es donde Verify elige el gestor.

## Cierre

**Qué se corrió**, el 2026-12-30, con los gestores de «Reproducción» y un registro local que servía esta versión:

- **`init --install`** con pnpm, bun, yarn 1 y yarn 4, en la raíz de un proyecto, en `ops/` y dentro de un workspace de pnpm o
  de bun: cada uno instaló con el suyo, con el motor en `node_modules` y sin un `package-lock.json` de más.
- **`make upgrade`** en esas instancias y en una de npm, once en total: cada una lo corrió con su gestor. El registro servía
  una sola versión, así que prueba el comando y no el salto a una más nueva.
- **El guard de Verify** sobre un commit real, con los cinco: el verde pasa y el rojo frena, también en un monorepo y con el
  lockfile sin commitear. Con yarn 4 y sin commitear el suyo, frena con el mensaje de yarn, que pide correr `yarn install`.
- **El guion del CI** con los cinco, sin gestores de la máquina en el `PATH`: instala congelado y deja el motor.
- **Una revisión real de `ops work`** sobre un proyecto de bun, sin permiso para npm: corrió `bun run test` y cerró la tarea,
  después de probar `npm test` dos veces y que el permiso la frenara. Es la del 781.

**El fix, parte por parte:**
- Punto 1: hecho, en `engine/core/package-manager.js`.
- Punto 2: hecho, con todos los de «Causa raíz».
- Punto 3: hecho, midiendo cada clave con los gestores reales. En bun mueven el lockfile las dependencias, `overrides`,
  `resolutions`, `trustedDependencies` y el `name` de un paquete hijo; en yarn 1, sólo las dependencias; en yarn 4, además
  `name`, `bin` y `resolutions`.
- Punto 4: hecho.

**Los tradeoffs, uno por uno:**
- `make upgrade` sin motor sale con 2 y dice que falta instalar. Está en el CHANGELOG.
- El `ci.yml` existente: está en el CHANGELOG, con qué cambiar.
- Si falta el gestor en la máquina, el bloqueo de Verify lo nombra en vez de parecer una prueba en rojo.
- Plug'n'Play: `init` avisa que el motor no quedó en `node_modules` y nombra `nodeLinker`. El límite está en `OPERATING.md`.
- El motor sigue siendo de Node, y el README lo dice.

**Lo que el enunciado no preveía:**
- `pnpm install` en una carpeta dentro del workspace de otro instala ese otro y sale con 0. Va con `--ignore-workspace`, e
  `init` comprueba que el motor haya quedado.
- Yarn 2 en adelante se niega a instalar en una carpeta sin lockfile que cuelga de otro proyecto. `init` le deja uno vacío.
- Pnpm, yarn 1 y bun cierran un script en rojo con una línea propia, que tapaba el error en el mensaje de Verify.
- Un `Makefile` nuevo con el motor anterior instalado no sabe con qué gestor traerlo: pide instalar primero.

**Lo que se deja así:**
- `engine/hooks/line-scope.js` reconoce `npm run ops --` y no la forma de los otros gestores.
- El CI, con yarn 2 en adelante, puede necesitar la versión en `packageManager`: ver «Reabierto».
- `init --install` con yarn 4 y `CI=true` falla: yarn no escribe el lockfile ahí. Se instala sin esa variable.
- Dentro de un repositorio de pnpm, `npx … init --no-install` dice `npm install`, y los mensajes de después dicen pnpm
  mientras la instancia no tenga lockfile.

**Sin probar:** Windows; y `yarn dlx`, que se simuló con la variable que usa para anunciarse.

### Lista de cierre

1. hecho: «Reproducción», y las pruebas nuevas en rojo contra el motor de antes.
2. hecho: rama `fix/781-close-without-mktemp`, la misma del 781.
3. hecho: `package-manager.test.js`, `ci-install.test.js` y `dependencies-managers.test.js`, en rojo y después en verde.
4. hecho: 25 mutaciones en una copia, todas en rojo y el control en verde. Dos pasaban —el orden de los lockfiles y
   no vaciar un `yarn.lock` que ya está— y las cubrieron pruebas nuevas.
5. hecho: una prueba falla si un workflow vuelve a `cache: npm` o `run: npm ci`; el antes y el después, arriba.
6. hecho: lo de arriba, con gestores reales.
7. hecho: pnpm, bun, yarn 1 y yarn 4. GitHub se corrió al reabrirlo.
8. hecho: `init`, `make upgrade` y el guard de Verify se repitieron con los cinco después del último cambio al código.
9. hecho: dos lockfiles a la vez, un proyecto dentro de otro y un enlace.
10. hecho: se buscó cada `npm` en lo que viaja a una instancia.
11. hecho: el mismo revisor independiente en dos pasadas, la segunda sobre lo que cambió y sobre estos cierres, sin nada en
    el código que impida entregar.
12. hecho: los comentarios que agrega el diff, uno por uno.
13. hecho: `check`, `automation:check`, `integration:check`, `dead-code` y `coverage` en verde, con todo stageado y sin la
    configuración global de git: 3.078 pruebas.
14. hecho: fix y tradeoffs, arriba.
15. hecho: arriba, con su línea «Sin probar».
16. hecho: estado en sus dos lugares, `resuelto-en: 0.128.1` y la entrada del CHANGELOG.

## Reabierto el 2026-12-31: yarn 4 fallaba en GitHub

Se corrieron los dos workflows dentro de GitHub, en un repositorio de prueba, con una rama por gestor. npm, pnpm, bun y yarn 1
pasaron. **Yarn 4 sin `packageManager` falló en los dos**, con un lockfile que había escrito la 4.9.2:

```
➤ YN0028: │ -  version: 8
➤ YN0028: │ +  version: 10
➤ YN0028: │ The lockfile would have been modified by this install, which is explicitly forbidden.
```

**Causa:** el guion instalaba el último yarn 4, y yarn cambió el formato del lockfile en 4.14 y en 4.15. Acá no se había visto
porque el lockfile y el guion usaban la misma versión. Medido con la última de cada minor, de la 2.4.2 a la 4.19.0; la 3.0.2
no llegó a instalar:

| Formato | Lo escribe |
|---|---|
| 4 y 5 | yarn 2.4 y 3.1 |
| 6 | yarn 3.2 a 3.8 |
| 8 | yarn 4.0 a 4.13 |
| 9 | yarn 4.14 |
| 10 | yarn 4.15 a 4.19 |

**Fix:** el guion elige yarn por el formato del lockfile. Si igual no puede instalar, dice que se declare la versión.

### Cierre del reabierto

**Qué se corrió**, el 2026-12-31:

- **En GitHub, con el guion final**, trece ramas y los dos workflows en cada una. Pasaron doce: npm, pnpm, bun y yarn 1 y 4, con
  y sin `packageManager`, y yarn 3 también de las dos formas. npm sin declarar pasó antes, en `main`, con el guion anterior, que
  para npm es el mismo. La trece tiene un lockfile de yarn 4.0.2: falla, como se esperaba, y el aviso dice qué declarar.
- **Del ciclo mensual** corrió el job `discover`, que instala y busca cargos propios. No había ninguno, así que no se llamó a un
  modelo. Los otros tres jobs instalan con la misma variable.
- **Acá, con yarn reales**, el guion de antes y el nuevo sobre los mismos proyectos: con 3.2.4, 3.8.7, 4.1.0, 4.6.0, 4.13.0 y
  4.14.1 antes fallaba y ahora pasa; con 4.15.0 y 4.19.0 pasa igual que antes. Con CRLF, los formatos 6, 8 y 10 pasan.

**Lo que se deja así.** Las dos primeras están en `OPERATING.md`:
- Con yarn 2, 3.1 y 4.0 hay que declarar la versión, salvo que el proyecto traiga su yarn con `yarnPath`. En 4.0.2 el lockfile guarda los `checksum` de otra forma.
- Acertar el formato no alcanza siempre. Yarn guarda el hash de sus parches para `typescript`, `resolve` y `fsevents`, y cambia
  entre versiones: con esos paquetes, un lockfile de 4.1.0 falló con 4.13.0, y uno de 4.6.0 pasó.
- El aviso sale ante cualquier fallo de yarn, también con un lockfile desactualizado. El error de yarn queda arriba.

**Sin probar:** los jobs `research`, `propose` y `publish` dentro de GitHub.

Lista de cierre del reabierto:

1. hecho: las corridas en rojo de yarn 4 en GitHub, arriba.
2. hecho: rama `fix/782-yarn-lockfile-format`.
3. hecho: `ci-install.test.js`, en rojo contra el guion anterior y en verde con el nuevo.
4. hecho: nueve mutaciones en una copia, todas en rojo, y el control en verde.
5. hecho: el antes y el después del mismo lockfile, en GitHub y acá.
6. hecho: lo de arriba, sin dobles.
7. hecho: en GitHub, los dos workflows.
8. hecho: las trece ramas se repitieron después del último cambio al guion.
9. hecho: seis formatos de lockfile, y cada gestor con y sin `packageManager`.
10. hecho: el guion vive en dos archivos y una prueba los compara; se buscó `yarn@4` y `packageManager` en lo que viaja.
11. hecho: un revisor independiente en dos pasadas, la segunda sobre el guion final y este cierre, sin nada en el código que
    impida entregar. De la primera salieron el CRLF, el texto del aviso y la prueba de npm que falla.
12. hecho: los comentarios del diff, uno por uno.
13. hecho: `npm run ci` en verde, con todo stageado y sin la configuración global de git: 3.078 pruebas.
14. hecho: arriba.
15. hecho: arriba, con su línea «Sin probar».
16. hecho: estado en sus dos lugares, `resuelto-en: 0.128.1` y la entrada del CHANGELOG.
