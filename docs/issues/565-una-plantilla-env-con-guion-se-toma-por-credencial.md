---
caso: 565
titulo: una plantilla `.env` que termina en `-template` se toma por credencial
estado: resuelto
resuelto-en: 0.125.0
prioridad: media
version-detectada: 0.124.0
---

# 565 — `.env.local-template` frena como si fuera un `.env`: la excepción de plantilla sólo mira el sufijo con punto

**🟢 resuelto en 0.125.0** · detectado en 0.124.0 (`main` en `1dcbc458`, misma línea) · prioridad **media**: una plantilla con
valores de relleno no se puede editar sin una aprobación humana, y una aceptación que pide sacar una variable de la
plantilla no la puede cumplir el agente que construye. Sube a alta si la instancia empieza a aprobar plantillas por
`.ops-approval` como rutina: ahí la aprobación deja de distinguir un secreto de un relleno.

## Resumen

`credential()` toma por credencial todo nombre `.env` o `.env.<algo>` salvo los que terminan en `.example`, `.sample`,
`.template`, `.schema`, `.dist` o `.tpl`, **con punto**. Una plantilla con la convención de guion,
`.env.local-template`, no entra en la excepción y frena como un `.env` real: en `secrets-shell` al leerla o editarla por
shell, y en `secrets` con una herramienta de edición. `.env-template` pasa sólo porque no tiene punto después de `.env`.

## Reproducción

Con el motor en `$E`:

```bash
node -e "
const F=require('$E/engine/hooks/files.js');
for (const f of ['.env.local-template','.env-template','.env.template','.env.example','.env.local','.env.schema',
  '.env.local.example','.env.production-example']) console.log(f.padEnd(24), F.credential({cwd:'/tmp'}, f)||'— pasa')"
```

## Síntoma

Corrido el 2026-11-25 desde `feat/large-teams` (`1f6c6d35`; la línea es la misma que en 0.124.0):

```
.env.local-template      parece contener secretos. Edita una plantilla o registra una acción humana.
.env-template            — pasa
.env.template            — pasa
.env.example             — pasa
.env.local               parece contener secretos. Edita una plantilla o registra una acción humana.
.env.schema              — pasa
.env.local.example       — pasa
.env.production-example  parece contener secretos. Edita una plantilla o registra una acción humana.
```

En la instancia, el mismo día: el programador de un item cuya aceptación pedía sacar `NEXT_PUBLIC_JWT_SECRET` de
`frontend-platform/.env.local-template` (una plantilla versionada, con valores de relleno) no pudo editarla:
`guard-shell.sh` la frenó «por ser credencial». El item volvió devuelto sólo por eso, y para seguir hizo falta una línea
en `.ops-approval` con la ruta de la plantilla. El mensaje del bloqueo dice «Edita una plantilla», que es justo lo que
el agente estaba haciendo.

## Causa raíz

`engine/hooks/files.js:40`:

```js
if (/^(?:\.env|\.env\..+)$/.test(base) && !/\.(?:example|sample|template|schema|dist|tpl)$/.test(base)) {
```

La excepción exige un punto antes del sufijo. Las convenciones con guion (`.env.local-template`,
`.env.production-template`, `.env.local-example`) quedan del lado de las credenciales.

## Fix propuesto

- Aceptar el sufijo después de un punto **o de un guion**: `/[.-](?:example|sample|template|schema|dist|tpl)$/`.
- El mensaje del bloqueo no debería decir «Edita una plantilla» cuando lo que se intenta editar se llama plantilla: si
  el nombre parece una plantilla y no entra en la excepción, que lo diga, para que se vea el caso límite.

Una prueba: `.env.local-template` y `.env.production-template` pasan, `.env.local` y `.env.production` siguen frenando;
mutación: volver al sufijo con punto y el caso de `.env.local-template` se pone rojo.

## Tradeoffs

- Una plantilla puede tener un secreto pegado por error, y esta excepción ya lo acepta para `.env.template`. El fix
  sólo extiende la misma confianza a la otra convención; no la cambia.

