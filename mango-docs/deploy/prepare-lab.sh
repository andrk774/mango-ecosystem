#!/bin/sh
set -eu
test "$(pwd)" = /opt/mango-docs-lab
umask 077
mkdir -p private bin data/blobs data/tmp
for name in pg_password office_jwt app_secret; do
  if test ! -s "private/$name"; then openssl rand -hex 32 > "private/$name"; fi
done
chmod 700 private
chmod 600 private/*
# The application runs without root; bind-mounted secrets are readable by it.
chown -R 1000:1000 data
chown 1000:1000 private/pg_password private/office_jwt private/app_secret
chmod 755 app-entrypoint.sh office-entrypoint.sh
install -m 644 mango-docs-lab-relay.service /etc/systemd/system/mango-docs-lab-relay.service
systemctl daemon-reload
systemctl enable --now mango-docs-lab-relay.service
docker compose -f compose.lab.yml config --quiet
docker compose -f compose.lab.yml up -d db office
