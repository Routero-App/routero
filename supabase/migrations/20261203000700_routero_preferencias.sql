-- Routero: per-person preferences (Dec 3, 2026).
--
-- The web app is online-only: nothing is kept on the device (no IndexedDB, no localStorage; the Auth session lives in the tab's
-- sessionStorage). What a person used to keep in the browser (language, accessibility, printer choice, list columns and order,
-- sidebar) now lives here, per Auth user, and follows them to any device. Matias's decision of Dec 2, 2026 (offline is "coming
-- soon" for the native apps).
--
-- One row per person: routero_private.preferencias(usuario_id, datos jsonb). Nobody reads or writes the table directly; two
-- SECURITY DEFINER functions do, for the signed-in person only:
--   public.routero_mis_preferencias()                          → the person's jsonb ({} when they have none)
--   public.routero_guardar_preferencia(p_clave, p_valor)       → sets (null = removes) one key and returns the whole jsonb
-- Limits: key 1..60 chars of [a-zA-Z0-9_-]; value ≤ 16 KB; whole document ≤ 64 KB. Deleting the Auth user deletes the row.
-- Tests: supabase/pruebas/pruebas_preferencias.sql.

begin;

create table routero_private.preferencias (
  usuario_id uuid primary key references auth.users(id) on delete cascade,
  datos jsonb not null default '{}'::jsonb,
  actualizado_en timestamptz not null default now(),
  constraint preferencias_datos_objeto check (jsonb_typeof(datos) = 'object'),
  constraint preferencias_datos_tamano check (pg_column_size(datos) <= 65536)
);
comment on table routero_private.preferencias is
  'Per-person preferences of the Routero app (language, accessibility, printer, list layout, sidebar). Read and written only through routero_mis_preferencias / routero_guardar_preferencia.';
revoke all on table routero_private.preferencias from public, anon, authenticated, service_role;

create function routero_private.preferencias_de(p_usuario uuid) returns jsonb
language sql stable security definer set search_path to '' as $$
  select coalesce((select p.datos from routero_private.preferencias p where p.usuario_id = p_usuario), '{}'::jsonb)
$$;

create function public.routero_mis_preferencias() returns jsonb
language plpgsql stable security definer set search_path to '' as $$
declare v_usuario uuid := (select auth.uid());
begin
  if v_usuario is null then raise exception 'sin sesion' using errcode = '42501'; end if;
  return routero_private.preferencias_de(v_usuario);
end $$;

create function public.routero_guardar_preferencia(p_clave text, p_valor jsonb) returns jsonb
language plpgsql security definer set search_path to '' as $$
declare v_usuario uuid := (select auth.uid()); v_datos jsonb;
begin
  if v_usuario is null then raise exception 'sin sesion' using errcode = '42501'; end if;
  if p_clave is null or p_clave !~ '^[A-Za-z0-9_-]{1,60}$' then
    raise exception 'clave de preferencia invalida' using errcode = '22023';
  end if;
  if p_valor is not null and pg_column_size(p_valor) > 16384 then
    raise exception 'preferencia demasiado grande' using errcode = '22023';
  end if;
  insert into routero_private.preferencias (usuario_id, datos)
    values (v_usuario, case when p_valor is null or jsonb_typeof(p_valor) = 'null' then '{}'::jsonb else jsonb_build_object(p_clave, p_valor) end)
  on conflict (usuario_id) do update
    set datos = case when p_valor is null or jsonb_typeof(p_valor) = 'null'
                     then routero_private.preferencias.datos - p_clave
                     else routero_private.preferencias.datos || jsonb_build_object(p_clave, p_valor) end,
        actualizado_en = now()
  returning datos into v_datos;
  return v_datos;
end $$;

revoke all on function
  public.routero_mis_preferencias(),
  public.routero_guardar_preferencia(text,jsonb),
  routero_private.preferencias_de(uuid)
  from public, anon, authenticated, service_role;
grant execute on function
  public.routero_mis_preferencias(),
  public.routero_guardar_preferencia(text,jsonb)
  to authenticated;

commit;
