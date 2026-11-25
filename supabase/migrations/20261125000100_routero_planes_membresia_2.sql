-- Planes de membresía, precios del 25 nov 2026 (aprobados por Matías): Essential USD 49 / 3 personas,
-- Distribution USD 99 / 7, Business USD 179 / 15. Persona adicional USD 15/mes. Anual = 10 meses (2 gratis).
-- Planes de fundador (ocultos en la web; el operador los asigna a las primeras 10 empresas): los precios anteriores
-- 39 / 69 / 119 y persona adicional USD 10, fijos mientras la empresa siga suscrita.
-- Los precios siguen siendo datos editables desde el panel del operador. Nada se cobra con esta migración.
begin;

alter table routero_private.planes
 add column anual_centavos bigint check (anual_centavos between 0 and 100000000),
 add column persona_extra_centavos bigint check (persona_extra_centavos between 0 and 100000000);

insert into routero_private.planes(id, nombre, alta_centavos, mensual_centavos, usuarios, dispositivos, modulos, gracia_dias, contacto, activo) values
 ('esencial', 'Essential', 0, 4900, 3, null,
   array['inventario','bloquearSinExistencias','cobros','impuestos','pedidoMinimo','preciosCliente','cotizaciones','impresion','fotos','reportes','importar'],
   7, 'Extra person USD 15/month. Assisted setup USD 99 (optional). routero.support@gmail.com', true),
 ('distribucion', 'Distribution', 0, 9900, 7, null,
   array['inventario','bloquearSinExistencias','entregas','cobros','impuestos','pedidoMinimo','preciosCliente','cotizaciones','impresion','fotos','zonas','camiones','reportes','importar'],
   7, 'Extra person USD 15/month. Assisted setup USD 99 (optional). routero.support@gmail.com', true),
 ('business', 'Business', 0, 17900, 15, null,
   array['inventario','bloquearSinExistencias','entregas','cobros','impuestos','pedidoMinimo','preciosCliente','cotizaciones','impresion','fotos','zonas','camiones','reportes','importar'],
   7, 'Extra person USD 15/month. Priority support in business hours and quarterly setup review. routero.support@gmail.com', true)
on conflict (id) do update set nombre = excluded.nombre, alta_centavos = excluded.alta_centavos,
  mensual_centavos = excluded.mensual_centavos, usuarios = excluded.usuarios, dispositivos = excluded.dispositivos,
  modulos = excluded.modulos, gracia_dias = excluded.gracia_dias, contacto = excluded.contacto, activo = excluded.activo,
  version = routero_private.planes.version + 1;

update routero_private.planes set anual_centavos=49000, persona_extra_centavos=1500 where id='esencial';
update routero_private.planes set anual_centavos=99000, persona_extra_centavos=1500 where id='distribucion';
update routero_private.planes set anual_centavos=179000, persona_extra_centavos=1500 where id='business';

-- Fundadores: mismas funciones y personas, precio anterior. visible_en_web=false: solo los ve la empresa que lo tiene asignado.
insert into routero_private.planes(id, nombre, alta_centavos, mensual_centavos, anual_centavos, persona_extra_centavos, usuarios, dispositivos,
  modulos, gracia_dias, contacto, activo, visible_en_web, asistencia_centavos)
select b.id || '-fundador', b.nombre || ' (founding)', 0, f.mensual, f.mensual * 10, 1000, b.usuarios, b.dispositivos,
  b.modulos, b.gracia_dias, 'Founding price, locked while subscribed. Extra person USD 10/month. routero.support@gmail.com', true, false, b.asistencia_centavos
from routero_private.planes b join (values ('esencial', 3900::bigint), ('distribucion', 6900), ('business', 11900)) f(id, mensual) on f.id = b.id
on conflict (id) do nothing;

insert into routero_private.plan_historial(plan_id, actor, antes, despues)
 select id, null, null, to_jsonb(p) from routero_private.planes p
 where id in ('esencial','distribucion','business','esencial-fundador','distribucion-fundador','business-fundador');

commit;
