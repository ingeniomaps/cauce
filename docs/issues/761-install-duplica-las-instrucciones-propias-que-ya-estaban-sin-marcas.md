---
caso: 761
titulo: `automation install` agrega la sección de `workspace/CLAUDE.md` aunque su texto ya esté en el archivo sin marcas, dice que lo conservó, y `doctor` no ve el duplicado
estado: resuelto
resuelto-en: 0.128.0
prioridad: baja
version-detectada: 0.127.0
---

# 761 — `automation install` duplica las instrucciones propias que ya estaban sin marcas, dice que conservó el archivo y `doctor` no lo ve

**🟢 resuelto en 0.128.0** · detectado en 0.127.0 · prioridad **baja**: muerde una sola vez, al adoptar `workspace/` (673) en una sidecar que ya copiaba sus instrucciones con un script propio. Pero el doble se carga en cada sesión y nada lo avisa.

## Resumen

Antes del 673, una sidecar que quería instrucciones propias en la carpeta del runner las copiaba con su propio
script. Al pasar a 0.125.0 o posterior, `install` agrega `workspace/CLAUDE.md` al final del `CLAUDE.md`, entre marcas,
sin mirar si ese texto ya está afuera de ellas. El resultado son dos copias. La salida dice «conservado CLAUDE.md
(tiene cambios tuyos)», que sugiere que no lo tocó, y `doctor` no avisa nada sobre el duplicado.

## Reproducción

```bash
W=$(mktemp -d) && cd "$W"
node $HOME/Code/personal/cauce/engine/cli/ops.js init ops --mode sidecar
cd ops && git init -q && npm install -D --save-exact @ingeniomaps/cauce@0.127.0
mkdir -p workspace && printf '# Reglas propias\n\nUsar pnpm en todos los repos.\n' > workspace/CLAUDE.md
cp workspace/CLAUDE.md "$W/CLAUDE.md"          # lo que hacía el script propio de la instancia
node tools/ops.js automation install . claude | grep CLAUDE
grep -c "Usar pnpm" "$W/CLAUDE.md"
node tools/ops.js automation doctor . claude | grep -i propio
```

## Síntoma

Corrido el 2026-12-21 con 0.127.0:

```
= claude: conservado CLAUDE.md (tiene cambios tuyos)
2
```

El archivo queda así:

```
# Reglas propias

Usar pnpm en todos los repos.

<!-- cauce:propio inicio — se edita en workspace/CLAUDE.md, no acá -->

# Reglas propias

Usar pnpm en todos los repos.

<!-- cauce:propio fin -->
```

Una segunda corrida de `install` no lo cambia, porque la sección ya coincide con su fuente. `doctor` no dice nada de la
sección propia: sólo los dos avisos de siempre para un `CLAUDE.md` del usuario.

## Causa raíz

- `engine/automation/own-files.js:171-184`: compara sólo el hash de la sección entre marcas (`liveDigest`). Sin
  sección, `live` sale vacío y va derecho a `placeInstruction`, sin mirar el resto del archivo.
- El «conservado» lo imprime `engine/automation/index.js:390` por el bloque de Cauce. Que en la misma corrida `own-files` le
  agregue la sección no se dice en ninguna línea que lo nombre como cambio al archivo conservado.
- `warnings` (`own-files.js:232`) busca sólo copias que faltan, que quedaron atrás o que se apartaron. No busca la
  fuente repetida fuera de las marcas.

## Fix propuesto

Si el texto de la fuente (sin espacios de los bordes) ya aparece en el archivo fuera de las marcas, `install` no lo
agrega. En su lugar avisa: «el texto de `workspace/CLAUDE.md` ya está en `CLAUDE.md` sin marcas: borralo de ahí para
que lo mantenga Cauce». `doctor` dice lo mismo. Y la línea que agrega la sección se imprime aunque el adaptador haya
conservado el archivo.

## Tradeoffs

- La comparación es literal. Una copia levemente distinta (con otro título, o editada a mano) no se detecta.
- No se borra nada que no esté entre marcas: el texto de afuera lo escribió la persona.

## Lo que no es defecto

La sesión también reportó que una sección propia editada en la raíz no se repone en el install siguiente. Eso es lo que
decidió el 673: no se pisa lo editado en vivo, y se dice con «✗ … se editó … y no se pisó» y con un aviso de
`doctor` (`own-files.js:175` y `:250`). No se abre caso.

