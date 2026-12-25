-- One live-update message per operation (migration 20261225000100). Any failure raises and stops the script; rolled back.
-- Realtime sends one message per UPDATE of public.routero_senal, so the test counts those UPDATEs:
--   1. A sale with 8 lines, a payment and a delivery moves the signal once; its resend and a refused sale don't move it.
--   2. Revisions stay unique per company, above the reader's cursor and never past the signal, so cambios_desde brings the whole
--      sale and nothing else, also page by page.
--   3. An operation of more than 100 rows takes the blocks it needs.
--   4. Each company uses its own block, also when one transaction writes to both in turns.
--   5. A block taken in a part of the transaction that was undone is not used afterwards.
begin;
insert into auth.users(id,email,email_confirmed_at) values ('a8600000-0000-0000-0000-000000000001','una-senal@x.com',now());
create function pg_temp.id(p text, n integer) returns uuid language sql immutable as
  $$ select (p || '000000-0000-0000-0000-' || lpad(n::text,12,'0'))::uuid $$;
create function pg_temp.check_(ok boolean, que text) returns void language plpgsql as $$
begin if ok is distinct from true then raise exception '%', que; end if; end $$;
insert into public.empresas(id,nombre,creador_id) select pg_temp.id('e6',n),'Una señal '||n,'a8600000-0000-0000-0000-000000000001' from generate_series(1,2) n;
insert into public.membresias(empresa_id,usuario_id,rol,activa) select pg_temp.id('e6',n),'a8600000-0000-0000-0000-000000000001','dueno',true from generate_series(1,2) n;
insert into public.clientes(empresa_id,id,datos) values (pg_temp.id('e6',1),pg_temp.id('c6',1),'{"activo":true}');
insert into public.productos(empresa_id,id,datos) values (pg_temp.id('e6',1),pg_temp.id('b6',1),'{"nombre":"Producto"}');
insert into public.variantes(empresa_id,id,producto_id,datos) select pg_temp.id('e6',1),pg_temp.id('d6',n),pg_temp.id('b6',1),'{"tamano":"Caja"}' from generate_series(1,8) n;

create temp table avisos(empresa_id uuid, revision bigint);
create function pg_temp.anotar_aviso() returns trigger language plpgsql security definer as $$
begin insert into pg_temp.avisos values (new.empresa_id, new.revision); return null; end $$;
create trigger prueba_avisos after insert or update on public.routero_senal for each row execute function pg_temp.anotar_aviso();
create function pg_temp.avisos_nuevos(e uuid) returns integer language plpgsql security definer as $$
declare n integer; begin delete from pg_temp.avisos where empresa_id = e; get diagnostics n = row_count; return n; end $$;
create function pg_temp.senal(e uuid) returns bigint language sql security definer as $$ select revision from public.routero_senal where empresa_id = e $$;
create function pg_temp.venta(lineas integer) returns jsonb language sql as $$
  select jsonb_build_object('id',pg_temp.id('e7',lineas),'cliente_id',pg_temp.id('c6',1),
    'lineas',(select jsonb_agg(jsonb_build_object('id',pg_temp.id('1a',lineas*100+n),'variante_id',pg_temp.id('d6',n),'cantidad',1,'precio_centavos',100)) from generate_series(1,lineas) n),
    'pago',jsonb_build_object('id',pg_temp.id('a3',lineas),'monto_centavos',50)) $$;
select set_config('request.jwt.claim.sub','a8600000-0000-0000-0000-000000000001',true);
set local role authenticated;

