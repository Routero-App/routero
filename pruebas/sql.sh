#!/usr/bin/env bash
# Corre las pruebas SQL en un PostgreSQL desechable.
#   Uso: PGURL=postgres://usuario:clave@localhost:5432 bash pruebas/sql.sh
# Crea 2 bases nuevas y las borra al final:
#   - lp_piloto : boot (Auth simulado) + supabase/migrations + pruebas/sync.sql + pruebas/sheets.sql
#   - lp_routero: boot + routero-v1/20261114_routero_v1.sql + pruebas de ChatGPT y de Claude
#   - lp_login  : boot + migraciones 20261116* (v1 + login) + pruebas de ChatGPT, de Claude y pruebas_login.sql
#   - lp_v2     : boot + migraciones 20261116* + 20261118000100 (esquema v2) + routero-v1/pruebas_v2.sql
#   - lp_cc     : boot + todas las migraciones de Routero (incluye 20261118000200: catálogo, inventario, camiones, contadores,
#                 chofer; y 20261118000300: el despacho también vende) + routero-v1/pruebas_v2.sql (regresión) + routero-v1/pruebas_catalogo_chofer.sql
#   - lp_hallazgos: SOLO hasta 20261118: pruebas_hallazgos.sql debe FALLAR en cada hallazgo (la prueba detecta el defecto) y el orden de bloqueos es el viejo
#   - lp_perfiles: todas las migraciones (incluye 20261119: perfiles y permisos en el servidor + correcciones de la revisión): regresión
#                 de las pruebas anteriores + pruebas_hallazgos.sql (debe pasar completo) + pruebas_perfiles.sql + orden de bloqueos nuevo
#   - lp_pers: todas las migraciones (incluye 20261120: personalización por empresa y traer datos del piloto) + regresión de perfiles + pruebas_personalizacion.sql
#             + pruebas_importar_piloto.sql (productos.categoria)
#   - lp_backfill: v1 con datos y permisos por defecto de Supabase, luego v2 y 20261119 (totales recalculados y revokes explícitos)
#   - lp_sync_entidad_<pid>: las mismas migraciones + el cliente de sincronización por entidad (pruebas/prueba_sync_entidad_pg.js)
# Nunca apuntar PGURL a un Supabase real.
set -euo pipefail
cd "$(dirname "$0")/.."
: "${PGURL:?Falta PGURL (servidor PostgreSQL desechable)}"
psqlq() { psql -v ON_ERROR_STOP=1 -q -X "$@"; }
for db in lp_piloto lp_routero lp_login lp_v2 lp_cc lp_hallazgos lp_perfiles lp_pers lp_backfill; do psqlq "$PGURL/postgres" -c "drop database if exists $db" -c "create database $db"; done
trap 'for db in lp_piloto lp_routero lp_login lp_v2 lp_cc lp_hallazgos lp_perfiles lp_pers lp_backfill; do psql -q -X "$PGURL/postgres" -c "drop database if exists $db" >/dev/null 2>&1 || true; done' EXIT
# Los roles anon/authenticated son globales: crearlos solo si faltan
psqlq "$PGURL/postgres" -c "do \$\$ begin create role anon; exception when duplicate_object then null; end \$\$;" \
                        -c "do \$\$ begin create role authenticated; exception when duplicate_object then null; end \$\$;" \
                        -c "do \$\$ begin create role service_role; exception when duplicate_object then null; end \$\$;"
boot() { grep -v '^create role' routero-v1/boot.sql | psqlq "$PGURL/$1"; psqlq "$PGURL/$1" -f pruebas/storage_boot.sql; }

