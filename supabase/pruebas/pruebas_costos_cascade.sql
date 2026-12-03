-- costos -> variantes cascades on delete (migration 20261203000400); the sales-history foreign keys stay NO ACTION. Rolled back.
begin;
do $$
declare t text;
begin
  select confdeltype::text into t from pg_constraint where conname='costos_empresa_id_variante_id_fkey' and conrelid='routero_private.costos'::regclass;
  if t is distinct from 'c' then raise exception 'costos fk confdeltype: % (expected c)', t; end if;
  select confdeltype::text into t from pg_constraint where conname='lineas_venta_empresa_id_variante_id_fkey' and conrelid='public.lineas_venta'::regclass;
  if t is distinct from 'a' then raise exception 'lineas_venta fk confdeltype: % (expected a)', t; end if;
  select confdeltype::text into t from pg_constraint where conname='movimientos_empresa_id_variante_id_fkey' and conrelid='public.movimientos'::regclass;
  if t is distinct from 'a' then raise exception 'movimientos fk confdeltype: % (expected a)', t; end if;
end $$;

insert into public.empresas(id,nombre) values ('e9300000-0000-4000-8000-000000000001','Costos cascade');
insert into public.productos(empresa_id,id) values ('e9300000-0000-4000-8000-000000000001','b9300000-0000-4000-8000-000000000001');
insert into public.variantes(empresa_id,id,producto_id) values
 ('e9300000-0000-4000-8000-000000000001','d9300000-0000-4000-8000-000000000001','b9300000-0000-4000-8000-000000000001'),
 ('e9300000-0000-4000-8000-000000000001','d9300000-0000-4000-8000-000000000002','b9300000-0000-4000-8000-000000000001');
insert into routero_private.costos(empresa_id,variante_id,costo_centavos) values
 ('e9300000-0000-4000-8000-000000000001','d9300000-0000-4000-8000-000000000001',150),
 ('e9300000-0000-4000-8000-000000000001','d9300000-0000-4000-8000-000000000002',250);

delete from public.variantes where id='d9300000-0000-4000-8000-000000000001';
do $$
begin
  if exists (select 1 from routero_private.costos where variante_id='d9300000-0000-4000-8000-000000000001') then
    raise exception 'cost row survived its variant';
  end if;
  if (select count(*) from routero_private.costos where variante_id='d9300000-0000-4000-8000-000000000002') <> 1 then
    raise exception 'cascade removed the cost of another variant';
  end if;
end $$;
rollback;
