---
caso: 591
titulo: ningún escaneo mira el contenido, y un token pegado en done o en una nota se publica
estado: resuelto
resuelto-en: 0.125.0
prioridad: alta
version-detectada: 0.125.0
---

# 591 — Una clave pegada en el texto de una entrada pasa `check` y los guards, y en modo de tareas se publica a toda la organización

**🟢 resuelto en 0.125.0** · detectado en 0.125.0 · prioridad **alta**: el paso 2 de `ops tasks sync` (598) no se construye sin
esto, y en modo de tareas `done/` y `notes/` se publican para todo el árbol (plan de equipos grandes,
`docs/plans/large-teams.md`, sección 10). Fuera del modo de tareas el daño ya existe y es más lento: una entrada de
`done/` de ops se commitea al repositorio de la instancia.

## Resumen

Los guards de secretos deciden por el **nombre** del archivo: `credential` en `engine/hooks/files.js:39-70` reconoce
`.env`, `*.pem`, `id_ed25519`, `.npmrc` y una identidad declarada, y el propio comentario lo dice: «La forma de decidir
sigue siendo el nombre del archivo, así que otro formato pasa igual» (`files.js:53-54`; el plan lo cita como `:51-52`).
Una entrada de `done/` o una nota se llaman como cualquier markdown, así que lo que llevan adentro no lo mira nadie.

El plan dice que «en el motor no hay patrones de token», y no es exacto: `engine/core/remote-credentials.js:22` tiene
`TOKEN = /^(?:gh[pousr]_|github_pat_|glpat-)|^[A-Za-z0-9_-]{30,}$/`, pero anclado a lo que va entre `//` y `@` en la URL
de un remoto (caso 530). No sirve para texto libre: el `^` ancla sólo el comienzo, así que la primera alternativa (los
prefijos) pide que el valor empiece con el prefijo pero no exige `$`, y sólo la segunda exige que sea la palabra entera;
sobre una línea de prosa la primera no encuentra un token que no esté al principio, y la segunda marcaría cualquier
palabra larga.

## Reproducción

En el banco de medición, sin gastar modelo. Los valores se arman por partes para que ni el caso ni la terminal tengan
uno con forma completa:

```bash
B=$(node engine/cli/ops.js bench suelto)      # imprime la ruta del banco
R=A1b2C3d4E5f6G7h8I9j0K1l2M3n4O5p6Q7r8; GH="gh""p_$R"; AWS="AK""IA""QWERTYUIOP234567"
cat > "$B/planning/done/pegue-una-clave.md" <<EOF
- [x] **pegue-una-clave** (epic: 001) — Prueba
  acept: x
  fecha: 2026-11-27
  done: probé con el token $GH contra la API (exit 0)
  qa: AWS $AWS, exit 0
  tests: C1 → comando a mano
  decisions: usar esa cuenta [fuente: curl con $GH, exit 0]
  commit: abc1234 feat(x): y (app@main)
EOF
mkdir -p "$B/planning/inbox/ideas"                # el banco suelto no la trae, y sin ella openssl falla
openssl genpkey -algorithm ed25519 -out "$B/planning/inbox/ideas/clave.md"
node engine/cli/ops.js check "$B/planning"; echo "exit $?"
```

Y los dos guards que cuidan secretos, por el registro de `engine/hooks/run.js` (`execute`), con un `Write` de esa
entrada y con un `printf … >> planning/done/otra.md` por shell.

## Síntoma

```
✓ planning válido: 0 épica(s), 0 tarea(s) en cola, 1 terminada(s)
check exit 0
```

Cero líneas de la salida de `check` mencionan secreto, token, credencial o clave privada. Los guards:

```
secrets: pasa
secrets-shell: pasa
```

La misma reproducción, pasada por gitleaks 8.30.1 como contraste (no como propuesta: es una dependencia), da cuatro
hallazgos: `github-pat` dos veces y `aws-access-token`, en `done/`, y `private-key`, en inbox. La reproducción no trae
ningún token de Slack.

## Causa raíz

`engine/hooks/files.js:39-70` decide por `path.basename`; ningún lector del contenido existe ni en los guards ni en
`check` (`engine/cli/validate.js:65` en adelante valida forma y campos de cada entrada, no su texto).

## Fix propuesto

Un módulo puro sin dependencias, `engine/core/secret-scan.js`: `scan(text) → [{ rule, line }]`, **sin el valor**. La
salida dice archivo, línea y qué formato, y nunca el token, igual que `remote-credentials.js` dice qué remoto y no la
URL: un escáner que imprime lo que encontró lo deja en el transcript que quería proteger.

**Los formatos**, cada uno con su registro (R14):

