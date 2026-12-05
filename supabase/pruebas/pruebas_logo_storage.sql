-- Company logo in Storage (migration 20261205000700_routero_logo_storage). Throwaway PostgreSQL with storage_boot.sql.
-- Path <empresa>/logo/<uuid>.<webp|jpeg|png> in the private bucket routero-fotos; empresas.marca.logo = 'storage:<path>' or ''.
-- Covers: upload needs config:empresa (and the own company's prefix), members read, non-members/revoked/anon do not,
-- guardar_marca accepts only an existing object of the own company under logo/ (22023 for another company, data URL, https link,
-- missing object, photo folder, wrong types), photos cannot use a logo path, and the data migration blanks old logos.
begin;
insert into auth.users(id,email) values
 ('a9100000-0000-4000-8000-000000000001','dueno@logo.invalid'),
 ('a9100000-0000-4000-8000-000000000002','vendedor@logo.invalid'),
 ('a9100000-0000-4000-8000-000000000003','otro@logo.invalid');
insert into public.empresas(id,nombre,creador_id) values
 ('e9100000-0000-4000-8000-000000000001','Empresa Logo A','a9100000-0000-4000-8000-000000000001'),
 ('e9100000-0000-4000-8000-000000000002','Empresa Logo B','a9100000-0000-4000-8000-000000000003');
insert into public.membresias(empresa_id,usuario_id,rol) values
 ('e9100000-0000-4000-8000-000000000001','a9100000-0000-4000-8000-000000000001','dueno'),
 ('e9100000-0000-4000-8000-000000000001','a9100000-0000-4000-8000-000000000002','vendedor'),
 ('e9100000-0000-4000-8000-000000000002','a9100000-0000-4000-8000-000000000003','dueno');
create function pg_temp.logo(e integer, n integer default 1, ext text default 'png') returns text
language sql immutable as $$
 select 'e9100000-0000-4000-8000-'||lpad(e::text,12,'0')||'/logo/c9100000-0000-4000-8000-'||lpad(n::text,12,'0')||'.'||ext
$$;
create function pg_temp.falla(q text, codigo text) returns void language plpgsql as $$
begin
  begin execute q; raise exception 'NO FALLO: %', q;
  exception when others then
    if sqlerrm like 'NO FALLO%' then raise; end if;
    if sqlstate <> codigo then raise exception 'Esperado %, recibido %: %', codigo, sqlstate, sqlerrm; end if;
  end;
end $$;
create function pg_temp.marca(e integer, m jsonb) returns jsonb language sql as $$
 select public.routero_guardar_marca(('e9100000-0000-4000-8000-'||lpad(e::text,12,'0'))::uuid, m)
$$;
grant execute on function pg_temp.logo(integer,integer,text), pg_temp.falla(text,text), pg_temp.marca(integer,jsonb) to authenticated, anon;
-- Even if another policy of the bucket were too permissive, the restrictive ones decide.
create policy prueba_amplia on storage.objects for all to authenticated, anon using (true) with check (true);

-- ===== Upload: only config:empresa, only the own company's prefix, only the logo path shape
set local role authenticated;
select set_config('request.jwt.claim.sub','a9100000-0000-4000-8000-000000000001',true);
insert into storage.objects(bucket_id,name) values ('routero-fotos',pg_temp.logo(1));                       -- owner: ok
insert into storage.objects(bucket_id,name) values ('routero-fotos',pg_temp.logo(1,2,'webp'));
insert into storage.objects(bucket_id,name) values ('routero-fotos',pg_temp.logo(1,3,'jpeg'));
select pg_temp.falla(format('insert into storage.objects(bucket_id,name) values (%L,%L)','routero-fotos',pg_temp.logo(2)),'42501');         -- another company's prefix
select pg_temp.falla(format('insert into storage.objects(bucket_id,name) values (%L,%L)','routero-fotos',pg_temp.logo(1,4,'svg')),'42501'); -- SVG is not a logo format
select pg_temp.falla(format('insert into storage.objects(bucket_id,name) values (%L,%L)','routero-fotos',pg_temp.logo(1,4)||'/../x.png'),'42501');
select pg_temp.falla(format('insert into storage.objects(bucket_id,name) values (%L,%L)','routero-fotos',
  'e9100000-0000-4000-8000-000000000001/logo/nombre-libre.png'),'42501');                                                                   -- the file name is a UUID
select pg_temp.falla(format('insert into storage.objects(bucket_id,name) values (%L,%L)','routero-fotos',
  'e9100000-0000-4000-8000-000000000001/otra/c9100000-0000-4000-8000-000000000009.png'),'42501');                                          -- only productos/variantes/logo folders
-- Nobody overwrites or deletes a logo object (same as photos), even with the permissive policy above.
do $$ declare n integer; begin
 update storage.objects set name=name||'x' where bucket_id='routero-fotos'; get diagnostics n=row_count;
 if n <> 0 then raise exception 'overwrites a logo'; end if;
 delete from storage.objects where bucket_id='routero-fotos'; get diagnostics n=row_count;
 if n <> 0 then raise exception 'deletes a logo'; end if;
end $$;

-- ===== The seller (no config:empresa) reads but cannot upload and cannot save the brand
select set_config('request.jwt.claim.sub','a9100000-0000-4000-8000-000000000002',true);
do $$ begin
 if (select count(*) from storage.objects where bucket_id='routero-fotos') <> 3 then raise exception 'a member does not read the company logos'; end if;
end $$;
select pg_temp.falla(format('insert into storage.objects(bucket_id,name) values (%L,%L)','routero-fotos',pg_temp.logo(1,5)),'42501');
select pg_temp.falla(format($q$select pg_temp.marca(1,'{"logo":"storage:%s"}')$q$,pg_temp.logo(1)),'42501');

-- ===== Another company's owner: sees nothing of A, uploads under B only
select set_config('request.jwt.claim.sub','a9100000-0000-4000-8000-000000000003',true);
do $$ begin
 if exists (select 1 from storage.objects where bucket_id='routero-fotos') then raise exception 'a non-member reads logos of another company'; end if;
end $$;
insert into storage.objects(bucket_id,name) values ('routero-fotos',pg_temp.logo(2));
select pg_temp.falla(format('insert into storage.objects(bucket_id,name) values (%L,%L)','routero-fotos',pg_temp.logo(1,6)),'42501');

-- ===== guardar_marca: the reference is checked against company, folder and object
select set_config('request.jwt.claim.sub','a9100000-0000-4000-8000-000000000001',true);
do $$
declare r jsonb; e uuid := 'e9100000-0000-4000-8000-000000000001';
begin
 r := pg_temp.marca(1, jsonb_build_object('nombre','Logo SA','colorPrincipal','#0B3D2E','logo','storage:'||pg_temp.logo(1),'logoEnRecibo',true));
 if r->>'estado' <> 'aplicada' then raise exception 'logo reference not saved: %', r; end if;
 if (select marca->>'logo' from public.empresas where id=e) <> 'storage:'||pg_temp.logo(1) then raise exception 'logo not stored as reference'; end if;
 -- members receive the reference (and only it) with the rest of the brand
 if not exists (select 1 from jsonb_array_elements(public.routero_mis_membresias()) x
                where x->>'empresa_id'=e::text and x->'marca'->>'logo'='storage:'||pg_temp.logo(1)) then raise exception 'mis_membresias does not carry the logo reference'; end if;
 r := pg_temp.marca(1, jsonb_build_object('nombre','Logo SA','logo','storage:'||pg_temp.logo(1,2,'webp')));
 r := pg_temp.marca(1, jsonb_build_object('nombre','Logo SA','logo','storage:'||pg_temp.logo(1,3,'jpeg')));
 -- removing the logo is an empty string (or leaving the key out)
 r := pg_temp.marca(1, '{"nombre":"Logo SA","logo":"","logoEnRecibo":false}');
 if (select marca->>'logo' from public.empresas where id=e) <> '' then raise exception 'logo not removed'; end if;
 r := pg_temp.marca(1, '{"nombre":"Logo SA","logo":null}');
 r := pg_temp.marca(1, jsonb_build_object('nombre','Logo SA','logo','storage:'||pg_temp.logo(1)));
end $$;
select pg_temp.falla(format($q$select pg_temp.marca(1,%L)$q$, m), '22023')
from (values
 (jsonb_build_object('logo','storage:'||pg_temp.logo(2))),                                              -- another company's object (it exists)
 (jsonb_build_object('logo','storage:'||pg_temp.logo(1,9))),                                            -- own prefix, object never uploaded
 (jsonb_build_object('logo',pg_temp.logo(1))),                                                          -- path without "storage:"
 (jsonb_build_object('logo','storage:'||pg_temp.logo(1,1,'svg'))),
 (jsonb_build_object('logo','storage:'||pg_temp.logo(1)||'/../x')),
 (jsonb_build_object('logo','storage:e9100000-0000-4000-8000-000000000001/productos/b9100000-0000-4000-8000-000000000001/c9100000-0000-4000-8000-000000000001.png')), -- photo folder
 (jsonb_build_object('logo','data:image/png;base64,iVBORw0KGgo=')),
 (jsonb_build_object('logo','data:image/jpeg;base64,/9j/4AAQ')),
 (jsonb_build_object('logo','data:image/webp;base64,UklGRg==')),
 (jsonb_build_object('logo','https://cdn.ejemplo.test/logo.png')),
 (jsonb_build_object('logo','javascript:alert(1)')),
 (jsonb_build_object('logo','storage:'||pg_temp.logo(1)||repeat('a',30000))),                           -- brand too large
 (jsonb_build_object('logo',123)), (jsonb_build_object('logo','{"a":1}'::jsonb)), (jsonb_build_object('logo',true))
) as t(m);
do $$ begin
 if (select marca->>'logo' from public.empresas where id='e9100000-0000-4000-8000-000000000001') <> 'storage:'||pg_temp.logo(1) then
   raise exception 'a refused brand changed the logo'; end if;
end $$;

-- ===== A logo path cannot be used as a catalogue photo (the photo trigger wants <empresa>/<table>/<entity id>/...)
do $$ declare e uuid := 'e9100000-0000-4000-8000-000000000001'; p uuid := 'b9100000-0000-4000-8000-000000000001'; begin
 perform pg_temp.falla(format('select public.routero_aplicar(%L,gen_random_uuid(),%L,%L,0,%L::jsonb)', e,'productos',p,
   jsonb_build_object('nombre','P','foto','storage:'||pg_temp.logo(1))), '22023');
end $$;

-- ===== Revoked member and anon read nothing
reset role;
update public.membresias set activa=false where usuario_id='a9100000-0000-4000-8000-000000000002';
set local role authenticated;
select set_config('request.jwt.claim.sub','a9100000-0000-4000-8000-000000000002',true);
do $$ begin
 if exists (select 1 from storage.objects where bucket_id='routero-fotos') then raise exception 'revoked member reads logos'; end if;
end $$;
select pg_temp.falla(format('insert into storage.objects(bucket_id,name) values (%L,%L)','routero-fotos',pg_temp.logo(1,7)),'42501');
set local role anon;
select set_config('request.jwt.claim.sub','',true);
do $$ begin
 if exists (select 1 from storage.objects where bucket_id='routero-fotos') then raise exception 'anon reads logos'; end if;
end $$;
select pg_temp.falla(format('insert into storage.objects(bucket_id,name) values (%L,%L)','routero-fotos',pg_temp.logo(1,8)),'42501');

reset role;
update public.membresias set activa=true where usuario_id='a9100000-0000-4000-8000-000000000002';

-- ===== Data migration: old logos (data URL, link, wrong type, other company's path) are blanked; a good reference stays
insert into public.empresas(id,nombre,creador_id,marca) values
 ('e9100000-0000-4000-8000-0000000000a1','M1','a9100000-0000-4000-8000-000000000003','{"nombre":"M1","logo":"data:image/png;base64,iVBORw0KGgo=","logoEnRecibo":true}'),
 ('e9100000-0000-4000-8000-0000000000a2','M2','a9100000-0000-4000-8000-000000000003','{"nombre":"M2","logo":"https://x.test/logo.png","logoEnRecibo":true}'),
 ('e9100000-0000-4000-8000-0000000000a3','M3','a9100000-0000-4000-8000-000000000003','{"nombre":"M3","logo":"storage:e9100000-0000-4000-8000-0000000000a3/logo/c9100000-0000-4000-8000-000000000001.png","logoEnRecibo":true}'),
 ('e9100000-0000-4000-8000-0000000000a4','M4','a9100000-0000-4000-8000-000000000003','{"nombre":"M4","logo":"","logoEnRecibo":false}'),
 ('e9100000-0000-4000-8000-0000000000a5','M5','a9100000-0000-4000-8000-000000000003','{"nombre":"M5"}'),
 ('e9100000-0000-4000-8000-0000000000a6','M6','a9100000-0000-4000-8000-000000000003','{"nombre":"M6","logo":42,"logoEnRecibo":true}'),
 ('e9100000-0000-4000-8000-0000000000a7','M7','a9100000-0000-4000-8000-000000000003','{"nombre":"M7","logo":"storage:e9100000-0000-4000-8000-0000000000a7/productos/b9100000-0000-4000-8000-000000000001/c9100000-0000-4000-8000-000000000001.png","logoEnRecibo":true}');
\i supabase/migrations/20261205000700_routero_logo_storage.sql
do $$ begin
 if (select marca from public.empresas where id='e9100000-0000-4000-8000-0000000000a1') <> '{"nombre":"M1","logo":"","logoEnRecibo":false}' then raise exception 'migration: data URL not blanked'; end if;
 if (select marca from public.empresas where id='e9100000-0000-4000-8000-0000000000a2') <> '{"nombre":"M2","logo":"","logoEnRecibo":false}' then raise exception 'migration: https link not blanked'; end if;
 if (select marca->>'logo' from public.empresas where id='e9100000-0000-4000-8000-0000000000a3') <> 'storage:e9100000-0000-4000-8000-0000000000a3/logo/c9100000-0000-4000-8000-000000000001.png'
    or (select marca->>'logoEnRecibo' from public.empresas where id='e9100000-0000-4000-8000-0000000000a3') <> 'true' then raise exception 'migration: a storage reference must stay'; end if;
 if (select marca from public.empresas where id='e9100000-0000-4000-8000-0000000000a4') <> '{"nombre":"M4","logo":"","logoEnRecibo":false}' then raise exception 'migration: empty logo changed'; end if;
 if (select marca from public.empresas where id='e9100000-0000-4000-8000-0000000000a5') <> '{"nombre":"M5"}' then raise exception 'migration: brand without logo changed'; end if;
 if (select marca->>'logo' from public.empresas where id='e9100000-0000-4000-8000-0000000000a6') <> '' then raise exception 'migration: non-string logo not blanked'; end if;
 if (select marca->>'logo' from public.empresas where id='e9100000-0000-4000-8000-0000000000a7') <> '' then raise exception 'migration: a photo path is not a logo'; end if;
end $$;
rollback;
select 'LOGO STORAGE OK' as resultado;
