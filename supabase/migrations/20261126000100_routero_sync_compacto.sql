-- Routero: compact initial sync for new devices (Notion task #11).
-- A new device used to page through routero_cambios_desde from revision 0 and download the company's whole history.
-- routero_sync_compacto sends the CURRENT state instead, limited to what a device needs to work:
--   mode 'inicial'  : config, customers, catalog (costs only with costos:ver), trucks, bases, the "recent" sales (see
--                     routero_private.sync_venta_reciente) with ALL their lines and payments, the routes/stops that matter
--                     now, the stock movements since the cut-off date, and ONE stock aggregate per variant for the older
--                     movements (so stock never depends on rows that were not downloaded).
--   mode 'historial': the complement (older sales with lines and payments, older routes and stops, older movements), paged,
--                     for loading older history on demand.
--   mode 'ventas'   : the given sales (p_ventas, at most 200) with ALL their lines and payments, current state. While older history
--                     is not on a device, routero_cambios_desde can bring a change of an OLD sale the first sync left out (a void, the
--                     anonymization of a deleted account) without its unchanged lines and payments; the client asks for them here so
--                     that sale never shows a false balance.
-- Visibility is EXACTLY the one of routero_private.cambios_desde / cambios_desde_sin_bases (membership, profile permissions,
-- sales scope, driver routes, costs); the time window only removes rows, it never adds any. Like cambios_desde, reading is not
-- gated by the subscription plan (a read-only company can still see its data).
-- Hand-over: the first call fixes a revision "tope" (routero_senal.revision at that moment) and a cut-off date "corte"; the client
-- passes both back on every page and, when the last page is applied, continues with routero_cambios_desde(tope). Rows changed after
-- tope come again through cambios_desde (the client's appliers are idempotent); the stock aggregate only counts movements with
-- revision <= tope, so nothing is counted twice. Tests: supabase/pruebas/pruebas_sync_compacto.sql. Design: app/js/SYNC_COMPACTO.md.

begin;
set local check_function_bodies = false;

-- Lines, payments and stops are read by sale (nested pages) and stops by sale for the "recent" test.
create index if not exists lineas_venta_empresa_id_venta_id_idx on public.lineas_venta using btree (empresa_id, venta_id);
create index if not exists paradas_empresa_id_venta_id_idx on public.paradas using btree (empresa_id, venta_id);
create index if not exists movimientos_empresa_id_creado_en_idx on public.movimientos using btree (empresa_id, creado_en);

-- A sale is "recent" (sent in the first sync) when anything about it can still matter today:
-- created on/after the cut-off, changed after the snapshot revision, still owing money, cancelled on/after the cut-off,
-- with a payment taken or voided on/after the cut-off, or on a stop that is still pending, changed after the snapshot revision (so a
-- route sent because of that stop keeps its sale) or on a route dated on/after the cut-off.
-- Its lines and payments always travel with it, so balances and receipts are computed from complete data.
create function routero_private.sync_venta_reciente(t public.ventas, p_corte date, p_desde timestamp with time zone, p_tope bigint)
returns boolean language sql stable set search_path to '' as $$
  select t.creada_en >= p_desde or t.revision > p_tope
      or (t.estado = 'activa' and t.pagado_centavos < t.total_centavos)
      or coalesce(t.anulada_en >= p_desde, false)
      or exists (select 1 from public.pagos g where g.empresa_id = t.empresa_id and g.venta_id = t.id
                   and (g.creado_en >= p_desde or coalesce(g.anulado_en >= p_desde, false) or g.revision > p_tope))
      or exists (select 1 from public.paradas p join public.rutas r on r.empresa_id = p.empresa_id and r.id = p.ruta_id
                  where p.empresa_id = t.empresa_id and p.venta_id = t.id and (r.fecha >= p_corte or p.estado = 'pendiente' or p.revision > p_tope))
$$;

-- A route is sent in the first sync when it is dated on/after the cut-off, changed after the snapshot, has a pending stop,
-- or has a stop for a recent sale (so that sale keeps its delivery data).
create function routero_private.sync_ruta_reciente(r public.rutas, p_corte date, p_desde timestamp with time zone, p_tope bigint)
returns boolean language sql stable set search_path to '' as $$
  select r.fecha >= p_corte or r.revision > p_tope
      or exists (select 1 from public.paradas p where p.empresa_id = r.empresa_id and p.ruta_id = r.id and (p.estado = 'pendiente' or p.revision > p_tope))
      or exists (select 1 from public.paradas p join public.ventas v on v.empresa_id = p.empresa_id and v.id = p.venta_id
                  where p.empresa_id = r.empresa_id and p.ruta_id = r.id and routero_private.sync_venta_reciente(v, p_corte, p_desde, p_tope))
$$;

create function routero_private.sync_compacto(p_empresa uuid, p_modo text, p_tope bigint, p_corte date, p_dias integer,
                                              p_entidad text, p_despues uuid, p_limite integer, p_ventas uuid[])
returns jsonb language plpgsql security definer set search_path to '' as $_$
declare
  v_usuario uuid := auth.uid(); v_p public.perfiles%rowtype; v_tope_actual bigint; v_tope bigint; v_corte date; v_desde timestamptz;
  v_perfil jsonb; v_emp jsonb; v_tz text; v_hoy date; v_cfgd jsonb;
  v_cfg boolean; v_cli boolean; v_cat boolean; v_cam boolean; v_ven boolean; v_todas boolean; v_mov boolean;
  v_rt_todas boolean; v_rt_propias boolean; v_costos boolean; v_bases boolean; v_chofer boolean;
  v_lista text[]; v_i integer; v_ent text; v_desp uuid; v_resto integer; v_lim integer; v_n integer; v_ult uuid; v_lote jsonb;
  v_filas jsonb := '[]'::jsonb; v_sig jsonb := null; v_num jsonb := null; v_inicial boolean; v_ids boolean;
begin
  -- same membership / profile checks as cambios_desde_sin_bases
  if p_empresa is null then raise exception 'operacion invalida' using errcode = '22023'; end if;
  select p.* into v_p from public.membresias m join public.perfiles p on p.empresa_id = m.empresa_id and p.id = m.perfil_id
    where m.empresa_id = p_empresa and m.usuario_id = v_usuario and m.activa for share of m;
  if not found then raise exception 'sin permiso' using errcode = '42501'; end if;
  if p_modo is null or p_modo not in ('inicial', 'historial', 'ventas') then raise exception 'modo invalido' using errcode = '22023'; end if;
  v_inicial := p_modo = 'inicial'; v_ids := p_modo = 'ventas';
  if v_ids and (p_ventas is null or cardinality(p_ventas) not between 1 and 200) then raise exception 'ventas invalidas' using errcode = '22023'; end if;
  v_lim := least(greatest(coalesce(p_limite, 1000), 1), 2000);
  v_tz := routero_private.zona_empresa(p_empresa); v_hoy := routero_private.hoy_empresa(p_empresa);
  select c.datos into v_cfgd from public.config c where c.empresa_id = p_empresa and c.id = p_empresa;
  v_perfil := jsonb_build_object('id', v_p.id, 'nombre', v_p.nombre, 'color', v_p.color, 'permisos', to_jsonb(v_p.permisos),
    'alcance_ventas', v_p.alcance_ventas, 'pantalla_inicial', v_p.pantalla_inicial, 'version', v_p.version);
  v_emp := jsonb_build_object('zona_horaria', v_tz, 'asignacion_chofer', coalesce(v_cfgd ->> 'asignacion_chofer', 'ruta_diaria'),
    'cargos_max_pct', coalesce((case when v_cfgd ->> 'cargos_max_pct' ~ '^[0-9]{1,4}$' then (v_cfgd ->> 'cargos_max_pct')::integer end), 100));

  -- visibility flags: copied from cambios_desde_sin_bases and cambios_desde (keep them identical; the SQL tests compare both paths)
  v_cfg := 'ver:config' = any (v_p.permisos);
  v_cli := v_p.permisos && array['ver:clientes','clientes:editar','venta:crear','ver:ventas'];
  v_cat := v_p.permisos && array['ver:catalogo','catalogo:editar','venta:crear','ver:inventario','inventario:registrar'];
  v_cam := v_p.permisos && array['ruta:editar','camiones:editar','config:camiones','venta:crear','ver:inventario'];
  v_ven := v_p.permisos && array['ver:ventas','ver:pagos','venta:crear','cobro:registrar','ver:clientes'];
  v_todas := v_p.alcance_ventas = 'todas';
  v_mov := v_p.permisos && array['ver:inventario','inventario:registrar','venta:crear'];
  v_rt_propias := 'ruta:ver_propias' = any (v_p.permisos);
  v_rt_todas := 'ruta:editar' = any (v_p.permisos) or ('ver:entregas' = any (v_p.permisos) and not v_rt_propias);
  v_costos := 'costos:ver' = any (v_p.permisos);
  v_bases := routero_private.puede_alguno(p_empresa, array['ver:entregas','ruta:editar','ruta:ver_propias','camiones:editar','config:empresa']);
  v_chofer := routero_private.puede(p_empresa, 'ruta:ver_propias')
    and not routero_private.puede_alguno(p_empresa, array['ruta:editar','camiones:editar','config:camiones','venta:crear','ver:inventario']);

  select s.revision into v_tope_actual from public.routero_senal s where s.empresa_id = p_empresa;
  v_tope_actual := coalesce(v_tope_actual, 0);
  if v_ids then
    v_tope := v_tope_actual; v_corte := v_hoy;               -- the given sales, current state: no window
  elsif p_tope is null then
    if not v_inicial then raise exception 'tope requerido' using errcode = '22023'; end if;
    v_tope := v_tope_actual;
    v_corte := v_hoy - least(greatest(coalesce(p_dias, 90), 1), 36600);
  else
    if p_tope < 0 or p_corte is null then raise exception 'cursor invalido' using errcode = '22023'; end if;
    if p_tope > v_tope_actual then
      return jsonb_build_object('estado', 'cursor_invalido', 'revision', v_tope_actual, 'perfil', v_perfil, 'empresa', v_emp);
    end if;
    v_tope := p_tope; v_corte := p_corte;
  end if;
  v_desde := v_corte::timestamp at time zone v_tz;           -- local midnight of the cut-off day, in the company's time zone

  v_lista := case when v_inicial
    then array['config','clientes','productos','variantes','camiones','bases','rutas','ventas','paradas','existencias','movimientos']
    when v_ids then array['ventas']
    else array['rutas','ventas','paradas','movimientos'] end;
  v_i := array_position(v_lista, coalesce(p_entidad, v_lista[1]));
  if v_i is null then raise exception 'entidad invalida' using errcode = '22023'; end if;
  v_desp := p_despues; v_resto := v_lim;

  -- the highest ticket / receipt this person can already see (the old path would have sent those rows): keeps provisional numbers sane
  if v_inicial and p_tope is null then
    select jsonb_build_object('ticket_max', coalesce(max(t.ticket), 0), 'recibo_max', coalesce(max(g.mx), 0)) into v_num
      from public.ventas t
      left join lateral (select max(x.recibo) as mx from public.pagos x where x.empresa_id = t.empresa_id and x.venta_id = t.id) g on true
     where t.empresa_id = p_empresa
       and ((v_ven and (v_todas or (t.creada_por = v_usuario and (v_p.alcance_ventas = 'propias' or (t.creada_en at time zone v_tz)::date = v_hoy))))
            or (v_rt_propias and exists (select 1 from public.paradas p join public.rutas r on r.empresa_id = p.empresa_id and r.id = p.ruta_id
                                          where p.empresa_id = p_empresa and p.venta_id = t.id and r.chofer_id = v_usuario)));
  end if;

  while v_i <= array_length(v_lista, 1) and v_resto > 0 loop
    v_ent := v_lista[v_i]; v_lote := '[]'::jsonb; v_n := 0; v_ult := null;
    if v_ent = 'ventas' then v_lim := greatest(1, v_resto / 5); else v_lim := v_resto; end if;

    if v_ent = 'config' then
      select coalesce(jsonb_agg(routero_private.sync_fila('config', x.id, x.revision, to_jsonb(x) - 'empresa_id') order by x.id), '[]'), count(*), (array_agg(x.id order by x.id desc))[1]
        into v_lote, v_n, v_ult
        from (select t.* from public.config t where v_cfg and t.empresa_id = p_empresa and (v_desp is null or t.id > v_desp) order by t.id limit v_lim) x;

    elsif v_ent = 'clientes' then
      select coalesce(jsonb_agg(routero_private.sync_fila('clientes', x.id, x.revision, to_jsonb(x) - 'empresa_id') order by x.id), '[]'), count(*), (array_agg(x.id order by x.id desc))[1]
        into v_lote, v_n, v_ult
        from (select t.* from public.clientes t
               where t.empresa_id = p_empresa and (v_desp is null or t.id > v_desp)
                 and (v_cli or (v_rt_propias and exists (
                       select 1 from public.paradas p join public.rutas r on r.empresa_id = p.empresa_id and r.id = p.ruta_id
                         join public.ventas v on v.empresa_id = p.empresa_id and v.id = p.venta_id
                        where p.empresa_id = p_empresa and r.chofer_id = v_usuario and v.cliente_id = t.id)))
               order by t.id limit v_lim) x;

    elsif v_ent = 'productos' then
      select coalesce(jsonb_agg(routero_private.sync_fila('productos', x.id, x.revision, to_jsonb(x) - 'empresa_id') order by x.id), '[]'), count(*), (array_agg(x.id order by x.id desc))[1]
        into v_lote, v_n, v_ult
        from (select t.* from public.productos t where v_cat and t.empresa_id = p_empresa and (v_desp is null or t.id > v_desp) order by t.id limit v_lim) x;

    elsif v_ent = 'variantes' then
      select coalesce(jsonb_agg(routero_private.sync_fila('variantes', x.id, x.revision,
               to_jsonb(x) - 'empresa_id' || case when v_costos then jsonb_build_object('costo_centavos',
                 (select k.costo_centavos from routero_private.costos k where k.empresa_id = x.empresa_id and k.variante_id = x.id)) else '{}'::jsonb end) order by x.id), '[]'),
             count(*), (array_agg(x.id order by x.id desc))[1]
        into v_lote, v_n, v_ult
        from (select t.* from public.variantes t where v_cat and t.empresa_id = p_empresa and (v_desp is null or t.id > v_desp) order by t.id limit v_lim) x;

    elsif v_ent = 'camiones' then
      select coalesce(jsonb_agg(routero_private.sync_fila('camiones', x.id, x.revision, to_jsonb(x) - 'empresa_id') order by x.id), '[]'), count(*), (array_agg(x.id order by x.id desc))[1]
        into v_lote, v_n, v_ult
        from (select t.* from public.camiones t
               where t.empresa_id = p_empresa and (v_desp is null or t.id > v_desp)
                 and (v_cam or (v_chofer and exists (select 1 from public.rutas r where r.empresa_id = t.empresa_id and r.camion_id = t.id and r.chofer_id = v_usuario)))
               order by t.id limit v_lim) x;

    elsif v_ent = 'bases' then
      select coalesce(jsonb_agg(routero_private.sync_fila('bases', x.id, x.revision, to_jsonb(x) - 'empresa_id') order by x.id), '[]'), count(*), (array_agg(x.id order by x.id desc))[1]
        into v_lote, v_n, v_ult
        from (select t.* from public.bases t where v_bases and t.empresa_id = p_empresa and (v_desp is null or t.id > v_desp) order by t.id limit v_lim) x;

    elsif v_ent = 'rutas' then
      select coalesce(jsonb_agg(routero_private.sync_fila('rutas', x.id, x.revision, to_jsonb(x) - 'empresa_id') order by x.id), '[]'), count(*), (array_agg(x.id order by x.id desc))[1]
        into v_lote, v_n, v_ult
        from (select t.* from public.rutas t
               where t.empresa_id = p_empresa and (v_desp is null or t.id > v_desp)
                 and (v_rt_todas or (v_rt_propias and t.chofer_id = v_usuario))
                 and case when v_inicial then routero_private.sync_ruta_reciente(t, v_corte, v_desde, v_tope) else t.fecha < v_corte end
               order by t.id limit v_lim) x;

    elsif v_ent = 'ventas' then
      -- a page of visible sales, each one WITH all its lines and payments (one statement: a sale never arrives without them)
      with vv as (
        select t.* from public.ventas t
         where t.empresa_id = p_empresa and (v_desp is null or t.id > v_desp)
           and ((v_ven and (v_todas or (t.creada_por = v_usuario and (v_p.alcance_ventas = 'propias' or (t.creada_en at time zone v_tz)::date = v_hoy))))
                or (v_rt_propias and exists (select 1 from public.paradas p join public.rutas r on r.empresa_id = p.empresa_id and r.id = p.ruta_id
                                              where p.empresa_id = p_empresa and p.venta_id = t.id and r.chofer_id = v_usuario)))
           and case when v_ids then t.id = any (p_ventas)
                    when v_inicial then routero_private.sync_venta_reciente(t, v_corte, v_desde, v_tope) else t.creada_en < v_desde end
         order by t.id limit v_lim
      ), filas as (
        select 0 as k, v.id as orden, v.id, routero_private.sync_fila('ventas', v.id, v.revision, to_jsonb(v) - 'empresa_id') as f from vv v
        union all
        select 1, l.venta_id, l.id, routero_private.sync_fila('lineas_venta', l.id, l.revision, to_jsonb(l) - 'empresa_id')
          from public.lineas_venta l join vv on vv.id = l.venta_id where l.empresa_id = p_empresa
        union all
        select 2, g.venta_id, g.id, routero_private.sync_fila('pagos', g.id, g.revision, to_jsonb(g) - 'empresa_id')
          from public.pagos g join vv on vv.id = g.venta_id where g.empresa_id = p_empresa
      )
      select coalesce(jsonb_agg(f.f order by f.k, f.orden, f.id), '[]'), (select count(*) from vv), (select vv.id from vv order by vv.id desc limit 1)
        into v_lote, v_n, v_ult from filas f;
      v_resto := v_resto - greatest(jsonb_array_length(v_lote) - v_n, 0);   -- lines and payments also count against the page size

    elsif v_ent = 'paradas' then
      select coalesce(jsonb_agg(routero_private.sync_fila('paradas', x.id, x.revision, to_jsonb(x) - 'empresa_id') order by x.id), '[]'), count(*), (array_agg(x.id order by x.id desc))[1]
        into v_lote, v_n, v_ult
        from (with rr as materialized (            -- the routes this page may use, each one evaluated once
                select r.id from public.rutas r
                 where r.empresa_id = p_empresa and (v_rt_todas or (v_rt_propias and r.chofer_id = v_usuario))
                   and case when v_inicial then routero_private.sync_ruta_reciente(r, v_corte, v_desde, v_tope) else r.fecha < v_corte end)
              select t.* from public.paradas t join rr on rr.id = t.ruta_id
               where t.empresa_id = p_empresa and (v_desp is null or t.id > v_desp)
               order by t.id limit v_lim) x;

    elsif v_ent = 'existencias' then
      -- one row per variant: the sum of every older movement (created before the cut-off, revision <= tope). "cargado" = stock was
      -- ever loaded (entry, adjustment or return), which the app needs to tell "out of stock" from "never loaded".
      select coalesce(jsonb_agg(routero_private.sync_fila('existencias', x.variante_id, v_tope,
               jsonb_build_object('variante_id', x.variante_id, 'unidades', x.unidades, 'cargado', x.cargado, 'movimientos', x.n,
                                  'corte', v_corte, 'tope', v_tope)) order by x.variante_id), '[]'), count(*), (array_agg(x.variante_id order by x.variante_id desc))[1]
        into v_lote, v_n, v_ult
        from (select m.variante_id, sum(m.unidades)::bigint as unidades, bool_or(m.tipo in ('entrada','ajuste','devolucion')) as cargado, count(*) as n
                from public.movimientos m
               where v_mov and m.empresa_id = p_empresa and m.creado_en < v_desde and m.revision <= v_tope
                 and (v_desp is null or m.variante_id > v_desp)
               group by m.variante_id order by m.variante_id limit v_lim) x;

    elsif v_ent = 'movimientos' then
      select coalesce(jsonb_agg(routero_private.sync_fila('movimientos', x.id, x.revision, to_jsonb(x) - 'empresa_id') order by x.id), '[]'), count(*), (array_agg(x.id order by x.id desc))[1]
        into v_lote, v_n, v_ult
        from (select t.* from public.movimientos t
               where v_mov and t.empresa_id = p_empresa and (v_desp is null or t.id > v_desp)
                 and case when v_inicial then t.creado_en >= v_desde and t.revision <= v_tope else t.creado_en < v_desde end
               order by t.id limit v_lim) x;
    end if;

    v_filas := v_filas || v_lote;
    if v_n >= v_lim then                       -- this entity may have more: continue after its last id on the next call
      v_sig := jsonb_build_object('entidad', v_ent, 'despues', v_ult);
      exit;
    end if;
    v_resto := v_resto - v_n;
    v_i := v_i + 1; v_desp := null;
    if v_resto <= 0 and v_i <= array_length(v_lista, 1) then v_sig := jsonb_build_object('entidad', v_lista[v_i], 'despues', null); end if;
  end loop;

  return jsonb_build_object('estado', 'ok', 'modo', p_modo, 'tope', v_tope, 'corte', v_corte, 'desde', v_desde, 'siguiente', v_sig, 'cambios', v_filas,
                            'numeracion', v_num, 'perfil', v_perfil, 'empresa', v_emp);
end $_$;

-- same row shape as routero_cambios_desde, so the client applies both with the same code
create function routero_private.sync_fila(p_entidad text, p_id uuid, p_revision bigint, p_fila jsonb)
returns jsonb language sql immutable set search_path to '' as $$
  select jsonb_build_object('entidad', p_entidad, 'id', p_id, 'revision', p_revision, 'baja', false, 'fila', p_fila)
$$;

create function public.routero_sync_compacto(p_empresa uuid, p_modo text, p_tope bigint default null, p_corte date default null,
                                             p_dias integer default 90, p_entidad text default null, p_despues uuid default null,
                                             p_limite integer default 1000, p_ventas uuid[] default null)
returns jsonb language sql set search_path to '' as $$
  select routero_private.sync_compacto(p_empresa, p_modo, p_tope, p_corte, p_dias, p_entidad, p_despues, p_limite, p_ventas)
$$;

-- Privileges: same pattern as routero_cambios_desde (public wrapper + private SECURITY DEFINER function, authenticated only).
revoke all on function
  public.routero_sync_compacto(uuid,text,bigint,date,integer,text,uuid,integer,uuid[]),
  routero_private.sync_compacto(uuid,text,bigint,date,integer,text,uuid,integer,uuid[]),
  routero_private.sync_venta_reciente(public.ventas,date,timestamp with time zone,bigint),
  routero_private.sync_ruta_reciente(public.rutas,date,timestamp with time zone,bigint),
  routero_private.sync_fila(text,uuid,bigint,jsonb)
  from public, anon, authenticated, service_role;
grant execute on function
  public.routero_sync_compacto(uuid,text,bigint,date,integer,text,uuid,integer,uuid[]),
  routero_private.sync_compacto(uuid,text,bigint,date,integer,text,uuid,integer,uuid[])
  to authenticated;

commit;