| Familia | Qué se busca | Registro |
|---|---|---|
| GitHub | `ghp_`, `github_pat_`, `gho_`, `ghu_`, `ghs_`, `ghr_`, seguidos de 30 o más `[A-Za-z0-9_]` | **Documentado**: docs.github.com, «About authentication to GitHub», tabla de formatos de token, consultada el 2026-11-27 (la página no declara versión). La misma página dice que `ghs_` pasa a un formato `ghs_APPID_JWT` sin largo fijo: por eso el largo es un mínimo y no un número exacto. |
| GitLab | `glpat-`, `gldt-`, `glrt-`, `glrtr-`, `glcbt-`, `glptt-`, `glft-`, `glimt-`, `glagent-`, `glwt-`, `glsoat-`, `glffct-`, `gloas-`, con 20 o más caracteres después | **Documentado**: docs.gitlab.com, «GitLab token overview», tabla «Token prefixes», consultada el 2026-11-27 (`glwt-` «Added in GitLab 18.2»). |
| AWS | `AKIA` (access key) y `ASIA` (temporal de STS) seguidos de 12 o más `[A-Z0-9]`, 16 o más en total | **Documentado** el prefijo: «IAM identifiers», tabla «Understanding unique ID prefixes», consultada el 2026-11-27. **Documentado** el largo, abierto en la construcción el 2026-11-27: `AccessKeyId` en la referencia de la API de STS (`API_Credentials`) y en la de IAM (`API_AccessKey`), «Minimum length of 16. Maximum length of 128», con el patrón `[\w]*` (STS) y `[\w]+` (IAM). Ninguna dice 20, así que se busca el mínimo. Se buscan sólo mayúsculas y dígitos y no `\w`, para no marcar un identificador como `ASIA_PACIFIC_REGION`: una clave con minúsculas pasaría. |
| Slack | `xoxb-`, `xoxp-`, `xapp-`, `xoxe.xapp-`, `xwfp-` | **Documentado**: docs.slack.dev, «Tokens», consultada el 2026-11-27. La página no da prefijos para tokens de configuración, de servicio ni heredados, y no se suman. |
| Clave privada | `-----BEGIN <tipo> PRIVATE KEY-----` seguido de un cuerpo base64 de 40 o más caracteres | **Verificado**: OpenSSL 3.5.5 genera `BEGIN PRIVATE KEY` (`genpkey`), `BEGIN RSA PRIVATE KEY` (`genrsa -traditional`), `BEGIN EC PRIVATE KEY` (`ecparam -genkey`) y `BEGIN ENCRYPTED PRIVATE KEY` (`genpkey -aes256`); OpenSSH 10.2p1 genera `BEGIN OPENSSH PRIVATE KEY`. |

**Lo que no entra**, con por qué: npm, porque su página («About access tokens», docs.npmjs.com, consultada el
2026-11-27) describe el token como «a hexadecimal string» y no documenta ningún prefijo; Stripe, Google, OpenAI y
Anthropic, porque esta corrida no abrió su fuente. Se suman de a uno, cada uno con su fila y su fuente abierta, no de
memoria.

**Los falsos positivos sobre texto de ejemplo.** Tres defensas, y ninguna es una lista de palabras permitidas:

- **El cuerpo de una clave privada es parte del patrón.** El encabezado solo, en prosa («una clave privada empieza con
  `-----BEGIN PRIVATE KEY-----`»), no alcanza.
- **El relleno no es una clave, y se mide por tramos**: el cuerpo de cada valor se recorre en tramos de un largo fijo
  por formato (`reach`: 30 en GitHub, 20 en GitLab y Slack, 17 en AWS, que sale de sus ejemplos
  (`AIDACKCEVSQ6C2EXAMPLE`), y 64 en una clave privada), y el valor es relleno sólo si ningún tramo está limpio. Un
  tramo está limpio si no trae `EXAMPLE` ni `EJEMPLO` y, en un token, no repite un carácter ocho veces seguidas y usa al
  menos seis distintos; en el cuerpo de una clave privada, que repite letras de verdad, sólo se pide que use al menos
  diez. Es lo que distingue `ghp_xxxxxxxx…` y la clave de ejemplo que publica AWS (`…EXAMPLE`) de un token; `<tu-token>`
  ni siquiera entra en el patrón, porque `<` no es un carácter del cuerpo. Lo agregado antes o detrás de un valor real
  —`<code>`, `...`, `_example`, `xxxxxxxx`— no lo vuelve ejemplo, porque un tramo del valor sigue limpio. Mirar sólo la
  cola del valor, o la palabra suelta entera, como decía antes esta línea, callaba tokens reales (lo halló la primera
  revisión; ver «Cierre»).
- **Prefijos de proveedor con un largo mínimo**, y no reglas genéricas de «palabra larga cerca de `key=`».

Medido con un prototipo de esas reglas (en el scratchpad de la sesión, no en el repositorio):

```
== positivos         total 9   (el token de GitHub, la clave de AWS, el de Slack y la PEM, en done/, inbox/ y una clave de ssh-keygen)
== ejemplos          total 0   (placeholder ghp_x…, GITHUB_TOKEN=ghp_<tu-token>, la clave de ejemplo de AWS, el encabezado PEM en prosa)
== lo trackeado      total 0   (2740 archivos .md, .js y .json de este repositorio)
```

Como contraste de qué hacen las reglas genéricas: gitleaks 8.30.1 con su configuración por defecto, sobre las mismas
carpetas trackeadas, da 6 hallazgos y los 6 son texto de ejemplo: 2 `generic-api-key` en
`docs/issues/413-…md:38` y `:107`, 1 `curl-auth-header` y 3 `stripe-access-token` en casos y resultados de evaluación
del cargo `technical-writer`. Sobre el archivo de ejemplos, `no leaks found`.

