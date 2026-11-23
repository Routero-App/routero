-- Validate custom-field values against the definitions for the same company and entity.
-- Exact historical values are grandfathered so a definition removal or type change cannot
-- block unrelated edits that preserve those values. New incompatible offline values still reject.
begin;

create function routero_private.validate_custom_field_record_values() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  v_definiciones jsonb;
  v_campos jsonb;
  v_previos jsonb := '{}'::jsonb;
  v_clave text;
  v_valor jsonb;
  v_definicion jsonb;
  v_tipo text;
  v_historico_igual boolean;
begin
  if jsonb_typeof(new.datos) is distinct from 'object' then
    raise exception 'invalid record data' using errcode = '22023';
  end if;

  if not (new.datos ? 'campos') then
    return new;
  end if;

  v_campos := new.datos->'campos';
  if jsonb_typeof(v_campos) is distinct from 'object' then
    raise exception 'invalid custom fields object' using errcode = '22023';
  end if;

  if tg_op = 'UPDATE'
     and old.empresa_id = new.empresa_id
     and old.id = new.id
     and jsonb_typeof(old.datos->'campos') = 'object' then
    v_previos := old.datos->'campos';
  end if;

  select case
    when jsonb_typeof(e.personalizacion #> array['campos', tg_table_name]) = 'array'
      then e.personalizacion #> array['campos', tg_table_name]
    else '[]'::jsonb
  end
    into v_definiciones
    from public.empresas as e
   where e.id = new.empresa_id;
  v_definiciones := coalesce(v_definiciones, '[]'::jsonb);

  for v_clave, v_valor in select key, value from jsonb_each(v_campos) loop
    v_definicion := null;
    select d.value into v_definicion
      from jsonb_array_elements(v_definiciones) as d(value)
     where d.value->>'id' = v_clave
     limit 1;

    v_historico_igual := v_previos ? v_clave
      and v_previos->v_clave = v_valor;
    if v_historico_igual then
      continue;
    end if;

    if v_definicion is null then
      raise exception 'undefined custom-field id for %', tg_table_name using errcode = '22023';
    end if;

    v_tipo := v_definicion->>'tipo';
    if (case v_tipo
         when 'texto' then jsonb_typeof(v_valor) is distinct from 'string'
         when 'numero' then jsonb_typeof(v_valor) is distinct from 'number'
         when 'sino' then jsonb_typeof(v_valor) is distinct from 'boolean'
         else true
       end) then
      raise exception 'invalid custom-field type for %', v_clave using errcode = '22023';
    end if;
  end loop;

  return new;
end $$;

revoke all on function routero_private.validate_custom_field_record_values() from public, anon, authenticated;

create trigger customers_validate_custom_fields_insert
before insert on public.clientes
for each row execute function routero_private.validate_custom_field_record_values();
create trigger customers_validate_custom_fields_update
before update of datos, empresa_id, id on public.clientes
for each row execute function routero_private.validate_custom_field_record_values();

create trigger products_validate_custom_fields_insert
before insert on public.productos
for each row execute function routero_private.validate_custom_field_record_values();
create trigger products_validate_custom_fields_update
before update of datos, empresa_id, id on public.productos
for each row execute function routero_private.validate_custom_field_record_values();

commit;