## Contexto de descubrimiento

Lo encontró la sesión de la primera instancia real que se preparó para el piloto del 745, al pasar a 0.127.0. Esa
instancia copiaba `workspace/` a la carpeta del runner con su propio script, y lo resolvió de su lado.

## Relacionados

- 673: de dónde salen `workspace/` y las marcas.
- 745: el piloto.

## Cierre

Se hizo la parte del fix que hacía falta. `install` ya no agrega la sección propia cuando el mismo texto de
`workspace/<archivo>` está en el archivo de instrucciones fuera de las marcas, en líneas enteras y sin importar el fin
de línea. Lo dice con un ✗, y `doctor` avisa el duplicado, también cuando la sección ya estaba puesta
(`engine/automation/own-files.js`, `outside`). Lo de afuera no se toca.

Recorrido del caso:

- **Fix propuesto, no agregar y avisar:** hecho, con el mensaje que pedía el caso.
- **Fix propuesto, que `doctor` diga lo mismo:** hecho.
- **Fix propuesto, imprimir la línea que agrega la sección aunque el adaptador conserve el archivo:** se decidió que no:
  ya se imprimía. Con el motor de `main`, en el banco, salen «= claude: conservado CLAUDE.md (tiene cambios tuyos)» y
  después «✓ claude: workspace/CLAUDE.md quedó al final de CLAUDE.md». Mi reproducción del caso cortó la salida con
  `head` y la segunda línea no se vio, así que el segundo punto de «Causa raíz» era falso. Lo confirmó la primera
  revisión con una sonda propia.
- **Tradeoffs, la comparación es literal:** sigue siéndolo, en líneas enteras. La primera revisión encontró que, como
  subcadena, una fuente `pnpm` coincidía con «Usar pnpm siempre». Ahora se compara con el borde de línea y con CRLF
  normalizado, con prueba de los dos casos. Una copia editada a mano no se detecta, y lo dice el CHANGELOG («si el mismo
  texto ya está»).
- **Tradeoffs, no se borra lo de afuera:** hecho. La salida que propone el aviso se probó en el banco: al borrar la
  copia de afuera, el `install` siguiente pone la sección y la regla queda una vez.
- **Lo que no es defecto** (la sección editada en vivo no se repone): no se tocó, es lo que decidió el 673.
- **Lo que el caso no preveía:**
  - La comparación incluye el texto que entrega Cauce en el mismo archivo. Una fuente que fuera exactamente una línea
    entera de ese texto se tomaría como duplicado, y el aviso pediría borrar texto de Cauce. Lo encontró la primera
    revisión (fuente `# Cauce para Claude Code`). Queda anotado y no se arregla: exige que el texto propio entero sea
    una línea de Cauce.
  - Mientras haya duplicado, su aviso tapa en `doctor` el de «quedó atrás» o «se apartó» para ese archivo.
  - Tres falsos negativos raros que anotó la segunda revisión: espacios al final de una línea de la copia, una fuente
    cuya primera línea tiene sangría y está copiada a mitad del archivo, y un BOM al principio de la fuente. Quedaron
    arreglados al saldar lo pendiente, antes de publicar: la comparación descarta el BOM, los espacios finales de cada
    línea y las líneas en blanco de los bordes, y ya no le quita la sangría a la primera línea.
  - Una fuente de una sola línea genérica (`# Reglas`) se toma como duplicado si esa línea aparece suelta afuera: `install`
    no pone la sección y `doctor` pide borrar algo que no es copia. Con varias líneas hace falta el bloque entero y
    seguido. Lo anotó la revisión de lo pendiente; queda como límite, porque un texto propio de una línea es raro.

**Probado:**

- **Línea de base:** tres de las cuatro pruebas nuevas, rojas con el motor anterior: la regla quedaba dos veces,
  `doctor` no decía nada y la copia en CRLF se duplicaba. La de la fuente vacía pasa con el motor anterior, como debe; la
  pone roja la mutación que saca la guarda. La prueba de las copias que cambian espacios, bordes, sangría o BOM, sumada
  al saldar lo pendiente, se vio en rojo con el código del cierre.
