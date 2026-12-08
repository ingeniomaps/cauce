---
caso: 672
titulo: no hay con qué enmascarar la evidencia
estado: resuelto
resuelto-en: 0.125.0
prioridad: media
version-detectada: 0.125.0
---

# 672 — No hay con qué enmascarar la evidencia

**🟢 resuelto en 0.125.0** · detectado en 0.125.0 · prioridad **media**: `QA.md` pide guardar la salida entera y enmascarar lo que
haga falta, y Cauce no trae con qué. Cada instancia escribe su propio filtro o guarda la salida tal cual, con el token
de la cabecera adentro.

## Resumen

La evidencia de QA es la salida real de un comando o de una API, y esa salida trae lo que no tiene que quedar guardado:
la cabecera `Authorization`, un JWT, una contraseña, el email de un usuario. Cauce detecta credenciales al publicar el
árbol de tareas (`engine/core/secret-scan.js`), pero no las tapa: no hay comando que reciba una salida y la devuelva
enmascarada.

## Reproducción

    printf 'Authorization: Bearer abcdefghijklmnopqrstuvwxyz123456\n' | node engine/cli/ops.js mask

## Síntoma

En `HEAD` imprime el uso y `Comando desconocido: mask`, con exit 2.

## Causa raíz

`engine/cli/ops.js` no tiene el comando. `secret-scan.js` sólo dice qué formato encontró y en qué línea, a propósito
(su encabezado): repetir el valor lo dejaría en el transcript.

## Fix propuesto

`ops mask [archivo]`: lee el archivo o la entrada y escribe la salida enmascarada. Tapa lo que deja actuar en nombre de
alguien: los formatos de `secret-scan.js`, sin una segunda lista; las cabeceras `Authorization` y `Cookie` o
`Set-Cookie`, sueltas, dentro de un JSON o citadas en un comando (`curl -H "…"`), tapando sólo su valor; un JWT; una clave privada; un hash; la contraseña de una URL y la de `curl -u`; y el valor de todo
campo, cabecera, parámetro o variable cuyo nombre diga contraseña, secreto, token, clave de API, clave privada, clave de
acceso o sesión. Tapa también lo que identifica a alguien: el email, el teléfono en un campo que lo nombre y el UUID. De
cada valor deja las puntas, para distinguir dos sin poder usar ninguno; de una contraseña, nada. Una contraseña o un
teléfono sin comillas se tapan hasta donde termina el campo, con sus espacios. Un valor `null`,
`true` o `false` queda, igual que un paquete con su versión (`pkg@1.2.3`) y una dirección de git (`git@host:repo`). Montos,
estados, fechas y códigos quedan como están, porque suelen ser lo que se prueba. Si no puede leer, no escribe nada.
`QA.md` lo nombra en el paso 6.

## Tradeoffs

- **Tapa formatos, no intenciones.** Un secreto partido, codificado o en un campo con otro nombre pasa: lo que se
  guarda se mira igual. El paso 6 lo dice.
- **Un UUID se tapa aunque sea lo que se prueba.** Queda el primer grupo, que alcanza para distinguir dos; si el
  criterio es el identificador entero, esa evidencia no pasa por `ops mask`.
- **No tapa nombres de persona ni números de tarjeta.** Un nombre no tiene forma, y un campo `name` es también el de un
  producto o un plan; una tarjeta no aparece en la evidencia de un toolkit de desarrollo. Se agregan cuando un caso lo
  pida.
- **Las puntas de un valor corto no se dejan**: con menos de 8 caracteres, nada; con menos de 16, dos de cada lado.
- **Por el nombre del campo tapa de más.** `max_tokens: 1000`, `token_type=bearer`, `sessions: 3`,
  `password_changed_at: <fecha>`, `pwd: /ruta` o `tel: 5` pierden el valor: con un nombre así, tapar un dato que se
  quería ver cuesta menos que dejar pasar una credencial.
- **No tapa lo que no tiene nombre ni formato conocido.** Una clave de proveedor suelta fuera de un campo (`sk_live_…`,
  `AIza…`) que `secret-scan.js` no conoce, `DB_PASS` o `pass` (taparía `tests_passed`), `mysql -p…`, `curl -uadmin:x`,
  `X-Amz-Signature` en una URL y `<password>` en XML. Para eso está «lo que no conoce se mira a mano».
- **Pasan el parámetro `code=` de OAuth y los bytes que no son UTF-8.** `code` es también el código de error que se
  prueba; los bytes inválidos salen como `U+FFFD`.
- **Una cabecera sin comillas se lee hasta el final de la línea**, porque suelta, como sale de `curl -v`, no hay otra
  marca de dónde termina. Qué se tapa de ese tramo depende de la cabecera:
  - en `Cookie`, todo par `x=y`, así que un `status=` o un monto que siguieran en esa línea se tapan;
  - en `Set-Cookie`, sólo el primer par;
  - en `Authorization`, sólo la credencial de una pieza y deja lo que sigue, o el tramo entero si el esquema es de
    varias piezas (Digest, la firma de AWS).

  Si la misma cabecera se repite en esa línea, la segunda queda adentro del tramo de la primera: en `Cookie` se tapa
  igual, y en `Authorization` y `Set-Cookie` su credencial pasa entera.