-- ===== 1 and 2
do $$
declare ea uuid := pg_temp.id('e6',1); rev0 bigint := pg_temp.senal(ea); r jsonb; c jsonb; cur bigint; n integer; vistos integer := 0;
begin
  perform pg_temp.avisos_nuevos(ea);
  r := public.routero_venta_confirmar(ea, pg_temp.id('0a',1), pg_temp.venta(8));
  perform pg_temp.check_(r->>'estado' = 'aplicada', '1a sale: ' || r::text);
  n := pg_temp.avisos_nuevos(ea);
  perform pg_temp.check_(n = 1, '1b an 8-line paid sale sends one message, not ' || n);
  perform pg_temp.check_(public.routero_venta_confirmar(ea, pg_temp.id('0a',1), pg_temp.venta(8)) = r, '1c the resend gives the same answer');
  perform pg_temp.check_(pg_temp.avisos_nuevos(ea) = 0, '1d the resend sends no message');
  begin
    perform public.routero_venta_confirmar(ea, pg_temp.id('0a',2), pg_temp.venta(3) || '{"lineas":[]}');
    raise exception '1e a sale with no lines was accepted';
  exception when invalid_parameter_value then null; end;
  perform pg_temp.check_(pg_temp.avisos_nuevos(ea) = 0, '1f a refused sale sends no message');

  c := public.routero_cambios_desde(ea, rev0, 500);
  perform pg_temp.check_((c->>'revision')::bigint = pg_temp.senal(ea) and not (c->>'hay_mas')::boolean, '2a the cursor ends at the signal');
  n := jsonb_array_length(c->'cambios');
  perform pg_temp.check_((select count(distinct (e->>'revision')::bigint) = n and min((e->>'revision')::bigint) > rev0 and max((e->>'revision')::bigint) <= pg_temp.senal(ea)
    from jsonb_array_elements(c->'cambios') e), '2b revisions unique, above the cursor and up to the signal');
  perform pg_temp.check_((select count(*) = 8 from jsonb_array_elements(c->'cambios') e where e->>'entidad' = 'movimientos')
    and (select count(*) = 1 from jsonb_array_elements(c->'cambios') e where e->>'entidad' = 'ventas'), '2c the whole sale arrives');
  cur := rev0;
  loop
    r := public.routero_cambios_desde(ea, cur, 2);
    vistos := vistos + jsonb_array_length(r->'cambios'); cur := (r->>'revision')::bigint;
    exit when not (r->>'hay_mas')::boolean;
  end loop;
  perform pg_temp.check_(vistos = n and cur = pg_temp.senal(ea), format('2d page by page: %s of %s', vistos, n));
  perform pg_temp.check_(jsonb_array_length(public.routero_cambios_desde(ea, cur, 500)->'cambios') = 0, '2e nothing left after the cursor');

  -- the next operation starts above everything a reader may already have
  r := public.routero_aplicar(ea, pg_temp.id('0a',3), 'clientes', pg_temp.id('c6',1), 1, '{"telefono":"555"}');
  perform pg_temp.check_(r->>'estado' = 'aplicada' and pg_temp.avisos_nuevos(ea) = 1, '2f one message for one edit: ' || r::text);
  c := public.routero_cambios_desde(ea, cur, 500);
  perform pg_temp.check_(jsonb_array_length(c->'cambios') = 1 and c->'cambios'->0->>'entidad' = 'clientes', '2g the next operation is read from the previous cursor');
end $$;

-- ===== 3, 4 and 5 (written straight to the tables, as an import or a trigger would)
reset role;
do $$
declare ea uuid := pg_temp.id('e6',1); eb uuid := pg_temp.id('e6',2); rev0 bigint;
begin
  perform routero_private.bloquear_senal(ea); perform pg_temp.avisos_nuevos(ea); rev0 := pg_temp.senal(ea);
  insert into public.clientes(empresa_id,id,datos) select ea, pg_temp.id('c7',n), '{"activo":true}' from generate_series(1,250) n;
  perform pg_temp.check_(pg_temp.avisos_nuevos(ea) = 3 and pg_temp.senal(ea) = rev0 + 300, '3a 250 rows take three blocks');
  perform pg_temp.check_((select count(distinct revision) = 250 and min(revision) = rev0 + 1 and max(revision) = rev0 + 250 from public.clientes
    where empresa_id = ea and revision > rev0), '3b 250 different revisions in a row');

  insert into public.clientes(empresa_id,id,datos) select case when n % 2 = 0 then ea else eb end, pg_temp.id('c8',n), '{"activo":true}' from generate_series(1,20) n;
  perform pg_temp.check_((select bool_and(d = n) from (select count(distinct revision) d, count(*) n from public.clientes where empresa_id in (ea,eb) group by empresa_id) x), '4a no repeated revision in either company');
  perform pg_temp.check_((select bool_and(c.revision <= s.revision) from public.clientes c join public.routero_senal s using (empresa_id) where empresa_id in (ea,eb)), '4b no row past its own company''s signal');

  perform routero_private.bloquear_senal(ea); rev0 := pg_temp.senal(ea);
  begin
    insert into public.clientes(empresa_id,id,datos) values (ea, pg_temp.id('c9',1), '{"activo":true}');
    raise exception using errcode = 'P0099';
  exception when sqlstate 'P0099' then null; end;
  perform pg_temp.check_(pg_temp.senal(ea) = rev0, '5a the undone part leaves the signal where it was');
  insert into public.clientes(empresa_id,id,datos) values (ea, pg_temp.id('c9',2), '{"activo":true}');
  perform pg_temp.check_(pg_temp.senal(ea) = rev0 + 100 and (select revision = rev0 + 1 from public.clientes where id = pg_temp.id('c9',2)), '5b the next row opens a block of its own');
end $$;
rollback;
