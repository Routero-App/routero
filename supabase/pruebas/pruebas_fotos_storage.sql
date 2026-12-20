-- PostgreSQL desechable con storage_boot.sql. RLS, RPC, referencias y sync multiempresa.
begin;
insert into auth.users(id,email) values
 ('a9000000-0000-4000-8000-000000000001','dueno@fotos.invalid'),
 ('a9000000-0000-4000-8000-000000000002','vendedor@fotos.invalid'),
 ('a9000000-0000-4000-8000-000000000003','otro@fotos.invalid');
insert into public.empresas(id,nombre,creador_id) values
 ('e9000000-0000-4000-8000-000000000001','Empresa Fotos A','a9000000-0000-4000-8000-000000000001'),
 ('e9000000-0000-4000-8000-000000000002','Empresa Fotos B','a9000000-0000-4000-8000-000000000003');
insert into public.membresias(empresa_id,usuario_id,rol) values
 ('e9000000-0000-4000-8000-000000000001','a9000000-0000-4000-8000-000000000001','dueno'),
 ('e9000000-0000-4000-8000-000000000001','a9000000-0000-4000-8000-000000000002','vendedor'),
 ('e9000000-0000-4000-8000-000000000002','a9000000-0000-4000-8000-000000000003','dueno');
create function pg_temp.foto(e integer, entidad text default 'productos', n integer default 1) returns text
language sql immutable as $$
 select 'e9000000-0000-4000-8000-'||lpad(e::text,12,'0')||'/'||entidad||
 '/b9000000-0000-4000-8000-'||lpad(n::text,12,'0')||'/a9000000-0000-4000-8000-000000000001.png'
$$;
create function pg_temp.falla(q text, codigo text) returns void language plpgsql as $$
begin
  begin execute q; raise exception 'NO FALLO: %', q;
  exception when others then
    if sqlstate <> codigo then raise exception 'Esperado %, recibido %: %', codigo, sqlstate, sqlerrm; end if;
  end;
end $$;
-- Incluso si existiera una política de otro bucket demasiado permisiva.
create policy prueba_amplia on storage.objects for all to authenticated, anon using (true) with check (true);
set local role authenticated;
select set_config('request.jwt.claim.sub','a9000000-0000-4000-8000-000000000001',true);
insert into storage.objects(bucket_id,name) values ('routero-fotos',pg_temp.foto(1));
select pg_temp.falla(format('insert into storage.objects(bucket_id,name) values (%L,%L)', 'routero-fotos',pg_temp.foto(2)), '42501');
select pg_temp.falla(format('insert into storage.objects(bucket_id,name) values (%L,%L)', 'routero-fotos',pg_temp.foto(1)||'/../x.png'), '42501');
-- Dangerous file names (audit test 12, 2026-12-09): only <uuid>.webp|jpeg|png is accepted, never a double extension, a script or SVG.
select pg_temp.falla(format('insert into storage.objects(bucket_id,name) values (%L,%L)', 'routero-fotos',
  'e9000000-0000-4000-8000-000000000001/productos/b9000000-0000-4000-8000-000000000001/'||n), '42501')
from unnest(array['selfie.jpg.php','a9000000-0000-4000-8000-000000000001.png.php','a9000000-0000-4000-8000-000000000001.php',
  'a9000000-0000-4000-8000-000000000001.svg','a9000000-0000-4000-8000-000000000001.html','a9000000-0000-4000-8000-000000000001.PNG']) n;
