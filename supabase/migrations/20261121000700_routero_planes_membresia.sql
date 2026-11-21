-- Planes de membresía (propuesta del 21 nov 2026, aprobada por Matías como base;
-- precios y límites siguen siendo datos editables desde el panel del operador).
-- Esencial USD 39 / 3 personas, Distribución USD 69 / 7, Business USD 119 / 15.
-- Prueba: 14 días con las funciones de Distribución, sin tarjeta.
-- Persona adicional USD 10/mes y puesta en marcha asistida USD 99 se anotan en "contacto"
-- hasta que existan como campos. Sin cobro por dispositivos (dispositivos = null).
-- Google Sheets/Drive queda fuera de los planes hasta validar la integración por empresa.
begin;

insert into routero_private.planes(id, nombre, alta_centavos, mensual_centavos, usuarios, dispositivos, modulos, gracia_dias, contacto, activo) values
 ('esencial', 'Essential', 0, 3900, 3, null,
   array['inventario','bloquearSinExistencias','cobros','impuestos','pedidoMinimo','preciosCliente','cotizaciones','impresion','fotos','reportes','importar'],
   7, 'Extra person USD 10/month. Assisted setup USD 99 (optional). routero.support@gmail.com', true),
 ('distribucion', 'Distribution', 0, 6900, 7, null,
   array['inventario','bloquearSinExistencias','entregas','cobros','impuestos','pedidoMinimo','preciosCliente','cotizaciones','impresion','fotos','zonas','camiones','reportes','importar'],
   7, 'Extra person USD 10/month. Assisted setup USD 99 (optional). routero.support@gmail.com', true),
 ('business', 'Business', 0, 11900, 15, null,
   array['inventario','bloquearSinExistencias','entregas','cobros','impuestos','pedidoMinimo','preciosCliente','cotizaciones','impresion','fotos','zonas','camiones','reportes','importar'],
   7, 'Extra person USD 10/month. Priority support in business hours and quarterly setup review. routero.support@gmail.com', true)
on conflict (id) do update set nombre = excluded.nombre, alta_centavos = excluded.alta_centavos,
  mensual_centavos = excluded.mensual_centavos, usuarios = excluded.usuarios, dispositivos = excluded.dispositivos,
  modulos = excluded.modulos, gracia_dias = excluded.gracia_dias, contacto = excluded.contacto, activo = excluded.activo,
  version = routero_private.planes.version + 1;

-- La prueba usa las funciones de Distribución, sin límite de personas (las empresas que ya existen
-- están en prueba y algunas tienen más de 7 personas).
update routero_private.planes set nombre = 'Trial (14 days of Distribution)', alta_centavos = 0, mensual_centavos = 0,
  usuarios = null, dispositivos = null,
  modulos = array['inventario','bloquearSinExistencias','entregas','cobros','impuestos','pedidoMinimo','preciosCliente','cotizaciones','impresion','fotos','zonas','camiones','reportes','importar'],
  gracia_dias = 0, contacto = 'Choose a plan: routero.support@gmail.com', version = version + 1
 where id = 'prueba';

-- Los planes provisionales sin precio dejan de ofrecerse (se conservan por si alguna empresa los usa).
update routero_private.planes set activo = false, version = version + 1 where id in ('basico', 'pro');

-- Empresas nuevas: 14 días de prueba. Las que ya existen conservan su fecha (o ninguna).
alter table routero_private.suscripciones alter column fin_prueba set default (now() + interval '14 days');

commit;