- **Un arreglo de cookies sigue hasta su `]`**, también partido en líneas como lo deja `jq`, con un tope de 64 KB por si
  el `[` no cierra. Un `]` dentro del valor de una cookie, que la norma admite, corta el arreglo y lo que sigue pasa
  entero. Un `[` que no cierra toma como cookies los `x=y` de los 64 KB siguientes, y en `Authorization` tapa los
  strings entre comillas de ese tramo, claves de JSON incluidas. En un arreglo de `Authorization` entre comillas se tapa
  cada credencial; sin comillas (`Authorization:[Bearer …]`, como imprime Go un `http.Header`), sólo la primera y en
  una línea. La forma de Go con `%#v` (`"Authorization":[]string{…}`) pasa entera. Tres bordes inventados de `Authorization` también pasan
  o tapan de más:
  - una comilla suelta en un arreglo sin comillas (`[Bearer …'x]`) deja la credencial entera;
  - un elemento que termina en `\` antes del salto de línea se lleva el siguiente sin tapar;
  - `[null]` en una línea sale `[***]`.
- **Un JSON escapado dentro de un string** (`{"msg": "{\"authorization\": \"Bearer …\"}"}`, común en un log) pasa
  entero: después del nombre viene `\"` y no el `:` que se busca. Los campos por nombre tienen el mismo límite.
- **Una clave privada dentro de un string de JSON** sale con saltos de línea reales: el JSON deja de ser válido, sin
  dejar ver la clave.
- **Tiempo lineal.** Cada patrón que podía recorrer una entrada larga una vez por carácter lleva un ancla a la
  izquierda, una cota o un límite en el próximo encabezado, y el recorrido de las cabeceras avanza aunque el valor ya
  venga tapado. La prueba corre once entradas de 1 MB armadas para colgarlo, cada una con un tope de 5 s. Medidas a
  mano sobre el código final, dieciocho entradas de hasta 1 MB tardan entre 5 y 104 ms, y un JSON de 7 MB, 333 ms.

## Contexto de descubrimiento

Auditoría de una instancia que en su propio repositorio tiene un filtro de evidencia, ítem 28. Viene del mismo paso que
los casos 683 y 669.

## Relacionados

- 669: guardar la salida entera, que es lo que hace falta enmascarar.
- 591: `secret-scan.js`, la lista de formatos que se reusa.

## Cierre

**Fix propuesto.** Se hizo: `ops mask [archivo]` (`engine/cli/mask.js`) y la mención en el paso 6 de `QA.md`. Creció
bastante respecto del primer borrador. Siete pasadas de revisión independiente encontraron fugas y cuelgues, y cada uno
se arregló con su prueba:
- **Contraseñas:** con espacios o con comillas escapadas; las de una URL y las de `curl -u`.
- **Cookies y cabeceras:** cookies sueltas, en JSON y en arreglos, también partidos en líneas; `X-API-Key`;
  `Authorization` dentro de un JSON, citada en un `curl -H` o en un arreglo.
- **Nombres corrientes de un secreto:** `secret_key`, `accessToken`, `STRIPE_SECRET_KEY`.
- **Cuatro patrones que tardaban en tiempo cuadrático**, y una clave PEM sin `END` que se comía el resto de la salida.
- **La lectura de la entrada**, que con `readFileSync(0)` fallaba con `EAGAIN` sobre una tubería grande.

**Tradeoffs.** Cada uno quedó escrito arriba y se contrastó contra el código en la última pasada:
- **Tapa formatos y no intenciones.** Lo dice el paso 6 de `QA.md`.
- **El UUID** se tapa salvo su primer grupo.
- **No tapa nombres ni tarjetas.**
- **Puntas de los valores cortos:** con menos de 8 caracteres no se ve nada, y con menos de 16, dos de cada lado.
- **Tapa de más por el nombre del campo.**
- **Formatos sin nombre ni forma conocidos:** pasan.
- **`code=` y los bytes que no son UTF-8.**
- **Cabeceras sin comillas:** se leen hasta el fin de línea; una `Authorization` o `Set-Cookie` repetida en esa línea
  pasa entera.
- **Arreglos:** hasta su `]`, con el tope de 64 KB y sus bordes.
- **JSON escapado:** dentro de un string pasa entero.
- **La clave PEM dentro de un JSON.**
- **Tiempo lineal.**

**Lo que el enunciado no preveía.**
- **`ops mask` es un comando nuevo.** El caso lo había previsto como extensión de `ops evidence`, pero ese comando
  contrasta una entrada de DONE, así que va aparte.