do $$
declare r jsonb; e uuid := 'e9000000-0000-4000-8000-000000000001'; p uuid := 'b9000000-0000-4000-8000-000000000001';
begin
 r := public.routero_aplicar(e,gen_random_uuid(),'productos',p,0,jsonb_build_object('nombre','Producto','foto','storage:'||pg_temp.foto(1)));
 if r->>'estado' <> 'aplicada' then raise exception 'no guardó foto: %', r; end if;
 if not exists (select 1 from jsonb_array_elements(public.routero_cambios_desde(e,0,500)->'cambios') x
   where x->>'entidad'='productos' and x->'fila'->'datos'->>'foto'='storage:'||pg_temp.foto(1)) then
   raise exception 'cambios_desde no reparte foto';
 end if;
 perform pg_temp.falla(format('select public.routero_aplicar(%L,gen_random_uuid(),%L,%L,1,%L::jsonb)', e,'productos',p,
   jsonb_build_object('foto','storage:'||pg_temp.foto(2))), '22023');
 perform pg_temp.falla(format('select public.routero_aplicar(%L,gen_random_uuid(),%L,%L,1,%L::jsonb)', e,'productos',p,
   jsonb_build_object('foto','storage:'||pg_temp.foto(1,'productos',2))), '22023');
 perform pg_temp.falla(format('select public.routero_aplicar(%L,gen_random_uuid(),%L,%L,1,%L::jsonb)', e,'productos',p,
   '{"foto":"data:image/png;base64,AAAA"}'), '22023');
 perform pg_temp.falla(format('select public.routero_aplicar(%L,gen_random_uuid(),%L,%L,1,%L::jsonb)', e,'productos',p,
   '{"foto":null}'), '22023');
 -- La presentación comparte el mismo protocolo sin guardar bytes en la tabla.
 insert into storage.objects(bucket_id,name) values ('routero-fotos',pg_temp.foto(1,'variantes'));
 r := public.routero_variante_guardar(e,gen_random_uuid(),0,
   jsonb_build_object('id',p,'producto_id',p,'precio_centavos',100,'datos',
     jsonb_build_object('tamano','Unidad','foto','storage:'||pg_temp.foto(1,'variantes'))));
 if r->>'estado' <> 'aplicada' then raise exception 'no guardó variante: %',r; end if;
 -- Quitar la foto es un cambio sincronizable explícito.
 r := public.routero_aplicar(e,gen_random_uuid(),'productos',p,1,'{"foto":""}');
 if r->>'estado' <> 'aplicada' or (select datos->>'foto' from public.productos where empresa_id=e and id=p) <> '' then
   raise exception 'no quitó foto'; end if;
end $$;
-- Nadie puede sobrescribir/borrar objetos inmutables, ni con una política permisiva.
do $$
declare n integer;
begin
 update storage.objects set name=name||'x' where bucket_id='routero-fotos'; get diagnostics n=row_count;
 if n <> 0 then raise exception 'sobrescribe foto'; end if;
 delete from storage.objects where bucket_id='routero-fotos'; get diagnostics n=row_count;
 if n <> 0 then raise exception 'borra foto'; end if;
end $$;
select set_config('request.jwt.claim.sub','a9000000-0000-4000-8000-000000000002',true);
do $$ begin
 if (select count(*) from storage.objects where bucket_id='routero-fotos') <> 2 then raise exception 'vendedor no lee fotos propias'; end if;
end $$;
select pg_temp.falla(format('insert into storage.objects(bucket_id,name) values (%L,%L)', 'routero-fotos',pg_temp.foto(1,'productos',2)), '42501');
select set_config('request.jwt.claim.sub','a9000000-0000-4000-8000-000000000003',true);
do $$ begin
 if exists (select 1 from storage.objects where bucket_id='routero-fotos') then raise exception 'filtra fotos de otra empresa'; end if;
end $$;
insert into storage.objects(bucket_id,name) values ('routero-fotos',pg_temp.foto(2));
reset role;
update public.membresias set activa=false where usuario_id='a9000000-0000-4000-8000-000000000002';
set local role authenticated;
select set_config('request.jwt.claim.sub','a9000000-0000-4000-8000-000000000002',true);
do $$ begin
 if exists (select 1 from storage.objects where bucket_id='routero-fotos') then raise exception 'membresía revocada lee'; end if;
end $$;
set local role anon;
select set_config('request.jwt.claim.sub','',true);
do $$ begin
 if exists (select 1 from storage.objects where bucket_id='routero-fotos') then raise exception 'anon lee'; end if;
end $$;
select pg_temp.falla(format('insert into storage.objects(bucket_id,name) values (%L,%L)', 'routero-fotos',pg_temp.foto(1,'productos',3)), '42501');
reset role;
do $$ begin
 if (select public or file_size_limit<>61440 or allowed_mime_types @> array['image/svg+xml'] from storage.buckets where id='routero-fotos')
 then raise exception 'bucket inseguro'; end if;
end $$;
rollback;