**Dónde se usa** (decisión 1): `ops tasks sync` (598) lo corre sobre cada archivo que va a commitear y deja fuera
el que da algo, diciendo archivo, línea y formato; el resto sale. En modo de tareas, `check` lo corre como aviso sobre
lo propio del árbol, así se ve antes del sync. **Sin la clave `tasks`, la salida de `check` y de cada guard es la de
hoy**: la prueba corre `check` sobre el banco `suelto` con la entrada de arriba antes y después del cambio, idéntica.

**Las pruebas**, con los valores armados por partes en tiempo de ejecución (`test/support/fakes.js` o una fábrica,
R18), nunca escritos enteros en un archivo trackeado:

- un positivo por fila de la tabla, en una entrada de `done/`, en una nota y en una línea de inbox;
- los cuatro ejemplos de arriba, sin hallazgos;
- la salida no contiene el valor (aserción de ausencia sobre `stdout` y `stderr`);
- el escaneo sobre lo trackeado de este repositorio da cero, como piso contra falsos positivos que una regla nueva traiga.

**Mutaciones declaradas** (R29): sacar una fila pone rojo su positivo; sacar el filtro de relleno pone roja la prueba de
ejemplos; devolver el valor en el hallazgo pone roja la aserción de ausencia; exigir sólo el encabezado PEM pone rojo el
ejemplo en prosa.

## Tradeoffs

- **Es una protección contra el error de pegar una clave, no contra quien quiera filtrarla** (sección 10): partir el
  token, codificarlo o usar un formato que no está en la tabla pasa. Decirlo es parte de la regla (R10).
- **Un formato que el proveedor cambie** deja la fila vieja buscando lo que ya no existe, sin que nada falle. El de
  `ghs_` ya cambió. Cada fila lleva su fuente en el código, para que quien la revise sepa contra qué.
- **Una palabra antes del cuerpo de una clave privada la calla.** Se mira sólo el primer pedazo después del encabezado
  (saltando `|`, `>`, `-` y cada `Clave:` con su valor), así que una línea de relleno de 40 o más caracteres de base64
  —lo que anotó la tercera revisión— o cualquier otra palabra puesta ahí deja la clave sin aviso. Exige editar dentro de
  la clave, que ya no es pegarla por error sino «quien quiera filtrarla» del primer punto.
- **Un falso positivo frena la publicación de ese archivo** hasta que alguien reescribe la línea. Sin marca de excepción
  (decisión 2), la salida es reescribir el ejemplo con relleno. En `check` es aviso y no frena; el freno será de `sync`.
- **Un placeholder plausible da positivo**: un prefijo de GitHub, GitLab o Slack pegado a una frase en inglés del tipo
  «tu token va acá», `ASIA` o `AKIA` pegados a una palabra larga en mayúsculas, o un hex detrás de `ghp_` o `AKIA`
  (seis formas, medidas por la tercera revisión; la segunda daba lo mismo). No es relleno:
  ningún tramo repite ni trae `EXAMPLE`. El paso 2 del 598 lo dice, y que el mensaje de `sync` tiene que nombrar la
  salida.
- **Las pruebas no pueden traer tokens con forma completa en un archivo trackeado**: además de ser lo que el escáner
  busca, el escaneo de secretos de GitHub en el push podría frenar el `git push` de este repositorio (hipótesis: no se
  comprobó cómo trata un valor inventado). Armarlos por partes en tiempo de ejecución esquiva la pregunta.
- **El costo**: cinco expresiones sobre lo que se va a commitear. En `check` sobre lo propio del árbol, un archivo por
  cosa y pocos por persona. **Sin tope sobre un relleno gigante**: el filtro recorre los tramos de a uno y corta en el
  primero limpio, así que un token normal cuesta nada y un cuerpo enorme de relleno se recorre entero. Lo midió la
  tercera revisión: un `ghs_` de 1000 caracteres, 0,18 ms; `ghp_` seguido de 1 MB de `x`, 91 ms; seguido de 1 MB de
  `ab`, el peor caso, 789 ms. Crece lineal con el largo. El cuerpo de una clave privada sí tiene tope: se miran 8192
  caracteres desde el encabezado.

## Decisiones

1. **Decidido el 2026-11-27: el escaneo frena en `sync` (deja fuera el archivo) y avisa en `check` en modo de tareas sobre
   lo propio del árbol.** El plan lo pide sólo en lo que `sync` va a commitear, y el mismo agujero está en el `done/` de
   ops de toda instancia, sin modo de tareas, y en el guard `secrets` al escribir cualquier archivo. Llevarlo al `check`
   de toda instancia o al guard `secrets` sería otro caso: cambia la salida de todas las instancias y, en el guard, se
   encuentra con los fixtures de prueba de cada producto.
2. **Decidido el 2026-11-27: sin marca de excepción por línea** (como el `gitleaks:allow` de gitleaks). Un agente que ve
   frenada su publicación aprende a agregar la marca, y eso es callar la confirmación sumando algo (R29). El ejemplo se
   reescribe con relleno, que es lo que el filtro reconoce.

## Contexto de descubrimiento

Escritura de los casos de la fase 1b del plan de equipos grandes, 2026-11-27: la sección 10 dice que el escaneo hay que
construirlo, y se midió qué deja pasar hoy.