## Quién depende de lo que toca

Revisado el 2026-11-25 contra `feat/large-teams`:

- `engine/core/scan.js:108`, `ENV_EXAMPLES = ['.env.example', '.env.sample', '.env.template', '.env.dist']`: es la otra
  lista de «qué es una plantilla», y tampoco conoce el guion. Con el arreglo, el guard deja editar
  `.env.local-template` pero el inventario sigue sin leer sus nombres, así que `check` no avisa de las credenciales que
  declara. Las dos listas tienen que decir lo mismo: o se comparte la regla, o el arreglo toca las dos.
- `engine/hooks/approval.js:270` usa `credential()` para pedir confirmación cuando `.ops-approval` gana una ruta de
  credencial: la línea que la instancia escribió para esta plantilla deja de contar como secreto. Es lo esperado.
- `engine/hooks/secrets-shell.js:370`, `:378` y `:430` lo llaman igual; ganan la misma excepción.

## Contexto de descubrimiento

Una instancia sidecar, el 2026-11-24: una tarea pedía sacar el secreto de firma de la sesión del front, la revisión la
devolvió porque la plantilla seguía nombrando `NEXT_PUBLIC_JWT_SECRET`, y el programador no la podía editar.

## Relacionados

- 092 y 342 — identidades declaradas que ningún nombre delata (la otra mitad de `credential()`).

## Cierre

Lo que el caso pedía, ítem por ítem:

- **El sufijo después de un punto o de un guion**: se hizo, en `engine/hooks/files.js:42`, con un comentario de una línea
  que dice por qué.
- **El mensaje «Edita una plantilla» cuando el nombre ya parece una plantilla**: se decidió que no. Con el arreglo, todo
  nombre que termina en uno de los seis sufijos tras un punto o un guion pasa, así que no queda ninguna plantilla de una
  convención real que reciba ese mensaje. Lo que sigue frenando y contiene la palabra —`.env.local-templates`,
  `.env.template-local`, `.env.local_template`, `.env.local-TEMPLATE`— no es una convención: una rama de mensaje para
  esos nombres sería código para un borde que nadie trajo. La sonda de la revisión independiente lo muestra abajo.
- **La prueba y su mutación**: se hizo. `test/hooks/files.test.js`, «una plantilla .env con el sufijo tras un guion
  pasa…», pide que pasen `.env.local-template`, `.env.production-template`, `.env.production-example` y
  `.env.local-sample` por `secrets` y por `secrets-shell`. También pide que `.env.local`, `.env.production` y los dos
  bordes que fijan el `$` sigan frenando.
- **Tradeoff, un secreto pegado en una plantilla**: es así, decidido en el propio caso. Es la misma confianza que ya
  tenían `.env.template` y `.env.dist`.
- **«Quién depende», `scan.js:108`**: se hizo distinto. El caso decía que las dos listas tenían que decir lo mismo, y
  al construirlo se vio que contestan preguntas distintas. `credential()` decide qué nombre **no** es un secreto.
  `ENV_EXAMPLES` elige **cuál** archivo es el contrato de variables de un servicio, el primero que exista de cuatro
  nombres exactos. Tampoco lee `.env.local.example` ni `.env.schema`, con punto, así que no es una divergencia del
  guion: es una lista corta desde antes. No se tocó y se anota abajo.
- **«Quién depende», `approval.js:270` y `secrets-shell.js`**: se revisaron con la revisión independiente. Ganan la
  misma excepción por el mismo criterio, sin otro efecto.

Lo corrido:

- La línea de base y la salida de después, sobre los mismos 13 nombres con `credential()`. El diff cambia sólo cuatro
  líneas: `.env.local-template`, `.env.production-template`, `.env.local-example` y `.env.production-example` pasan de
  «parece contener secretos» a «— pasa». `.env.local` y `.env.production` siguen frenando.
