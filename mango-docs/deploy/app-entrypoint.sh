#!/bin/sh
set -eu
db_password=$(cat /run/secrets/pg_password)
export CB_DATABASE_URL="postgres://mangodocs:${db_password}@db:5432/mangodocs?sslmode=disable"
export CB_SECRET="$(cat /run/secrets/app_secret)"
export CB_DOCS_JWT_SECRET="$(cat /run/secrets/office_jwt)"
mkdir -p /data/blobs /data/tmp
exec /usr/local/bin/mango-docs "$@"
