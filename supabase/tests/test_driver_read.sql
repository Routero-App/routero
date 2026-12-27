-- A driver's incremental read after migration 20261227160100. Any failure raises and stops the script; rolled back.
-- From EVERY cursor of a small company, routero_cambios_desde sends a driver exactly the rows that the rule says (written here the slow
-- way): of the sales on their routes, each row whose own revision, or that of its stop or route, is after the cursor. It covers a payment
-- on an old stop, a customer edited, a stop that changes, a route handed to them and one of a colleague that never shows.
begin;
insert into auth.users(id,email,email_confirmed_at) select ('a8800000-0000-0000-0000-'||lpad(n::text,12,'0'))::uuid,'ruta'||n||'@x.com',now() from generate_series(1,3) n;
create function pg_temp.id(p text, n integer) returns uuid language sql immutable as $$ select (p || '000000-0000-0000-0000-' || lpad(n::text,12,'0'))::uuid $$;
create function pg_temp.u(n integer) returns uuid language sql immutable as $$ select ('a8800000-0000-0000-0000-'||lpad(n::text,12,'0'))::uuid $$;
insert into public.empresas(id,nombre,creador_id) values (pg_temp.id('e8',8),'Ruta',pg_temp.u(1));
insert into public.membresias(empresa_id,usuario_id,rol,activa) values
 (pg_temp.id('e8',8),pg_temp.u(1),'dueno',true),(pg_temp.id('e8',8),pg_temp.u(2),'chofer',true),(pg_temp.id('e8',8),pg_temp.u(3),'chofer',true);
insert into public.clientes(empresa_id,id,datos) select pg_temp.id('e8',8),pg_temp.id('c8',n),'{"activo":true}' from generate_series(1,4) n;
insert into public.productos(empresa_id,id,datos) values (pg_temp.id('e8',8),pg_temp.id('b8',8),'{"nombre":"Producto"}');
insert into public.variantes(empresa_id,id,producto_id,datos) values (pg_temp.id('e8',8),pg_temp.id('d8',8),pg_temp.id('b8',8),'{}');
insert into public.camiones(empresa_id,id,datos) values (pg_temp.id('e8',8),pg_temp.id('f8',8),'{"activo":true}');
create function pg_temp.nueva_operacion() returns void language sql as $$ select routero_private.bloquear_senal(pg_temp.id('e8',8)) $$;

do $$
declare e uuid := pg_temp.id('e8',8); n integer;
begin
  for n in 1..4 loop          -- sales 1 and 2 on the driver's route, 3 on the colleague's, 4 on none
    perform pg_temp.nueva_operacion();
    insert into public.ventas(empresa_id,id,cliente_id,ticket,total_centavos,subtotal_centavos,creada_por) values (e,pg_temp.id('a8',n),pg_temp.id('c8',n),n,1000,1000,pg_temp.u(1));
    insert into public.lineas_venta(empresa_id,id,venta_id,variante_id,cantidad,precio_centavos) values (e,pg_temp.id('18',n),pg_temp.id('a8',n),pg_temp.id('d8',8),1,1000);
  end loop;
  perform pg_temp.nueva_operacion();
  insert into public.rutas(empresa_id,id,camion_id,chofer_id,fecha) values
    (e,pg_temp.id('28',1),pg_temp.id('f8',8),pg_temp.u(2),current_date - 300),(e,pg_temp.id('28',2),pg_temp.id('f8',8),pg_temp.u(3),current_date - 299);
  perform pg_temp.nueva_operacion();
  insert into public.paradas(empresa_id,id,ruta_id,venta_id,orden) values
    (e,pg_temp.id('38',1),pg_temp.id('28',1),pg_temp.id('a8',1),1),(e,pg_temp.id('38',2),pg_temp.id('28',1),pg_temp.id('a8',2),2),(e,pg_temp.id('38',3),pg_temp.id('28',2),pg_temp.id('a8',3),1);
  perform pg_temp.nueva_operacion();   -- a payment on a stop that does not change, and one on a sale of nobody's route
  insert into public.pagos(empresa_id,id,venta_id,monto_centavos,recibo,usuario_id) values (e,pg_temp.id('48',1),pg_temp.id('a8',1),400,1,pg_temp.u(1)),(e,pg_temp.id('48',4),pg_temp.id('a8',4),400,2,pg_temp.u(1));
  perform pg_temp.nueva_operacion();
  update public.clientes set datos = datos || '{"telefono":"1"}' where id in (pg_temp.id('c8',2),pg_temp.id('c8',3));
  perform pg_temp.nueva_operacion();
  update public.paradas set orden = 5 where id = pg_temp.id('38',2);
  perform pg_temp.nueva_operacion();
  update public.ventas set datos = datos || '{"notas":"x"}' where id = pg_temp.id('a8',1);