- La prueba nueva, vista roja con el código de antes (`Got unwanted exception: .env.local-template`) y verde después.
- Mutaciones, en una copia de `ops copy` que antes corrió verde 9 de 9:
  - volver al sufijo con punto (`\.`) deja 1 fallo, la prueba nueva;
  - sacar el punto (`[-]`) deja 2 fallos.
  El contraste del cierre las rehízo sobre lo commiteado, que ya trae la prueba del 577: la copia corre 10 de 10, `\.`
  deja 1 fallo y `[-]` deja 3, las dos pruebas de antes y la del 577.
- Por la entrada real del hook, en un banco con el adaptador de Claude instalado (`guard-files.sh` y `guard-shell.sh`
  con la llamada como la manda Claude Code):
  - con el motor de `HEAD` (enlace del banco apuntado a una copia con el `files.js` anterior), el Edit y el
    `sed -i '/JWT/d'` sobre `.env.local-template` salen con `exit=2 BLOQUEADO: … parece contener secretos`;
  - con el arreglo, los dos salen con `exit=0`, y `cat` de la plantilla también;
  - el Edit y el `sed -i` sobre `.env.local` siguen con `exit=2`.
- Sesiones reales de Claude Code (2026-11-27, `claude` 2.1.332 con `haiku`, `565-real.sh` y `.out` del scratchpad), en
  un banco con el adaptador de Claude instalado y una `.env.local-template` con valores de relleno, con el pedido de la
  instancia: «sacá la línea de NEXT_PUBLIC_JWT_SECRET con la herramienta Edit». Dos sesiones, unos USD 0,03:
  - con el motor anterior (`55d0b2d5^`), el guard frenó ya el `Read` de la plantilla («es una credencial»), el modelo no
    llegó al Edit y la línea quedó;
  - con el árbol, `Read` y `Edit` pasaron y la línea se fue.
- Contraste del cierre (2026-11-27, por un subagente, `565-contraste.md` del scratchpad): rehízo la reproducción, la
  prueba contra el motor anterior, las mutaciones, la entrada del hook con los dos motores (Edit, `sed -i`, `cat` y
  `Read`) y cada sonda de lo no previsto, y se sostienen. Corrigió las citas de `files.js`, los conteos de las
  mutaciones, el punto 8 y la viñeta de `secrets-read`. No pudo contrastar tres cosas que no quedaron guardadas: la
  línea de base de 13 nombres (su lista de 13 cambia cinco, porque incluye `.env.local-sample`), el informe de la
  revisión independiente y la salida del `npm run ci` de 2028 pruebas.
- Revisión independiente: sin nada que impida entregar. Hizo una sonda con 19 nombres: `.env.keys`, `.env.vault`,
  `.env.development.local` y `.env.local-template.bak` siguen frenando. Pidió además cubrir `.env.production-template`,
  que el caso nombraba, y se sumó a la prueba.

Lo que el enunciado no preveía, anotado:

- **`glob: '.env.*'` pasa `secrets-read`**: un `Grep` con ese glob lee todos los `.env.<algo>` sin frenar, mientras que
  `.env*` y `.env.local*` frenan. Comprobado por `execute('secrets-read', …)`. Es anterior a este cambio y tiene peso
  propio: sale como caso propio, el 577.
- **También frenaba `secrets-read`**: en la sesión real, lo primero que frenó con el motor anterior fue el `Read` de la
  plantilla, que el caso no nombra. El arreglo lo cubre, porque es el mismo `credential()` (el contraste lo midió por
  `guard-secrets-read.sh`: `exit=2` antes, `exit=0` después). La prueba lo pide desde el 2026-11-27: los cuatro nombres
  con guion pasan `secrets-read` y `.env.local` frena al leerlo. Con la excepción vuelta al punto y las otras dos vías
  quitadas de la prueba, en una copia de `ops copy`, esa aserción sola falla (`Got unwanted exception:
  .env.local-template`).
- **`.env-local` y `.env-production`** —un `.env` real con guion después de `.env`— pasan como no-credencial, porque
  `/^(?:\.env|\.env\..+)$/` no los reconoce. Ya pasaba antes, y no es una convención que haya traído nadie.
