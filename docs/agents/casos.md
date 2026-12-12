# Los casos de `docs/issues/`

Se lee entero antes de revisar, construir o cerrar un caso de `docs/issues/`. Salió de `AGENTS.md`, que lo nombra y conserva lo que vale siempre.

## El recorrido de un caso de `docs/issues/`

Un caso pasa por cuatro pasos, en este orden, y ninguno se saltea porque el anterior parezca haber
dejado claro el siguiente:

1. **Mejorar el caso antes de arreglarlo.** Cada cita `archivo:línea` se contrasta contra el fuente, el
   defecto se reproduce corriendo —en un banco desechable, con la salida real pegada— y se revisa si el
   fix propuesto cierra la reproducción del propio caso. Lo que mezcla dos defectos sale como caso propio;
   lo que pide una decisión que cambia el producto se pregunta antes de construir, no a mitad de camino.
2. **Arreglarlo en una rama propia**, nunca en `main` —ver «Convenciones» en `AGENTS.md`—.
3. **Cerrarlo sin huecos y con prueba real**, que es la sección siguiente. Sin una prueba corrida que
   muestre que el defecto se fue, el caso sigue abierto aunque el diff esté completo.
4. **Commits por naturaleza y PR** desde esa rama, contra `main` de este repositorio.

El primer paso es el que se saltea, porque el caso ya parece listo: lo escribió la sesión que sufrió el
defecto, con su diagnóstico adentro. El 2026-09-10, correrlos mostró que el 088 proponía un arreglo que
no alcanzaba la divergencia que lo había originado y que el 089 mezclaba dos escrituras en un solo paso
de su reproducción; los dos se leían bien, y de ahí salieron tres casos nuevos. Arreglar sobre el
diagnóstico sin correrlo habría cerrado lo que el caso decía, no lo que pasaba.

## Revisar los casos

Cuando la persona dice «revisá los casos», «revisá los nuevos» o «revisá este caso», se hace esto entero y sin que
tenga que enumerarlo. Es el paso 1 del recorrido, aplicado a una tanda. **Revisar no es construir:** se corrige el
`.md` en el lugar y no se crea rama, commit ni PR. Construir empieza cuando lo pide.

El alcance, si no lo nombra: los que están `abierto` y los nuevos sin trackear. Los `aplazado` no se listan salvo que
se cumpla su `reabrir-si`. Antes de reescribir se guarda el original en el scratchpad.

Por cada caso, en orden:

1. **Sanear.** Sin empresa, ruta, clave de ticket ni línea de una instancia, y el home se escribe `$HOME`, nunca como ruta absoluta.
   `test/repo/foreign-names.test.js` mira sólo lo trackeado, así que un caso nuevo se contrasta a mano contra sus
   hashes antes del primer commit.
2. **Contrastar las citas.** Cada `archivo:línea` se abre en el fuente actual y se corrige.
3. **Reproducir.** Con la salida real pegada, en un banco o con el arnés, sin gastar modelo si se puede. Si exige
   agentes reales, se dice por qué y cuánto cuesta, y esa corrida se pregunta. Lo que no se reprodujo queda dicho así.
4. **Comprobar lo que afirma**, no sólo su defecto. Lo escribió quien lo sufrió, y lo que suele fallar es un mecanismo
   dado por cierto, un alcance mal medido o un tradeoff falso.
5. **Probar el fix contra su propia reproducción.** Si lo que propone alcanza, si usa algo que existe y qué deja sin
   nombrar.
6. **Buscar quién depende de lo que toca.** Otros archivos y consumidores, y qué decisión de un caso anterior revierte.
7. **Decidir si vale.** Si pasa de verdad, a quién le sirve, con qué alcance y cuánto cuesta. La prioridad se corrige
   con esa razón. Un caso que no lo vale se propone descartar, con el dato que lo sostiene.
8. **Nombrar riesgos y retrocesos.** Qué puede romper el arreglo y cómo se comprueba que no lo hizo, en «Tradeoffs».
9. **Separar las decisiones.** Lo que cambia el producto o baja a las instancias se le pregunta a la persona, con una
   recomendación. Lo demás se decide acá.

Después, sobre la tanda:

10. **Organizar.** Reportan lo que tocaron; organizar es de esta revisión. Se **une** lo que es el mismo defecto y pide
    la misma decisión, y el número absorbido no se reusa. Compartir área o causa no alcanza (`docs/issues/README.md`,
    «Uno por archivo»). Se **parte** lo que mezcla dos defectos. Lo descubierto al revisar sale como caso propio si tiene peso propio; si no, se anota en el caso que lo encontró.
