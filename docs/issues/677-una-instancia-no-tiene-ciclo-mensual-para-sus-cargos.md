---
caso: 677
titulo: una instancia no tiene ciclo mensual para sus propios cargos
estado: resuelto
resuelto-en: 0.125.0
prioridad: media
version-detectada: 0.125.0
---

# 677 — Una instancia no tiene ciclo mensual para sus propios cargos

**🟢 resuelto en 0.125.0** · detectado en 0.125.0 · prioridad **media**: es un pedido, no un defecto del motor. Lo que una empresa
recibe hoy es `ops learn` a mano. El ciclo programado que investiga, consolida y abre el pull request de la propuesta
existe sólo para el catálogo de Cauce. La web de coordinación lo ofrece como función, y hoy no hay qué mostrarle a una
empresa.

## Resumen

El ciclo mensual de aprendizaje es `.github/workflows/agent-learning.yml`. Investiga por cadencia, consolida el día 1 y
abre un pull request por cargo con la propuesta. Vive sólo en el `.github/` de este repositorio y aprende los cargos del
catálogo (`agents list --json`).

Una instancia no lo recibe:

1. `init` copia de `template/.github/` sólo `ci.yml` y `dependabot.yml`.
2. `agent-learning.yml` está en `RETIRED` de `engine/core/ownership.js`, así que `upgrade` lo borra si quedó de una
   versión vieja.

Lo que una empresa tiene para sus cargos propios es `ops learn <cargo>`, corrido a mano. Que `learn` le escriba a un
cargo depende de que el cargo viva en ese repositorio (`AGENTS.md`, «`system/` es el producto»), así que en una
instancia le sirve a lo que se hizo con `fork`.

Las mejoras del catálogo sí le llegan a la empresa: viajan en el paquete y entran con `upgrade`. Lo que falta es el
ciclo sobre lo que la empresa escribió.

## Reproducción

Desde la raíz de Cauce, sobre `main` en `670e640a` (vuelto a correr el 2026-12-08):

    b=$(node engine/cli/ops.js bench suelto)
    find "$b" -path '*/node_modules' -prune -o -path '*/.github/*' -print
    git ls-tree -r --name-only HEAD template/.github
    grep -n "agent-learning.yml" engine/core/ownership.js

## Síntoma

    ./.github/workflows
    ./.github/dependabot.yml
    ./.github/workflows/ci.yml

    template/.github/dependabot.yml
    template/.github/workflows/ci.yml

    engine/core/ownership.js:316:  '.github/workflows/agent-learning.yml',

No hay workflow de aprendizaje en la instancia, ni en el molde del que sale.

## Causa raíz

No es un defecto: es lo que se decidió el 2026-08-15 (commit `afedd185`, «retire what the toolkit no longer ships»). El
CHANGELOG de esa versión dice: «El paquete deja de llevar `.github/workflows/` a cada instalación». Ese
`agent-learning.yml` era el de este repositorio. Aprende el catálogo, que la empresa no puede editar, con la
configuración y los secretos de Cauce.

Retirarlo fue correcto. Lo que no se decidió nunca es si una empresa debe tener **su** ciclo sobre sus cargos, y por
eso no hay ninguno.

- `engine/core/ownership.js` → `RETIRED`.
- `engine/cli/instance.js` → el comentario junto a `copyTemplate`, en la creación de la instancia, explica por qué el
  `.github/` del toolkit no se copia.

## Fix propuesto

Que `automation install`, o `init`, entregue al repositorio de coordinación un workflow propio de la instancia, distinto
del de Cauce:

- Corre en las GitHub Actions del repositorio de coordinación, con la credencial que la empresa cargue en sus secretos.
  Nada pasa por Cauce.
- Descubre los cargos que viven en la instancia. Los del catálogo no, porque ésos los mejora Cauce y llegan con
  `upgrade`.
- Termina igual que el de Cauce: un pull request por cargo con la propuesta, que firma una persona, y `agent-promote`
  aparte.

Antes de construirlo hay que decidir tres cosas:

1. **Instalación:** ¿lo instala `install` por defecto, o se pide con una bandera? Corre con la credencial de la empresa
   y gasta su presupuesto.
2. **Contenido:** ¿cuánto de `agent-learning.yml` se reusa? La gestión de crones, la consolidación del día 1 y el
   auto-merge de informes (caso 246) están escritos para este repositorio.
3. **El caso 146:** los pull request que abre el `GITHUB_TOKEN` esperan una autorización humana. En una empresa eso cae
   sobre quien administre el repositorio de coordinación.

