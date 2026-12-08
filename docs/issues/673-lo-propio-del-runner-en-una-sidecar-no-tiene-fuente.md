---
caso: 673
titulo: lo propio del runner en una sidecar no tiene fuente versionada
estado: resuelto
resuelto-en: 0.125.0
prioridad: media
version-detectada: 0.125.0
---

# 673 — Lo propio del runner en una sidecar no tiene fuente versionada

**🟢 resuelto en 0.125.0** · detectado en 0.125.0 · prioridad **media**: en una sidecar al lado de los repos, la carpeta donde se
instala el runner no es un repositorio. Un skill, un subagente o un párrafo propio escritos ahí se pierden en la
reinstalación siguiente, y la máquina de otra persona nunca los recibe.

## Resumen

`install` escribe en la carpeta donde se abre la sesión: las instrucciones del runner (`CLAUDE.md`, `GEMINI.md`,
`AGENTS.md`), los subagentes, los skills de los cargos y los workflows. Lo que la empresa agrega ahí no tiene fuente:
los workflows propios sí la tienen, en `workflows/` de la instancia (caso 223), y nada más. Cuando esa carpeta es un
repositorio —la instancia en `ops/` dentro del repo, o el modo embedded— lo propio se versiona en él; cuando es la
carpeta que contiene a los repos de producto, no.

## Reproducción

En un banco sidecar (`node engine/cli/ops.js bench sidecar`), con un skill y un texto propios en `workspace/` de la
instancia:

    mkdir -p workspace/.claude/skills/mi-skill
    printf -- '---\nname: mi-skill\ndescription: propio\n---\nHola\n' > workspace/.claude/skills/mi-skill/SKILL.md
    printf 'Texto propio de la empresa.\n' > workspace/CLAUDE.md
    node tools/ops.js automation install . claude
    ls ../.claude/skills/mi-skill; grep -c "Texto propio" ../CLAUDE.md

## Síntoma

En `HEAD`, `install` termina bien y no lleva nada: `ls` no encuentra el skill y `grep` cuenta 0.

## Causa raíz

`engine/automation/own-workflows.js` es el único camino de lo propio hacia la carpeta del runner, y sólo lleva `.js` de
`workflows/`. El archivo de instrucciones es una entrega de Cauce entera (`engine/automation/index.js:167`,
`deliveryState`): si la empresa le escribe algo, queda `ajeno` y `install` deja de actualizarle el texto de Cauce.

## Fix propuesto

Una carpeta `workspace/` en la instancia, cuyo árbol `install` copia tal cual a la carpeta del runner cuando esa
carpeta no la versiona git:
- Cada archivo va a la misma ruta relativa. Lo que se llama como algo que entrega Cauce no se copia, y lo que se editó
  en vivo después de copiarlo no se pisa: se dice.
- El archivo de instrucciones del runner es la excepción: su fuente va al final del archivo entregado, entre marcas
  propias, y el estado de entrega la descuenta. Así Cauce sigue actualizando su texto.
- Lo copiado se anota, para retirarlo cuando su fuente se borra y en `uninstall`.
- `doctor` avisa lo que falta o se apartó de su fuente.

Settings quedan afuera. Donde la carpeta del runner sí está versionada, `workspace/` no se usa y `doctor` lo dice.

## Tradeoffs

- **Copia, no enlace.** Un enlace simbólico se rompe en Windows y en un runner que no lo sigue; la copia se compara.
- **Lo vivo editado no se pisa**: se avisa y se espera a que el cambio vuelva a `workspace/`. Pisarlo perdería trabajo
  de alguien.
- **Sólo donde git no versiona la carpeta.** Dentro de un repo, copiar crearía una segunda fuente del mismo archivo.
- **Settings afuera**: fusionar con la configuración de Cauce pide un caso por runner (decisión del 2026-12-08).

## Contexto de descubrimiento

Auditoría de una instancia que lo resuelve con un script propio que copia antes y después de instalar, ítem 30.

## Relacionados

- 223: los workflows propios, el mecanismo que esto extiende.

## Cierre

**Fix propuesto.** Se hizo distinto en tres puntos, y lo demás como está escrito:
- El registro de lo copiado no está en la instancia sino en `.cauce/own-files.json` de la carpeta del runner. Es de la
  máquina, como las copias, y en la instancia viajaría a clones que no copiaron nada.
- El registro es uno por archivo, con los runners que lo usan, y no uno por runner. El árbol que se copia es el mismo
  para todos. Con un registro por runner, el `uninstall` de uno borraba lo que otro seguía usando, y la copia que había
  hecho otro runner se leía como editada (primera revisión).
- Además de lo que se llama como algo de Cauce, no se copia lo que caería dentro de la instancia o de un repositorio de
  producto, ni un destino con un enlace simbólico en el camino. Tampoco se anota lo que ya estaba igual a la fuente,
  así que retirarlo no lo borra. La carpeta del runner contiene a la instancia y a los repos: sin esto,
  `workspace/ops/organization/workspace.md` se adoptaba y `uninstall` lo borraba de la instancia (primera revisión).

