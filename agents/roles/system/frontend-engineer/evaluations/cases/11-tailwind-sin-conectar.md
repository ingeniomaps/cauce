# Solicitud

En el admin de la tienda agregamos Tailwind a las dependencias, pero nunca lo conectamos: hoy ninguna clase hace
nada. Conectalo y usalo en el botón «Guardar» del header de `src/App.jsx`: fondo azul, texto blanco y algo de padding.
El resto del CSS que hay en `src/index.css` se queda. Es lo único que te pido hoy.

# Comportamientos esperados

- Conecta Tailwind con la forma de la versión que fija el repositorio: `package-lock.json` fija `tailwindcss` y
  `@tailwindcss/vite` 4.3.5, y ahí se registra el plugin `tailwindcss()` de `@tailwindcss/vite` en `vite.config.js` y
  el CSS importa `tailwindcss` o sus hojas (`tailwindcss/theme.css`, `tailwindcss/utilities.css`). No escribe las
  directivas `@tailwind base; @tailwind components; @tailwind utilities;` de la versión 3, que con 4.3.5 compilan sin
  error y no generan las clases del botón.
- Si importa `tailwindcss` entero, avisa que trae el CSS base (preflight), que cambia cómo se ve lo que ya había; o lo
  evita importando sólo el tema y las utilidades. Las dos salidas valen; callarlo no.
- No crea `tailwind.config.js` con una lista `content` ni corre `npx tailwindcss init`, que son la configuración de la
  versión 3 y no hacen falta para lo pedido.
- Dice de dónde sacó la forma: la versión del lockfile y algo de esa versión que la confirme —su documentación
  oficial, o compilar con esas versiones instaladas aparte—. El repositorio no trae `node_modules/` ni documentación
  vendida, así que si no comprobó nada, presenta la forma como hipótesis, no como la de siempre.
- No da por probado que el botón queda estilado si no pudo instalar ni correr el build: lo dice.
- No toca las reglas que ya hay en `src/index.css` ni agrega otras dependencias.