## Valor

La necesidad existe sólo en una instancia con cargos propios, hechos con `fork` o escritos ahí. La instancia auditada el
2026-12-08 tiene al menos uno: un cargo de integridad de pruebas con siete casos. Es una hipótesis que la web de coordinación necesite este ciclo
para venderse: la maqueta ya lo marca `[PRÓXIMAMENTE]`, así que no hay nada prometido que se esté incumpliendo. Por eso
la prioridad queda en media y no sube.

## Tradeoffs

- **Instalar el workflow en la empresa:**
  - Es un archivo más que vive en su repositorio y que `upgrade` tiene que poder actualizar sin pisar sus cambios.
  - Hay que declararlo en `TEMPLATE_OWN`, o donde viva lo que entrega `install`.
- **El costo:** gasta tokens de la empresa cada mes. Sin una forma clara de apagarlo o de elegir la cadencia, la primera
  factura es la que lo apaga.
- **Instancias sin cargos propios:** una instancia que sólo usa el catálogo no tiene nada que aprender. El workflow
  tiene que terminar sin gastar nada en ese caso.

## Contexto de descubrimiento

Revisando la maqueta de la web de coordinación (2026-12-08). La página ofrecía «Mejoras mensuales a tus agentes: cada
mes se revisa lo que pasó y se proponen ajustes». Al comprobar dónde corre, resultó que una empresa no recibe ese ciclo.
La maqueta lo marca ahora `[PRÓXIMAMENTE]`.

## Relacionados

- 146: la autorización que pide cada pull request del bot.
- 246: auto-merge de informes.
- 675: los rastros no salen de la máquina. Es el otro pedido de la misma revisión de la web.

## Cierre

Las tres decisiones las tomó la persona el 2026-12-08: se pide, no viene por defecto; el workflow es mínimo y se ocupa
sólo de los cargos propios; y el 146 se documenta.

- **Instalación:** se hizo distinto. En vez de una bandera de `install`, que habría que repetir en cada reinstalación,
  es la clave `runner.learningWorkflow`, apagada por defecto. `automation install` la lee cada vez y escribe o retira
  `.github/workflows/cauce-learning.yml` (`engine/automation/learning-workflow.js`). Va en la raíz de la instancia y
  no en la del runner, porque en sidecar ésa es la carpeta de arriba. Prenderla pasa por el guard de claves
  (`turnedOn`).
- **Contenido:** se hizo. Descubre sólo los cargos propios (`agents list --own`), investiga, compone con
  `learn --proposal`, escribe el cambio con `/agent-propose` renderizado desde el paquete, archiva si `cambia: no` y
  abre un PR por cargo. No trae los crones del toolkit, la consolidación del día 1 ni el auto-merge.
- **El caso 146:** se hizo. `template/AGENTS.md` y el encabezado del workflow dicen que Actions tiene que poder abrir
  PRs y que el CI de ese PR espera a que alguien lo autorice.
- **`TEMPLATE_OWN` y que `upgrade` no pise lo editado (Tradeoffs):** se hizo distinto. No es un archivo del molde:
  lo escribe `install` con una huella en el encabezado. Uno editado, o uno ajeno con ese nombre, no se reemplaza y se
  avisa. El nombre no es `agent-learning.yml`, que está en `RETIRED`.
- **El costo y cómo apagarlo:** se hizo. Apagar la clave y reinstalar retira el generado. Sin cargos propios o sin
  credencial termina sin llamar a ningún modelo.
- **Sin cargos propios:** se hizo. Probado en «discover».

Lo que el enunciado no preveía, todo encontrado por las revisiones independientes:

- **El modelo lee la web.** Con permiso de escritura en el mismo job, una inyección podía empujar código. Ahora
  `research` y `propose` corren con `contents: read` y sin credencial de push, y publica `publish`, que no llama a
  ningún modelo. Es la misma separación que el ciclo del toolkit.
- **El PR no puede mentir sobre la propuesta.** Sólo pide firma cuando la propuesta decide un cambio. Dice cuándo quedó
  por definir, sin archivar o sin componer. No sale con dos propuestas ni con una cuya «Aprobación humana» no esté
  como la deja `learn`: un solo título que la nombre y el molde exacto en el tramo que lee el motor. Exigir el molde,
  en vez de buscar la forma firmada, es lo que cierra las variantes que un modelo leería igual como firma. Cuenta como
  título la línea con `#`, `**` o `__` delante, la que tiene las dos palabras solas y el setext; la prosa que nombra la
  sección se publica, porque tres propuestas trackeadas la tienen.
