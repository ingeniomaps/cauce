---
aplica: al cerrar una unidad de trabajo, o al mandar algo de ella a otra
---

# Cómo se cierra

Cómo se cierra una unidad de trabajo —una tarea, un caso, un issue— contra lo que ella misma enumeró, y qué quiere
decir mandar algo a otra parte. Rige al cerrar una unidad o al mandar algo de ella a otra. Lo que de esto no admite
excepción —que una unidad no se cierra sin recorrer su propia enumeración, y que lo mandado a otra parte nombra una
unidad que existe— R15 lo carga en cada agente: lo que sólo se nombra se lee cuando la sesión reconoce el momento, y una
exigencia sin excepción no puede depender de eso.

## R30 — Cerrar recorre lo que la propia unidad enumeró

**La enumeración que más se pierde es la que escribió la propia unidad de trabajo.** Un diagnóstico, un
issue o un caso no sólo describe un defecto: enumera qué haría falta para cerrarlo, y ahí conviven cosas de
dos clases. Las que son código se tachan solas —hay un diff, hay una prueba, hay una puerta en verde—. Las
que son una revisión, una decisión o un borde que hay que mirar no dejan rastro de haberse hecho ni de no
haberse hecho, así que cerrar por el diff las deja adentro del caso, cerrado, donde nadie las va a volver a
leer. Después aparecen como un defecto nuevo, y el trabajo se paga dos veces: la segunda con el
descubrimiento incluido.

Una línea del tipo «vale la pena mirar si…» es una dimensión, no un adorno. Tiene exactamente dos destinos
y ninguno es el silencio: se hace, y entonces se dice qué encontró —también cuando no encontró nada, que es
un resultado—; o no le toca a esta unidad, y entonces sale como unidad propia antes de cerrar. Igual que en
R6, lo que decide entre los dos es quién puede resolverlo, no cuánto cuesta.

Y «sale como unidad propia» quiere decir que esa unidad existe. La marca que manda algo a otra parte —«devuelto»,
«→ la tanda siguiente», «queda para otra tarea»— nombra la unidad que lo lleva, y esa unidad está escrita en el mismo
cambio que pone la marca. Una marca que no apunta a nada se lee como resuelta y nadie la levanta: tres hallazgos de
una medición quedaron marcados como devueltos sin estar en ninguna tanda, y se perdió una vuelta entera.

Por eso cerrar es un acto con su propio contraste, y no la consecuencia de que el código esté listo: se
recorre lo que la unidad enumeró, ítem por ítem, y cada uno queda con qué pasó. Es el mismo paso mecánico
que R15 pide para el entregable, aplicado a la unidad, y encuentra lo mismo que aquél: lo que no está. Una
unidad cerrada sin ese recorrido no está cerrada, está archivada.
