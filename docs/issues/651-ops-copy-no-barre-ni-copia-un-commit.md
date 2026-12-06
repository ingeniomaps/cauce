---
caso: 651
titulo: ops copy no barre sus copias ni copia un commit
estado: resuelto
resuelto-en: 0.125.0
prioridad: media
version-detectada: 0.125.0
---

# 651 — `ops copy` no barre sus copias ni copia un commit

**🟢 resuelto en 0.125.0** · detectado en 0.125.0 · prioridad **media**: es un pedido. Una instancia con el temporal en memoria
acumuló copias de mutaciones hasta quedarse sin RAM, y escribió su propio barrido.

## Resumen

Dos huecos del mismo comando:

- **Nadie borra las copias.** `ops copy` sin destino deja `cauce-copy-<repo>-XXXXXX` en el temporal del sistema y
  «nunca borra» (caso 536). Cada mutación deja una, de hasta 500 MB. El caso 536 no dice quién limpia.
- **No copia un commit.** La copia es del árbol vivo. Para revisar o probar una entrega mientras quien construye sigue
  editando hace falta lo que el commit graba, y hoy se arma a mano.

## Reproducción

    node tools/ops.js copy .            # tres veces
    ls -d "${TMPDIR:-/tmp}"/cauce-copy-*
    node tools/ops.js copy --sweep
    node tools/ops.js copy . --commit HEAD

## Síntoma

Con el motor de `main` (e01103d1), las tres copias quedan, y:

    copy: bandera desconocida --sweep. Acepta: --max-mb.
    copy: bandera desconocida --commit. Acepta: --max-mb.

## Causa raíz

`engine/cli/copy.js`: el encabezado declara que nunca borra, `mkdtempSync` crea la copia en `os.tmpdir()`, y lo copiado
sale siempre de `git ls-files -co` sobre el árbol. `engine/cli/args.js` no declara otra bandera que `--max-mb`.

## Fix propuesto

- `ops copy --sweep [--older-than <horas>] [--apply]`: lista las `cauce-copy-*` que cuelgan directo del temporal; sin
  `--apply` no borra. Se queda la que tiene algo escrito hace menos de 6 horas, la que tiene un proceso parado adentro,
  la de otro usuario y lo que no sea una carpeta. Decidir y borrar van separados (R23).
- `ops copy <repo> [destino] --commit <ref>`: escribe lo que ese commit graba por un índice propio, sin tocar el del
  repositorio ni el árbol.

## Tradeoffs

- **Es un borrado nuevo.** Lo acotan el prefijo, que sea hija directa del temporal por ruta real, y el dueño. Y se
  niega entero si el temporal no es desechable: una ruta relativa, la raíz, el home o una carpeta dentro de un
  repositorio.
- **Se niega de más** cuando el home vive dentro del temporal —un contenedor con `HOME=/tmp/x`— o cuando un ancestro
  del temporal tiene `.git`. Es la dirección segura y el mensaje dice por qué.
- **El proceso parado adentro sale de `/proc`**: fuera de Linux queda sólo la edad.
- **La edad recorre la copia entera**: con dependencias instaladas adentro son decenas de miles de entradas.
- **Lo que identifica una copia es el prefijo**: una con destino nombrado no se barre, salvo que se la haya nombrado
  `cauce-copy-…` dentro del temporal.

## Contexto de descubrimiento

Auditoría de una instancia sidecar: barre las copias con más de 6 horas que ningún proceso tiene abiertas, y revisa
sobre una copia del commit para que quien construye siga.

## Relacionados

- 536: el comando.
- 355: los procesos y las sobras que nadie ve.

## Cierre

**Fix propuesto, barrido.** Se hizo: `engine/cli/copy-sweep.js`. `leftovers` decide, `refusal` y `undisposable` niegan
nombrando la ruta, y el borrado va aparte y con `--apply`.

**Fix propuesto, copia de un commit.** Se hizo: `--commit <ref>` en `engine/cli/copy.js`, por `read-tree` y
`checkout-index` con un índice propio.

