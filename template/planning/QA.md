# QA — cómo se prueba una entrega

La fase 11 de `PROTOCOL.md` pide probar la aceptación por el camino que usa un consumidor real. Esto es
cómo, paso por paso. El método general —riesgos, oráculos, niveles de prueba— vive en el cargo
`qa-engineer`; acá va lo que se olvida en la práctica.

1. **Leer los criterios de la tarea**, uno por uno. El veredicto se da por criterio, no por la tarea entera.
2. **Elegir el ambiente por donde entra el usuario** del criterio: la API pública, la pantalla, el comando, el job. Un
   atajo interno —llamar a la función, escribir la fila a mano— no prueba lo que el usuario vive. En una biblioteca,
   un paquete cuyo usuario es código que lo importa, la función exportada sí es la entrada. El módulo de un servicio no
   lo es aunque exporte: su usuario entra por una de esas entradas. Si entrar pide
   una credencial que no se tiene, se pide o queda como acción humana: fabricarla —firmar un token, sembrar un
   usuario con más permisos— prueba un camino que ningún usuario tiene y deja credenciales sueltas.
3. **Comprobar que el cambio está ahí.** Antes de probar, que el commit de la entrega esté en lo que corre ese
   ambiente (`git merge-base --is-ancestor <commit> <lo-desplegado>`, o la versión que reporta el servicio).
   Probar una versión vieja da un verde que no dice nada.
4. **Saber qué datos se gastan.** Si la prueba crea, cobra, envía o borra, decidir antes con qué datos y en qué
   ambiente, y respetar R12: lo que no está nombrado como sandbox es producción.
5. **Elegir el tipo de evidencia por el criterio, y escribirlo antes de generarla.** Elegido después, el tipo se
   acomoda a lo que ya se generó, y una captura de una pantalla que no cambió tacha el criterio sin probar nada;
   después nadie vuelve a preguntar. Lo que prueba un criterio es la propiedad que nombra, y la forma sale de ahí:

   | Qué afirma el criterio | Qué lo prueba | Tipo |
   |---|---|---|
   | Qué devuelve una API en su cuerpo: un campo, o un código junto con su cuerpo | la petición —método, ruta y cuerpo—, el código y la respuesta completa | `respuesta` |
   | Algo que no es un cuerpo: un código de estado solo, un encabezado, una línea de log, lo que imprime un comando | el comando y su salida tal cual, con su fecha | `salida` |
   | Algo que se ve: una pantalla, un correo | la captura; el video sólo si lo que vale es la transición | `visual` |
   | Una versión, un aviso cerrado, una cota | la salida leída del ambiente desplegado, no del repositorio, con su fecha | `version` |
   | Que algo siga igual: una subida de dependencias, un refactor | la misma salida antes y después, lado a lado, diciendo qué caminos se recorrieron y cuáles no; y la evidencia de lo que se rompería en silencio, si lo hay | `sin-cambio` |
   | Qué devuelve una función exportada, cuando esa función es la entrada de quien usa el producto: una biblioteca | la llamada por la interfaz pública —módulo, función y argumentos— y el valor devuelto tal cual | `llamada` |
   | Qué afirma una prueba que el criterio nombra: que existe y que cuida un valor o una conducta | el fuente de la aserción, la corrida con su salida y la mutación, en una copia, que la pone roja | `prueba` |
   | La conducta de una herramienta del repositorio, cuando el criterio nombra la conducta y no la prueba: un hook, el CI, un guard | la prueba con su mutación, en una copia, en rojo | `herramienta` |

   El tipo va en el WIP de la tarea, en una sección propia, una línea por criterio con su porqué: `CA2: salida — es
   un encabezado, no un cuerpo`. Un criterio que prueba dos cosas de clase distinta lleva una línea por cada una, y
   el sufijo nombra qué parte del criterio prueba: `CA5-login: respuesta`, `CA5-logout: salida`. **El porqué sale del
   criterio, nunca de la herramienta**: «la herramienta no manda ese encabezado» no cambia la fila, pide extender la
   herramienta. Si ninguna fila encaja, no se elige la más parecida: se usa el tipo que mejor prueba la propiedad,
   marcado como supuesto en `qa:` —que es lo que llega al cierre— para que quien lo revisa lo confirme o lo corrija.
6. **Ir por el camino real y guardar la salida entera**, como salió y con el comando que la vuelve a generar. Lo que
   se muestra —el campo resaltado, la captura, el resumen— se arma desde ese crudo, que se guarda completo: un
   `cut`, un `head` o un `slice` antes de guardar puede llevarse lo que el criterio afirma, que suele estar al final,
   y sin el comando nadie puede rehacerla. Lo único que se cambia es lo que hay que enmascarar, sin cortarlo: `ops mask`
   tapa los formatos de credencial, contraseña y contacto que conoce, y lo que no conoce se mira a mano.
7. **Devolver lo que se tocó.** Una configuración, un flag o un dato cambiado para probar se lee antes, se
   cambia y se deja como estaba, y se dice que se hizo.
8. **Separar lo que ya fallaba.** Si algo falla, correrlo sin el cambio: lo que falla igual es preexistente y
   va al INBOX, no a la entrega.
9. **Escribir el veredicto en `qa:`**, criterio por criterio, con la evidencia de cada uno y su tipo.
10. **Contrastar contra la enumeración** (R15): cada criterio de la tarea tiene su línea, también el que no se
   pudo probar —con qué lo activa y quién lo revisa—.
