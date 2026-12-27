-- Whoever proves the mailbox owns the account, not whoever typed the address first.
-- Sign-up accepts any email address, so someone could register another person's address with a password of their own and wait: when the
-- real owner confirmed that email, the first password kept working (Supabase Auth keeps it, and signing up again doesn't replace it).
-- Here, the moment an email goes from unconfirmed to confirmed, the password written before that moment stops working.
-- The person who opened the link chooses theirs on the next screen (app/public/js/15-login.js, pNewPassword), or later with
-- "Forgot my password"; that screen also replaces the name. There are no sessions to close: Supabase Auth gives none before the email is confirmed.
-- Accounts already confirmed are not touched. Tests: supabase/tests/test_password_after_email.sql and, on the real Auth server,
-- `bash supabase/tests/load/signup.sh paths`.

create function routero_private.clave_tras_confirmar() returns trigger language plpgsql set search_path to '' as $$
begin
  new.encrypted_password := '';
  return new;
end $$;
revoke all on function routero_private.clave_tras_confirmar() from public;

create trigger routero_clave_tras_confirmar before update on auth.users for each row
  when (old.email_confirmed_at is null and new.email_confirmed_at is not null)
  execute function routero_private.clave_tras_confirmar();
