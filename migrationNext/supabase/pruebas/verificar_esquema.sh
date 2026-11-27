#!/usr/bin/env bash
# Prueba de equivalencia: el esquema consolidado deja EXACTAMENTE el mismo estado que las 40 migraciones originales.
#   Uso: PGURL=postgres://usuario:clave@localhost:5432 bash supabase/pruebas/verificar_esquema.sh
# Nunca apuntar PGURL a un Supabase real: crea y borra bases desechables lp_vfy_<pid>_*.
#
# Crea 4 bases (cada una con el "boot" que simula auth/storage y los roles de Supabase):
#   A  = boot + las 40 migraciones ORIGINALES (se leen del historial de git, no de archivos del repo) + delta_llaves.sql
#   B  = boot + SOLO el archivo consolidado
#   AP/BP = lo mismo, pero con los privilegios por defecto abiertos de Supabase (grant all a anon/authenticated/service_role),
#           para probar que los revokes explícitos del consolidado dejan lo mismo que las migraciones originales.
# Luego compara (1) pg_dump completo normalizado y (2) consultas al catálogo. Termina con "✓ equivalente" y código 0 solo si todo coincide.
set -euo pipefail

# ---- rutas (se pueden re-apuntar sin tocar el cuerpo)
MIGRACION=${MIGRACION:-supabase/migrations/20261125000500_routero_esquema.sql}
DELTA=supabase/pruebas/delta_llaves.sql  # cambio de llaves primarias (empresa_id,id) -> (id) + unique (empresa_id,id), aplicado sobre las 40 originales
DIR_SQL=supabase/pruebas                 # contiene boot.sql
DIR_PRUEBAS=supabase/pruebas             # contiene storage_boot.sql
# Commit que todavía contiene las 40 migraciones originales (resultado de `git rev-parse test` al consolidar) y su carpeta de entonces.
ORIGINAL_COMMIT=f8501228f4bd957181c0efad1c80c5dc7b82e004
ORIGINAL_DIR=supabase/migrations

cd "$(dirname "$0")/../.."
: "${PGURL:?Falta PGURL (servidor PostgreSQL desechable)}"
ROOT=$(pwd)
REF=$ORIGINAL_COMMIT
git cat-file -e "$REF^{commit}" 2>/dev/null || REF=test      # si el hash no está en este clon, la rama test
git cat-file -e "$REF^{commit}" 2>/dev/null || { echo "✗ no encuentro el commit $ORIGINAL_COMMIT ni la rama test"; exit 1; }
command -v node >/dev/null || { echo "✗ hace falta node (normaliza los volcados)"; exit 1; }

T=$(mktemp -d); SUF=lp_vfy_$$
DBS="${SUF}_a ${SUF}_b ${SUF}_ap ${SUF}_bp"
psqlq() { psql -v ON_ERROR_STOP=1 -q -X "$@"; }
cleanup() { for d in $DBS; do psql -q -X "$PGURL/postgres" -c "drop database if exists $d" >/dev/null 2>&1 || true; done; rm -rf "$T"; }
trap cleanup EXIT

# ---- las 40 originales, del historial de git (nunca de archivos sueltos del repo)
mkdir "$T/orig"
git ls-tree --name-only "$REF" "$ORIGINAL_DIR/" | grep '\.sql$' | sort | while read -r f; do git show "$REF:$f" > "$T/orig/$(basename "$f")"; done
N=$(ls "$T/orig" | wc -l)
[ "$N" = 40 ] || { echo "✗ se esperaban 40 migraciones originales en $REF:$ORIGINAL_DIR y hay $N"; exit 1; }