- **`secret-scan.js` exporta `PATTERNS`**, para no tener una segunda lista de formatos que diverja.
- **La lectura asíncrona de la entrada,** que salió del `EAGAIN` medido por la prueba de tiempo.
- **Lo que encontró la séptima pasada y se declaró en vez de arreglarse:**
  - el JSON escapado dentro de un string, que viene desde el primer borrador;
  - los arreglos de `Authorization` sin comillas, con varias credenciales o partidos en líneas.

**Qué se corrió.**
- **Línea de base:** en `HEAD`, `ops mask` imprime el uso y `Comando desconocido: mask`, con exit 2 (`base672.txt`).
- **Pruebas:** `test/cli/mask.test.js` pasa 14 de 14.
- **Rojo previo:** cada tanda de pruebas nuevas se corrió contra la versión anterior en una copia y dio rojo
  (`rojo672.txt`, `rojo672b.txt` a `rojo672e.txt`). Con la versión de antes de la segunda pasada, la prueba de tiempo
  se colgó: corte por `timeout`, exit 124.
- **Mutaciones:** 18 del primer borrador (`mut672.txt`), 39 de la reescritura (`mut672d.txt`) y las de cada arreglo
  posterior (`mut672c.txt`, `mut672e.txt` a `mut672j.txt`), todas en la copia y restauradas con `diff`. Las que
  sobrevivieron se contestaron así:
  - la cookie de nombre neutro y el `null-` suelto sumaron una prueba;
  - la exclusión de comillas en el par y el `\s*` después del `[` sobraban y se quitaron;
  - la entrada de escapes de la prueba de tiempo se corrigió;
  - las mutaciones que sacaban el ancla del par de cookie y la del email sumaron la prueba de tiempo en otro proceso,
    con tope, y la cota del nombre de campo y el ancla de la URL cayeron con esa misma prueba.
- **Tiempos:** sobre el código final, dieciocho entradas hostiles de hasta 1 MB tardan entre 5 y 104 ms, y un JSON
  de 7 MB, 333 ms (`tiempos672c.txt`).
- **Puerta:** `npm run ci` da 2674 de 2674 (`ci-47.log`).

**Sin probar:** el uso dentro de una sesión real de QA, con un agente guardando su evidencia por `ops mask`; no corrió
ninguna.

### Lista de cierre

1. hecho: `base672.txt`, `ops mask` desconocido en `HEAD` con exit 2.
2. hecho: rama `feat/instance-audit-defects`.
3. hecho: cada prueba nueva se vio en rojo contra la versión anterior y en verde con la nueva (`rojo672*.txt`).
4. hecho: más de 60 mutaciones en la copia, cada una restaurada con `diff`; las que sobrevivieron sumaron prueba o
   se quitó lo que sobraba.
5. no aplica: agrega un comando, un export y el piso de cobertura de `mask.js`. El piso se insertó a mano sobre el de
   `HEAD`, porque `coverage:update` había bajado un punto el de siete archivos ajenos, y eso no entra en este cambio.
6. hecho: se ejerció por el CLI real (`node engine/cli/ops.js mask`), por archivo y por tubería, sin dobles. La prueba
   de tiempo corre el comando en otro proceso, y las revisiones lo sondearon con entradas de hasta 5 MB.
7. no aplica: no depende de un modelo ni de un sistema externo.
8. hecho: corrieron el archivo, la tubería, la terminal sin entrada, el archivo que falta y los argumentos de más. No
   corrió una sesión de agente.
9. no aplica: no coordina nada.
10. hecho: dependen de este cambio:
    - `secret-scan.js` suma `PATTERNS` sin cambiar `scan`, `label` ni `RULES`;
    - `ops-commands.test.js` y la ayuda de `ops` lo nombran;
    - el paso 6 de `QA.md` lo cita;
    - `english-words.txt` declara siete palabras inglesas;
    - el piso de cobertura agrega sólo `engine/cli/mask.js`; los demás quedan como en `HEAD`.
11. hecho: siete pasadas de revisión independiente (`review672` a `review672g`). La séptima sólo encontró una frase
    falsa del caso, que se corrigió sin tocar código. Lo que anotó como raro quedó declarado en «Tradeoffs», incluidos
    los tres bordes que el contraste encontró sin declarar. Después de la séptima sólo cambiaron comentarios, que leyó
    el contraste del cierre.
12. hecho: comentarios recorridos uno por uno sobre `mask.js`, la prueba y el export; cada uno dice un porqué que el
    código no muestra.
13. hecho: `npm run ci` con todo stageado, 2674 de 2674 y exit 0 (`ci-47.log`, después de las correcciones del contraste).
14. hecho: recorre el Fix, cada Tradeoff y lo que la revisión agregó.
15. hecho: nombra lo corrido con su salida y lleva `**Sin probar:**`.
16. hecho: `resuelto` con `resuelto-en: 0.125.0` en los dos lugares, y entrada en «Agregado» de 0.125.0. Dos contrastes
    del cierre (`contraste672/`, `contraste672b/`); lo que encontraron se corrigió antes de cambiar el estado La persona aprobó la frase
    nueva del paso 6 de `QA.md` (2026-12-08).
