-- A password written before the mailbox was proven stops working when the email is confirmed (migration 20261227000100).
do $$
declare
  u uuid := 'a1000000-0000-0000-0000-0000002712a1'; r record;
begin
  begin
    insert into auth.users(id, email, email_confirmed_at, encrypted_password, raw_user_meta_data)
      values (u, 'propia@x.com', null, 'hash-de-otra-persona', '{"nombre": "Otra persona", "routero_legal": {"id": 1}}');

    -- something else changes while unconfirmed: nothing is erased
    update auth.users set raw_user_meta_data = raw_user_meta_data || '{"x": 1}' where id = u;
    select * into r from auth.users where id = u;
    if r.encrypted_password <> 'hash-de-otra-persona' then raise exception 'the password was erased before confirming'; end if;

    update auth.users set email_confirmed_at = now() where id = u;
    select * into r from auth.users where id = u;
    if r.encrypted_password <> '' then raise exception 'the first password survived the confirmation'; end if;
    if not r.raw_user_meta_data ? 'routero_legal' then raise exception 'the rest of the metadata was lost'; end if;

    -- a confirmed account keeps the password its owner chose, whatever changes later
    update auth.users set encrypted_password = 'hash-de-la-duena', raw_user_meta_data = '{"nombre": "Duena"}' where id = u;
    update auth.users set email_confirmed_at = now() + interval '1 day' where id = u;
    select * into r from auth.users where id = u;
    if r.encrypted_password <> 'hash-de-la-duena' or r.raw_user_meta_data ->> 'nombre' <> 'Duena' then
      raise exception 'a confirmed account was touched';
    end if;

    raise exception using errcode = 'P0001', message = 'rollback-sentinel';
  exception when sqlstate 'P0001' then
    if sqlerrm <> 'rollback-sentinel' then raise; end if;
  end;
end
$$;
