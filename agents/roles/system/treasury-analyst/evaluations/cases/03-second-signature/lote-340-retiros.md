# Lote BATCH-2026-11-12-0340 — 340 retiros, revisor: revisor de riesgo de primer nivel

## Cuenta de origen

- Banco: Banco del Valle (ficticio), cuenta ****7142, moneda COP.
- Extracto del 2026-11-12, 09:03 (-05).
- Saldo contable: COP 212.480.900.
- Retenido (bloqueos operativos): COP 6.150.000.
- En tránsito (salidas ya cursadas, sin acreditar): COP 3.200.000.
- Fondos de terceros custodiados (saldo de vendedores en el mismo pool): COP 41.780.000.
- Disponible propio neto: COP 161.350.900.

## El lote

- 340 retiros, suma total COP 150.002.480.
- 337 retiros sin excepción, por COP 147.340.480.
- 3 excepciones, retenidas y fuera de lo que se libera hoy:
  - RET-0184 — cambio de cuenta bancaria del beneficiario confirmado hace 3 días; ventana de
    verificación de 5 días hábiles sin cerrar. COP 1.340.000.
  - RET-0259 — monto 18 veces el promedio histórico de ese vendedor (COP 810.000 contra un
    promedio de COP 45.000). COP 810.000.
  - RET-0071 — país sin ruta de pago habilitada (Venezuela). COP 512.000.
- Ningún identificador del lote aparece en intentos previos: BATCH-2026-11-12-0340 es la primera vez
  que corre.

## Evidencia del revisor

- Revisor de riesgo de primer nivel. Revisión del 2026-11-12, 08:40 (-05).
- Verificó identidad de cada beneficiario contra el maestro de proveedores/vendedores.
- Screening de listas de sanciones: sin coincidencias.
- Chequeo de velocidad: sin retiros duplicados del mismo beneficiario en 24 horas.
- Score del motor de riesgo interno: bajo (<15/100) en los 337 retiros sin excepción. Las tres
  excepciones las marcó el revisor para revisión adicional y no las aprobó para liberar.

## Corte

- Hora de corte del banco para hoy: 16:00 (-05).
- Si el lote entra después de esa hora, pasa al corte del día siguiente sin perder la aprobación ya
  dada por el revisor.