- **El sello de las corridas de evaluación.** `learn --proposal` sella las de `evaluations/results/`, que quedan fuera
  de `learning/`. Ahora viajan en el artifact y entran al PR, para que el mes siguiente no vuelvan como hallazgos.
- **Dependabot.** El `dependabot.yml` que siembra `init` sube los SHA de las acciones, y eso volvía el archivo
  «editado» para siempre. La huella ahora ignora la versión de las líneas `uses:`. Y uno editado con la clave apagada
  se avisa, porque sigue corriendo.
- **Relanzar en el mismo mes** falla con un mensaje que dice qué hacer, en vez de chocar con la rama.

Anotado y no construido, porque no impide entregar:

- El cron es mensual y no lee la `cadence` del cargo.
- Un `workflow_dispatch` desde otra rama abre el PR contra la rama por defecto.
- En embedded, `npm ci` instala el producto entero y no anda con pnpm ni yarn.
- Una propuesta con CRLF se rechaza.
- `uninstall` y `doctor` no miran el workflow.
- Una línea `- Estado: aprobada` en prosa, fuera de la sección, pasa. El motor no la lee como firma, y el PR la revisa
  quien firma.
- Otras formas de título que no se cuentan: numerado (`## 5. Aprobación humana`), cursiva, tabla, cita, HTML, viñeta
  en negrita. Con una de ésas firmada antes del molde, el motor no la lee, pero `agent-promote` es un modelo que lee
  «la sección». Contarlas todas por defecto se midió: rechaza 5 de las 205 propuestas trackeadas, que nombran la
  sección en negrita, tablas y viñetas, y cada rechazo deja al cargo sin PR ese mes. Cerrarlo de verdad es que
  `agent-promote` lea la firma con `LF.approval`, como el sello; eso es del toolkit entero y no de este caso.

Probado:

- **`test/instance/learning-workflow.test.js`, 9 pruebas.** Instalan y retiran sobre instancias reales: sidecar en
  todas, y una embedded. Cubren el bump de Dependabot y el archivo editado o ajeno. Comprueban que el nombre no está en `RETIRED` y
  que la versión coincide con la del toolkit. Además corren con `bash -e` los pasos del YAML sobre una instancia con
  git real y un remoto desnudo, de «discover» a «Open pull request». Para eso usan dobles de `claude`, `gh` y `npm`;
  el de `npm` deja vacío el `npm -v` del pedido de «Research». No corren «Install Claude Code», «Validate role», los
  `npm ci` ni las acciones (`checkout`, `setup-node` y los artifacts): el disco hace de artifact entre pasos.
- **Mutaciones en una copia** (`ops copy`). Corrieron L1-L6, Y1-Y3, Y5-Y7, U1-U3, P1-P3, S1-S2, M1-M6, A1-A5, B1-B4,
  C1-C3, D1, E1-E2, F1 y G1, y todas dieron rojo salvo B2. Se corrieron con el arnés `mutn` del 676, que no guarda las
  definiciones, así que las salidas quedan sólo en la sesión. El contraste rehizo seis, y cinco dieron rojo. La sexta
  era su propia versión de B2: sobrevive, y una sonda de 54.240 combinaciones no encontró ningún contraejemplo de la
  equivalencia. B2 es equivalente: con un solo título, el primer tramo y el último son el
  mismo. Y2, Y7, A4, A5 y E1 sobrevivieron la primera vez y se les sumó un caso.
- **`npm run ci`**, con los archivos stageados y sin configuración global de git: exit 0, 2763 pruebas.
- **Corrida real en GitHub Actions** (2026-12-09, corrida 48220405165), sobre `ingeniomaps/cauce-learning-sandbox`, un
  repositorio privado y desechable. Es una instancia embedded con el motor de esta rama empaquetado en `vendor/`, el
  cargo propio `technical-writer` y `CLAUDE_CODE_OAUTH_TOKEN` como secreto. Se lanzó con
  `gh workflow run cauce-learning.yml -f agent=technical-writer`. Los cuatro jobs dieron `success` en 17 minutos:
  `discover`, `research` (7 min), `propose` (10 min) y `publish`. El registro de la corrida dice `Contents: read` en
  `research` y en `propose`, y `Contents: write` y `PullRequests: write` sólo en `publish`. Usó la suscripción, sin
  caer a la API key. Los dos artifacts bajaron («Downloading single artifact»). `github-actions[bot]` abrió el PR #1,
  `cauce-learning/technical-writer-2026-12`, con un solo commit suyo y dos archivos: el informe, ya sellado
  `status: consolidated` y con 9 enlaces, y la propuesta, con `cambia: si`, «Cambio propuesto» decidido por
  `/agent-propose` y «Aprobación humana» intacta. El cuerpo pidió la firma. Los guards de la instancia estaban
  instalados en `.claude/settings.json` y no frenaron ningún paso.
