---
caso: 688
titulo: el paso 2 de QA nombra las entradas con dos listas distintas
estado: resuelto
prioridad: baja
version-detectada: 0.125.0
resuelto-en: 0.125.0
---

# 688 — El paso 2 de QA nombra las entradas con dos listas distintas

**🟢 resuelto en 0.125.0** · detectado en 0.125.0 · prioridad **baja**: el paso 2 de `template/planning/QA.md` dice por
dónde entra el usuario dos veces, y las dos listas no coinciden. Arriba, «la API pública, la pantalla, el job»; en la
excepción de una biblioteca, «la API, la pantalla o el comando». Un worker cuyo módulo exporta su handler no encuentra
«el job» en la exclusión, y un CLI no encuentra «el comando» en la de arriba.

## Resumen

La excepción de una biblioteca se agregó en el caso 679 con su propia lista, y la revisión de ese caso vio que no
coincidía con la primera. No se tocó ahí para que el texto final fuera el que midió la corrida real.

## Reproducción

    sed -n 8,11p template/planning/QA.md

En `6e4a94d0` devuelve las dos listas citadas arriba.

## Fix propuesto

Una sola lista, arriba, con las cuatro entradas —la API pública, la pantalla, el comando, el job—, y que la excepción
remita a ella en vez de repetirla.

## Tradeoffs

- **Baja a todas las instancias** con `upgrade`, como todo `QA.md`; lo dice el CHANGELOG.
- **La medición del 679 fue sobre el texto anterior.** El cambio no toca la tabla ni la definición de biblioteca,
  sólo qué entradas nombra el paso 2.

## Cierre

- **Una sola lista con las cuatro entradas:** se hizo. El paso 2 dice «la API pública, la pantalla, el comando, el
  job», y la excepción, «su usuario entra por una de esas entradas».
- **Tradeoffs:** los dos se aceptan; el cierre del 679 remite a este caso donde decía que la lista no se había tocado.

Lo que el enunciado no preveía: nada.

Probado: `sed -n 8,11p template/planning/QA.md` muestra una sola lista; `grep` de «la API, la pantalla o el comando»
en `template/` no devuelve nada; `test/workflows/autobuild-qa-guide.test.js`, que cita los títulos de los pasos de
`QA.md`, pasa, y el título del paso 2 no cambió; `npm run ci`, con todo stageado y sin configuración global de git,
exit 0.

**Sin probar:** nada. Las corridas E y F del 679 corrieron con este texto (el `QA.md` de su motor es el de `8ddb861f`):
el paso 2 llevó a QA a la entrada del usuario en el servicio y a la función exportada en la biblioteca.

### Lista de cierre

1. hecho: línea de base: las dos listas en `6e4a94d0`.
2. hecho: rama `fix/human-action-for-a-team`, la de la tanda.
3. no aplica: es prosa de un documento; ninguna prueba mira qué entradas nombra el paso 2.
4. no aplica: no hay prueba que mutar.
5. hecho: quita la segunda lista; `grep` de su texto no devuelve nada.
6. hecho: el archivo que baja a las instancias, leído después del cambio.
7. hecho: el texto lo lee un modelo, y lo leyeron las corridas E y F del 679, con `claude -p` y sin dobles.
8. hecho: «Probado» dice qué se corrió y qué no.
9. no aplica: no coordina nada.
10. hecho: `autobuild.js` cita el paso 2 por su título, que no cambió; el cierre del 679 remite a este caso.
11. hecho: dos pasadas independientes de la tanda; de este caso la primera pidió decir en el CHANGELOG que baja
    con `upgrade` y una redacción más clara de la remisión, y se hicieron.
12. no aplica: no hay comentarios de código.
13. hecho: `npm run ci` exit 0 con todo stageado y `GIT_CONFIG_GLOBAL=/dev/null GIT_CONFIG_NOSYSTEM=1`.
14. hecho: este cierre recorre el fix y los tradeoffs.
15. hecho: lo corrido y la línea «Sin probar».
16. hecho: resuelto en el frontmatter y el encabezado, `resuelto-en: 0.125.0`, y la entrada en el CHANGELOG.
