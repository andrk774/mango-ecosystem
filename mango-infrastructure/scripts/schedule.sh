#!/bin/sh
# Print cron entries only. Run from the deployment checkout, after reviewing the paths.
set -eu
here=$(CDPATH='' cd -- "$(dirname -- "$0")" && pwd)
case "$here" in *"'"*|*%*) printf 'Use a path without quotes or %%\n' >&2; exit 1;; esac
printf '%s\n' "PATH=/usr/local/bin:/usr/bin:/bin" \
  "* * * * * /usr/bin/flock -n '$here/../.runtime/watch.lock' /usr/bin/python3 '$here/ops.py' monitor" \
  "20 2 * * * /usr/bin/flock -n '$here/../.runtime/copy.lock' /usr/bin/python3 '$here/ops.py' backup" \
  "20 14 * * * /usr/bin/flock -n '$here/../.runtime/copy.lock' /usr/bin/python3 '$here/ops.py' verify"
