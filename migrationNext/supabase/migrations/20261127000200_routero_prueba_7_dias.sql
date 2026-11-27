-- Free trial: 7 days instead of 14 (Matías, Nov 27, 2026).
-- Only companies created from now on get the shorter trial; a trial already running keeps its end date.
-- venta/herramientas/generar-planes.js reads the trial length from the last migration that sets this default.

alter table routero_private.suscripciones
  alter column fin_prueba set default (now() + '7 days'::interval);

update routero_private.planes
   set nombre = 'Trial (7 days of Distribution)'
 where id = 'prueba' and nombre = 'Trial (14 days of Distribution)';