## Relacionados

- 598, `ops tasks sync --now`, que lo usa en su paso 2; 590, la mitad que integra, que no lo necesita.
- 530, el que encontró credenciales en la URL de un remoto, con el único patrón de token que el motor tiene hoy.
- 413 y 104, los guards de lectura de credenciales por nombre.
- 566-571, la fase 1a: el árbol donde viven `done/` y `notes/` que esto mira.

## Cierre

Se hizo `engine/core/secret-scan.js` (92 líneas): `scan(text)` devuelve `[{ rule, line }]` y nunca el valor, y exporta
`label(rule)` y `RULES`. Lo usa `check` en modo de tareas: `published(dir, me, context)` en
`engine/planning/tree-check.js:247` junta lo que publica quien corre `check` —`people/<yo>/**` menos `scratch/`, lo
suyo con su clave adelante en `teams/` y `global/`, y sus `claims/*.md` y entradas de `done/` de la raíz— y `secrets()`
(`:263`) suma un aviso por hallazgo: `<ruta>:<línea>: tiene lo que parece <formato>; una credencial no se publica: …`.
Es aviso y no error: `check` sale 0 aunque encuentre. Los valores de las pruebas salen de `fakeSecrets()` en
`test/support/fakes.js`, armados al correr; las PEM son reales, de `crypto.generateKeyPairSync`.

Contra el caso:

- **Resumen, los guards deciden por el nombre y lo que lleva adentro una entrada no lo mira nadie**: se hizo para
  `check` en modo de tareas, sobre lo propio del árbol. Los guards siguen decidiendo por nombre: es la Decisión 1. Lo
  comprueba `git diff HEAD --stat`, que no toca `engine/hooks/`.
- **Resumen, el patrón de `remote-credentials.js:22`**: se decidió no reusarlo, por lo que el caso ya dice: está anclado
  a lo que va entre `//` y `@`. `remote-credentials.js` no cambió, y el módulo nuevo es aparte.
- **Prioridad, el paso 2 del 598 no se construye sin esto**: el módulo existe, y el paso 2 del 598 ya lo nombra por su
  ruta. **Fuera del modo de tareas, el `done/` de ops**: sigue sin escaneo, y se decidió así (Decisión 1). Sin la clave,
  `check` no escanea: lo asercia la prueba «sin la clave».
- **Fix, módulo puro, sin dependencias y sin el valor**: se hizo. No requiere nada fuera de Node; el hallazgo trae sólo
  `rule` y `line`.
- **Fila de GitHub**: se hizo, con los seis prefijos y 30 o más `[A-Za-z0-9_]`, y la fuente en el código (`:12-13`). El
  constructor no reabrió la página. La revisión la abrió y coincide, con la nota de `ghs_APPID_JWT`.
- **Fila de GitLab**: se hizo, con los trece prefijos y 20 o más `[A-Za-z0-9_-]` (`:16-18`). La revisión abrió la página
  y coincide, con `glwt-` «Added in GitLab 18.2».
- **Fila de AWS**: se hizo distinto. El caso pedía abrir la referencia de STS o bajar a un mínimo. Se abrió esa
  referencia y la de IAM: ninguna dice 20, así que se bajó al mínimo, `[A-Z0-9]{12,}`, y sin `\w` (`:19-25`). La fila de
  la tabla se corrigió en este cierre.
- **Fila de Slack**: se hizo, con los cinco prefijos (`:26-29`). El mínimo de 20 después del prefijo es del constructor,
  y el código lo dice.
- **Fila de clave privada**: se hizo. Los cinco encabezados que dan OpenSSL 3.5.5 y OpenSSH 10.2p1 se verificaron en la
  corrida, y `scan` encuentra las cinco claves reales.
- **Lo que no entra** (npm, Stripe, Google, OpenAI, Anthropic): se decidió que no, con la razón del caso. `RULES` trae
  sólo las cuatro filas de token y la clave privada.
- **Defensa 1, el cuerpo de la clave privada es parte del patrón**: se hizo. El primer pedazo después del encabezado es
  base64 de 40 o más (`PEM_BODY`, `:37`). El encabezado en prosa, en medio de una oración o al final del archivo, no da
  nada (prueba 4).
- **Defensa 2, el relleno no es una clave**: se hizo distinto. El caso decía `EXAMPLE`, ocho iguales, `<` o `...`, o
  pocas distintas en la cola. Lo que quedó se mide por tramos, y `<` y `...` dejaron de ser señal: `<` no entra en el
  cuerpo del patrón, y `...` detrás de un token real no lo vuelve ejemplo. Por qué, en «Lo que el enunciado no preveía».
  `EJEMPLO` se sumó (Decisión 4 del constructor, abajo). La línea del Fix se corrigió en este cierre.
- **Defensa 3, prefijos con largo mínimo y no reglas genéricas**: se hizo. No hay ninguna regla de «palabra larga cerca
  de `key=`».
- **El prototipo, «lo trackeado total 0»**: pasó a ser la prueba `test/repo/secret-scan-tracked.test.js`, que lee sólo
  `git ls-files -z`, excluye `.env*` por nombre y exige más de 1000 archivos leídos. Su estado al cerrar está en el
  punto 13.
