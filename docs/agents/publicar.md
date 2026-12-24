# Publicar una versión

Se lee entero antes de sacar una versión, reintentar una que falló o usar el respaldo de `NPM_TOKEN`.

El merge del PR de release cambia la
versión de `package.json` en `main` y eso dispara `release.yml`, que publica con `npm publish
--provenance` y crea el tag con la release: no hay tag que empujar a mano, y ninguna credencial de npm
guardada en el repositorio —no guardarla es la mitad del punto—. Si falla después del merge, se
reintenta con `gh workflow run release.yml`: reconoce lo que ya salió y no lo repite. En el minuto y pico
en que npm todavía no muestra una versión recién publicada, la reconoce recién cuando npm la rechaza, después
de correr la puerta (caso 425).
Esa demora llegó a 25 minutos sin ningún incidente abierto. Que el registro muestre la versión anterior no
prueba que no salió: se vuelve a consultar sin caché antes de mirar `status.npmjs.org`, y no se republica con
`NPM_TOKEN` encima de una versión que npm ya aceptó.
Lo que abre ese PR es una entrada nueva en el CHANGELOG, y la de los cargos la escribe el motor: al
sellar la propuesta que `agent-promote` aplicó, la anota en la versión que todavía no salió —la minor
siguiente si no hay una abierta—. El resto de las entradas se siguen escribiendo a mano.
La vía manual se queda porque es la única salida si el trusted publishing falla, no porque sea el
camino principal.
**Ese respaldo necesita `NPM_TOKEN` exportado**: `.npmrc` lo expande desde el entorno, no desde `.env`.
Ese archivo no viaja con el repositorio —está gitignoreado; el guard de secretos que lo bloquea por nombre
corre en las instancias, no acá—, así que un clon nuevo hay que dárselo a mano con su
única línea: `//registry.npmjs.org/:_authToken=${NPM_TOKEN}`.
Corré `set -a; . ./.env; set +a` antes de `npm publish`, o `make release-check`, que lo carga, corre
la puerta entera y se detiene sin publicar. El `npm publish` no se envuelve en un target a propósito:
en una instancia el guard de dependencias lo bloquea por su nombre, y un target que lo corriera adentro no
matchearía ese patrón. Acá ese guard no corre —`.claude/settings.json` activa sólo `git-add` y el gate de pruebas—, así que
nada frena un `npm publish`: lo sostiene la línea de `AGENTS.md` que remite acá.
`git push` y `gh` no lo necesitan —van por la cuenta de la máquina—, y esa asimetría es la que hace
parecer que ya está cargado. Los nombres de las credenciales están en `.env.example`.