end $$;

-- the rule, row by row, with no concern for its cost
create function pg_temp.regla(p_chofer uuid, p_rev bigint) returns table(entidad text, id uuid, revision bigint) language sql as $$
  with par as (select p.id, p.venta_id, p.revision as propia, greatest(p.revision, r.revision) as rev from public.paradas p join public.rutas r on r.id = p.ruta_id
                where p.empresa_id = pg_temp.id('e8',8) and r.chofer_id = p_chofer),
       vis as (select venta_id, max(rev) as rev from par group by venta_id),
       todo as (
    select 'ventas' as entidad, t.id, greatest(t.revision, x.rev) as revision from public.ventas t join vis x on x.venta_id = t.id
    union all select 'lineas_venta', t.id, greatest(t.revision, x.rev) from public.lineas_venta t join vis x on x.venta_id = t.venta_id
    union all select 'pagos', t.id, greatest(t.revision, x.rev) from public.pagos t join vis x on x.venta_id = t.venta_id
    union all select 'paradas', par.id, par.rev from par
    union all select 'rutas', r.id, r.revision from public.rutas r where r.empresa_id = pg_temp.id('e8',8) and r.chofer_id = p_chofer
    union all select 'clientes', c.id, max(greatest(c.revision, x.rev)) from public.clientes c join public.ventas v on v.cliente_id = c.id join vis x on x.venta_id = v.id group by c.id)
  select * from todo where todo.revision > p_rev $$;

create function pg_temp.comparar(que text) returns void language plpgsql as $$
declare e uuid := pg_temp.id('e8',8); tope bigint; r bigint; n integer; filas integer := 0; vacias integer := 0; c jsonb; malas integer;
begin
  select s.revision into tope from public.routero_senal s where s.empresa_id = e;
  for n in 2..3 loop
    perform set_config('request.jwt.claim.sub', pg_temp.u(n)::text, true);
    for r in select 0 union select q.revision from public.ventas q where q.empresa_id = e union select q.revision from public.paradas q where q.empresa_id = e
             union select q.revision - 1 from public.paradas q where q.empresa_id = e union select q.revision from public.rutas q where q.empresa_id = e
             union select q.revision from public.pagos q where q.empresa_id = e union select q.revision from public.clientes q where q.empresa_id = e
             union select q.revision from public.lineas_venta q where q.empresa_id = e union select tope loop
      c := public.routero_cambios_desde(e, r, 500);
      with leidas as (select x->>'entidad' as entidad, (x->>'id')::uuid as id, (x->>'revision')::bigint as revision from jsonb_array_elements(c->'cambios') x
                       where x->>'entidad' <> 'camiones' and not (x->>'baja')::boolean),
           regla as (select * from pg_temp.regla(pg_temp.u(n), r))
      select (select count(*) from (select * from leidas except all select * from regla) a) + (select count(*) from (select * from regla except all select * from leidas) b),
             (select count(*) from regla) into malas, filas;
      if malas > 0 or c->>'estado' <> 'ok' then raise exception '%: driver %, cursor %: % rows differ: %', que, n, r, malas, c; end if;
      if r = 0 and filas < 5 then raise exception '%: driver % sees too little to prove anything', que, n; end if;
    end loop;
  end loop;
end $$;

select pg_temp.comparar('1 as created');
select pg_temp.nueva_operacion();
update public.rutas set chofer_id = pg_temp.u(2) where id = pg_temp.id('28',2);
insert into public.rutas(empresa_id,id,camion_id,chofer_id,fecha) values (pg_temp.id('e8',8),pg_temp.id('28',3),pg_temp.id('f8',8),pg_temp.u(3),current_date);
insert into public.paradas(empresa_id,id,ruta_id,venta_id,orden) values (pg_temp.id('e8',8),pg_temp.id('38',4),pg_temp.id('28',3),pg_temp.id('a8',4),1);
select pg_temp.comparar('2 a route changes hands');
rollback;
