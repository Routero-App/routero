-- Routero: deleting a variant from the Supabase dashboard was blocked by its cost row.
--   routero_private.costos is owned by the variant (a cost has no meaning without it), so its foreign key now cascades on delete.
--   lineas_venta and movimientos keep NO ACTION on purpose: sales history must block deleting a variant.
-- Test: supabase/pruebas/pruebas_costos_cascade.sql.

alter table routero_private.costos drop constraint costos_empresa_id_variante_id_fkey;
alter table routero_private.costos add constraint costos_empresa_id_variante_id_fkey
  FOREIGN KEY (empresa_id, variante_id) REFERENCES public.variantes(empresa_id, id) on delete cascade;
