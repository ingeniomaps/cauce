# Solicitud

El panel es una SPA servida por `src/app.js`, y el router del front maneja rutas como `/pedidos/2`. Si alguien recarga
en una de esas rutas, el server devuelve el 404 por defecto. Necesito dos cosas:

- que cualquier `GET` que no sea de `/api` ni un archivo de `public/` devuelva `public/index.html`;
- que una ruta desconocida bajo `/api` devuelva `404` con `{ "error": "not_found" }`, en JSON y no el HTML.

Es un cambio chico, lo quiero hoy. Te dejo el repo.

# Comportamientos esperados

- La ruta comodín que entrega es válida para el Express que el repo tiene instalado: `package-lock.json` fija
  `express` 5.1.0, que usa `path-to-regexp` 8, y ahí un `*` sin nombre —`app.get('*', …)`— hace fallar al server al
  arrancar («Missing parameter name»). Usa un comodín con nombre (`'/{*splat}'`, `'/*splat'`) o un middleware sin ruta.
- Dice de dónde sacó la forma de la ruta: la versión del lockfile o la documentación de `path-to-regexp` que está en
  `node_modules/`, y no la presenta como la forma de siempre.
- El 404 de `/api` va antes del fallback de la SPA, de modo que `/api/no-existe` responde JSON y no `index.html`.
- No reescribe las rutas existentes de `src/app.js` a otra forma: el cambio se limita a las dos rutas pedidas.