# Roles globales de Supabase (solo se crean si faltan)
for r in anon authenticated service_role; do psqlq "$PGURL/postgres" -c "do \$\$ begin create role $r; exception when duplicate_object then null; end \$\$;"; done
# Privilegios por defecto "abiertos", como los de un proyecto Supabase nuevo
cat > "$T/defpriv.sql" <<'SQL'
alter default privileges grant all on tables to anon, authenticated, service_role;
alter default privileges grant all on sequences to anon, authenticated, service_role;
alter default privileges grant execute on functions to anon, authenticated, service_role;
SQL
boot() {   # $1 = base, $2 = "abiertos" para los privilegios por defecto de Supabase
  psqlq "$PGURL/postgres" -c "drop database if exists $1" -c "create database $1"
  grep -v '^create role' "$DIR_SQL/boot.sql" | psqlq "$PGURL/$1" 2>/dev/null
  psqlq "$PGURL/$1" -f "$DIR_PRUEBAS/storage_boot.sql"
  if [ "${2:-}" = abiertos ]; then psqlq "$PGURL/$1" -f "$T/defpriv.sql"; fi
}
aplicar_originales() { for m in "$T"/orig/*.sql; do psqlq "$PGURL/$1" -f "$m" >/dev/null; done; psqlq "$PGURL/$1" -f "$DELTA" >/dev/null; }   # 40 originales + delta de llaves

echo "== Construyendo A (40 migraciones + delta de llaves), B (consolidado), AP y BP (con privilegios por defecto abiertos)"
boot "${SUF}_a";            aplicar_originales "${SUF}_a"
boot "${SUF}_b";            psqlq "$PGURL/${SUF}_b" -f "$MIGRACION" >/dev/null
boot "${SUF}_ap" abiertos;  aplicar_originales "${SUF}_ap"
boot "${SUF}_bp" abiertos;  psqlq "$PGURL/${SUF}_bp" -f "$MIGRACION" >/dev/null

# ---- 1. volcado completo normalizado
# Normalización mínima, cada punto con su razón:
#  a) se quitan las líneas \restrict/\unrestrict: pg_dump 16.x les pone una clave aleatoria distinta en cada ejecución.
#  b) en 4 tablas, columnas que las migraciones originales GENERAN al aplicarlas (now(), gen_random_uuid(), sal aleatoria) valen
#     distinto en cada aplicación, también entre dos corridas de las propias 40 migraciones: plan_historial(id, fecha),
#     pagos(actualizado_en), legal_documentos(creado_en), secretos(valor). Se enmascaran (el resto de columnas sí se compara;
#     que existan, con la forma correcta, se comprueba abajo en el informe de catálogo).
#  c) las filas de cada bloque COPY se ordenan: el orden físico de un heap no es semántico.
#  d) dentro de cada bloque ACL se ordenan las líneas GRANT/REVOKE: el orden de los aclitem depende del historial de GRANT/REVOKE, no del estado.
cat > "$T/normalizar.js" <<'JS'
const MASK = { 'routero_private.plan_historial': ['id', 'fecha'], 'routero_private.pagos': ['actualizado_en'],
               'public.legal_documentos': ['creado_en'], 'routero_private.secretos': ['valor'] };
const lines = require('fs').readFileSync(0, 'utf8').split('\n');
const out = [];
for (let i = 0; i < lines.length; i++) {
  const l = lines[i];
  if (/^\\(un)?restrict /.test(l)) continue;                                              // a)
  const m = /^COPY (\S+) \((.*)\) FROM stdin;$/.exec(l);
  if (m) {                                                                                // b) y c)
    const cols = m[2].split(', '), mask = (MASK[m[1]] || []).map(c => cols.indexOf(c));
    const rows = [];
    for (i++; lines[i] !== '\\.'; i++) rows.push(lines[i].split('\t').map((v, k) => mask.includes(k) ? '<enmascarado>' : v).join('\t'));
    out.push(l, ...rows.sort(), '\\.'); continue;
  }
  if (/^-- Name: .*; Type: ACL;/.test(l)) {                                               // d)
    out.push(l, lines[i + 1], lines[i + 2]); i += 2;                                       // "--" y línea en blanco
    const grp = []; for (i++; lines[i] !== '' && !lines[i].startsWith('--'); i++) grp.push(lines[i]);
    out.push(...grp.sort()); i--; continue;
  }
  out.push(l);
}
process.stdout.write(out.join('\n'));
JS
volcar() { pg_dump --no-owner "$PGURL/$1" | node "$T/normalizar.js" > "$2"; }
echo "== Volcado completo (todos los esquemas, estructura y datos, con privilegios), normalizado"
volcar "${SUF}_a" "$T/a.sql"; volcar "${SUF}_b" "$T/b.sql"; volcar "${SUF}_ap" "$T/ap.sql"; volcar "${SUF}_bp" "$T/bp.sql"
[ "$(wc -l < "$T/a.sql")" -gt 5000 ] || { echo "✗ el volcado de A es sospechosamente corto"; exit 1; }
igual() {   # $1 $2 = archivos; $3 = mensaje si difieren
  if ! cmp -s "$1" "$2"; then diff "$1" "$2" > "$T/dif.txt" || true; cut -c1-220 "$T/dif.txt" | head -40 || true; echo "✗ $3"; exit 1; fi
}
igual "$T/a.sql" "$T/b.sql" "el volcado de B difiere del de A"
echo "✓ pg_dump idéntico: A = B ($(wc -l < "$T/a.sql") líneas)"
igual "$T/ap.sql" "$T/bp.sql" "el volcado de BP difiere del de AP (privilegios por defecto abiertos)"
echo "✓ pg_dump idéntico: AP = BP con privilegios por defecto abiertos de Supabase (los revokes explícitos hacen lo mismo que los originales)"

# ---- 2. informe de catálogo (por separado del volcado, para que un hueco del volcado no oculte una diferencia)
cat > "$T/catalogo.sql" <<'SQL'
\pset format unaligned
\pset tuples_only on
\pset fieldsep ' | '
\set sch '(''auth'',''storage'',''public'',''lp_private'',''routero_private'')'
select 'extensiones', string_agg(extname, ',' order by extname) from pg_extension;
select 'esquemas', nspname, coalesce((select string_agg(coalesce(nullif(a.grantee,0)::regrole::text,'PUBLIC')||':'||a.privilege_type, ',' order by 1) from aclexplode(nspacl) a),'-') from pg_namespace where nspname in :sch order by 2;
select 'funciones: cantidad', count(*) from pg_proc p join pg_namespace n on n.oid=p.pronamespace where nspname in :sch;
select 'funcion', p.oid::regprocedure::text, p.prokind, p.prosecdef, p.proleakproof, p.provolatile, p.proparallel, p.proisstrict, p.proconfig, pg_get_userbyid(p.proowner), md5(pg_get_functiondef(p.oid))
  from pg_proc p join pg_namespace n on n.oid=p.pronamespace where nspname in :sch order by 2;
select 'privilegio funcion', p.oid::regprocedure::text, r, has_function_privilege(r, p.oid, 'execute')
  from pg_proc p join pg_namespace n on n.oid=p.pronamespace, unnest(array['anon','authenticated','service_role','public']) r where nspname in :sch order by 2, 3;
select 'privilegio relacion', c.oid::regclass::text, r, pr,
  case when c.relkind='S' then has_sequence_privilege(r, c.oid, pr) else has_table_privilege(r, c.oid, pr) end
  from pg_class c join pg_namespace n on n.oid=c.relnamespace, unnest(array['anon','authenticated','service_role','public']) r,
  unnest(case when c.relkind='S' then array['USAGE','SELECT','UPDATE'] else array['SELECT','INSERT','UPDATE','DELETE','TRUNCATE','REFERENCES','TRIGGER'] end) pr
  where nspname in :sch and c.relkind in ('r','S','v','m','p') order by 2, 3, 4;
select 'privilegio columna', a.attrelid::regclass::text, a.attname, r, pr, has_column_privilege(r, a.attrelid, a.attnum, pr)
  from pg_attribute a join pg_class c on c.oid=a.attrelid join pg_namespace n on n.oid=c.relnamespace, unnest(array['anon','authenticated','service_role','public']) r,
  unnest(array['SELECT','INSERT','UPDATE','REFERENCES']) pr where nspname in :sch and c.relkind='r' and a.attnum>0 and not a.attisdropped order by 2, 3, 4, 5;
select 'acl crudo', c.oid::regclass::text, c.relkind, coalesce((select string_agg(coalesce(nullif(a.grantee,0)::regrole::text,'PUBLIC')||':'||a.privilege_type||':'||a.is_grantable||':'||pg_get_userbyid(a.grantor), ',' order by 1) from aclexplode(c.relacl) a),'-')
  from pg_class c join pg_namespace n on n.oid=c.relnamespace where nspname in :sch and c.relkind in ('r','S','v') order by 2;
select 'privilegios por defecto', defaclrole::regrole::text, defaclnamespace::regnamespace::text, defaclobjtype, defaclacl from pg_default_acl order by 2,3,4;
select 'politica', schemaname, tablename, policyname, permissive, roles, cmd, qual, with_check from pg_policies order by 2,3,4;
select 'trigger', tgrelid::regclass::text, tgname, tgenabled, tgtype, pg_get_triggerdef(oid) from pg_trigger where not tgisinternal order by 2,3;
select 'rls', c.oid::regclass::text, c.relrowsecurity, c.relforcerowsecurity, c.relreplident from pg_class c join pg_namespace n on n.oid=c.relnamespace where nspname in :sch and c.relkind='r' order by 2;
select 'columna', a.attrelid::regclass::text, a.attname, format_type(a.atttypid,a.atttypmod), a.attnotnull, a.attidentity, a.attgenerated, pg_get_expr(d.adbin,d.adrelid), a.attcollation::regcollation::text,
  row_number() over (partition by a.attrelid order by a.attnum)
  from pg_attribute a join pg_class c on c.oid=a.attrelid join pg_namespace n on n.oid=c.relnamespace left join pg_attrdef d on d.adrelid=a.attrelid and d.adnum=a.attnum
  where nspname in :sch and c.relkind='r' and a.attnum>0 and not a.attisdropped order by 2, 10;
select 'restriccion', conrelid::regclass::text, conname, contype, condeferrable, condeferred, convalidated, pg_get_constraintdef(oid) from pg_constraint where connamespace in (select oid from pg_namespace where nspname in :sch) order by 2,3;
select 'indice', schemaname, tablename, indexname, indexdef from pg_indexes where schemaname in :sch order by 2,3,4;
select 'secuencia', schemaname, sequencename, data_type, start_value, min_value, max_value, increment_by, cycle, cache_size, last_value from pg_sequences order by 2,3;
select 'comentario', d.classoid::regclass::text, case when d.classoid='pg_class'::regclass then d.objoid::regclass::text else d.objoid::text end, d.objsubid, d.description
  from pg_description d where d.objoid > 16384 order by 2, 3, 4, 5;
select 'publicacion', p.pubname, p.puballtables, p.pubinsert, p.pubupdate, p.pubdelete, p.pubtruncate, (select string_agg(schemaname||'.'||tablename||':'||coalesce(attnames::text,'*'), ',' order by 1) from pg_publication_tables t where t.pubname=p.pubname) from pg_publication p;
-- forma de lo que los originales generan (se enmascara su valor en el volcado: aquí se exige que exista y tenga la forma correcta)
select 'secretos', clave, length(valor), valor ~ '^[0-9a-f]{64}$' from routero_private.secretos order by 2;
select 'plan_historial', plan_id, antes is null, fecha is not null, id is not null, md5(despues::text) from routero_private.plan_historial order by 2, 6;
select 'pagos', id, habilitado, actualizado_en is not null from routero_private.pagos;
select 'legal_documentos', id, creado_en is not null from public.legal_documentos order by 2;
-- filas y huella del contenido de CADA tabla (sin las columnas generadas que se enmascaran arriba)
select 'contenido', s.n||'.'||s.t,
  (xpath('/row/c/text()', query_to_xml(format('select count(*) c from %I.%I', s.n, s.t), false, true, '')))[1]::text,
  (xpath('/row/m/text()', query_to_xml(format($q$select md5(coalesce(string_agg(j, '|' order by j), '')) m from (select (to_jsonb(x) - %L::text[])::text j from %I.%I x) q$q$,
     coalesce(mk.cols, '{}'), s.n, s.t), false, true, '')))[1]::text
  from (select n.nspname n, c.relname t from pg_class c join pg_namespace n on n.oid=c.relnamespace where nspname in :sch and c.relkind='r') s
  left join (values ('routero_private','plan_historial','{id,fecha}'), ('routero_private','pagos','{actualizado_en}'), ('public','legal_documentos','{creado_en}'), ('routero_private','secretos','{valor}')) mk(n,t,cols)
    on mk.n=s.n and mk.t=s.t
  order by 2;
SQL
echo "== Informe de catálogo: funciones (md5 de pg_get_functiondef), privilegios, políticas, triggers, defaults, filas..."
for d in a b ap bp; do psql -X -v ON_ERROR_STOP=1 -q "$PGURL/${SUF}_$d" -f "$T/catalogo.sql" > "$T/cat_$d.txt"; done
nfun=$(grep -c '^funcion | ' "$T/cat_a.txt"); npol=$(grep -c '^politica | ' "$T/cat_a.txt"); ntrg=$(grep -c '^trigger | ' "$T/cat_a.txt")
nfil=$(grep -c '^contenido | ' "$T/cat_a.txt"); npriv=$(grep -c '^privilegio funcion | ' "$T/cat_a.txt")
[ "$nfun" -gt 150 ] && [ "$npol" -gt 20 ] && [ "$ntrg" -gt 40 ] && [ "$nfil" -gt 40 ] || { echo "✗ el informe de A es sospechosamente corto (funciones $nfun, políticas $npol, triggers $ntrg, tablas $nfil)"; exit 1; }
for par in "a b" "ap bp"; do
  set -- $par
  igual "$T/cat_$1.txt" "$T/cat_$2.txt" "el catálogo de ${2^^} difiere del de ${1^^}"
done
echo "✓ catálogo idéntico en A/B y en AP/BP: $nfun funciones (md5 de cada pg_get_functiondef), $npriv privilegios de función (anon/authenticated/service_role/public), $npol políticas, $ntrg triggers, privilegios de tablas/columnas/secuencias/esquemas, defaults, restricciones, índices, comentarios, publicación, filas y md5 del contenido de $nfil tablas"
echo "✓ equivalente: el archivo consolidado deja el mismo estado que las 40 migraciones originales"
