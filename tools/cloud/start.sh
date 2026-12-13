#!/usr/bin/env bash
set -euo pipefail
source "$(dirname "$0")/environment.sh"
mkdir -p "$MANGO_CLOUD_ROOT/logs"
if [[ ! -f "$MANGO_CLOUD_ROOT/pgdata/PG_VERSION" ]]; then
    initdb -D "$MANGO_CLOUD_ROOT/pgdata" -U mango_audit --auth=trust --no-locale -E UTF8
fi
if ! pg_ctl -D "$MANGO_CLOUD_ROOT/pgdata" status >/dev/null 2>&1; then
    pg_ctl -D "$MANGO_CLOUD_ROOT/pgdata" -l "$MANGO_CLOUD_ROOT/logs/postgres.log" \
        -o "-h 127.0.0.1 -p 55432 -k $MANGO_CLOUD_ROOT" -w start
fi
# Check that port 55432 belongs to this cluster before creating any databases.
actual_data_directory=$(psql -X -h 127.0.0.1 -p 55432 -U mango_audit -d postgres -Atc 'SHOW data_directory')
[[ "$actual_data_directory" == "$MANGO_CLOUD_ROOT/pgdata" ]] || { echo 'Port 55432 belongs to a different PostgreSQL cluster' >&2; exit 1; }
for database_name in mango_audit_cloud socialnet_test cloudbox_test; do
    if [[ $(psql -X -h 127.0.0.1 -p 55432 -U mango_audit -d postgres -Atc "SELECT count(*) FROM pg_database WHERE datname='$database_name'") == 0 ]]; then
        createdb -h 127.0.0.1 -p 55432 -U mango_audit "$database_name"
    fi
done
psql -X -h 127.0.0.1 -p 55432 -U mango_audit -d postgres -c "SELECT datname FROM pg_database WHERE datname IN ('mango_audit_cloud','socialnet_test','cloudbox_test') ORDER BY datname"
