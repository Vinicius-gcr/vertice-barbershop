-- 006_privilege_hardening.sql
-- As migrações 001 a 005 revogaram EXECUTE das funções de negócio (auth, booking,
-- fidelidade), mas as auxiliares e as funções de trigger ficaram com o padrão do
-- PostgreSQL: qualquer papel pode chamá-las. Oito delas são SECURITY DEFINER, ou
-- seja, rodariam com os privilégios do dono fora do contexto da aplicação.
--
-- Trigger não precisa de EXECUTE por quem executa o DML, e as policies chamam as
-- auxiliares como vertice_app, então o acesso continua garantido para o runtime e
-- fecha para qualquer outro papel que venha a existir no banco.

-- Auxiliares usadas pelas policies de RLS.
revoke all on function app_role() from public;
revoke all on function app_user_id() from public;
revoke all on function app_user_role() from public;
revoke all on function app_barber_id() from public;
revoke all on function app_client_id() from public;
revoke all on function normalize_digits(text) from public;

-- Funções de trigger: guards de escrita e carimbo de atualização.
revoke all on function set_updated_at() from public;
revoke all on function appointments_prepare() from public;
revoke all on function appointments_barber_guard() from public;
revoke all on function appointment_reviews_guard() from public;
revoke all on function barbers_self_guard() from public;
revoke all on function barber_services_guard() from public;
revoke all on function barber_gallery_guard() from public;
revoke all on function schedule_change_requests_guard() from public;

grant execute on function app_role() to vertice_app;
grant execute on function app_user_id() to vertice_app;
grant execute on function app_user_role() to vertice_app;
grant execute on function app_barber_id() to vertice_app;
grant execute on function app_client_id() to vertice_app;
grant execute on function normalize_digits(text) to vertice_app;
grant execute on function set_updated_at() to vertice_app;
grant execute on function appointments_prepare() to vertice_app;
grant execute on function appointments_barber_guard() to vertice_app;
grant execute on function appointment_reviews_guard() to vertice_app;
grant execute on function barbers_self_guard() to vertice_app;
grant execute on function barber_services_guard() to vertice_app;
grant execute on function barber_gallery_guard() to vertice_app;
grant execute on function schedule_change_requests_guard() to vertice_app;
