-- S-03 (auditoría 23 nov 2026): una sola prueba gratis por cuenta y un máximo por red (IP).
-- Decisión de Matías (dueño): una cuenta (auth.uid()) solo puede tener UNA prueba gratis en toda su vida, aunque borre la
-- empresa y cree otra; además, como máximo 2 pruebas por IP cada 180 días (IP compartidas: oficinas, datos móviles).
-- Una empresa creada sin prueba queda en estado 'vencida' (solo lectura, P0402 en servidor) con prueba_negada = 'cuenta' | 'ip',
-- para que "My plan" explique el motivo. El operador puede conceder o extender la prueba como hoy (routero_operador_cambiar).
--
-- Privacidad: solo se guardan huellas SHA-256 con sal secreta (nunca el id de usuario ni la IP en claro). La tabla NO tiene claves
-- foráneas ni se toca al eliminar empresa o cuenta (prevención de abuso; ver legal/privacidad.md, sección 7): la huella del
-- usuario se conserva sin límite de tiempo; la huella de la IP se borra a los 180 días. Las sales se generan aquí, dentro de la
-- base (nada de secretos en el repositorio). Si se borra la fila 'sal_ip', el control por IP deja de aplicarse sin romper nada.
begin;

create table routero_private.secretos (
 clave text primary key check (clave ~ '^[a-z][a-z0-9_]{0,59}$'),
 valor text not null check (length(valor) >= 32)
);
revoke all on routero_private.secretos from public, anon, authenticated, service_role;
alter table routero_private.secretos enable row level security;
-- sal_usuarios: no rotar nunca (rotarla "perdona" las pruebas ya usadas). sal_ip: rotarla o borrarla reinicia/desactiva el control por IP.
insert into routero_private.secretos(clave, valor) values
 ('sal_usuarios', encode(sha256(convert_to(gen_random_uuid()::text || gen_random_uuid()::text || clock_timestamp()::text, 'utf8')), 'hex')),
 ('sal_ip',       encode(sha256(convert_to(gen_random_uuid()::text || gen_random_uuid()::text || clock_timestamp()::text, 'utf8')), 'hex'));

create table routero_private.pruebas_usadas (
 usuario_huella text primary key check (usuario_huella ~ '^[0-9a-f]{64}$'),
 ip_huella text check (ip_huella is null or ip_huella ~ '^[0-9a-f]{64}$'),
 creada_en timestamptz not null default now()
);
create index pruebas_usadas_ip on routero_private.pruebas_usadas(ip_huella, creada_en) where ip_huella is not null;
revoke all on routero_private.pruebas_usadas from public, anon, authenticated, service_role;
alter table routero_private.pruebas_usadas enable row level security;

-- Quien ya tiene empresa creada por su cuenta ya usó su prueba: se registra sin IP.
insert into routero_private.pruebas_usadas(usuario_huella, creada_en)
select encode(sha256(convert_to((select valor from routero_private.secretos where clave = 'sal_usuarios') || ':u:' || e.creador_id::text, 'utf8')), 'hex'),
       min(e.creada_en)
from public.empresas e where e.creador_id is not null group by e.creador_id
on conflict do nothing;

alter table routero_private.suscripciones add column prueba_negada text check (prueba_negada in ('cuenta', 'ip'));

-- Si el operador cambia el estado, el plan o la fecha de la prueba, el motivo "sin prueba" deja de aplicar.
create function routero_private.limpiar_prueba_negada() returns trigger language plpgsql set search_path = '' as $$
begin
 if new.prueba_negada is not distinct from old.prueba_negada
    and (new.estado is distinct from old.estado or new.plan_id is distinct from old.plan_id or new.fin_prueba is distinct from old.fin_prueba) then
   new.prueba_negada := null;
 end if;
 return new;
end $$;
revoke all on function routero_private.limpiar_prueba_negada() from public, anon, authenticated;
create trigger limpiar_prueba_negada before update on routero_private.suscripciones for each row execute function routero_private.limpiar_prueba_negada();

create function routero_private.huella(p_clave text, p_valor text) returns text
language sql stable security definer set search_path = '' as $$
 select encode(sha256(convert_to(s.valor || ':' || left(p_clave, 1) || ':' || p_valor, 'utf8')), 'hex')
 from routero_private.secretos s where s.clave = case p_clave when 'usuario' then 'sal_usuarios' else 'sal_ip' end
$$;

-- IP del cliente según las cabeceras que PostgREST pone en request.headers. Orden: cf-connecting-ip y x-real-ip (los pone la
-- infraestructura; un cliente no los controla) y, si no hay, el PRIMER valor de x-forwarded-for. Devuelve null (= sin control por
-- IP) si no hay cabecera, no es una IP válida o es de una red privada/loopback (una IP interna del proxy haría que TODOS compartan IP).
-- IPv6 se agrupa por /64 (una casa o móvil recibe un bloque entero).
create function routero_private.ip_cliente() returns text
language plpgsql stable security definer set search_path = '' as $$
declare h jsonb; n text; v text; ip inet;
begin
 begin h := nullif(current_setting('request.headers', true), '')::jsonb; exception when others then return null; end;
 if h is null or jsonb_typeof(h) <> 'object' then return null; end if;
 foreach n in array array['cf-connecting-ip', 'x-real-ip', 'x-forwarded-for'] loop
   select kv.value into v from jsonb_each_text(h) kv where lower(kv.key) = n limit 1;
   v := btrim(split_part(coalesce(v, ''), ',', 1));
   v := regexp_replace(v, '^(\d{1,3}(\.\d{1,3}){3}):\d+$', '\1');
   v := regexp_replace(v, '^\[(.*)\](:\d+)?$', '\1');
   continue when v = '' or length(v) > 45;
   begin ip := v::inet; exception when others then ip := null; end;
   continue when ip is null or masklen(ip) <> case family(ip) when 4 then 32 else 128 end;
   continue when ip <<= any (array['0.0.0.0/8','10.0.0.0/8','100.64.0.0/10','127.0.0.0/8','169.254.0.0/16','172.16.0.0/12','192.168.0.0/16',
                                  '::/128','::1/128','fc00::/7','fe80::/10']::inet[]);
   return case family(ip) when 4 then host(ip) else network(set_masklen(ip, 64))::text end;
 end loop;
 return null;