**Tradeoffs.**
- **Copia, no enlace:** se hizo así. Un enlace en `workspace/` tampoco se sigue: podría traer un archivo de afuera.
- **Lo vivo editado no se pisa:** se hizo así para los archivos copiados y para la sección propia de las instrucciones,
  que guarda en el registro su propio hash. `doctor` distingue la copia que quedó atrás de su fuente («reinstalá») de
  la que se editó allá («reinstalar no lo pisa»). Si el texto de Cauce está desactualizado, `install` lo reescribe
  conservando la sección (`keepOwn`). Con la sección intacta, `uninstall` la saca y borra el archivo como antes; con
  la sección editada allá, lo conserva entero —el texto de Cauce queda adentro hasta que alguien lo decida—, que es lo
  mismo que hace con uno editado.
- **Sólo donde git no versiona la carpeta:** se hizo así. En modo embebido la carpeta es la instancia, y el aviso lo
  dice sin hablar de git. Si la carpeta pasa a versionarse después de copiar, `install` no retira nada y `doctor` lo
  avisa. `uninstall` sí retira lo registrado.
- **Settings afuera:** se hizo así.

**Lo que el enunciado no preveía.**
- **Lo que carga la sesión** (`session-load.js`). La línea de `doctor` contaba la sección propia como texto de Cauce:
  con el archivo al día, porque lo daba por entregado entero; con el archivo editado, porque la marca `cauce:propio`
  calzaba con la regex de los bloques. Ahora cuenta como del proyecto (segunda revisión).
- **El hash del texto de Cauce descuenta la sección propia** al anotarse y al compararse. Si no, el primer `CLAUDE.md`
  con sección se leía editado, y Cauce no le actualizaba nunca más su texto.
- **`relocatedDigests` no la descuenta:** ninguna plantilla de instrucciones lleva la raíz absoluta. La mutación que lo
  agregaba sobrevivía, y se quitó.
- **Bordes que quedan declarados:**
  - Una sección sin marca de fin se lee como texto de la empresa. Si se reinstala, queda una segunda sección al lado y
    `doctor` avisa que se apartó.
  - Dos secciones conservan el archivo como ajeno.
  - El aviso de un retiro lo firma el runner que lo corrió: un `install gemini` puede sacar la sección de
    `CLAUDE.md` que se quedó sin fuente.
- **La misma limpieza del entorno de git** vive en `engine/secrets/index.js` (`inRepository`), en `engine/cli/bench.js`
  y ahora acá. El comentario remite a la primera en vez de repetir la razón. Extraerla tocaría dos módulos ajenos al
  caso.
- **`index.js` quedó en 499 líneas**, debajo del límite de 500. `OF.install` se llama desde `runner-extras.js`.
  `OF.remove` se llama desde `uninstall`, antes del bucle que borra, para que una sección editada conserve el archivo.
  El aviso de `doctor` comparte el `push` con el de las reglas.

**Qué se corrió.**
- **Reproducción**, en un banco sidecar.
  - En `HEAD`, `install` termina en «adaptador operativo» y no lleva nada: `ls` no encuentra el skill y `grep` cuenta 0
    (`base673.txt`, `base673-install.txt`).
  - Con el código final, `install` sale con exit 0, el skill está, el texto queda una vez al final de `CLAUDE.md` y el
    registro anota los dos archivos con sus runners (`final673.txt`). `verde673.txt` es la misma corrida sobre el
    primer diseño, con el registro por runner.
- **Sondas a mano, en el banco.** Primero sobre el primer diseño (`bordes673.txt`, `bordes673b.txt`, `bordes673c.txt`);
  las de `sonda673.sh` se repitieron sobre el código final (`final673.txt`):
  - reinstalar;
  - editar en vivo;
  - choque con Cauce y con otro runner;
  - texto de Cauce desactualizado con la sección adentro;
  - retiro con `workspace/` vacío;
  - `uninstall`;
  - carpeta versionada.
- **`test/wiring/own-files.test.js`:** 15 pruebas.
  - Contra el motor de `HEAD`, las 5 que había entonces dieron 5 de 5 en rojo (`rojo673.txt`).
  - Contra la versión anterior del cambio: `rojo673b.txt` a `rojo673e.txt`. Las que ahí no caen porque prueban un borde
    de la misma versión —el repo que ignora la carpeta, el modo embebido, la sección editada sin fuente, lo bloqueado
    después, el `.cauce/` vacío, el registro a medias y el `null`— se vieron rojas con la mutación de su borde, que
    `mut673h.txt` nombra prueba por prueba.