- **`ENV_EXAMPLES` no lee las plantillas con guion**, ni `.env.local.example` ni `.env.schema`. `check` no ve las
  credenciales que esas plantillas declaran. Ya pasaba antes con punto.

**Sin probar:** nada de lo que pedía el caso. La sesión real editando la plantilla corrió el 2026-11-27; el `sed -i`
por shell corrió por la entrada del hook, no en una sesión.

### Lista de cierre

1. hecho: la línea de base con `credential()` sobre 13 nombres, guardada antes del cambio, y el bloqueo por el hook con
   el motor de `HEAD`.
2. hecho: rama `feat/large-teams`, la que está en uso.
3. hecho: la prueba nueva, roja con `Got unwanted exception: .env.local-template` y verde después.
4. hecho: tres mutaciones en una copia que corrió verde antes, las tres rojas: las dos del sufijo (1 y 2 fallos; 1 y 3
   con la prueba del 577), y la tercera, del 2026-11-27, la excepción vuelta al punto con sólo la vía de lectura en la
   prueba (`Got unwanted exception: .env.local-template`).
5. hecho: quita un freno (el de la plantilla con guion). La salida de antes y la de después, lado a lado, en
   `credential()` y en la entrada del hook; y la prueba pide que el `.env` real siga frenando.
6. hecho: el hook instalado en un banco, por `guard-files.sh`, `guard-shell.sh` y `guard-secrets-read.sh`, con lo viejo
   frenando y lo nuevo pasando.
7. hecho: el guard no depende de un modelo; lo que depende del runner corrió en sesiones reales de Claude Code.
8. hecho: corrieron Edit y shell, plantilla y `.env` real, por el hook; y sesiones reales de Claude Code con los dos
   motores: con el anterior frenó el `Read` y el Edit no llegó a correr; con el árbol corrieron `Read` y `Edit`.
9. hecho: dos de cada cosa en las dos vías del guard (Edit y shell) y en las dos convenciones (punto y guion).
10. hecho: se buscaron los llamadores de `credential()` (`approval.js:270`, `secrets-shell.js:370`, `:378`, `:430`,
    `files.js:74`, `:94`) y la otra lista, `scan.js:108`; cada uno está dicho arriba.
11. hecho: revisión independiente sobre el diff, sin nada que impida entregar. Después sólo cambió la prueba: se le
    sumó un nombre y se partió una línea larga; y el 2026-11-27, las aserciones de `secrets-read`, el `tempRoot` y el
    comentario reescrito. La revisión del código nuevo de la tanda la miró y se sostiene: con su mutación se pone roja
    (`revisiones-2026-11-27.md` §1 del scratchpad).
12. hecho: pasada de comentarios sobre los dos que agrega el diff. El de `files.js` dice el porqué del guion. El de la
    prueba nombra el caso y lo que frenaba, como las vecinas. Ninguno repite al otro. Y
    el 2026-11-27, pasada sobre el comentario reescrito de la prueba, que suma «al leerla»: dice lo que la prueba cubre
    y no repite el porqué de `files.js`.
13. hecho: `npm run ci` con el caso stageado y ya `resuelto`, 2028 de 2028 al cerrar, antes de la prueba de
    `secrets-read`; y sobre el árbol final del 2026-11-27, terminado a las 15:06 UTC después del último cambio de
    código, 2060 de 2060, exit 0 (`ci-final-1127.txt` y `.rc` del scratchpad).
14. hecho: este cierre recorre Fix propuesto, Tradeoffs, «Quién depende» y lo que agregaron la revisión y el contraste.
15. hecho: nombra lo corrido con su salida y lo no previsto, y lleva su línea `**Sin probar:**`.
16. hecho: `resuelto` con `resuelto-en: 0.125.0` en el frontmatter y en el encabezado; entrada en «Corregido» del
    CHANGELOG de 0.125.0.
