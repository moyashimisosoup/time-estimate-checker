-- Apply only to dedicated staging. No password, no LOGIN, no client access.
create role tec_archive_runtime nologin inherit nosuperuser nocreatedb nocreaterole noreplication nobypassrls connection limit 2;
grant tec_archive_gateway to tec_archive_runtime with inherit true, set false, admin false;
alter role tec_archive_runtime set search_path = pg_catalog;
alter role tec_archive_runtime set statement_timeout = '5s';
alter role tec_archive_runtime set idle_in_transaction_session_timeout = '5s';
