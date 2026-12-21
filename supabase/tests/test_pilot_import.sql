-- Tests for the original migration 20261121000300 (bring in the pilot's data, now in the consolidated schema): productos.categoria.
-- Runs on the consolidated schema. Any failure raises an exception and stops the script. Everything in a transaction that's rolled back.
begin;
insert into auth.users(id,email,email_confirmed_at)
  select ('a3000000-0000-0000-0000-' || lpad(to_hex(n), 12, '0'))::uuid, 'ip' || n || '@p.com', now() from generate_series(1, 4) n;
create function pg_temp.id(p text, n integer) returns uuid language sql immutable as
  $$ select (p || '000000-0000-0000-0000-' || lpad(n::text, 12, '0'))::uuid $$;
create function pg_temp.u(n integer) returns uuid language sql immutable as
  $$ select ('a3000000-0000-0000-0000-' || lpad(to_hex(n), 12, '0'))::uuid $$;
-- Company A: u1 owner, u2 seller. Company B: u3 owner.
insert into public.empresas(id,nombre,creador_id) values (pg_temp.id('e3',1),'Imp A',pg_temp.u(1)),(pg_temp.id('e3',2),'Imp B',pg_temp.u(3));
insert into public.membresias(empresa_id,usuario_id,rol,activa) values
 (pg_temp.id('e3',1),pg_temp.u(1),'dueno',true),(pg_temp.id('e3',1),pg_temp.u(2),'vendedor',true),(pg_temp.id('e3',2),pg_temp.u(3),'dueno',true);
set local role authenticated;
create function pg_temp.como(u uuid) returns void language sql as $$ select set_config('request.jwt.claim.sub', u::text, true) $$;
create function pg_temp.q(sql text) returns text language plpgsql as $$
declare r text; begin reset role; execute sql into r; set local role authenticated; return r; end $$;
create function pg_temp.falla(sql text, codigo text) returns void language plpgsql as $$
begin
  begin execute sql; raise exception 'NO FALLO: %', left(sql, 160);
  exception when others then
    if sqlstate = 'P0001' and sqlerrm like 'NO FALLO%' then raise; end if;
    if sqlstate <> codigo then raise exception 'codigo % esperado %, mensaje: % (%)', sqlstate, codigo, sqlerrm, left(sql, 160); end if;
  end;
end $$;

do $$
declare ea uuid := pg_temp.id('e3',1); eb uuid := pg_temp.id('e3',2); r jsonb; p1 uuid := pg_temp.id('b3',1); c1 uuid := pg_temp.id('c3',1);
        
begin
  perform pg_temp.como(pg_temp.u(1));
  -- 1. product category: create and edit (the owner), with everything else as always
  r := public.routero_aplicar(ea, pg_temp.id('0d',1), 'productos', p1, 0, '{"nombre":"Agua","activo":true,"foto_url":"","categoria":"Bebidas"}');
  if r->>'estado' <> 'aplicada' then raise exception '1a %', r; end if;
  if pg_temp.q('select datos->>''categoria'' from public.productos where id = ''' || p1 || '''') <> 'Bebidas' then raise exception '1b la categoría no se guardó'; end if;
  r := public.routero_aplicar(ea, pg_temp.id('0d',2), 'productos', p1, 1, '{"categoria":"Aguas"}');
  if r->>'estado' <> 'aplicada' or pg_temp.q('select datos->>''nombre'' || ''/'' || (datos->>''categoria'') from public.productos where id = ''' || p1 || '''') <> 'Agua/Aguas' then raise exception '1c edición parcial'; end if;
  -- 2. invalid category: number, empty-null, too long; unknown fields still rejected
  perform pg_temp.falla(format($f$select public.routero_aplicar(%L,%L,'productos',%L,2,'{"categoria":7}')$f$, ea, pg_temp.id('0d',3), p1), '22023');
  perform pg_temp.falla(format($f$select public.routero_aplicar(%L,%L,'productos',%L,2,'{"categoria":null}')$f$, ea, pg_temp.id('0d',4), p1), '22023');
  perform pg_temp.falla(format($f$select public.routero_aplicar(%L,%L,'productos',%L,2,%L)$f$, ea, pg_temp.id('0d',5), p1, jsonb_build_object('categoria', repeat('x', 121))::text), '22023');
  perform pg_temp.falla(format($f$select public.routero_aplicar(%L,%L,'productos',%L,2,'{"categoria":"A","precio":1}')$f$, ea, pg_temp.id('0d',6), p1), '22023');
  if pg_temp.q('select version::text from public.productos where id = ''' || p1 || '''') <> '2' then raise exception '2e un rechazo no debe cambiar nada'; end if;
  -- 3. whoever doesn't have catalogo:editar doesn't write the category
  perform pg_temp.como(pg_temp.u(2));
  perform pg_temp.falla(format($f$select public.routero_aplicar(%L,%L,'productos',%L,2,'{"categoria":"Otra"}')$f$, ea, pg_temp.id('0d',7), p1), '42501');
  -- 6. isolation: B's owner doesn't write into A; "categoria" doesn't sneak into customers nor "precios_especiales" into products
  perform pg_temp.como(pg_temp.u(3));
  perform pg_temp.falla(format($f$select public.routero_aplicar(%L,%L,'productos',%L,2,'{"categoria":"X"}')$f$, ea, pg_temp.id('0d',20), p1), '42501');
  perform pg_temp.como(pg_temp.u(1));
  perform pg_temp.falla(format($f$select public.routero_aplicar(%L,%L,'clientes',%L,0,'{"nombre":"C","categoria":"X"}')$f$, ea, pg_temp.id('0d',21), c1), '22023');
  perform pg_temp.falla(format($f$select public.routero_aplicar(%L,%L,'productos',%L,2,'{"precios_especiales":{}}')$f$, ea, pg_temp.id('0d',22), p1), '22023');
  -- 7. the helper functions aren't executable by authenticated/anon
  if pg_temp.q('select count(*)::text from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = ''routero_private'' and p.proname in (''validar_cambios'',''v_lista_textos'') and (has_function_privilege(''authenticated'', p.oid, ''execute'') or has_function_privilege(''anon'', p.oid, ''execute''))') <> '0' then
    raise exception '7 validar_cambios no debe ser ejecutable por authenticated/anon';
  end if;
end $$;
select 'importar piloto: categoria OK' as resultado;
rollback;
