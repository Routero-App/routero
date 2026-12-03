-- Routero: Supabase performance advisor finding auth_rls_initplan.
--   Policy evidencia_propia on public.legal_aceptaciones (FOR SELECT, USING only, no WITH CHECK) called auth.uid() directly, so
--   Postgres re-evaluated it for every row. Wrapping it in a scalar subselect makes the planner evaluate it once per statement (InitPlan).
--   Same semantics (a user reads only their own rows); performance only.
-- Test: supabase/pruebas/pruebas_rls_initplan.sql.

alter policy "evidencia_propia" on public.legal_aceptaciones using ((select auth.uid()) = usuario_id);
