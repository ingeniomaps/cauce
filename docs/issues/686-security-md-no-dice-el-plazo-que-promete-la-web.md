---
caso: 686
titulo: SECURITY.md no dice el plazo que promete la web
estado: resuelto
prioridad: media
version-detectada: 0.125.0
resuelto-en: 0.125.0
---

# 686 — SECURITY.md no dice el plazo que promete la web

**🟢 resuelto en 0.125.0** · detectado en 0.125.0 · prioridad **media**: hoy no afecta a nadie, porque la web no es pública. Hay
que resolverlo antes de publicarla, porque la web manda a leer `SECURITY.md` como la política completa, y las dos
dicen cosas distintas.

## Resumen

La revisión de la web de Cauce del 2026-12-08 dejó en la página de Seguridad este texto, aceptado por el dueño:

> Por el reporte privado de GitHub, en la pestaña Security del repositorio, nunca en un issue público. Se responde
> que llegó en 5 días hábiles; la política completa está en `SECURITY.md`.

`SECURITY.md` dice lo contrario sobre el plazo:

- **Línea 22:** «Lo mantiene una sola persona. **No hay compromiso de plazo**».
- **Línea 25:** «Se responde que llegó, aunque todavía no haya diagnóstico», sin plazo.

Quien lea la web y después abra la política encuentra dos promesas distintas sobre el mismo acto, y no tiene forma de
saber cuál vale.

## Reproducción

    git show origin/main:SECURITY.md | sed -n 20,27p

En `43b3fa97` devuelve las líneas 22 y 25 citadas arriba. El texto de la web está en el borrador de la página de
Seguridad, que no vive en este repositorio.

## Fix propuesto

Que `SECURITY.md` diga el plazo de acuse que promete la web:

- **Línea 22:** cambiar «No hay compromiso de plazo» por «Se responde que llegó en 5 días hábiles». El argumento de
  no prometer cuarenta y ocho horas puede quedar: ahora explica por qué el plazo es de cinco días y no de dos.
- **Línea 25:** que diga el mismo plazo.
- **Plazo de arreglo:** no se agrega ninguno. La web no lo promete.

- **Quién responde:** «Lo mantiene una sola persona» pasa a nombrar al equipo de Cauce: «Lo responde el equipo de
  Cauce». Lo decidió el dueño el 2026-12-08, porque cuántas personas mantienen el paquete no es algo que quien
  reporta necesite saber. La línea 13, «sólo ve quien mantiene el proyecto», ya habla de un rol y no de un número,
  así que se queda igual.

## Tradeoffs

- **Es una promesa nueva.** Cinco días hábiles se cumplen o no, y no cumplirlos con un reporte real cuesta más que
  no haberlos prometido. Por eso se eligió un plazo de acuse y no de arreglo.
- **No baja a las instancias.** `SECURITY.md` es del repositorio de Cauce, no del molde (`template/`), así que
  `upgrade` no lo lleva a ninguna empresa.

## Relacionados

- 685: otro cambio que salió de la misma revisión de la web.

## Cierre

El dueño decidió el 2026-12-09 resolverlo al revés de lo que proponía el caso: **no se promete plazo**. «No podemos
comprometer una fecha; es mejor sacar que mal informar.» Lo que se alinea es la web con `SECURITY.md`, no al revés.

- **Línea 22, el plazo:** se decidió que no. `SECURITY.md` sigue diciendo «No hay compromiso de plazo», y la razón
  que ya traía —no prometer lo que no se va a cumplir siempre— es la que sostiene la decisión.
- **Línea 25:** se decidió que no; sigue «Se responde que llegó», sin plazo.
- **Plazo de arreglo:** no se agrega, como proponía el caso.
- **Quién responde:** se hizo. La línea 22 dice «Lo responde el equipo de Cauce» en vez de «Lo mantiene una sola
  persona». La línea 13 habla de un rol y se queda igual.
- **El texto de la web:** le toca a quien lleve la web, que no vive en este repositorio. Tiene que sacar «en 5 días
  hábiles» y quedar en «Se responde que llegó». Hasta que eso pase, la contradicción sigue del lado de la web, que
  todavía no es pública.

Lo que el enunciado no preveía: `SECURITY.md` no viaja en el paquete —`files` de `package.json` no lo incluye y
`npm pack --dry-run` no lo lista—, así que el cambio no baja a ninguna instancia ni pide entrada en el CHANGELOG.

Probado: `git diff SECURITY.md` muestra que cambia sólo la línea 22, de «Lo mantiene una sola persona» a «Lo responde
el equipo de Cauce», y que «No hay compromiso de plazo» sigue. `grep -n "una sola persona" SECURITY.md` no devuelve
nada después del cambio y devolvía la línea 22 antes. `npm run ci` pasa con el cambio stageado.

**Sin probar:** el texto de la web, que no está en este repositorio.

### Lista de cierre

1. hecho: línea de base: `SECURITY.md` en `1c93c8e1`, guardado antes del cambio; línea 22 con «una sola persona».
2. hecho: rama `fix/human-action-for-a-team`, la de la tanda.
3. no aplica: es prosa de un documento del repositorio, sin conducta que una prueba pueda mirar.
4. no aplica: no hay prueba que mutar; lo que cuida el caso es el texto, comprobado con `grep` antes y después.
5. hecho: quita «una sola persona»; la ausencia se ve con `grep` vacío después y con la línea 22 antes.
6. hecho: el `diff` y el `grep` sobre el archivo real; lo viejo se fue.
7. no aplica: no depende de un modelo, un runner ni un sistema externo; la web queda en «Sin probar».
8. hecho: «Probado» dice qué se corrió y que la web no.
9. no aplica: no coordina nada.
10. hecho: lo citan `CONTRIBUTING.md:67`, que remite a él sin repetir su contenido, y `ci-scope.js`, que lo trata
    como archivo suelto; ninguno depende del texto cambiado.
11. no aplica: cambio de cuatro palabras en prosa, decidido por el dueño; sin código que revisar.
12. no aplica: no hay comentarios de código.
13. hecho: `npm run ci` exit 0 con el cambio stageado.
14. hecho: este cierre recorre las cuatro líneas del «Fix propuesto» y la web.
15. hecho: lo corrido, lo no previsto y la línea «Sin probar».
16. hecho: resuelto en el frontmatter y el encabezado, `resuelto-en: 0.125.0`. No lleva entrada en el CHANGELOG
    porque `SECURITY.md` no viaja en el paquete.