echo "== Piloto (esquema de una empresa)"
boot lp_piloto
for m in supabase/migrations/*.sql; do psqlq "$PGURL/lp_piloto" -f "$m"; done
psqlq "$PGURL/lp_piloto" -c "insert into auth.users values ('11111111-1111-4111-8111-111111111111','prueba@x')"
psqlq "$PGURL/lp_piloto" -f pruebas/sync.sql
psqlq "$PGURL/lp_piloto" -f pruebas/sheets.sql
echo "✓ piloto: migraciones + sync + sheets"

echo "== Routero v1 (multiempresa)"
# La migración de supabase/migrations debe ser copia exacta del esquema v1 documentado en routero-v1/
cmp routero-v1/20261114_routero_v1.sql supabase/migrations/20261116000100_routero_v1.sql
boot lp_routero
psqlq "$PGURL/lp_routero" -f routero-v1/20261114_routero_v1.sql
psqlq "$PGURL/lp_routero" -f routero-v1/pruebas_chatgpt.sql
psqlq "$PGURL/lp_routero" -f routero-v1/pruebas_claude.sql
echo "✓ routero v1: esquema + pruebas"

echo "== Routero v1 + login (migraciones de supabase/migrations, solo las de Routero)"
for db in lp_login; do psqlq "$PGURL/postgres" -c "drop database if exists $db" -c "create database $db"; done
boot lp_login
psqlq "$PGURL/lp_login" -f supabase/migrations/20261116000100_routero_v1.sql
psqlq "$PGURL/lp_login" -f supabase/migrations/20261116000200_routero_login.sql
# la prueba de revocación de ChatGPT desactiva al único dueño a mano: aquí se corre sin el disparador del "último dueño" (esa regla se prueba en pruebas_login.sql)
psqlq "$PGURL/lp_login" -c "alter table public.membresias disable trigger ultimo_dueno"
psqlq "$PGURL/lp_login" -f routero-v1/pruebas_chatgpt.sql
psqlq "$PGURL/lp_login" -c "alter table public.membresias enable trigger ultimo_dueno"
psqlq "$PGURL/lp_login" -f routero-v1/pruebas_claude.sql
psqlq "$PGURL/lp_login" -f routero-v1/pruebas_login.sql
echo "✓ routero v1 + login: migraciones + pruebas (aislamiento, roles, invitaciones, último dueño)"

echo "== Routero v2 (RPC transaccionales: venta, abono, anulación, rutas, cambios_desde)"
boot lp_v2
for m in supabase/migrations/20261116*.sql supabase/migrations/20261118000100_*.sql; do psqlq "$PGURL/lp_v2" -f "$m"; done
psqlq "$PGURL/lp_v2" -f routero-v1/pruebas_v2.sql
echo "✓ routero v2: migraciones + pruebas (idempotencia, numeración, permisos, anulación, rutas, cambios)"

echo "== Routero v2 + catálogo/chofer (20261118000200): variantes, inventario, camiones, contadores iniciales, visibilidad del chofer"
boot lp_cc
for m in supabase/migrations/20261116*.sql supabase/migrations/20261118*.sql; do psqlq "$PGURL/lp_cc" -f "$m"; done
psqlq "$PGURL/lp_cc" -f routero-v1/pruebas_v2.sql                 # regresión: v2 sigue pasando con la migración nueva encima
psqlq "$PGURL/lp_cc" -f routero-v1/pruebas_catalogo_chofer.sql
psqlq "$PGURL/lp_cc" -f routero-v1/pruebas_despacho_abonos.sql
echo "✓ routero catálogo/chofer: migración + pruebas (permisos, aislamiento, idempotencia, contadores, chofer, lápidas)"

echo "== Hallazgos ANTES del arreglo (solo migraciones hasta 20261118): cada hallazgo debe FALLAR"
boot lp_hallazgos
for m in supabase/migrations/20261116*.sql supabase/migrations/20261118*.sql; do psqlq "$PGURL/lp_hallazgos" -f "$m"; done
salida=$(psql -X -q "$PGURL/lp_hallazgos" -f routero-v1/pruebas_hallazgos.sql 2>&1 || true)
fallan=$(echo "$salida" | grep -c 'HALLAZGO [0-9]*: FALLA' || true)
oks=$(echo "$salida" | grep -c 'HALLAZGO [0-9]*: OK' || true)
[ "$fallan" = "8" ] && [ "$oks" = "0" ] || { echo "$salida"; echo "✗ sin el arreglo deben fallar los 8 hallazgos de la prueba (fallan $fallan, pasan $oks)"; exit 1; }
echo "✓ sin el arreglo fallan los 8 hallazgos probados en SQL (1, 2, 3, 6, 7, 9, 12, 13)"

# Hallazgo 8: ¿quién queda bloqueado cuando la señal de la empresa está tomada? Si venta_anular ya tomó la fila de la venta antes de pedir
# la señal, el orden de bloqueos es el de v2 (interbloqueo posible con ruta_guardar/abono). Con el arreglo la venta queda libre.
orden_bloqueos() {   # $1 = base; imprime "libre" o "bloqueada"
  local db="$1" E=e0000000-0000-0000-0000-0000000000b8 U=a1000000-0000-0000-0000-0000000000b8
  psqlq "$PGURL/$db" >/dev/null <<SQL
insert into auth.users(id,email) values ('$U','b8@x.com');
insert into public.empresas(id,nombre) values ('$E','Bloqueos');
insert into public.membresias(empresa_id,usuario_id,rol) values ('$E','$U','dueno');
insert into public.clientes(empresa_id,id) values ('$E','c8000000-0000-0000-0000-0000000000b8');
insert into public.productos(empresa_id,id) values ('$E','b8000000-0000-0000-0000-0000000000b8');
insert into public.variantes(empresa_id,id,producto_id) values ('$E','d8000000-0000-0000-0000-0000000000b8','b8000000-0000-0000-0000-0000000000b8');
SQL
  psqlq "$PGURL/$db" >/dev/null <<SQL
set role authenticated; select set_config('request.jwt.claim.sub','$U',false);
select public.routero_venta_confirmar('$E','0f800000-0000-0000-0000-0000000000b8', jsonb_build_object('id','e1800000-0000-0000-0000-0000000000b8','cliente_id','c8000000-0000-0000-0000-0000000000b8',
  'lineas', jsonb_build_array(jsonb_build_object('id','1a800000-0000-0000-0000-0000000000b8','variante_id','d8000000-0000-0000-0000-0000000000b8','cantidad',1,'precio_centavos',100)),
  'pago', jsonb_build_object('id','a3800000-0000-0000-0000-0000000000b8','monto_centavos',50))) \gset
SQL
  # S1 toma la señal y la sostiene; S2 (anular) debe quedar esperando; la sonda intenta tomar la fila de la venta sin esperar
  ( psql -X -q -v ON_ERROR_STOP=1 "$PGURL/$db" -c "begin" -c "select 1 from public.routero_senal where empresa_id='$E' for update" -c "select pg_sleep(5)" -c "rollback" >/dev/null 2>&1 ) &
  local s1=$!; sleep 1
  ( psql -X -q "$PGURL/$db" >/dev/null 2>&1 <<SQL
set role authenticated; select set_config('request.jwt.claim.sub','$U',false); set lock_timeout = '3500ms';
select public.routero_venta_anular('$E','0b800000-0000-0000-0000-0000000000b8','e1800000-0000-0000-0000-0000000000b8','prueba de orden de bloqueos');
SQL
  ) &
  local s2=$!
  for i in $(seq 1 30); do
    esp=$(psql -X -q -t -A "$PGURL/$db" -c "select count(*) from pg_stat_activity where wait_event_type = 'Lock' and query like '%routero_venta_anular%'")
    [ "$esp" -ge 1 ] && break; sleep 0.2
  done
  [ "$esp" -ge 1 ] || { echo "no se pudo observar la espera"; wait $s1 $s2; return 1; }
  if psql -X -q -t -A "$PGURL/$db" -c "set lock_timeout='500ms'" -c "select 1 from public.ventas where id='e1800000-0000-0000-0000-0000000000b8' for update nowait" >/dev/null 2>&1; then echo libre; else echo bloqueada; fi
  wait $s1 $s2 || true
}
r=$(orden_bloqueos lp_hallazgos)
[ "$r" = "bloqueada" ] || { echo "✗ antes del arreglo venta_anular debía tomar la venta antes que la señal (orden de v2): $r"; exit 1; }
echo "✓ hallazgo 8 sin el arreglo: venta_anular toma la venta ANTES que la señal (orden opuesto al de ruta_guardar)"

echo "== Routero con perfiles (20261119): regresión de las pruebas anteriores + hallazgos + perfiles"
boot lp_perfiles
for m in supabase/migrations/20261116*.sql supabase/migrations/20261118*.sql supabase/migrations/20261119*.sql; do psqlq "$PGURL/lp_perfiles" -f "$m"; done
psqlq "$PGURL/lp_perfiles" -f routero-v1/pruebas_fotos_storage.sql
psqlq "$PGURL/lp_perfiles" -f routero-v1/pruebas_legal.sql
psqlq "$PGURL/lp_perfiles" -f routero-v1/pruebas_v2.sql
psqlq "$PGURL/lp_perfiles" -f routero-v1/pruebas_catalogo_chofer.sql
psqlq "$PGURL/lp_perfiles" -f routero-v1/pruebas_despacho_abonos.sql
echo "✓ regresión (v2, catálogo/chofer, abonos del despacho) sobre la base con perfiles"
psqlq "$PGURL/lp_perfiles" -f routero-v1/pruebas_perfiles.sql
echo "✓ perfiles: plantillas, permisos cruzados, editor, no auto-escalarse, siempre un gestor, alcance de ventas (3 zonas horarias), precio bajo lista, opciones de empresa, propagación, grants"
salida=$(psql -X -q "$PGURL/lp_perfiles" -f routero-v1/pruebas_hallazgos.sql 2>&1) || { echo "$salida"; echo "✗ hallazgos con el arreglo"; exit 1; }
echo "$salida" | grep -c 'HALLAZGO [0-9]*: OK' | grep -qx 8 || { echo "$salida"; echo "✗ deben pasar los 8 hallazgos"; exit 1; }
echo "✓ con el arreglo pasan los 8 hallazgos probados en SQL"
r=$(orden_bloqueos lp_perfiles)
[ "$r" = "libre" ] || { echo "✗ con el arreglo venta_anular debe pedir la señal ANTES que la venta: $r"; exit 1; }
echo "✓ hallazgo 8: venta_anular y ruta_guardar piden primero la fila de routero_senal (mismo orden: sin interbloqueo)"

echo "== Routero con personalización (20261120): perfiles en regresión + pruebas de la personalización por empresa"
boot lp_pers
for m in supabase/migrations/20261116*.sql supabase/migrations/20261118*.sql supabase/migrations/20261119*.sql supabase/migrations/20261120*.sql supabase/migrations/20261121*.sql supabase/migrations/20261123*.sql supabase/migrations/20261125*.sql; do psqlq "$PGURL/lp_pers" -f "$m"; done
psqlq "$PGURL/lp_pers" -f routero-v1/pruebas_perfiles.sql
psqlq "$PGURL/lp_pers" -f routero-v1/pruebas_personalizacion.sql
psqlq "$PGURL/lp_pers" -f routero-v1/pruebas_precio_especial.sql
echo "✓ personalización: solo config:empresa guarda, validación estricta (claves, tipos, valores, tamaño), versión, aislamiento entre empresas, mis_membresias, sin escritura directa, permisos de las funciones"
psqlq "$PGURL/lp_pers" -f routero-v1/pruebas_importar_piloto.sql
echo "✓ traer datos del piloto: categoría del producto (forma, permisos, tamaños, aislamiento, funciones cerradas)"
PLANTILLAS_PGURL="$PGURL/lp_pers" node pruebas/prueba_plantillas_sql.js
psqlq "$PGURL/lp_pers" -f routero-v1/pruebas_personalizacion_ruta.sql
psqlq "$PGURL/lp_pers" -f routero-v1/pruebas_campos.sql
psqlq "$PGURL/lp_pers" -f routero-v1/pruebas_campos_identidad.sql
echo "✓ campos personalizados (20261123000500 y 20261123000600: los de productos exigen además catalogo:editar): la definición viaja en la personalización (solo config:empresa, validación estricta), los valores en datos.campos de clientes y productos (clientes:editar / catalogo:editar, claves, tipos y tamaños), sin perder valores al editar otro campo, funciones cerradas"
psqlq "$PGURL/lp_pers" -f routero-v1/pruebas_panel.sql
psqlq "$PGURL/lp_pers" -f routero-v1/pruebas_bases.sql
echo "✓ bases (20261121000500): alta/edición con versión e idempotencia, validación estricta, una predeterminada por tipo, permisos y aislamiento, camiones con base de salida/estacionamiento, RLS y cambios_desde (el chofer solo recibe los camiones de sus rutas), funciones cerradas, cascada"
psqlq "$PGURL/lp_pers" -f routero-v1/pruebas_eliminar_cuenta.sql
psqlq "$PGURL/lp_pers" -f routero-v1/pruebas_suscripciones.sql
psqlq "$PGURL/lp_pers" -f routero-v1/pruebas_facturacion.sql
psqlq "$PGURL/lp_pers" -f routero-v1/pruebas_stripe.sql
psqlq "$PGURL/lp_pers" -f routero-v1/pruebas_oferta.sql
echo "✓ oferta de clientes nuevos (20261125000300): apagada por defecto; solo Distribución mensual (anual, fundador y Esencial se rechazan con 22023); el servidor decide la elegibilidad (sin pagos ni suscripción de Stripe, sin huellas); el primer pago con oferta=nuevo gasta la oferta (empresa, creador y correo normalizado; sobrevive a eliminar la empresa; idempotente); el operador la enciende solo con un precio válido; tabla cerrada"
echo "✓ cobro con Stripe (20261125000100 y 000200): precios nuevos y planes de fundador ocultos; apagado no deja crear checkout; consentimiento, permiso, plan propio, personas adicionales y precios de Stripe exigidos; webhook solo service role, idempotente, activa con invoice.paid (pago registrado una vez), cliente ajeno ignorado, cancelación a solo lectura; el operador guarda los campos nuevos"
psqlq "$PGURL/lp_pers" -f routero-v1/pruebas_entrega_evidencia.sql
psqlq "$PGURL/lp_pers" -f routero-v1/pruebas_seguridad.sql
echo "✓ seguridad (20261123000100): la numeración respeta el solo lectura del plan, service_role sigue pudiendo, ninguna RPC con p_empresa responde a un ajeno"
psqlq "$PGURL/lp_pers" -f routero-v1/pruebas_prueba_unica.sql
echo "✓ una sola prueba gratis (20261123000300): una por cuenta de por vida (aunque borre la empresa), máximo 2 por IP cada 180 días (solo huellas con sal), sin cabecera o sin sal no se bloquea, el dueño no se la salta, el operador sí concede, eliminar empresa/cuenta no borra el registro"
psqlq "$PGURL/lp_pers" -f routero-v1/pruebas_seguridad_2.sql
echo "✓ seguridad 2 (20261123000800): perfiles:editar no equivale a dueño (subconjunto de los propios permisos; el creador y el perfil Dueño sí pueden todo), la prueba gratis también se recuerda por correo normalizado (Gmail sin puntos/+etiqueta) y sobrevive a eliminar la cuenta, ip_cliente prefiere cf-connecting-ip, la marca se valida (tipos, largos, < >, logo data:image o https), tope de 5 empresas por creador"
psqlq "$PGURL/lp_pers" -f routero-v1/pruebas_seguridad_3.sql
echo "✓ seguridad 3 (20261123000900): el perfil Dueño solo lo toca el dueño (aunque otro perfil cubra sus permisos), aceptar invitación revisa a quien invitó, +etiqueta fuera en todos los correos, ip_cliente usa el último x-forwarded-for y falla cerrado (cubo desconocida), marca con sitioWeb/email/teléfono válidos"
echo "✓ eliminación: propietario, último gestor, aislamiento, Storage/Auth, reintentos y retención"
echo "✓ panel: permisos, aislamiento, periodos, cobros, rutas y módulos"
echo "✓ personalización de la ruta del chofer (20261121000100): vistas.ruta (modo lista/zona y cinco campos booleanos) se acepta y se guarda; modos, campos, claves y tipos inválidos se rechazan con 22023 sin cambiar la versión; la plantilla sigue validándose"

echo "== Hallazgos 10 y 11: base v1 CON datos y permisos por defecto de Supabase, luego v2 y 20261119"
boot lp_backfill
psqlq "$PGURL/lp_backfill" -c "alter default privileges grant all on tables to anon, authenticated" -c "alter default privileges grant execute on functions to anon, authenticated"
psqlq "$PGURL/lp_backfill" -f supabase/migrations/20261116000100_routero_v1.sql -f supabase/migrations/20261116000200_routero_login.sql
psqlq "$PGURL/lp_backfill" <<'SQL'
insert into auth.users(id,email) values ('a1000000-0000-0000-0000-0000000000f1','f1@x.com');
insert into public.empresas(id,nombre) values ('e0000000-0000-0000-0000-0000000000f1','Con datos v1');
insert into public.membresias(empresa_id,usuario_id,rol) values ('e0000000-0000-0000-0000-0000000000f1','a1000000-0000-0000-0000-0000000000f1','dueno');
insert into public.clientes(empresa_id,id) values ('e0000000-0000-0000-0000-0000000000f1','c1000000-0000-0000-0000-0000000000f1');
insert into public.productos(empresa_id,id) values ('e0000000-0000-0000-0000-0000000000f1','b1000000-0000-0000-0000-0000000000f1');
insert into public.variantes(empresa_id,id,producto_id) values ('e0000000-0000-0000-0000-0000000000f1','d1000000-0000-0000-0000-0000000000f1','b1000000-0000-0000-0000-0000000000f1');
insert into public.ventas(empresa_id,id,cliente_id) values ('e0000000-0000-0000-0000-0000000000f1','e1000000-0000-0000-0000-0000000000f1','c1000000-0000-0000-0000-0000000000f1');
insert into public.lineas_venta(empresa_id,id,venta_id,variante_id,cantidad,precio_centavos) values
  ('e0000000-0000-0000-0000-0000000000f1','1a000000-0000-0000-0000-0000000000f1','e1000000-0000-0000-0000-0000000000f1','d1000000-0000-0000-0000-0000000000f1',3,1000),
  ('e0000000-0000-0000-0000-0000000000f1','1a000000-0000-0000-0000-0000000000f2','e1000000-0000-0000-0000-0000000000f1','d1000000-0000-0000-0000-0000000000f1',2,2500);
insert into public.pagos(empresa_id,id,venta_id,monto_centavos) values ('e0000000-0000-0000-0000-0000000000f1','a2000000-0000-0000-0000-0000000000f1','e1000000-0000-0000-0000-0000000000f1',3000);
SQL
psqlq "$PGURL/lp_backfill" -f supabase/migrations/20261118000100_routero_v2.sql -f supabase/migrations/20261118000200_routero_catalogo_chofer.sql \
  -f supabase/migrations/20261118000300_despacho_vende.sql -f supabase/migrations/20261118000400_despacho_abonos.sql
antes=$(psqlq -t -A "$PGURL/lp_backfill" -c "select total_centavos || '/' || pagado_centavos from public.ventas where id='e1000000-0000-0000-0000-0000000000f1'")
priv_antes=$(psqlq -t -A "$PGURL/lp_backfill" -c "select count(*) from information_schema.tables t where t.table_schema='routero_private' and has_table_privilege('authenticated', t.table_schema||'.'||t.table_name, 'select')")
[ "$antes" = "0/0" ] || { echo "✗ la base de partida debía quedar con total 0 tras v2 (hallazgo 10): $antes"; exit 1; }
[ "$priv_antes" -gt 0 ] || { echo "✗ la base de partida debía dejar tablas de routero_private abiertas a authenticated (hallazgo 11)"; exit 1; }
echo "✓ sin el arreglo: v2 sobre v1 con datos deja total/pagado en $antes y $priv_antes tablas privadas abiertas a authenticated"
psqlq "$PGURL/lp_backfill" -f supabase/migrations/20261119000100_routero_perfiles.sql
despues=$(psqlq -t -A "$PGURL/lp_backfill" -c "select total_centavos || '/' || pagado_centavos || '/' || subtotal_centavos from public.ventas where id='e1000000-0000-0000-0000-0000000000f1'")
[ "$despues" = "8000/3000/8000" ] || { echo "✗ backfill de totales: $despues (esperado 8000/3000/8000)"; exit 1; }
priv=$(psqlq -t -A "$PGURL/lp_backfill" -c "select count(*) from information_schema.tables t where t.table_schema='routero_private' and (has_table_privilege('authenticated', t.table_schema||'.'||t.table_name, 'select') or has_table_privilege('anon', t.table_schema||'.'||t.table_name, 'select') or has_table_privilege('authenticated', t.table_schema||'.'||t.table_name, 'insert'))")
[ "$priv" = "0" ] || { echo "✗ quedan $priv tablas de routero_private accesibles"; exit 1; }
fn=$(psqlq -t -A "$PGURL/lp_backfill" -c "select count(*) from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='routero_private' and has_function_privilege('anon', p.oid, 'execute')")
[ "$fn" = "0" ] || { echo "✗ anon ejecuta $fn funciones de routero_private"; exit 1; }
# el backfill es idempotente: reaplicar la parte de totales no cambia nada
psqlq "$PGURL/lp_backfill" -c "update public.ventas set total_centavos = total_centavos"
echo "✓ hallazgos 10 y 11: la migración recalcula totales (8000/3000) y deja routero_private cerrado a anon/authenticated aunque la base tuviera permisos por defecto abiertos"

echo "== Routero v2: concurrencia real (sesiones psql en paralelo sobre la misma empresa)"
psqlq "$PGURL/lp_v2" <<'SQL'
insert into auth.users(id,email) values ('a1000000-0000-0000-0000-0000000000c1','conc@x.com');
insert into public.empresas(id,nombre) values ('e0000000-0000-0000-0000-0000000000c1','Concurrencia');
insert into public.membresias(empresa_id,usuario_id,rol) values ('e0000000-0000-0000-0000-0000000000c1','a1000000-0000-0000-0000-0000000000c1','dueno');
insert into public.clientes(empresa_id,id) values ('e0000000-0000-0000-0000-0000000000c1','c1000000-0000-0000-0000-0000000000c1');
insert into public.productos(empresa_id,id) values ('e0000000-0000-0000-0000-0000000000c1','b1000000-0000-0000-0000-0000000000c1');
insert into public.variantes(empresa_id,id,producto_id) values ('e0000000-0000-0000-0000-0000000000c1','d1000000-0000-0000-0000-0000000000c1','b1000000-0000-0000-0000-0000000000c1');
SQL
# $1 = op_id, $2 = id de la venta, $3 = id de la línea
conc_venta() {
  psql -v ON_ERROR_STOP=1 -q -X -t -A "$PGURL/lp_v2" <<SQL >/dev/null
set role authenticated;
select set_config('request.jwt.claim.sub','a1000000-0000-0000-0000-0000000000c1',false);
select public.routero_venta_confirmar('e0000000-0000-0000-0000-0000000000c1', '$1',
  jsonb_build_object('id','$2','cliente_id','c1000000-0000-0000-0000-0000000000c1',
    'lineas', jsonb_build_array(jsonb_build_object('id','$3','variante_id','d1000000-0000-0000-0000-0000000000c1','cantidad',1,'precio_centavos',100)),
    'pago', jsonb_build_object('id','$3','monto_centavos',50)));
SQL
}
for i in 1 2 3 4 5 6 7 8; do
  conc_venta "0f00000$i-0000-0000-0000-000000000000" "e100000$i-0000-0000-0000-000000000000" "1a00000$i-0000-0000-0000-000000000000" &
done
wait
# el mismo op_id lanzado 4 veces a la vez debe crear una sola venta
for i in 1 2 3 4; do conc_venta "0f0000ff-0000-0000-0000-000000000000" "e10000ff-0000-0000-0000-000000000000" "1a0000ff-0000-0000-0000-000000000000" & done
wait
resultado=$(psqlq -t -A "$PGURL/lp_v2" -c "select count(*)||'/'||count(distinct ticket)||'/'||min(ticket)||'-'||max(ticket) from public.ventas where empresa_id='e0000000-0000-0000-0000-0000000000c1'")
recibos=$(psqlq -t -A "$PGURL/lp_v2" -c "select count(*)||'/'||count(distinct recibo)||'/'||min(recibo)||'-'||max(recibo) from public.pagos where empresa_id='e0000000-0000-0000-0000-0000000000c1'")
[ "$resultado" = "9/9/1-9" ] || { echo "✗ tickets concurrentes: $resultado (esperado 9/9/1-9)"; exit 1; }
[ "$recibos" = "9/9/1-9" ] || { echo "✗ recibos concurrentes: $recibos (esperado 9/9/1-9)"; exit 1; }
revs=$(psqlq -t -A "$PGURL/lp_v2" -c "select count(*)=count(distinct revision) from public.movimientos where empresa_id='e0000000-0000-0000-0000-0000000000c1'")
[ "$revs" = "t" ] || { echo "✗ revisiones repetidas bajo concurrencia"; exit 1; }
echo "✓ concurrencia: 9 ventas (8 distintas + 1 op repetido 4 veces) -> tickets 1-9 y recibos 1-9 sin repetir"

echo "== Routero v2: el cliente real (js/01-almacen.js + js/04-sync-entidad.js) contra estas mismas RPC"
# crea y borra su propia base (lp_sync_entidad_<pid>); necesita Node 20 o más nuevo
node pruebas/prueba_sync_entidad_pg.js

echo "== Bases: el cliente real sincroniza bases y asignaciones de camión entre dispositivos (y otra empresa no las ve)"
node pruebas/prueba_bases_pg.js