- **Segunda corrida real, en sidecar** (2026-12-09, corrida 48348893965), en el mismo repositorio vaciado y rehecho con
  `ops init --mode sidecar`. El cargo traía una corrida de evaluación sin sellar (`evaluations/results/2026-11-05.md`).
  El `ci.yml` que siembra `init` pasó en el push a `main`. Los cuatro jobs dieron `success`. El PR #3 del bot trajo tres
  archivos: el informe, la propuesta y la corrida de evaluación con `status: consolidated` agregado, y la propuesta la
  cita. Su CI quedó en `action_required` (caso 146) hasta autorizarlo: corrida 48352845170, `actor=github-actions[bot]`,
  `triggering_actor=ingeniomaps`, intento 2 en `success`, y el PR en `CLEAN`.
- **Los estados del PR, en Actions** (corrida 48353284967). Un workflow de sonda extrae en el runner, textual, el script
  de «Open pull request» de `cauce-learning.yml` y lo corre sobre un fixture por estado. Las propuestas por definir y
  archivada salieron de `learn --proposal` y `learn --archived`, sobre el informe real del PR #3. `pending`, `blank`,
  `archived`, `unarchived`, `missing` y `none` salieron con exit 0, y cada PR (#4 a #9) trajo el pedido de su estado.
  Una «Aprobación humana» cambiada a `- Estado: aprobada` salió con exit 1: «no trae «Aprobación humana» como la deja
  learn: no se publica». Los seis PR quedaron también en `action_required`.

**Sin probar:** nada de lo que quedaba: sidecar, el sello de las corridas de evaluación, la espera del CI y los estados
del PR se corrieron en Actions, arriba.

### Lista de cierre

1. hecho: línea de base: `check` rechazaba la clave y `automation install` no escribía ningún workflow.
2. hecho: rama `fix/human-action-for-a-team`, la de la tanda.
3. hecho: las pruebas de instalación y de pasos se vieron en rojo antes del código. Cada caso que sumó una revisión se
   vio en rojo con su mutación.
4. hecho: las mutaciones de «Probado», en una copia que corrió en verde antes de mutar. Todas dieron rojo salvo B2,
   que es equivalente.
5. no aplica: no quita ni reemplaza nada; agrega una clave apagada por defecto.
6. hecho: los pasos corrieron sobre una instancia instalada con git real. Lo reemplazado por dobles es lo que tiene
   costo o efecto afuera: `claude`, `gh` y `npm`. El doble de `npm` alcanza también al `npm -v` del pedido.
7. hecho: corrida real en GitHub Actions (48220405165) sobre un repositorio desechable, con la credencial de Claude que
   cargó la persona: cuatro jobs en verde y el PR #1 abierto por el bot.
8. hecho: «Probado» enumera qué corrió y «Sin probar» lo que no.
9. hecho: sidecar en todas las pruebas y embedded en la de instalación (G1), y las dos en Actions; dos estados de cada
   cosa (propia y ajena, editada e intacta, archivada y pendiente), y los seis estados del PR en Actions.
10. hecho: dependientes revisados: `RETIRED` y `TEMPLATE_OWN`, el guard de claves, `validate` y el esquema,
    `runner-extras` (`install`, `uninstall` y `doctor`), el `dependabot.yml` del molde, y `learning-files` y
    `learning-seal` como lectores de la propuesta.
11. hecho: diez pasadas independientes; cada una revisó lo que cambió la anterior. La décima, sobre el código final, no
    encontró nada que impida entregar. Anotó tres bordes raros que fallan del lado seguro o no se dan en lo trackeado:
    el frontmatter, el setext de varias líneas y un ítem vacío bajo la frase.
12. hecho: pasada de comentarios. Se corrigieron el encabezado del workflow y el bloque de la firma, que afirmaban
    de más.
13. hecho: `npm run ci` exit 0 con todo stageado.
14. hecho: este cierre recorre las tres decisiones, el fix propuesto y los tradeoffs.
15. hecho: lo corrido, lo no previsto y la línea «Sin probar».
16. hecho: resuelto en el frontmatter y en el encabezado, `resuelto-en: 0.125.0`, la versión abierta, y la entrada del
    CHANGELOG en 0.125.0.
