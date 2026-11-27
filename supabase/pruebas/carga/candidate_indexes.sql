-- SUPERSEDED on 2026-11-27: both indexes are in supabase/migrations/20261127000100_routero_sondeo_ligero.sql (with the schema's own names).
-- CANDIDATE INDEXES, measured in the load-test scratch database only (NOT a migration).
-- routero_cambios_desde, sellers (scope propias_dia/propias): CTE "sv" filters ventas by creada_por (+ day) -> no index, it read
-- every sale of the company on every poll. Drivers: CTE "par" joins rutas by chofer_id -> no index on rutas(chofer_id).
create index if not exists carga_cand_ventas_creador on public.ventas (empresa_id, creada_por, creada_en);
create index if not exists carga_cand_rutas_chofer on public.rutas (empresa_id, chofer_id);
