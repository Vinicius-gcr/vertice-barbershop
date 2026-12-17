-- Revogação de sessões na troca de senha dentro da conta.
-- O fluxo de redefinição por e-mail já encerra as sessões (002), mas trocar a senha estando
-- logado mantinha as demais sessões ativas por até 7 dias. Se p_keep_session_id for nulo,
-- todas as sessões do usuário são encerradas.

create or replace function auth_revoke_other_sessions(p_user_id uuid, p_keep_session_id uuid)
returns integer
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_removed integer;
begin
  delete from sessions where user_id = p_user_id and id is distinct from p_keep_session_id;
  get diagnostics v_removed = row_count;
  return v_removed;
end $$;

revoke all on function auth_revoke_other_sessions(uuid, uuid) from public;
grant execute on function auth_revoke_other_sessions(uuid, uuid) to vertice_app;