11. **Ordenar el trabajo.** Prioridad y dependencias entre casos.
12. **Entregar.** Primero lo que frena un commit; después una tabla por caso con si es real, si vale, qué hacer y el
    riesgo de retroceso; lo que se corrigió de cada uno, con la evidencia; lo que no se pudo comprobar; las decisiones
    pendientes; y el orden. Todo en la respuesta.

Un caso que escribe esta misma sesión pasa por lo mismo, y sale ya con hechos, valor, riesgos y regresiones.

Al construir un caso revisado, antes del primer cambio se escribe el plan y se guarda la línea de base: la salida
actual sobre el mismo caso, incluido el rojo previo.

## Cerrar un caso de `docs/issues/`

**Cerrar es un acto con su propio contraste, no la consecuencia de que el código esté listo.** Un caso
enumera qué haría falta —y no sólo en «Fix propuesto»: contra qué se recorre lo dice el README de esa
carpeta—, y ahí conviven dos clases de cosa: la que es código se tacha sola —hay un diff, hay una
prueba, hay una puerta en verde— y la que es una revisión, una decisión o un borde que hay que mirar no
deja rastro de haberse hecho ni de no haberse hecho. Cerrar por el diff las deja adentro del caso,
cerrado, y vuelven como un defecto nuevo. Pasó, y por eso existe el párrafo de R15 que lo nombra; acá
está sólo qué hacer.

Un caso resuelto lleva una sección `## Cierre` que recorre su propia enumeración, **ítem por ítem**, con
qué pasó con cada uno. Los cuatro destinos posibles son: se hizo; se hizo distinto, con la razón; se
decidió que no, con la razón; o le tocaba a otro y salió como caso propio, nombrado. Una línea del tipo
«vale la pena mirar si…» entra en ese recorrido igual que un diff — se hace y se dice qué encontró,
aunque no haya encontrado nada, o sale como caso propio antes de cerrar.

Lo que el caso encontró y su enunciado no preveía también va, porque es lo que un lector del futuro no
tiene cómo deducir: el 036 se registró sobre `git add` y el defecto estaba en todas las reglas.

**Y no se cierra sin haberlo probado corriendo.** Un caso se abre porque algo no funciona, así que
cerrarlo es afirmar que ahora sí — y esa afirmación es de mecanismo: lleva su registro (R14). El cierre
nombra qué se corrió y qué devolvió: la salida real, la mutación que se vio en rojo, la medición con su
número. «La suite pasa» no es eso; dice que nada de lo que ya había se rompió, que es otra pregunta.

Vale para las tres formas en que un caso se cierra. Si se arregló, se prueba el arreglo. Si se decidió
que no, se prueba el dato que sostiene la decisión —el 069 se resolvió al revés de lo que él mismo
proponía porque medirlo mostró que el daño no era el que decía—. Y si el defecto no se reprodujo, eso
también se corrió y se dice cómo, que es lo que separa «no ocurre» de «esta vez no tocó».

Lo que esta exigencia evita es concreto y ya pasó: un arreglo comprobado a medias —se midió que lo nuevo
aparecía y no que lo viejo se hubiera ido— se cerró, se publicó y volvió como el caso siguiente. Por qué
esa mitad no alcanza vive en R29; acá está sólo cuándo se aplica.

`test/repo/issues.test.js` comprueba que la sección exista, que el estado del frontmatter coincida con el
encabezado, que `resuelto-en` no se adelante a la versión abierta, —desde 0.75.0— que el cierre nombre su prueba,
—desde 0.118.0— que traiga su línea `**Sin probar:**`, —desde el caso 464— su lista de cierre sin puntos pendientes, y que
el CHANGELOG de su versión nombre el caso cuando el punto 16 lo afirma. **No comprueba que el resto del cierre sea
honesto**, y
decirlo es parte de la puerta: una que se presenta como más fuerte de lo que es enseña a no creerle al
resto. El contraste rige desde 0.65.0 y la prueba nombrada desde 0.75.0; los casos cerrados antes se
quedan como están, porque retro-rellenar treinta cierres sería escribir de memoria lo que el contraste
tenía que haber encontrado en su momento.

El estado se escribe en dos lugares —el frontmatter y el encabezado que se lee primero— y los dos se
tocan juntos: desincronizados, el que miente es el que se lee sin abrir el archivo.

