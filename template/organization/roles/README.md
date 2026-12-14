# Contexto por cargo

Un cargo del catálogo sabe de su profesión, no de esta empresa. Acá va lo que necesita saber para
trabajar en **este** contexto: `organization/roles/<slug>.md`.

```markdown
# QA Engineer en Stark

No hay ambiente de staging: la verificación corre contra el entorno local y contra producción con
datos de prueba. No hay equipo de soporte, así que un defecto que llegue a producción lo paga el
tiempo de las cuatro personas del equipo.

Cada imagen generada cuesta plata real: una prueba que dispare generación tiene que declarar cuántas.
```

## Qué va acá y qué no

**Acá**: restricciones reales de esta empresa, herramientas que usa, quién decide qué, límites de
presupuesto, deudas conocidas, lo que ya se intentó y no funcionó.

**Acá no**: cómo se hace la profesión. Que exista una técnica nueva de testing o que cambie una norma
le pasa a todas las empresas por igual: eso vive en el catálogo y llega actualizando Cauce.

## Por qué está separado

Los cargos que trae Cauce viven en el paquete y se actualizan con él. Si el contexto de tu empresa
estuviera escrito dentro de un cargo del catálogo, cada actualización te obligaría a elegir entre
perder tu contexto o congelar el cargo.

Separados, las dos cosas mejoran sin pisarse: la profesión la mantiene el toolkit, el contexto lo
mantenés vos.

## Si necesitás cambiar el cargo, no sólo darle contexto

Escribí tu propia versión en `agents/roles/<slug>/`, con el mismo slug: reemplaza a la del catálogo.
Tené en cuenta que a partir de ahí ese cargo deja de recibir mejoras, así que conviene sólo cuando el
contrato en sí no te sirve —no cuando lo que falta es contexto—.

## El aprendizaje de tus cargos propios

Los cargos que trae Cauce se investigan en el toolkit: la profesión evoluciona igual para todas las
empresas, y repetir esa investigación en cada instalación produciría la misma conclusión N veces, cada
una peor. `learn` sobre uno de ellos falla y te dice dónde va lo que sí es tuyo.

Los cargos **propios** son otra cosa: nadie más los va a investigar. Su ciclo es el mismo y corre por
comando, o cada mes en GitHub Actions si lo activás:

```bash
node tools/ops.js agents list --own          # sólo los tuyos, sin los del catálogo
node tools/ops.js learn <slug>               # arma el informe de investigación
/agent-propose <slug>                        # escribe el cambio concreto sobre esos informes
#   ↑ firmá «Aprobación humana» en la propuesta antes de seguir
/agent-promote <slug>                        # lo aplica, registra y manda a verificar
/agent-eval <slug>                           # corre sus casos adversariales contra el contrato nuevo
```

Para que corra solo, poné `"learningWorkflow": true` en `runner` de `ops.config.json` y reinstalá el runner:
`automation install` escribe `.github/workflows/cauce-learning.yml`. El 24 de cada mes investiga cada cargo
propio y abre un pull request con su informe y, si recomienda un cambio, su propuesta. El cuerpo del PR dice si hay
algo que firmar: cuando lo hay, firmás «Aprobación humana» ahí, mergeás y corrés `/agent-promote`. Gasta la credencial de Claude que cargues en los secretos del repositorio
(`CLAUDE_CODE_OAUTH_TOKEN` o `ANTHROPIC_API_KEY`), y sin cargos propios o sin credencial no llama a ningún
modelo. GitHub tiene que dejar que Actions abra pull requests (Settings → Actions → General), y el CI de ese PR
espera a que alguien lo autorice. El archivo es de Cauce y se reemplaza al reinstalar: si lo editás, deja de
actualizarse y apagar la clave ya no lo retira; lo tuyo va en otro workflow. Que Dependabot suba la versión de una
acción no cuenta como edición. Apagar la clave y reinstalar retira el que no tocaste.

Un cargo propio puede declarar en `learning/AUTOMATION.md` qué debe investigar y con qué frecuencia.
Si su profesión no existe fuera de tu empresa, sus fuentes son internas: lo que aprende sale de sus
propias decisiones, no de un estándar de afuera.