**Tradeoffs.** El borrado nuevo: la revisión independiente midió que con `TMPDIR=.` borraba una carpeta de trabajo con
el prefijo; ahora se niega si el temporal es relativo, la raíz, el home o lo contiene, o está en un repositorio. `/proc`
fuera de Linux: sin medir. Lo que identifica una copia es el prefijo, y queda así. La edad recorre la copia entera:
sin medir cuánto tarda con dependencias instaladas. El tope de 20.000 entradas se decidió que no: dejaba sin barrer justo las copias pesadas y
con un motivo falso, y se quitó.

**Lo que el enunciado no preveía.** El índice temporal de `--commit` llevaba el prefijo de las copias y el barrido lo
listaba: se renombró. `--apply` y `--older-than` sin `--sweep` se aceptaban calladas: ahora se rechazan. El barrido se niega de más con el home dentro del temporal: anotado en Tradeoffs.

**Qué se corrió.**

- Con el motor de `main`: `copy: bandera desconocida --sweep. Acepta: --max-mb.`, y lo mismo con `--commit`.
- En este repositorio: `ops copy . --commit HEAD` dio 3262 archivos del commit, sin el caso sin commitear; `ops copy
  --sweep --older-than 0 --apply` la listó y la borró, y el `ls` siguiente no la encontró.
- `TMPDIR=.` y un temporal dentro de un repositorio: `exit=1` con el motivo, y la carpeta con el prefijo sigue.
- La revisión, con temporales y home falsos: trece corridas, entre ellas enlace a un repositorio, worktree y temporal
  inexistente.
- Catorce mutaciones en una copia, las catorce rojas; la de la edad, después de sumar su caso.

**Sin probar:** cuánto tarda la edad sobre una copia con dependencias instaladas; macOS y Windows; una copia de otro usuario en un temporal compartido; la carrera real entre listar y
borrar; `--commit` con submódulos o LFS.

### Lista de cierre

1. hecho: las dos banderas contra el motor de `main`, rechazadas.
2. hecho: rama `feat/instance-audit-defects`.
3. hecho: las pruebas pasan con el cambio; su rojo se vio por mutación, porque el comando no existía.
4. hecho: catorce mutaciones en una copia, las catorce rojas.
5. hecho: la copia sigue sin borrar su destino; `copy.js` sólo borra el índice temporal que él mismo crea para `--commit`. Lo que borra es el barrido, y la prueba de que sin `--apply` no se borra nada se vio roja con la mutación.
6. hecho: el comando real sobre este repositorio y el temporal de la máquina, creando y barriendo una copia propia.
7. no aplica: no depende de un modelo ni de un sistema externo.
8. hecho: corrieron lista, `--apply`, umbral, proceso adentro, enlace, otra carpeta, temporal no desechable y commit; no corrieron otro sistema operativo ni otro usuario. Las sondas reales se repitieron después del último cambio.
9. no aplica: no coordina runners ni ramas.
10. hecho: `FLAGS.copy` y `VALUED_FLAGS` en `args.js`, la ayuda de `ops.js`; `--commit` y `--older-than` no existían en otro comando.
11. hecho: dos pasadas de revisión independiente; la segunda sin nada que impida entregar. Después se sumó el rechazo de `--apply` y `--older-than` sin `--sweep`, que pidió el contraste del cierre: tres líneas, con su prueba y su mutación en rojo.
12. hecho: pasada de comentarios; la puerta halló una razón repetida entre el código y su prueba y se quitó de la prueba.
13. hecho: `npm run ci` con este caso ya marcado resuelto y lo nuevo stageado, 2614 de 2614, exit 0.
14. hecho: recorre los dos huecos del Resumen, el Fix propuesto y los Tradeoffs.
15. hecho: nombra lo corrido con su salida y lleva `**Sin probar:**`.
16. hecho: `resuelto` con `resuelto-en: 0.125.0` en los dos lugares; entrada en «Agregado» de 0.125.0.