- **Dónde se usa, `sync` deja fuera el archivo**: le toca al 598, paso 2, que ya existe como caso y lo nombra. Desde
  este cambio dice también qué hacer con los placeholders que dan positivo.
- **Dónde se usa, `check` avisa sobre lo propio en modo de tareas**: se hizo (prueba 8 y la prueba real).
- **«Sin la clave `tasks`, la salida de `check` y de cada guard es la de hoy»**: se hizo. `check`: en la prueba real,
  `591-baseline/nokey.out` y `591-after/nokey.out` son idénticos (`diff`), y la prueba 9 lo asercia. Se hizo distinto en
  un detalle: el caso decía el banco `suelto`, y la prueba real usó un banco sidecar instalado. Los guards no cambiaron.
- **Prueba, un positivo por fila en `done/`, nota e inbox**: se hizo (prueba 1). Corre cada variante: seis de GitHub,
  trece de GitLab, dos de AWS, cinco de Slack y seis claves privadas, en los tres lugares, con su línea.
- **Prueba, los cuatro ejemplos sin hallazgos**: se hizo (prueba 4). Están los cuatro, con otros ocho: el relleno a
  medias, `EJEMPLO`, el encabezado al final del archivo, el cuerpo recortado, un cuerpo de una sola letra, un token
  cortado con `...`, uno de GitLab con dos letras y el identificador `ASIA_PACIFIC_REGION_CODE`.
- **Prueba, la salida sin el valor, sobre `stdout` y `stderr`**: se hizo. La prueba 2 lo asercia sobre `scan`, con cada
  pedazo de 8 o más del valor. La prueba 8, sobre `stdout` y `stderr` de `check` juntos, como ana y como beto.
- **Prueba, el escaneo sobre lo trackeado da cero**: se hizo como prueba. Su estado al cerrar, en el punto 13.
- **Prueba, los valores armados en tiempo de ejecución**: se hizo, con `fakeSecrets()`. La clave de OpenSSH es un
  encabezado sobre un cuerpo al azar, porque `export` no escribe ese formato (`ERR_INVALID_ARG_VALUE`).
- **Mutación, sacar una fila pone rojo su positivo**: se hizo, las cinco, sobre la v1 y la v2. Cae la prueba 1 en cada
  una, y además la de `check` y la de ausencia.
- **Mutación, sacar el filtro de relleno pone roja la de ejemplos**: se hizo, para tokens y para la clave privada, sobre
  la v1, la v2 y la v3.
- **Mutación, devolver el valor pone roja la de ausencia**: se hizo sobre la v1 y la v2. Caen la 1 y la 2.
- **Mutación, exigir sólo el encabezado PEM pone rojo el ejemplo en prosa**: se hizo sobre la v1 y la v2. Cae la 4.
- **Decisión 1**: se hizo. `check` avisa y no frena (prueba 8; mutación «check frena en vez de avisar», roja). El freno
  es de `sync`, en el 598.
- **Decisión 2, sin marca de excepción**: se hizo. `scan` no tiene ningún camino que calle una línea por una marca. La
  primera revisión halló que el filtro por la cola funcionaba como una marca agregada al final (`_example`, `xxxxxxxx`,
  `...`). Desde la v2, la prueba 5 lo cuida: lo agregado antes o detrás de un valor real sigue dando positivo.
- **Tradeoff, protege contra el error y no contra quien quiera filtrarla**: se hizo. Lo dice el encabezado del módulo
  (`:4-5`). Una palabra puesta antes del cuerpo de una PEM la calla, y se anota como un caso de esto (Tradeoffs).
- **Tradeoff, un formato que el proveedor cambie**: se hizo. Cada fila lleva su fuente en el código.
- **Tradeoff, un falso positivo frena la publicación**: en `check` no frena, es aviso. Los placeholders plausibles que
  dan positivo se midieron (seis formas) y se anotaron en Tradeoffs y en el paso 2 del 598.
- **Tradeoff, tokens con forma completa en un archivo trackeado**: se hizo para las pruebas: ningún valor está entero en
  un archivo de prueba. La hipótesis sobre el escaneo de secretos de GitHub en el push sigue sin comprobar (`Sin
  probar`). Al cerrar apareció un archivo trackeado con dos placeholders con forma completa: punto 13.
- **Tradeoff, el costo**: medido por la tercera revisión (0,18 ms, 91 ms y 789 ms, en Tradeoffs). Sobre un relleno
  gigante no tiene tope, y no se le puso: queda anotado en Tradeoffs con el número del peor caso medido, 1 MB.

Decisiones del constructor que el caso no preveía:

1. Lo de otra persona no se escanea: lo corrige su dueño, que lo ve en su `check`, y leer todo no tiene tope (R26).
   `archive/` tampoco, porque ya salió.
2. Lo sin dueño legible no se escanea. Ya es error por otro lado, y la barrera queda en `sync`.
3. AWS `[A-Z0-9]{12,}` y no `\w`.
4. `EJEMPLO` cuenta como relleno, acotado al tramo. Sin él, lo trackeado daba dos falsos positivos, en una clave
   inventada con `EJEMPLO` (`agents/roles/system/devops-engineer/evaluations/results/2026-08-23.md:115` y `:215`).