### Qué tiene que estar para darlo por cerrado

**La lista se recorre por escrito, y el estado se cambia al último.** El `## Cierre` lleva un bloque `### Lista de cierre` con
los 16 puntos, cada uno como `N. hecho: <con qué>` o `N. no aplica: <razón>`. Lo que todavía no está se escribe
`N. pendiente: <qué falta>`, y mientras haya uno el caso sigue `abierto`. `issues.test.js` lo exige desde el caso 464: mide que
cada punto tenga su línea, no que sea cierta.

Va escrita porque como lista para leer no alcanzó: el 2026-10-31 se cerraron cuatro casos en la misma sesión que la había
escrito, marcando el estado primero, con tres puntos sin hacer. Cuando la persona pregunta si queda algún hueco o prueba sin
hacer, la respuesta sale de este bloque.

El arreglo:

1. Hay línea de base: la salida de antes sobre el mismo caso, incluido el rojo previo.
2. Está en una rama propia.
3. La prueba se vio en rojo y después en verde.
4. La mutación de lo que el caso dice cuidar, corrida en una copia, la pone roja. La que sobrevive se contesta: suma un caso, o
   lo que mutó sobraba y se quita. La copia se corre en verde antes de mutar: un rojo sobre una copia que no corría no prueba
   nada.
5. Si quita o reemplaza algo, hay aserción de ausencia vista en rojo, o la salida de antes y la de después lado a lado (R29).

La prueba real:

6. Se ejerció en un banco o una sesión real, sin dobles, y se midió que lo viejo se fue, no sólo que lo nuevo aparece.
7. Lo que depende de un modelo, un runner o un sistema externo se corrió ahí. **Lo que el propio caso pide correr no se mueve a
   `Sin probar`**: o se corre, o el caso sigue abierto, o la persona decide cerrarlo sin eso y el punto lo dice.
8. «Probado» enumera qué caminos corrieron y cuáles no. Una prueba real hecha antes del último cambio al código se repite.
9. Lo que coordina se corrió con dos de cada cosa —dos runners, dos raíces, dos ramas con historia distinta—: con una sola,
   «el mío» y «el primero» dan lo mismo.

Sin regresiones:

10. Se buscó quién dependía de lo que cambió, y cada uno se corrigió o se declaró.
11. **La última versión del código tuvo revisión independiente.** Si una revisión cambia el código, se revisa lo que cambió, y
    se sigue hasta una pasada sin nada que impida entregar. Reescribir por un hallazgo es código nuevo, no un arreglo menor: lo
    que el 464 dejó claro es que cada reescritura trajo regresiones que la anterior no tenía, con las pruebas en verde. Lo
    que este cambio empeora se arregla en la misma tanda, no se manda a otro caso. Lo que la pasada halle y ya pasara antes
    no impide entregar: se anota en este cierre, y sale como caso propio sólo si tiene peso propio y pide otra decisión.
    Tampoco impide un comando armado a propósito para esconder algo que nadie escribiría haciendo su trabajo: se anota. Sin
    ese corte la pasada no termina.
12. Se hizo la pasada de comentarios (R11), uno por uno, sobre el diff entero.
13. `npm run ci` pasa, con los archivos nuevos ya stageados.

El cierre escrito:

14. `## Cierre` recorre el caso entero con sus cuatro destinos, también lo que no dejó diff (README, «Contra qué se recorre el
    cierre»).
15. Nombra qué se corrió y qué devolvió y lo que el enunciado no preveía, y lleva la línea `**Sin probar:** …`, aunque diga
    `nada`.
16. El estado coincide en sus dos lugares, `resuelto-en` es la versión abierta, y hay entrada en el CHANGELOG.

**Antes de dar el caso por cerrado, un subagente contrasta la lista contra la evidencia.** Recibe el caso, la lista y
dónde está la evidencia —scripts y salidas de la sesión, commits, el código actual—, no la conclusión de quien cerró, y
rehace lo barato: una sonda por la entrada real, la prueba contra el motor anterior. Lo que encuentre se corrige antes
de cambiar el estado. Va escrito porque los cierres con huecos tenían puntos marcados «hecho» que no eran ciertos, y se
vieron sólo al contrastarlos: el 484 y el 485 el 2026-11-13, y el 524, el 527 y el 528 el 2026-11-20. Ninguna prueba
puede ver eso: la evidencia y la línea «hecho» las escribe la misma sesión.

Después, ya con el cierre escrito: commits por naturaleza, sin nombres reales ni firmas de IA.
