# Informe de la modernización conservadora

Registro de lo que se hizo en cada fase y de la evidencia que lo respalda. Las salidas que aparecen aquí son las reales de los
comandos, copiadas de la terminal. La línea base completa está en [`BASELINE.md`](BASELINE.md).

- **Rama:** `claude/optimistic-ptolemy-a5iodj`
- **Commit base:** `25e8ab0` (= `origin/prod` = `origin/test`)
- **Regla de trabajo:** una fase, un commit (el formato va en varios commits, uno por bloque, como pide el encargo).

## Fase 0. Línea base

Sin cambios de código. Se instaló con `npm ci`, se armó la app y la web de venta, y se corrió todo lo que corre CI más lo que no
está en CI. Resumen (detalle, tiempos y huellas en `BASELINE.md`):

| Suite | Resultado |
|---|---|
| Node de la app (`node pruebas/correr.js`) | 43 archivos, 0 fallos |
| Node de la web de venta | 2 archivos, 0 fallos |
| SQL en PostgreSQL 16 desechable | verde |
| Job `logica` de CI y job nativo | verde |
| Job `navegador` de CI (33 comandos) y `e2e_importar.py` | 33 de 34 en verde |
| `recibo_visual.py` y `revision_visual.py` (fuera de CI) | fallan |

**Puerta 0:** línea base documentada. Hay tres fallos previos, registrados y sin tocar:

1. `e2e_reportes.py` falla el día 1 de cada mes (la prueba depende de la fecha del sistema; la línea base se midió un día 1).
2. `recibo_visual.py` se cae en la parte de la vista previa.
3. `revision_visual.py` reporta 14 fallos en 129 pantallas (selectores viejos y cuatro enlaces de 19 px de alto en Configuración).

Para comparar antes y después se tomaron 176 capturas deterministas por modo en 1194×834, 1024×768, 834×1194 y 390×844; cuatro
corridas del mismo build dieron 176 de 176 iguales.

Lo que el encargo describe y este repositorio no tiene (`configDesarrollo()`, carpetas locales, `next-env.d.ts` en Git) está en la
sección 6 de `BASELINE.md`.
