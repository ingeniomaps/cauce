---
caso: 591
titulo: ningún escaneo mira el contenido, y un token pegado en done o en una nota se publica
estado: abierto
prioridad: alta
version-detectada: 0.125.0
---

# 591 — Una clave pegada en el texto de una entrada pasa `check` y los guards, y en modo de tareas se publica a toda la organización

**🔴 abierto** · detectado en 0.125.0 · prioridad **alta**: el paso 2 de `ops tasks sync` (598) no se construye sin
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
| AWS | `AKIA` (access key) y `ASIA` (temporal de STS) seguidos de 16 `[A-Z2-7]` | **Documentado** el prefijo: «IAM identifiers», tabla «Understanding unique ID prefixes», consultada el 2026-11-27. **El largo no**: esa página no lo dice. Que la forma de 20 caracteres es la que se ve en uso está **verificado** sólo contra gitleaks 8.30.1, que la reconoce; al construir se abre la referencia de la API de STS (`API_Credentials`) o se baja a un mínimo. |
| Slack | `xoxb-`, `xoxp-`, `xapp-`, `xoxe.xapp-`, `xwfp-` | **Documentado**: docs.slack.dev, «Tokens», consultada el 2026-11-27. La página no da prefijos para tokens de configuración, de servicio ni heredados, y no se suman. |
| Clave privada | `-----BEGIN <tipo> PRIVATE KEY-----` seguido de un cuerpo base64 de 40 o más caracteres | **Verificado**: OpenSSL 3.5.5 genera `BEGIN PRIVATE KEY` (`genpkey`), `BEGIN RSA PRIVATE KEY` (`genrsa -traditional`), `BEGIN EC PRIVATE KEY` (`ecparam -genkey`) y `BEGIN ENCRYPTED PRIVATE KEY` (`genpkey -aes256`); OpenSSH 10.2p1 genera `BEGIN OPENSSH PRIVATE KEY`. |

**Lo que no entra**, con por qué: npm, porque su página («About access tokens», docs.npmjs.com, consultada el
2026-11-27) describe el token como «a hexadecimal string» y no documenta ningún prefijo; Stripe, Google, OpenAI y
Anthropic, porque esta corrida no abrió su fuente. Se suman de a uno, cada uno con su fila y su fuente abierta, no de
memoria.

**Los falsos positivos sobre texto de ejemplo.** Tres defensas, y ninguna es una lista de palabras permitidas:

- **El cuerpo de una clave privada es parte del patrón.** El encabezado solo, en prosa («una clave privada empieza con
  `-----BEGIN PRIVATE KEY-----`»), no alcanza.
- **El relleno no es una clave**: un valor con `EXAMPLE`, una misma letra repetida ocho veces o más, `<` o `...`, o
  menos de seis caracteres distintos en sus últimos dieciséis, no cuenta. Es lo que distingue
  `ghp_xxxxxxxx…` y `<tu-token>` de un token, y la clave de ejemplo que publica AWS (`…EXAMPLE`).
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
- **Un falso positivo frena la publicación de ese archivo** hasta que alguien reescribe la línea. Sin marca de excepción
  (decisión 2), la salida es reescribir el ejemplo con relleno.
- **Las pruebas no pueden traer tokens con forma completa en un archivo trackeado**: además de ser lo que el escáner
  busca, el escaneo de secretos de GitHub en el push podría frenar el `git push` de este repositorio (hipótesis: no se
  comprobó cómo trata un valor inventado). Armarlos por partes en tiempo de ejecución esquiva la pregunta.
- **El costo**: cinco expresiones sobre lo que se va a commitear. En `check` sobre lo propio del árbol, un archivo por
  cosa y pocos por persona.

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