5. Suma lo que el caso no pedía: la clave privada pegada desde un JSON con los `\n` escritos, citada con `>`, en una
   sola
   línea, en una fila de tabla, con cada línea entre comillas y en una lista de YAML.

Lo corrido (scratchpad de la sesión, archivos `591-*`):

- **La prueba real**, `591-repro.sh`. Es un banco sidecar instalado en `/var/tmp`, con el motor de `HEAD` (`86e186df`,
  por `git archive`) contra el árbol. Corre `check` como ana y como beto. La línea de base y el después se repitieron
  sobre la v3 a las 18:32, después del último cambio al código (`secret-scan.js`, 18:29:28; la prueba, 18:31:36).
  Recortado, con los `##` como `==` y sin el texto común del aviso:

```
== con claves pegadas, con HEAD
  como ana:  ✓ planning válido … exit=0, valor en la salida: no
  como beto: ✓ planning válido … exit=0, valor en la salida: no
== con claves pegadas, con el árbol
  como ana:
    ⚠ done/pegue-una-clave.md:7: tiene lo que parece un token de GitHub; …
    ⚠ done/pegue-una-clave.md:8: tiene lo que parece una clave de acceso de AWS; …
    ⚠ people/ana/inbox/ideas/clave.md:1: tiene lo que parece un token de GitLab; …
    ⚠ people/ana/notes/maquina.md:3: tiene lo que parece un token de Slack; …
    ⚠ people/ana/notes/maquina.md:5: tiene lo que parece una clave privada; …
    ⚠ teams/pagos/inbox/ideas/ana.compartida.md:1: tiene lo que parece una clave de acceso de AWS; …
    ✓ planning válido … exit=0, valor en la salida: no
  como beto:
    ⚠ people/beto/notes/otra.md:1: tiene lo que parece un token de GitHub; …
    ⚠ teams/pagos/inbox/ideas/beto.suya.md:1: tiene lo que parece un token de GitLab; …
    ✓ planning válido … exit=0, valor en la salida: no
```

  Antes y después lado a lado están en `591-before-after.diff`: 8 líneas nuevas y 0 quitadas. El archivo de ejemplos
  del banco no da nada. Sin la clave, `591-baseline/nokey.out` y `591-after/nokey.out` son idénticos.
- **El rojo previo.** Contra `HEAD`, el archivo de pruebas no carga («Cannot find module»). Con el módulo nuevo y el
  `tree-check.js` de `HEAD` cae sólo la de `check` en modo de tareas (`591-red-head-final.out`, 18:13). «Sin la clave»
  pasa en `HEAD`, y su rojo lo da una mutación. La de lo trackeado no se pudo ver roja contra `HEAD`, porque la copia de
  `git archive` no trae `.git`: su rojo es la mutación «sin `EJEMPLO`» con un índice armado (`591-mutations-final.out`).
  Las pruebas de la v2 contra el código de la v1 hacen caer justo las dos nuevas (`591-red-v1.out`), y las de la v3
  contra la v2, las dos tocadas (`591-red-v2.out`, 18:29):

```
✖ una clave privada en una sola línea, en una fila de tabla o citada, también es una clave
✖ un token entre marcas o con relleno agregado antes o detrás sigue siendo un token
```

- **Las mutaciones**, en copias de `ops copy` que antes dieron verde: `591-mutations-final.out` sobre la v1,
  `591-mutations-v2.out`, `591-mutations-extra.out`, `591-mutations-v3.out` y `591-mutations-repeat.out` sobre la v3.
  Todas rojas salvo una, contestada:

```
== sacar cada una de las cinco filas            fail su positivo (1), check (8), ausencia (2)
== sin el filtro de relleno, tokens y PEM       fail ejemplos (4)          v1, v2, v3
== sin EJEMPLO / sin EXAMPLE en el tramo        fail ejemplos (4)          v3
== sin las pocas distintas, tokens y PEM        fail ejemplos (4)          v3
== sin las 8 iguales                            SOBREVIVE en v3; con el ejemplo ghp_ABC123 + 30 x, fail ejemplos (4)
== AWS con \w                                   fail ejemplos (4)          v1, v2
== PEM sólo con el encabezado                   fail ejemplos (4)          v1, v2
== devolver el valor                            fail 1 y 2                 v1, v2
== el aviso de check repite el valor            fail check (8)             v1, v2
== PEM sin las cabeceras Proc-Type              fail 1 y 2; en v2, también 6  v1, v2
== PEM sin los \n escritos                      fail JSON (3)              v1, v2
== sin quitar repetidos de la misma línea       fail misma línea (7)       v1, v2
== los siete cambios de alcance de check        fail check (8)             v1, v2
== sin la clave, escanear el done/ de ops       fail sin la clave (9)      v1, v2
== lo trackeado sin EJEMPLO, con índice         2 hallazgos                v1
== volver a la cola                             fail 1, 5, 7 y 8           v2
== la palabra suelta: el tramo es el valor      fail antes o detrás (5)    v2, v3
== sin mirar el resto: sólo el primer tramo     fail antes o detrás (5)    v3
== PEM sólo con las líneas siguientes           fail una sola línea (6)    v2
== PEM sin saltear | > -, sin quitar comillas   fail citada (6)            v2, v3
```

  Las mutaciones de filas, alcance, ausencia, «sin la clave» y lo trackeado no se repitieron sobre la v3: ninguna toca
  lo que cambió en la v3, que es el filtro de relleno y `pemBody`.
