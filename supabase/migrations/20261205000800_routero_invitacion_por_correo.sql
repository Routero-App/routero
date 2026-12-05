-- Invitations are matched by the signed-in email, not by a code typed or carried in a link.
--   * routero_private.invitaciones loses token_hash (and with it the unique constraint). No code is generated, stored or returned any more.
--   * routero_invitaciones_pendientes(): the open invitations addressed to the signed-in, email-confirmed user.
--   * routero_aceptar_invitacion(p_id uuid) replaces the code-based function; routero_rechazar_invitacion(p_id) deletes the row
--     (declining = delete: nothing to keep, the owner can invite again); routero_cancelar_invitacion(p_empresa, p_id) is the owner's
--     counterpart (needs equipo:gestionar). Every failure of accept/decline says the same thing: 'invitacion invalida' (22023).
--   * invitar_perfil returns {id, correo, vence}. One open invitation per company + email: inviting again refreshes it
--     (new profile, new inviter, new expiry) instead of stacking rows. routero_equipo lists each invitation with its id.
--   * Dropped: routero_aceptar_invitacion(text), routero_aceptar_invitacion_sin_legal(text), routero_private.aceptar_invitacion(text),
--     routero_private.aceptar_invitacion_sin_revision(text), routero_private.invitar_perfil_sin_autor(uuid,text,uuid).
--   * Also dropped: routero_invitar(uuid,text,text) and routero_private.invitar (inviting by role: routero_invitar_perfil is the one way).
--   * Data (before the unique index): open invitations with no inviter are deleted (they could never be accepted for the Owner profile and
--     the "no inviter" branch of the check is gone); expired unaccepted rows are deleted (the old "invite again" only set vence = now());
--     if several open rows remain for one company + email the newest is kept. Accepted ones stay as history.
--   * Re-runnable (drop if exists / create or replace / if not exists): the SQL test runs it again over seeded old-style rows.
--   * Security note: invitations are matched by the CONFIRMED email (auth.users.email_confirmed_at). Supabase Auth "Confirm email" must
--     be ON; accept and decline refuse (22023) and the pending list is empty while the address is unconfirmed.
-- Test: supabase/pruebas/pruebas_invitacion_correo.sql (and the updated pruebas_login / seguridad_3 / hallazgos / perfiles).

