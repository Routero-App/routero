-- Routero: one live-update message per operation instead of one per row (approved by Matias, 2026-12-25).
-- Why: every row a sale writes took its revision with its own UPDATE of public.routero_senal, and each of those UPDATEs is a
-- Realtime message to every device of the company: 7 to 19 per sale, about 85 % of the server's work with 1,000 people at once
-- (supabase/tests/load/RESULTS.md, phase 4).
-- Now the first row of an operation moves the signal once, by a whole block of revisions, and the next rows take theirs from it.
-- Nobody can see a half-used block: the signal's row stays locked until commit, and readers go up to routero_senal.revision.
-- Revisions stay unique and increasing per company; the ones left over in a block are never used.
-- Test: supabase/tests/test_one_signal.sql.
begin;

-- 'routero.bloque' = 'company|last revision used|last revision of the block', alive only until the end of the transaction.
create or replace function routero_private.siguiente_revision(p_empresa uuid) returns bigint
language plpgsql security definer set search_path to '' as $$
declare
  c_bloque constant integer := 100;
  v_partes text[] := string_to_array(nullif(current_setting('routero.bloque', true), ''), '|');
  v_rev bigint; v_fin bigint;
begin
  if v_partes[1] = p_empresa::text and v_partes[2]::bigint < v_partes[3]::bigint then
    v_rev := v_partes[2]::bigint + 1;
    v_fin := v_partes[3]::bigint;
  else
    insert into public.routero_senal(empresa_id, revision) values (p_empresa, c_bloque)
      on conflict (empresa_id) do update set revision = public.routero_senal.revision + c_bloque
      returning revision into v_fin;
    v_rev := v_fin - c_bloque + 1;
  end if;
  perform set_config('routero.bloque', p_empresa::text || '|' || v_rev || '|' || v_fin, true);
  return v_rev;
end $$;

-- Every write operation starts here (reclamar_op), so each one opens its own block, also when several share a transaction.
create or replace function routero_private.bloquear_senal(p_empresa uuid) returns void
language plpgsql security definer set search_path to '' as $$
begin
  perform set_config('routero.bloque', '', true);
  insert into public.routero_senal(empresa_id, revision) values (p_empresa, 0) on conflict do nothing;
  perform 1 from public.routero_senal s where s.empresa_id = p_empresa for update;
end $$;

commit;