- **Mutaciones en la copia**, restauradas desde un respaldo y comprobadas con `diff -q` (`mut673.txt` a `mut673h.txt`).
  Las definiciones de las tandas M a V quedaron en los comandos de la sesión y no en un archivo; las de la W, con la
  prueba que cae, en `mut673h.txt` y `mut673n.sh`.
  - Sobrevivieron M3, M15 y M16, y sumaron casos.
  - Sobrevivieron M2 y M3c, y lo que mutaron se quitó por sobrar.
  - Sobrevivieron N3, N6, N7, N9, N12, N13, S3, S4 y S5, y sumaron casos.
  - Las tandas R y T repitieron las anteriores sobre el código reestructurado.
  - Todas terminan en rojo.
- **Revisiones independientes.** Los informes quedaron en la sesión; sus sondas, en `review673b/` a `review673e/` y
  `contraste673/`. Las tres primeras encontraron lo que impedía entregar, que se arregló:
  - el registro por runner;
  - los destinos dentro de la instancia o de un repo;
  - la atribución en `session-load`;
  - los avisos falsos de `doctor`;
  - la sección editada que se perdía con texto desactualizado o en `uninstall`.

  La cuarta, la quinta y la sexta no encontraron nada que impida entregar. Lo opinable que se hizo:
  - la sección en el mensaje de `doctor`;
  - el `.cauce/` vacío que `uninstall` borraba;
  - el registro con `null`, que ahora tiene su prueba;
  - el `status` en la última prueba.
- **Sin `workspace/`**, la cuarta revisión comparó `install`, `doctor` y `uninstall` de claude y codex contra `HEAD`:
  misma salida y mismo árbol, salvo el `.cauce/` vacío, que se arregló.
- **El contraste del cierre** encontró que el `ci` y las mutaciones eran anteriores a tres retoques, que el `null` no
  tenía prueba, que cinco pruebas no tenían su rojo y que el banco era anterior al código final. Se corrigió todo eso,
  y la sexta revisión miró el delta.
- **`npm run ci`** con todo stageado: 2690 de 2690, exit 0 (`ci-673h.log`, después de cerrar).
- **Anotado, sin arreglar:** un registro editado a mano con `"x"`, `[]` o una entrada `null` rompe `install` o deja
  una copia sin retirar (sexta revisión). El archivo lo escribe sólo Cauce, de forma atómica y siempre como objeto.

**Sin probar:** que una sesión real de Claude Code o de otro runner cargue un skill o un subagente copiado —la ruta es
la misma donde Cauce ya instala los punteros de los cargos—, y dos máquinas con el mismo `workspace/`, cuando por diseño
el registro es de cada máquina.

### Lista de cierre

1. hecho: `base673.txt` y `base673-install.txt`, en `HEAD`.
2. hecho: rama `feat/instance-audit-defects`.
3. hecho: `rojo673.txt` a `rojo673e.txt` en rojo, y los bordes de la misma versión con su mutación (`mut673h.txt`);
   `verde673-test*.txt` y el `ci` final en verde.
4. hecho: `mut673.txt` a `mut673h.txt`. Lo que sobrevivió sumó un caso o se quitó por sobrar (M2, M3c).
5. hecho: el archivo de instrucciones ya no se reescribe sin la sección; hay aserciones de ausencia vistas en rojo:
   - `VIEJOS` que se va;
   - el `.cauce/` que no se borra;
   - el archivo de la instancia que `uninstall` no borra.
6. hecho: banco sidecar real, sin dobles, repetido sobre el código final (`final673.txt`). Se midió que la copia se
   retira y que el texto viejo de Cauce se va.
7. no aplica: el caso no pide correr un runner. Que una sesión lea lo copiado está en «Sin probar».
8. hecho: «Qué se corrió» enumera los caminos. La reproducción y las sondas en banco se repitieron sobre el código
   final; los demás caminos los cubre la prueba.
9. hecho: dos runners (claude y codex) sobre la misma copia, en la prueba y en las revisiones.
10. hecho: dependientes de `deliveryState` y `digestRelocatable`:
    - `session-load.js`, que se corrigió;
    - `uninstall`;
    - `retireRoleSkills`, que sólo borra punteros que genera;
    - `machine-bound`, que no se toca porque la copia sólo corre fuera de git.
11. hecho: seis revisiones; la sexta, sobre el último delta, sin nada que impida entregar. Lo que anotó está en «Qué
    se corrió».
12. hecho: pasada de comentarios sobre el diff. Se cambió el de `versioned`, que copiaba la razón de
    `engine/secrets/index.js`.
13. hecho: `npm run ci` con todo stageado, 2690 de 2690 (`ci-673h.log`).
14. hecho: recorre el Fix y los Tradeoffs.
15. hecho: nombra lo corrido, lo no previsto, y lleva `**Sin probar:**`.
16. hecho: `resuelto` con `resuelto-en: 0.125.0` en los dos lugares; entrada en «Agregado» de 0.125.0. La persona vio
    el párrafo final de `template/automatization/README.md` y lo aprobó (2026-12-08).
