# Historial de aprendizaje

Una fila por propuesta cerrada: cuándo, cuál, qué se decidió —aplicarla o archivarla—, quién lo decidió y qué cambió.

| Fecha | Propuesta | Decisión | Aprobó | Cambio aplicado |
|---|---|---|---|---|
| 2026-10-02 | `learning/proposals/2026-10.md` | Aprobada | @ingeniomaps (Manuel Pinzon) | `learning/sources.yaml`; `learning/proposals/2026-10.md` (desviación en «Aprobación humana»). Desviación: punto 2 (encabezado de `sources.yaml`, línea 14) — el texto de la excepción se agregó literal al final de la oración «Cada entrada se verificó abriendo su URL el 2026-08-22», pero en una sola línea habría quedado en unos 190 caracteres; la línea se partió en tres sin cambiar ninguna palabra: la parte final de la oración original («Lo que no se pudo abrir está al final,») bajó a las líneas nuevas y la siguiente («nombrado, en vez de citado…») quedó intacta. El punto 1 se aplicó literal. |
| 2026-11-06 | `learning/proposals/2026-11.md` | Aprobada | @ingeniomaps (Manuel Pinzon) | `learning/sources.yaml`; `learning/proposals/2026-11.md` (desviación en «Aprobación humana»). Los cinco puntos se aplicaron literales en `learning/sources.yaml` (`node --test test/agents/sources.test.js`: 12/12 pass). Desviación: no se tocó una premisa que el punto 5 deja vieja y que la propuesta no pide cambiar —el encabezado de `sources.yaml` (líneas 15-17) sigue diciendo «Lo que no se pudo abrir está al final, nombrado...», y sin la sección `pending:` ya no hay nada al final—. Queda para la propuesta siguiente; anotado al final de «Aprobación humana» en `learning/proposals/2026-11.md`. |
| 2026-12-02 | `2026-12.md` | archivada | @ingeniomaps (Manuel Pinzon) | Descartada: Dos rojos de una sola corrida en casos que antes pasaban, y el cambio repite R13 y R14 |
