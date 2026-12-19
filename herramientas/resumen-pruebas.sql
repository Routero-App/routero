-- Weekly trial summary for Routero: signups, companies, plan state, trial end and first activity. READ-ONLY.
-- Run it with `node herramientas/resumen-pruebas.js` (see herramientas/LEEME.md); the runner opens a read-only transaction.
-- It returns ONE row with ONE jsonb column, "resumen": { generado, semana_desde, totales, empresas[] }.
-- Rules: SELECT only (no function with side effects); no secrets; company data stays with whoever runs it (never paste it into an
-- outside tool). Companies created by an active operator (routero_private.operadores) are flagged "operador" and left out of the totals.
with
  ventana as (select now() as ahora, now() - interval '7 days' as desde),
  ops as (select usuario_id from routero_private.operadores where activo),
  emp as (
    select e.id, e.nombre, e.creada_en,
           u.email as creador_correo,
           (e.creador_id in (select usuario_id from ops)) as operador,
           s.plan_id, s.estado, s.fin_prueba, s.prueba_negada, s.proximo_cobro,
           (select count(*) from public.membresias m where m.empresa_id = e.id and m.activa) as personas,
           (select count(*) from public.clientes c where c.empresa_id = e.id) as clientes,
           (select count(*) from public.productos p where p.empresa_id = e.id) as productos,
           (select count(*) from public.ventas v where v.empresa_id = e.id) as ventas,
           (select max(v.creada_en) from public.ventas v where v.empresa_id = e.id) as ultima_venta
    from public.empresas e
    left join auth.users u on u.id = e.creador_id
    left join routero_private.suscripciones s on s.empresa_id = e.id
  ),
  reales as (select * from emp where not coalesce(operador, false))
select jsonb_build_object(
  'generado', (select ahora from ventana),
  'semana_desde', (select desde from ventana),
  'totales', jsonb_build_object(
    'cuentas', (select count(*) from auth.users where id not in (select usuario_id from ops)),
    'cuentas_nuevas_semana', (select count(*) from auth.users, ventana where created_at >= desde and id not in (select usuario_id from ops)),
    'cuentas_sin_empresa', (select count(*) from auth.users u where u.id not in (select usuario_id from ops)
                              and not exists (select 1 from public.membresias m where m.usuario_id = u.id and m.activa)),
    'empresas', (select count(*) from reales),
    'empresas_nuevas_semana', (select count(*) from reales, ventana where creada_en >= desde),
    'en_prueba', (select count(*) from reales where estado = 'prueba'),
    'prueba_termina_esta_semana', (select count(*) from reales, ventana where estado = 'prueba' and fin_prueba >= ahora and fin_prueba < ahora + interval '7 days'),
    'prueba_negada', (select count(*) from reales where prueba_negada is not null),
    'pagando', (select count(*) from reales where estado = 'activa' and plan_id <> 'prueba'),
    'vencidas', (select count(*) from reales where estado = 'vencida'),
    'con_venta', (select count(*) from reales where ventas > 0),
    'por_estado', coalesce((select jsonb_object_agg(coalesce(estado, 'sin_suscripcion'), n)
                            from (select estado, count(*) as n from reales group by estado) x), '{}'::jsonb)
  ),
  'empresas', coalesce((select jsonb_agg(jsonb_build_object(
      'nombre', nombre, 'creada', creada_en, 'creador', creador_correo, 'operador', coalesce(operador, false),
      'plan', plan_id, 'estado', estado, 'fin_prueba', fin_prueba, 'prueba_negada', prueba_negada, 'proximo_cobro', proximo_cobro,
      'personas', personas, 'clientes', clientes, 'productos', productos, 'ventas', ventas, 'ultima_venta', ultima_venta)
    order by creada_en desc) from emp), '[]'::jsonb)
) as resumen;