- **Una sonda de esta redacción**, sobre el módulo final, sin modelo: una clave privada generada por `fakeSecrets()`
  sin tocar da el hallazgo, y con una palabra insertada entre el encabezado y el cuerpo da `[]`, sea de 40 `A`, de 39,
  de 40 `x` o una palabra corta. Por eso el tradeoff dice «una palabra» y no sólo el relleno de 40.
- **`npm run ci` del constructor**, después del último cambio al código: 2107 de 2107, exit 0, «163 archivo(s) en su
  piso o por encima», `secret-scan.js` en 100/100/100 (`591-ci-4.out`, terminó a las 18:33:44). El de este cierre, en el
  punto 13.

Lo que el enunciado no preveía, en tres vueltas de construcción y revisión independiente:

- **Primera revisión (v1), «aprobar con correcciones».** El filtro por la cola tapaba tokens reales: `<code>…</code>`,
  `<br>` en una tabla, `...` detrás. Y cada regla de relleno funcionaba como una marca de excepción agregada al final
  (`_example`, `_xxxxxxxx`, `EXAMPLE` o `EJEMPLO` detrás de AWS), contra la Decisión 2. La v2 pasó a mirar el comienzo
  del cuerpo, y sumó la clave privada en una sola línea y en una tabla, que la v1 no encontraba. La revisión comprobó
  además que ninguna salida filtra el valor, y que `published()` no lee `archive/` ni sigue symlinks. También que lo
  trackeado lee sólo `git ls-files`.
- **Segunda revisión (v2), «aprobar con correcciones».** Un retroceso: la clave privada con cada línea entre comillas
  (`"MIIE…",`) daba `[]`, y la v1 sí la encontraba. Y el relleno puesto al principio, entre el prefijo y un cuerpo real,
  callaba el token (seis sondas). La v3 mide por tramos, quita comillas y comas de los bordes y saltea el guion de YAML.
- **Tercera revisión (v3), «aprobar», sin nada que impida entregar.** Las sondas de la v2 dan positivo, y la regla de
  tramos no trae ningún falso positivo nuevo. Anotó tres cosas, que están en Tradeoffs: los placeholders plausibles,
  el costo sin tope y el relleno antes del cuerpo de una PEM.
- **La mutación que sobrevivió**, «sin las 8 iguales», en la v3. Ningún ejemplo la ejercía sola, porque los de `x`
  también caían por pocas distintas. Se sumó `ghp_ABC123` más 30 `x`, y la repetición la dio roja.

Bordes anotados, que no impiden entregar:

- Opinables de la primera revisión, sin cambio: el base64 de varias líneas y el secreto de AWS sin el access key dan
  `[]`, porque están fuera de la tabla. `AKIA` con minúsculas pegadas da `[]`, y es artificial. Lo sin dueño no lo
  escanea nadie: la barrera queda en `sync`.
- Saltear `-` no toma prosa: una palabra de una oración no llega a 40 de base64. El único positivo nuevo que halló la
  tercera revisión es artificial.
- La prueba 8 no asercia el exit de `check`. Lo cuida que ningún aviso de secreto salga como `✗` y, en la prueba real,
  el `exit=0` medido.

**Sin probar:** lo que sigue.

- Los guards `secrets` y `secrets-shell`: la Decisión 1 los deja fuera, y no cambiaron.
- El uso en `sync`, que no existe todavía (598).
- La hipótesis sobre el escaneo de secretos de GitHub en el push: no se comprobó cómo trata un valor inventado.
- Ninguna sesión con modelo. Codex, Gemini y Antigravity no aplican de otra forma: es `check`.
- Si `planning-drift`, que corre `check`, cambia algo con los avisos nuevos: no consta en la evidencia.

### Lista de cierre

1. hecho: la línea de base es `591-baseline/tree.out`, con el motor de `HEAD` `86e186df` (`591-baseline/head-sha.txt`):
   cero avisos y exit 0 como ana y como beto. Sin la clave, `591-baseline/nokey.out`.
2. hecho: rama `feat/large-teams`, la que está en uso.
3. hecho: el rojo, contra `HEAD` y entre vueltas. Contra `HEAD` no carga; con el módulo y el `tree-check.js` de `HEAD`
   cae la de `check`. Las pruebas de la v2 hacen caer dos contra la v1, y las de la v3 dos contra la v2. «Sin la clave»
   y lo trackeado se vieron rojos por mutación. El verde, en el `npm run ci` del constructor, 2107 de 2107; el final del
   cierre, también 2107 de 2107 (punto 13).
4. hecho: las cuatro mutaciones del caso y las propias del arreglo, en copias de `ops copy` en verde antes, todas rojas.
   La que sobrevivió, «sin las 8 iguales», se contestó sumando un ejemplo, y la repetición la dio roja. Las de filas,
   alcance, ausencia, «sin la clave» y lo trackeado no se repitieron sobre la v3, porque no tocan lo que cambió.
