#!/bin/sh
set -eu
# Runtime Keycloak user is not the PostgreSQL superuser. Keycloak owns only its DB.
export KC_INIT_PASSWORD="$(cat /run/secrets/db_password)"
psql -v ON_ERROR_STOP=1 --username "$POSTGRES_USER" --dbname postgres <<'SQL'
\getenv kc_password KC_INIT_PASSWORD
SET password_encryption='scram-sha-256';
CREATE ROLE keycloak_owner LOGIN PASSWORD :'kc_password' NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS;
CREATE DATABASE mango_id OWNER keycloak_owner;
REVOKE ALL PRIVILEGES ON DATABASE mango_id FROM PUBLIC;
GRANT CONNECT ON DATABASE mango_id TO keycloak_owner;
\connect mango_id
REVOKE CREATE ON SCHEMA public FROM PUBLIC;
SQL
unset KC_INIT_PASSWORD
