#!/bin/sh
set -eu
# Runtime Keycloak user is not the PostgreSQL superuser. Keycloak owns only its DB.
keycloak_password="$(cat /run/secrets/db_password)"
psql -v ON_ERROR_STOP=1 --username "$POSTGRES_USER" --dbname postgres --set=kc_password="$keycloak_password" <<'SQL'
CREATE ROLE keycloak_owner LOGIN PASSWORD :'kc_password' NOSUPERUSER NOCREATEDB NOCREATEROLE;
CREATE DATABASE mango_id OWNER keycloak_owner;
REVOKE CONNECT ON DATABASE mango_id FROM PUBLIC;
GRANT CONNECT ON DATABASE mango_id TO keycloak_owner;
SQL
