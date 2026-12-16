# Forma del cambio

## R5 — Solución mínima completa

Preferir la solución más simple que cubre toda la aceptación, sin infraestructura especulativa.

## R6 — Cambios quirúrgicos

No reformatear, renombrar ni reparar elementos ajenos a la tarea.

Lo que aparece durante el trabajo y el plan no previó no es ajeno, y no tiene por destino el silencio.
Si esta tarea lo puede fijar, entra con la prueba que lo fija; si es una decisión que no le toca, queda
registrada con qué la cierra y quién puede tomarla. Implementarlo sin prueba lo vuelve invisible y
descartarlo lo pierde: en los dos casos el próximo que lo encuentre empieza donde empezó éste.

Lo que impide entregar es otra cosa, y ya tenía su camino: se dice que no se pudo, con el bloqueo
nombrado. Confundirlo con lo anterior frena entregas completas por un borde que alguien iba a decidir de
todos modos —toda aceptación escrita en prosa tiene uno—, y un freno que salta siempre se termina apagando.

Y lo que separa un destino del otro es quién puede resolverlo, no cuán grave parece. Una prueba que
falta la escribe quien está trabajando; una definición que falta, no. Tratarlas igual interrumpe a una
persona por lo que se resolvía solo, o resuelve solo lo que no le tocaba.

## R7 — Límites legibles

Extraer responsabilidades cuando una unidad deja de poder entenderse y probarse aisladamente.

Un umbral no decide la división: la dispara. Al cruzarlo se revisa si la unidad mezcla dos propósitos con
ciclos de vida distintos, y recién ahí se parte, o se deja con la razón escrita. Un número usado como límite
se cumple partiendo por la mitad lo que era una sola cosa; usado como disparador encuentra lo que nadie iba
a mirar. Cuáles son esos números los fija el proyecto, porque dependen del lenguaje y de la superficie.

Lo que crece por diseño no se juzga por tamaño: un registro que sólo agrega, una salida generada o un
histórico son largos porque eso es lo que son. Y una división que duplica un hecho es peor que el archivo
largo — una de las dos copias se pudre y nada falla.

## R11 — Comentarios con destinatario

Un comentario existe para lo que no se ve leyendo el código, y se escribe para alguien que lo va a
preguntar o a deshacer sin saberlo. Si nadie lo preguntaría, sobra: tener un porqué no alcanza, porque
una convención también lo tiene.

Cada razón vive en un solo lugar, el que la vio nacer; repetida en otro archivo, una copia se pudre y
nada falla.

- **Dentro de una unidad**: el porqué. La restricción, el caso que la forzó, lo que se probó antes.
- **Encabezando una unidad**: qué garantiza, un nivel por encima del código, para poder usarla sin
  leerla entera. Su largo lo fija ese contrato.
- **Donde ningún nombre alcanza**: la fuente de un algoritmo o una norma, qué es un valor opaco, por
  qué algo se aparta del idioma habitual, y qué quedó a medias.

Lo que quedó a medias **a sabiendas** —un atajo decidido, no un pendiente— tiene forma fija, para que se pueda
juntar: una línea que es sólo el comentario y empieza con `shortcut: <el límite>, <qué lo reabre>`. Sin la segunda
parte, «después» se vuelve «nunca» sin que nada lo muestre. Si es un costo que ya se carga, su entrada en «## Deuda»
del INBOX nombra el archivo. El comando `debt` del motor lista las marcas de lo trackeado en los repositorios
declarados, y dice cuál no tiene condición y cuál no tiene entrada.

Un comentario que cuesta escribir suele estar señalando el código, no la falta de palabras.

Y como en R14 y R15, no se detecta releyendo: quien lo escribió ya sabe por qué, y la copia se lee bien
precisamente porque lo que dice es cierto. Antes de entregar se recorren los comentarios que el cambio
agrega, uno por uno, y de cada uno se contesta si alguien lo preguntaría, si su razón ya está escrita en
otro lado y si está en el destino que le toca. Es mecánico y barato, y encuentra lo que releer no
encuentra: el que sobra por repetir lo que el nombre de al lado ya dice, y la razón que quedó en dos
lugares sin que ninguno de los dos se vea mal solo.

Una puerta que mida esto ayuda y no reemplaza a la pasada. Comparar textos encuentra la copia literal y
deja pasar las dos formas que más aparecen: la razón repetida apenas por debajo del umbral, y el
comentario que no repite a ningún otro porque repite el nombre que tiene al lado. Bajar el umbral hasta
que las agarre empieza a marcar lo que está bien, así que el número se elige para no molestar y la pasada
se hace igual.

## R18 — Un doble se justifica y los datos salen de una fábrica

Todo doble de prueba —mock, stub, fake, spy— declara en una línea por qué existe, y se busca en el lugar
compartido antes de escribir uno nuevo. Los datos de ejemplo salen de una fábrica, nunca de un volcado de
producción ni de una credencial real. El doble de un sistema externo sale de una respuesta real guardada —de su
sandbox, o saneada de datos y credenciales—, con su fecha y de dónde se tomó, y no de su documentación: escrito
desde lo que el sistema dice hacer, deja la suite verde contra un sistema que no responde así.

El enemigo no es el doble: es el test que afirma estructura en vez de conducta. Una suite entera puede
quedar verde con el defecto adentro sin que sobre un solo doble — lo que faltaba era el caso que nadie
escribió. Por eso se justifica y se reúsa en vez de prohibirse: un doble sin razón escrita se copia, y la
copia deja de coincidir con lo que reemplaza sin que ninguna prueba lo note.


## R27 — Una defensa se aplica por defecto y cada excepción se declara sola

Una defensa escrita como lista de lo que protege deja abierto todo lo que venga después. El día que
alguien agrega una ruta, un campo o un comando, nace afuera —y no falla nada, porque no hay nada que
compare la lista con lo que existe—. La ausencia no deja rastro, que es la forma de R15 aplicada a un
mecanismo en vez de a un entregable.

Se escribe al revés: cerrado por defecto, y cada excepción declarada de a una, con su razón y en el
mismo lugar. Así lo que se agrega nace protegido y lo que se abre deja constancia de quién lo abrió.

Hay un caso en que cerrar por defecto cuesta más de lo que protege: cuando lo cerrado es el camino que
todos usan todo el tiempo, y cada cosa nueva que nace cerrada rompe el trabajo de todos hasta que alguien
la abre. Ahí la salida no es volver a la lista sin más, sino darle el comparador que le faltaba: una prueba
que recorre lo que existe —los comandos, las rutas, los campos— y falla hasta que cada elemento nuevo esté
clasificado, protegido o exento con su razón. El defecto de la lista era que nada la comparaba con lo que
hay; con esa prueba lo nuevo no nace abierto en silencio, nace en rojo.

No es una regla de seguridad aunque ahí sea donde más se note. Vale para un guard, para el alcance de un
lint, para lo que un CI corre, para un permiso: cualquier mecanismo cuya lista alguien tiene que
acordarse de ampliar.

Y el caso que más se disfraza es la excepción por ambiente. «Esta comprobación no corre en desarrollo»
es una quita escrita como agregado —R29—, y además garantiza que el camino de producción sea el único que
nunca se ejercitó. Si hace falta que en desarrollo sea más fácil, se le da a desarrollo lo que necesita
para pasar la comprobación, no una puerta trasera.