-- ---- old code-based path
drop function if exists public.routero_aceptar_invitacion(text);
drop function if exists public.routero_aceptar_invitacion_sin_legal(text);
drop function if exists routero_private.aceptar_invitacion(text);
drop function if exists routero_private.aceptar_invitacion_sin_revision(text);
drop function if exists routero_private.invitar_perfil_sin_autor(uuid, text, uuid);
-- inviting by role was a second way to do the same thing (routero_invitar_perfil with the template's profile id): gone
drop function if exists public.routero_invitar(uuid, text, text);
drop function if exists routero_private.invitar(uuid, text, text);

-- data: what the old function left behind must not break the unique index below
delete from routero_private.invitaciones where aceptada_en is null and invitado_por is null;
delete from routero_private.invitaciones where aceptada_en is null and vence <= now();       -- expired (the old "invite again" only set vence = now())
delete from routero_private.invitaciones a using routero_private.invitaciones b               -- still several open rows for one company + email: keep the newest
  where a.aceptada_en is null and b.aceptada_en is null and a.empresa_id = b.empresa_id and a.correo = b.correo
    and (a.vence < b.vence or (a.vence = b.vence and a.id < b.id));
alter table routero_private.invitaciones drop column if exists token_hash;
-- at most one open invitation per company + email (expired ones are removed when the same email is invited again)
create unique index if not exists invitaciones_abierta_idx on routero_private.invitaciones (empresa_id, correo) where aceptada_en is null;

-- ---- inviting (the code is gone; same checks as before, now in one function)
create or replace function routero_private.invitar_perfil(p_empresa uuid, p_correo text, p_perfil uuid) returns jsonb
  language plpgsql security definer set search_path to '' as $$
declare v_correo text := lower(btrim(coalesce(p_correo, ''))); v_vence timestamptz := now() + interval '7 days';
  v_pf public.perfiles%rowtype; v_id uuid;
begin
  perform routero_private.exigir_permiso(p_empresa, 'equipo:gestionar');
  if v_correo !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' or length(v_correo) > 200 then raise exception 'correo invalido' using errcode = '22023'; end if;
  select * into v_pf from public.perfiles p where p.empresa_id = p_empresa and p.id = p_perfil;
  if not found then raise exception 'perfil invalido' using errcode = '22023'; end if;
  perform routero_private.exigir_no_escalar(p_empresa, v_pf);
  delete from routero_private.invitaciones where empresa_id = p_empresa and correo = v_correo and aceptada_en is null and vence <= now();
  if not exists (select 1 from routero_private.invitaciones where empresa_id = p_empresa and correo = v_correo and aceptada_en is null)
     and (select count(*) from routero_private.invitaciones where empresa_id = p_empresa and aceptada_en is null and vence > now()) >= 50 then
    raise exception 'demasiadas invitaciones pendientes' using errcode = '22023';
  end if;
  insert into routero_private.invitaciones(empresa_id, correo, rol, perfil_id, invitado_por, vence)
    values (p_empresa, v_correo, v_pf.plantilla, v_pf.id, (select auth.uid()), v_vence)
    on conflict (empresa_id, correo) where aceptada_en is null
    do update set rol = excluded.rol, perfil_id = excluded.perfil_id, invitado_por = excluded.invitado_por, vence = excluded.vence
    returning id into v_id;
  return jsonb_build_object('id', v_id, 'correo', v_correo, 'vence', v_vence);
end $$;
create or replace function public.routero_invitar_perfil(p_empresa uuid, p_correo text, p_perfil uuid) returns jsonb
  language sql set search_path to '' as $$ select routero_private.invitar_perfil(p_empresa, p_correo, p_perfil) $$;

-- ---- team screen: each pending invitation with its id (no code)
create or replace function routero_private.equipo(p_empresa uuid) returns jsonb language plpgsql security definer set search_path to '' as $$
begin
  perform routero_private.exigir_permiso(p_empresa, 'equipo:gestionar');
  return jsonb_build_object(
    'miembros', coalesce((select jsonb_agg(jsonb_build_object('usuario_id', m.usuario_id, 'correo', u.email, 'rol', m.rol, 'perfil_id', m.perfil_id,
                                                              'perfil', p.nombre, 'activa', m.activa) order by u.email)
                          from public.membresias m join auth.users u on u.id = m.usuario_id
                          join public.perfiles p on p.empresa_id = m.empresa_id and p.id = m.perfil_id where m.empresa_id = p_empresa), '[]'),
    'invitaciones', coalesce((select jsonb_agg(jsonb_build_object('id', i.id, 'correo', i.correo, 'rol', i.rol, 'perfil_id', i.perfil_id, 'perfil', p.nombre, 'vence', i.vence) order by i.vence)
                              from routero_private.invitaciones i left join public.perfiles p on p.empresa_id = i.empresa_id and p.id = i.perfil_id
                              where i.empresa_id = p_empresa and i.aceptada_en is null and i.vence > now()), '[]'));
end $$;

-- ---- the invitee
create or replace function routero_private.invitaciones_pendientes() returns jsonb language plpgsql security definer set search_path to '' as $$
declare v_usuario uuid := auth.uid(); v_correo text; v_confirmado timestamptz;
begin
  if v_usuario is null then raise exception 'sin sesion' using errcode = '42501'; end if;
  select lower(btrim(email)), email_confirmed_at into v_correo, v_confirmado from auth.users where id = v_usuario;
  if v_correo is null or v_confirmado is null then return '[]'::jsonb; end if;   -- an unconfirmed address proves nothing
  return coalesce((
    select jsonb_agg(jsonb_build_object(
             'id', i.id,
             'empresa', jsonb_build_object('id', e.id, 'nombre', e.nombre),
             'perfil', jsonb_build_object('id', p.id, 'nombre', p.nombre),
             'vence', i.vence,
             'invitado_por_nombre', coalesce(nullif(btrim(u.raw_user_meta_data->>'nombre'), ''), split_part(u.email, '@', 1))) order by i.vence)
    from routero_private.invitaciones i
    join public.empresas e on e.id = i.empresa_id
    join public.perfiles p on p.empresa_id = i.empresa_id and p.id = i.perfil_id
    left join auth.users u on u.id = i.invitado_por
    where i.correo = v_correo and i.aceptada_en is null and i.vence > now()), '[]'::jsonb);
end $$;
create or replace function public.routero_invitaciones_pendientes() returns jsonb language sql set search_path to '' as $$ select routero_private.invitaciones_pendientes() $$;

create or replace function routero_private.aceptar_invitacion(p_id uuid) returns jsonb language plpgsql security definer set search_path to '' as $$
declare
  v_usuario uuid := auth.uid(); v_correo text; v_confirmado timestamptz; v_inv routero_private.invitaciones%rowtype;
  v_pf public.perfiles%rowtype; v_ok boolean;
begin
  if v_usuario is null then raise exception 'sin sesion' using errcode = '42501'; end if;
  perform routero_private.legal_exigir();
  select lower(btrim(email)), email_confirmed_at into v_correo, v_confirmado from auth.users where id = v_usuario;
  select * into v_inv from routero_private.invitaciones where id = p_id for update;
  -- one message for every failure: it does not reveal which check failed (or that the invitation exists)
  if not found or v_inv.aceptada_en is not null or v_inv.vence <= now() or v_inv.correo is distinct from v_correo
     or v_inv.perfil_id is null or v_confirmado is null then
    raise exception 'invitacion invalida' using errcode = '22023';
  end if;
  select * into v_pf from public.perfiles p where p.empresa_id = v_inv.empresa_id and p.id = v_inv.perfil_id;
  if not found then raise exception 'invitacion invalida' using errcode = '22023'; end if;
  -- the inviter must still be allowed to grant this profile (Owner, or manager whose permissions cover it)
  v_ok := v_inv.invitado_por is not null and (
          routero_private.es_dueno_de(v_inv.empresa_id, v_inv.invitado_por)
          or (v_pf.plantilla is distinct from 'dueno'
              and exists (select 1 from public.membresias m join public.perfiles q on q.empresa_id = m.empresa_id and q.id = m.perfil_id
                          where m.empresa_id = v_inv.empresa_id and m.usuario_id = v_inv.invitado_por and m.activa
                            and 'equipo:gestionar' = any (q.permisos) and v_pf.permisos <@ q.permisos)));
  if not v_ok then raise exception 'sin permiso' using errcode = '42501'; end if;
  insert into public.membresias(empresa_id, usuario_id, rol, perfil_id, activa)
    values (v_inv.empresa_id, v_usuario, v_pf.plantilla, v_inv.perfil_id, true)
    on conflict (empresa_id, usuario_id) do update set rol = excluded.rol, perfil_id = excluded.perfil_id, activa = true;
  update routero_private.invitaciones set aceptada_en = now() where id = v_inv.id;
  return jsonb_build_object('empresa_id', v_inv.empresa_id, 'rol', v_pf.plantilla, 'perfil_id', v_inv.perfil_id);
end $$;
create or replace function public.routero_aceptar_invitacion(p_id uuid) returns jsonb language sql set search_path to '' as $$ select routero_private.aceptar_invitacion(p_id) $$;

create or replace function routero_private.rechazar_invitacion(p_id uuid) returns jsonb language plpgsql security definer set search_path to '' as $$
declare v_usuario uuid := auth.uid(); v_correo text; v_confirmado timestamptz; v_n integer;
begin
  if v_usuario is null then raise exception 'sin sesion' using errcode = '42501'; end if;
  select lower(btrim(email)), email_confirmed_at into v_correo, v_confirmado from auth.users where id = v_usuario;
  delete from routero_private.invitaciones where id = p_id and correo = v_correo and aceptada_en is null and v_confirmado is not null;
  get diagnostics v_n = row_count;
  if v_n = 0 then raise exception 'invitacion invalida' using errcode = '22023'; end if;
  return jsonb_build_object('estado', 'rechazada');
end $$;
create or replace function public.routero_rechazar_invitacion(p_id uuid) returns jsonb language sql set search_path to '' as $$ select routero_private.rechazar_invitacion(p_id) $$;

-- ---- the owner cancels a pending invitation
create or replace function routero_private.cancelar_invitacion(p_empresa uuid, p_id uuid) returns jsonb language plpgsql security definer set search_path to '' as $$
declare v_n integer;
begin
  perform routero_private.exigir_permiso(p_empresa, 'equipo:gestionar');
  delete from routero_private.invitaciones where empresa_id = p_empresa and id = p_id and aceptada_en is null;
  get diagnostics v_n = row_count;
  if v_n = 0 then raise exception 'invitacion invalida' using errcode = '22023'; end if;
  return jsonb_build_object('estado', 'cancelada');
end $$;
create or replace function public.routero_cancelar_invitacion(p_empresa uuid, p_id uuid) returns jsonb language sql set search_path to '' as $$ select routero_private.cancelar_invitacion(p_empresa, p_id) $$;

-- ---- privileges
revoke all on function
  public.routero_invitar_perfil(uuid, text, uuid), routero_private.invitar_perfil(uuid, text, uuid),
  public.routero_invitaciones_pendientes(), routero_private.invitaciones_pendientes(),
  public.routero_aceptar_invitacion(uuid), routero_private.aceptar_invitacion(uuid),
  public.routero_rechazar_invitacion(uuid), routero_private.rechazar_invitacion(uuid),
  public.routero_cancelar_invitacion(uuid, uuid), routero_private.cancelar_invitacion(uuid, uuid)
  from public, anon;
grant execute on function
  public.routero_invitar_perfil(uuid, text, uuid), routero_private.invitar_perfil(uuid, text, uuid),
  public.routero_invitaciones_pendientes(), routero_private.invitaciones_pendientes(),
  public.routero_aceptar_invitacion(uuid), routero_private.aceptar_invitacion(uuid),
  public.routero_rechazar_invitacion(uuid), routero_private.rechazar_invitacion(uuid),
  public.routero_cancelar_invitacion(uuid, uuid), routero_private.cancelar_invitacion(uuid, uuid)
  to authenticated;