- **Banco real**, sidecar de `init` con `workspace/CLAUDE.md` copiado a mano a la carpeta del runner:
  - con el motor de `main`, la regla queda dos veces después de `install` y sigue igual tras un segundo `install`;
    `doctor` no avisa nada de la sección propia;
  - con el motor final, queda una vez, `install` dice «✗ … ya está en … sin marcas y no se agregó» y `doctor` lo
    avisa;
  - borrando la copia de afuera, el `install` siguiente pone la sección: una regla y las dos marcas;
  - con Gemini y Codex, cada uno con su `GEMINI.md` y su `AGENTS.md` copiados igual, en la misma sidecar: los dos
    `install` dicen el ✗, `doctor` avisa los dos, y la regla queda una vez en cada archivo.
- **Mutaciones**, en una copia hecha con `ops copy` que corría en verde, con respaldo y `diff`:
  - Dan rojo ocho: no saltar en `install`; no avisar en `doctor`; sin la guarda de fuente vacía; mirar el archivo entero
    y no lo de afuera de las marcas; sin normalizar CRLF; comparar como subcadena; saltar sin decirlo; y saltar también
    con la sección ya puesta. Esta última la encontró sobreviviendo el contraste, y se le sumó la aserción.
  - Al saldar lo pendiente, tres más y una que antes sobrevivía, las cuatro en rojo: sin descartar el BOM, sin los
    espacios finales, sin las líneas en blanco de los bordes —la que antes era sacar el `.trim()`, sin prueba— y volver
    a `.trim()`, que le quita la sangría a la primera línea. Y una que encontró la revisión: recortar cada línea por
    los dos lados toma por igual dos sangrías distintas; se le sumó el caso negativo y da rojo.
  - Sobrevive una, que se dice. Sacar `instruction &&` del condicional de `install` es equivalente: si no es
    instrucción, no hay sección viva sólo cuando el archivo no existe, y ahí `outside` da falso.

**Sin probar:** nada de lo que el caso enumera.

### Lista de cierre

1. hecho: línea de base: las dos pruebas nuevas en rojo contra el motor anterior, y el banco con el motor de `main`.
2. hecho: rama `fix/cases-759-762`.
3. hecho: las pruebas nuevas se vieron en rojo antes del cambio o por mutación, y están en verde.
4. hecho: catorce mutaciones en una copia en verde, sobre el código final —diez del cierre y cuatro al saldar lo
   pendiente—. Trece dan rojo y sobrevive una, equivalente y dicha. Todas restauradas con `diff`.
5. hecho: quita el agregado del texto duplicado. La prueba afirma que la regla queda una vez y que no hay marcas, y la
   mutación que devuelve el agregado la pone roja. En el banco, la salida de antes y la de después, lado a lado.
6. hecho: banco real sin dobles; lo viejo (dos copias) se fue y lo nuevo avisa.
7. no aplica: no depende de un modelo ni de un sistema externo; el runner sólo lee el archivo.
8. hecho: «Probado» enumera el banco, la salida que propone el aviso y las mutaciones; lo que no, está en «Sin
   probar».
9. hecho: tres runners en la misma sidecar, cada uno con su archivo. Cada archivo se evalúa aparte y no se pisan.
10. hecho: `outside` la usan sólo `install` y `warnings` del mismo archivo. `withoutOwn` no cambió, y la siguen usando
    `session-load.js` y `engine/automation/index.js`. El registro `.cauce/own-files.json` no anota nada cuando se salta, y `uninstall` sigue
    funcionando (sonda de la primera revisión).
11. hecho: dos pasadas independientes y el contraste, con sus hallazgos recorridos en este cierre. La primera
    encontró que la prueba no cuidaba el ✗ y que comparaba por subcadena. La segunda revisó ese arreglo. El contraste
    encontró la mutación que sobrevivía.
12. hecho: el comentario de `asLines` y `outside` dice el porqué y nombra el caso. En la prueba hay otros dos: uno nombra
    el caso y otro dice que la sección ya puesta se sigue manteniendo. Ninguno repite lo de al lado.
13. hecho: `npm run ci` con todo stageado y las variables del job.
14. hecho: este cierre recorre las tres partes del fix, los dos tradeoffs, lo que no es defecto y lo que no se preveía.
15. hecho: lo corrido, lo que no se preveía y la línea «Sin probar».
16. hecho: resuelto en el frontmatter y en el encabezado, `resuelto-en: 0.128.0`, y entrada en el CHANGELOG.