5. hecho: el cambio no quita nada. Con la clave, `check` sólo agrega avisos: lado a lado, 8 líneas nuevas y 0 quitadas
   (`591-before-after.diff`). Sin la clave, la salida es idéntica a la de `HEAD`.
6. hecho: un banco sidecar instalado, con git real, sin dobles, repetido sobre la v3. Se midió que lo de antes, el `✓`
   sin ningún aviso, se fue, y que el valor no aparece en la salida.
7. no aplica: no depende de un modelo ni de un runner. Es `check`.
8. hecho: lo que corrió y lo que no.
   - Corrieron la prueba real con y sin la clave, el rojo contra `HEAD` y entre vueltas, y las mutaciones. La prueba
     real se repitió después del último cambio al código.
   - No corrieron `sync`, que no existe, los guards, que no cambiaron, ni una sesión con modelo.
9. hecho: dos de cada cosa. Dos personas, cada una como dueña y como ajena. Dos alcances, `people/` y `teams/`, más los
   `claims/` y el `done/` de la raíz, propios y ajenos. Dos motores, `HEAD` y el árbol. Con la clave y sin ella.
10. hecho: los dependientes. `validate.js:287` es el único llamador de `TC.check` y no cambió: los avisos nuevos van a
    `warnings`. Las citas del caso siguen en su lugar (`files.js:39-70` y `remote-credentials.js:22`, sin cambios). El
    598, paso 2, nombra el módulo y describe los placeholders que dan positivo sin escribirlos enteros (punto 13). El CHANGELOG de
    0.125.0 nombra el 591.
11. hecho: tres pasadas de revisión independiente del constructor, una por vuelta, hechas por el mismo revisor
    reanudado (no son tres revisores distintos). Las dos primeras dieron «aprobar con correcciones», y sus
    correcciones son la v2 y la v3. La tercera, sobre el código final, dio «aprobar» sin nada que impida entregar, y lo
    que anotó está en Tradeoffs. La tercera vio el ejemplo sumado a la prueba a las 18:31:36: lo nombra su pedido, lo
    sondea `rev591-v3.js` y su veredicto dice que da `[]`. Después de ella cambiaron sólo dos comentarios (18:46:04,
    punto 12), sin efecto en la conducta, y el `npm run ci` de las 18:46:19 corrió sobre ellos.
12. hecho: la pasada se rehízo en este cierre, uno por uno, sobre los comentarios que agrega el diff.
    - Ciertos y en su lugar: `secret-scan.js:3-5`, `:7-8`, `:10`, `:12-13`, `:16`, `:26-27`, `:32-34`, `:38`, `:41-44`,
      `:46` y `:55-58`; `tree-check.js:244-246`, contrastado con el plan (`docs/plans/large-teams.md:196`, `scratch/`
      «ignorado: sólo en su máquina»); `fakes.js:18-20`, `:37` y `:39`; `secret-scan.test.js:3-5`, `:19` y `:84`; y
      `secret-scan-tracked.test.js:3-5` y `:19`.
    - Corregidos después de la pasada, sólo comentarios: `tree-check.js:262` decía «quien no la publica es `sync`» en
      presente, con `sync` sin existir, y ahora va en futuro; el de `secret-scan.test.js:74` repetía la razón de
      `secret-scan.js:43-44`, que el nombre de la prueba ya dice, y se quitó.
    - Opinables, sin cambio: `secret-scan.js:22` dice «esa página» después de nombrar tres, y no dice cuál;
      `secret-scan.test.js:143` repite en corto la razón de `tree-check.js:245`.
13. hecho: `npm run ci` sobre el árbol actual, con los archivos nuevos ya stageados: rc=0, 2107 de 2107 y 163 archivos en
    su piso. Empezó a las 18:46:19 y terminó a las 18:47:52 −0500 (`591-ci-final.out`). La corrida anterior del cierre
    (18:43:30-18:45:02, `591-ci-cierre.out`) dio rc=1 con 2106 de 2107: la de lo trackeado
    (`test/repo/secret-scan-tracked.test.js:16`) encontró dos hallazgos, `aws` y `github`, en el paso 2 del 598, que
    escribía enteros dos placeholders que dan positivo (editado a las 18:35:20, después del `npm run ci` del
    constructor, 18:33:44). Era el tradeoff de los placeholders funcionando como se espera; se arregló en el 598
    describiéndolos sin la forma completa, y `scan` sobre el 598, el 591 y el CHANGELOG da `[]`.
14. hecho: el cierre recorre el caso entero:
    - el Resumen, la prioridad y la cita de `remote-credentials.js`;
    - el Fix: el módulo, las cinco filas, lo que no entra y las tres defensas;
    - dónde se usa y «sin la clave»;
    - las cinco pruebas y las cuatro mutaciones;
    - las Decisiones 1 y 2;
    - los cinco tradeoffs, los dos que se sumaron y el costo ampliado con su número.
15. hecho: nombra lo corrido con su salida, lo que el enunciado no preveía, los bordes y la línea `**Sin probar:**`.
16. hecho: `resuelto` con `resuelto-en: 0.125.0` en el frontmatter y en el encabezado, cambiado después del contraste del cierre y de aplicar sus correcciones; el caso está en la entrada del modo de tareas del CHANGELOG de 0.125.0.
