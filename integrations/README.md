# Integraciones extensibles

Este toolkit usa adaptadores. El núcleo conoce el ciclo
`sync → staging → review/reconcile → promote`; cada proveedor solo traduce su API al modelo normalizado.

El contrato de un adaptador —`contract: 1` y sus tres funciones— está en `template/integrations/README.md`, y vale
igual para uno de Cauce que para uno de la empresa. El snapshot normalizado nunca contiene tokens ni headers. El de
Jira, además, acota la lectura con `maxPages` y `timeoutMs`, y acepta `fetchImpl` en `options`, que permite probarlo
entero sin red ni credenciales.

Un proveedor de Cauce vive en `engine/integrations/providers/<nombre>.js`, se registra en `BUILTIN` de
`engine/integrations/registry.js` y trae su andamiaje en `template/integrations/<nombre>/`. Uno de la
empresa vive en su instancia y se declara con una ruta en el campo `adapter`; cómo, lo dice
`template/integrations/README.md`, que es el que viaja en el paquete —éste no—. La promoción, staging
tipado, comparación a tres bandas, limpieza segura, propuestas y validación son comunes a los dos.

El snapshot guarda una base reconciliada. El motor deriva `incoming`, `outgoing` y `conflict`; esas señales
no se persisten. Los borradores ausentes del remoto solo se eliminan si están intactos y no fueron promovidos.

`writeback-plan` calcula actualizaciones y altas posibles, pero no existe un ejecutor remoto. Jira es el
primer adaptador y `writeBack` permanece bloqueado en `false`.