end $$;

-- Decide y REGISTRA el uso de la prueba. Devuelve null si se concede, 'cuenta' si la cuenta ya la usó, 'ip' si esa red llegó al límite.
create function routero_private.consumir_prueba(p_usuario uuid) returns text
language plpgsql security definer set search_path = '' as $$
declare v_u text := routero_private.huella('usuario', p_usuario::text); v_ip text := null; v_ipraw text := routero_private.ip_cliente();
begin
 if v_ipraw is not null then v_ip := routero_private.huella('ip', v_ipraw); end if;  -- sin sal_ip: null, sin control por IP
 -- Serializa a la misma cuenta y a la misma red: dos altas simultáneas no se saltan el límite.
 perform pg_advisory_xact_lock(hashtextextended('prueba:u:' || v_u, 0));
 if v_ip is not null then perform pg_advisory_xact_lock(hashtextextended('prueba:ip:' || v_ip, 0)); end if;
 update routero_private.pruebas_usadas set ip_huella = null where ip_huella is not null and creada_en < now() - interval '180 days';
 if exists (select 1 from routero_private.pruebas_usadas where usuario_huella = v_u) then return 'cuenta'; end if;
 if v_ip is not null and (select count(*) from routero_private.pruebas_usadas where ip_huella = v_ip and creada_en >= now() - interval '180 days') >= 2 then
   return 'ip';
 end if;
 insert into routero_private.pruebas_usadas(usuario_huella, ip_huella) values (v_u, v_ip);
 return null;
end $$;
revoke all on function routero_private.huella(text, text), routero_private.ip_cliente(), routero_private.consumir_prueba(uuid) from public, anon, authenticated;

-- Crear una empresa gasta (o se le niega) la prueba. Se decide AL FINAL de crear_empresa y no en el disparador de la suscripción:
-- el alta de la empresa (perfiles de ejemplo, primera membresía) pasa por el guardián del plan y necesita que, mientras se crea,
-- la empresa esté en prueba. Las empresas que entran por SQL administrativo (sin sesión) conservan los 14 días de siempre.
-- La función original pasa a crear_empresa_sin_prueba (sin permisos para nadie: solo la llama este envoltorio).
alter function routero_private.crear_empresa(text) rename to crear_empresa_sin_prueba;
create function routero_private.crear_empresa(p_nombre text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare r jsonb := routero_private.crear_empresa_sin_prueba(p_nombre); v text := routero_private.consumir_prueba(auth.uid());
begin
 if v is not null then
   update routero_private.suscripciones set estado = 'vencida', fin_prueba = now(), prueba_negada = v where empresa_id = (r->>'empresa_id')::uuid;
 end if;
 return r;
end $$;
revoke all on function routero_private.crear_empresa_sin_prueba(text), routero_private.crear_empresa(text) from public, anon, authenticated;

-- Igual que antes, más 'prueba_negada' para explicar el motivo en "My plan".
create or replace function routero_private.estado_suscripcion(e uuid) returns jsonb language sql stable security definer set search_path = '' as $$
 select jsonb_build_object('empresa_id',s.empresa_id,'plan_id',p.id,'plan',p.nombre,'estado',x.estado,
 'inicio',s.inicio,'fin_prueba',s.fin_prueba,'proximo_cobro',s.proximo_cobro,'version',s.version,
 'gracia_hasta',x.limite+make_interval(days=>p.gracia_dias),
 'solo_lectura',x.estado in ('suspendida','cancelada') or (x.estado='vencida' and (x.limite is null or now()>=x.limite+make_interval(days=>p.gracia_dias))),
 'dias_prueba',case when s.fin_prueba is not null then greatest(0,ceil(extract(epoch from (s.fin_prueba-now()))/86400)) end,
 'usuarios',p.usuarios,'dispositivos',p.dispositivos,'modulos',p.modulos,'contacto',p.contacto,
 'alta_centavos',p.alta_centavos,'mensual_centavos',p.mensual_centavos,'moneda',p.moneda,
 'prueba_negada',case when x.estado='vencida' then s.prueba_negada end,
 'usuarios_usados',(select count(*) from public.membresias m where m.empresa_id=e and m.activa),
 'dispositivos_usados',(select count(*) from routero_private.suscripcion_dispositivos d where d.empresa_id=e and d.activo))
 from routero_private.suscripciones s join routero_private.planes p on p.id=s.plan_id
 cross join lateral (select case when s.estado='prueba' and s.fin_prueba<=now() then 'vencida'
 when s.estado='activa' and s.proximo_cobro<=now() then 'vencida' else s.estado end estado,
 case when s.estado='prueba' then s.fin_prueba else s.proximo_cobro end limite) x where s.empresa_id=e
$$;

commit;
