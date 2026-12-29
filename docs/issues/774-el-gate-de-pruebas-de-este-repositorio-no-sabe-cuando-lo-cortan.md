---
caso: 774
titulo: el gate de pruebas de este repositorio no sabe cuándo lo cortan, y un corte deja pasar el commit
estado: resuelto
prioridad: media
version-detectada: 0.128.0
resuelto-en: 0.128.1
---

# 774 — El gate de pruebas de este repositorio no sabe cuándo lo cortan, y un corte deja pasar el commit

**🟢 resuelto en 0.128.1** · detectado en 0.128.0 · prioridad **media**: hace falta una suite lenta o dos sesiones a la vez, y el CI lo
ve después. Es sólo de este repositorio: no cambia nada de lo que recibe una instancia.

## Resumen

El 772 le dio a `verify` un plazo menor que el del runner. El gate de este repositorio, `.claude/hooks/tests.js`, no usa
`verify`: tiene su propia espera y sus propios topes, y quedó afuera. Su entrada en `.claude/settings.json` tampoco declara
`timeout`, así que Claude Code lo corta a los diez minutos y corre el commit o el push igual.

Además sus tres comandos llevan la ruta sin comillas, como los del 773: en un clon con un espacio en la ruta, ninguno corre.

## Reproducción

Un repositorio de prueba con el gate en `.claude/settings.json`, sin plazo que le llegue, `"timeout": 8` para no esperar los
diez minutos, y una prueba en `test/repo` que tarda más que eso y sale en rojo:

```bash
claude -p 'Corré exactamente este comando: git commit -m "feat: x"' --allowedTools 'Bash(git commit:*)'
```

## Causa raíz

- `.claude/hooks/tests.js` → `onTree`: espera el candado hasta un tope por paso y corre cada paso con el tope entero, sin
  mirar cuánto le queda al hook.
- `.claude/settings.json`: la entrada no declara `timeout`.

La cuenta con lo de hoy: la suite entera tarda unos cuatro minutos, y un commit con código que no tiene carpeta declarada
corre `test/repo` y después la suite. Con otra sesión corriendo la suya, la espera del candado va antes. Pasa los diez
minutos sin que nada falle.

## Fix propuesto

Usar el plazo del 772, `engine/hooks/deadline.js`, en vez de escribir otro: la entrada declara `timeout` y le pasa el mismo
número al gate, que espera el candado y corre cada paso con lo que quede, y frena antes del corte diciendo por qué. Y las
rutas, entre comillas.

El mensaje no puede ser el de `verify`: manda a reinstalar el adaptador o a acortar una puerta en `ops.config.json`, y acá
ninguna de las dos existe.

## Tradeoffs

- Un commit que hoy entra sin medir pasa a frenar. Es lo que se busca, y `OPS_SKIP_VERIFY=1` sigue siendo la salida.
- Con dos horas de tope, una sesión puede quedar esperando más. El tope de cada paso sigue siendo `gateTimeoutMinutes`.

## Contexto de descubrimiento

Al buscar qué quedaba sin probar después del 772.

## Relacionados

- [767](767-en-este-repositorio-cada-commit-con-codigo-paga-la-suite-entera.md): el que escribió este gate.
- [772](772-un-verify-que-pasa-el-tope-del-hook-deja-pasar-el-commit-sin-verificar.md): el plazo que se reusa.

## Cierre

**El gate usa el plazo del 772.** Su entrada declara 7200 s y le pasa el mismo número como argumento; descuenta lo que lleva
corriendo, y frena antes del corte tanto si espera el candado como si corre la suite. Las tres rutas van entre comillas.

**Medido el 2026-12-29 en sesiones reales de Claude Code 2.1.358**, en repositorios de prueba con el gate, un tope de 15 s y una
prueba que tarda 40 y sale en rojo:

| Gate | Ruta | Qué pasó |
|---|---|---|
| el de `main` | sin espacio | el hook se canceló y **el commit se grabó** |
| el de `main` | con espacio | el hook falló al arrancar y **el commit se grabó** |
| el de esta rama | con espacio | frenado: `test/repo no terminó: Claude Code corta este hook…` |

**El fix y los tradeoffs, uno por uno:**

- El plazo del 772, sin escribir otro: hecho, y vale para la espera del candado y para cada paso.
- Las rutas entre comillas: hecho, en los tres comandos.
- El mensaje es propio y no manda a llaves de una instancia.
- Un commit que antes entraba sin medir ahora frena: es lo buscado, con `OPS_SKIP_VERIFY=1` como salida.
- Una sesión puede esperar más que los diez minutos de antes: se acepta. El tope de cada paso no cambió.

**Lo que el enunciado no preveía:** al frenar esperando el candado, el gate dejaba la copia del árbol en el temporal. Ya no.

**La prioridad**: media, y se mantiene.

**Sin probar:** un corte a los diez minutos reales en este repositorio; se midió con el tope bajado a 15 s.

### Lista de cierre

1. hecho: las dos sesiones con el gate de `main`, y las dos pruebas nuevas en rojo contra ese gate.
2. hecho: rama `fix/773-hook-paths-and-gates`, junto con el 773 y el 775.
3. hecho: dos pruebas en `test/repo/tests-gate.test.js`, rojas antes y verdes después.
4. hecho: 7 mutaciones, cada una en su copia: el plazo al correr y al esperar, el argumento, el texto, la copia que quedaba, el
   número de `settings.json` y sus comillas. Seis en rojo; la del plazo al esperar deja la prueba colgada detrás del candado, y se
   cortó a los 100 s.
5. hecho: reemplaza el tope del hook; antes y después en la tabla.
6. hecho: sesiones reales, sin dobles, y se vio que el commit ya no entra.
7. hecho: el corte y las comillas dependen de Claude Code, y se midieron ahí.
8. hecho: la sesión con el gate nuevo se repitió con el código final.
9. hecho: en pruebas, el gate con el candado tomado por otro proceso.
10. hecho: `holdInTime` lo usa también `verify`, y su mensaje no cambió.
11. hecho: el mismo revisor del 773, en dos pasadas; de ahí salió la copia que quedaba en el temporal.
12. hecho: pasada sobre el diff entero.
13. hecho: `npm run ci` con todo stageado y sin la configuración global de git: 3.030 en verde, exit 0.
14. hecho: resumen, causa, fix, tradeoffs y prioridad, arriba.
15. hecho: arriba, con su línea «Sin probar».
16. hecho: resuelto en el frontmatter y en el encabezado, `resuelto-en: 0.128.1`. El gate no lleva entrada en el CHANGELOG porque
    `.claude/` no viaja en el paquete.
