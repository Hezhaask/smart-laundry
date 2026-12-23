#!/usr/bin/env bash
# Recreates the local test database with the same roles Supabase uses. Needs: Postgres on $PGHOST:$PGPORT, `auth` (GoTrue) and `postgrest` in $STACK.
set -euo pipefail
HERE="$(cd "$(dirname "$0")/../.." && pwd)"; STACK="${STACK:-/opt/stack}"; export PGHOST="${PGHOST:-/tmp}" PGPORT="${PGPORT:-5433}" PGUSER=postgres
pkill -x auth 2>/dev/null || true; pkill -x postgrest 2>/dev/null || true; sleep 0.5
psql -q -c "drop database if exists laundry with (force)" ; psql -q -c "create database laundry"
export PGDATABASE=laundry
psql -q -v ON_ERROR_STOP=1 <<'SQL'
do $$ begin
  if not exists (select 1 from pg_roles where rolname='anon') then
    create role anon nologin; create role authenticated nologin; create role service_role nologin bypassrls;
    create role authenticator login noinherit password 'x'; grant anon, authenticated, service_role to authenticator;
    create role supabase_auth_admin login createrole password 'x';
  end if; end $$;
create schema auth authorization supabase_auth_admin; grant usage on schema auth to anon, authenticated, service_role;
grant create on database laundry to supabase_auth_admin;
alter role supabase_auth_admin set search_path = auth;
-- hosted Supabase historically grants everything on public to the API roles; keep that here so the migrations must lock it down
alter default privileges in schema public grant all on tables to anon, authenticated, service_role;
alter default privileges in schema public grant all on functions to anon, authenticated, service_role;
alter default privileges in schema public grant all on sequences to anon, authenticated, service_role;
SQL
export JWT_SECRET="local-test-secret-local-test-secret-1234"
export GOTRUE_JWT_SECRET=$JWT_SECRET GOTRUE_JWT_EXP=3600 GOTRUE_JWT_AUD=authenticated GOTRUE_JWT_DEFAULT_GROUP_NAME=authenticated GOTRUE_JWT_ADMIN_ROLES=service_role
export GOTRUE_DB_DRIVER=postgres DATABASE_URL="postgres://supabase_auth_admin:x@localhost:$PGPORT/laundry" API_EXTERNAL_URL=http://localhost:54321/auth/v1 GOTRUE_SITE_URL=http://localhost:4173
export GOTRUE_API_HOST=127.0.0.1 PORT=9999 GOTRUE_DISABLE_SIGNUP=true GOTRUE_EXTERNAL_EMAIL_ENABLED=true GOTRUE_MAILER_AUTOCONFIRM=true GOTRUE_LOG_LEVEL=error GOTRUE_RATE_LIMIT_TOKEN_REFRESH=10000 GOTRUE_RATE_LIMIT_HEADER= GOTRUE_PASSWORD_MIN_LENGTH=8 GOTRUE_DB_MIGRATIONS_PATH=$STACK/migrations
(cd $STACK && ./auth migrate >/tmp/gotrue-migrate.log 2>&1) || { tail -5 /tmp/gotrue-migrate.log; exit 1; }
psql -q -v ON_ERROR_STOP=1 -c "create or replace function auth.uid() returns uuid language sql stable as \$\$ select coalesce(nullif(current_setting('request.jwt.claim.sub', true), ''), (nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'sub'))::uuid \$\$; grant execute on function auth.uid() to public;"
for f in "$HERE"/supabase/migrations/*.sql; do psql -q -v ON_ERROR_STOP=1 -1 -f "$f"; done
(cd $STACK && nohup ./auth serve >/tmp/gotrue.log 2>&1 &)
PGRST_DB_URI="postgres://authenticator:x@localhost:$PGPORT/laundry" PGRST_DB_SCHEMAS=public PGRST_DB_ANON_ROLE=anon PGRST_JWT_SECRET=$JWT_SECRET PGRST_SERVER_PORT=3001 PGRST_LOG_LEVEL=error nohup $STACK/postgrest >/tmp/pgrst.log 2>&1 &
sleep 2; echo "stack ready"
