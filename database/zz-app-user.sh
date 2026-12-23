#!/usr/bin/env bash
set -e
psql -v ON_ERROR_STOP=1 -U "$POSTGRES_USER" -d "$POSTGRES_DB" \
     -v app_password="${APP_DB_PASSWORD:?APP_DB_PASSWORD ausente}" <<'SQL'
CREATE ROLE wms_api LOGIN PASSWORD :'app_password' IN ROLE wms_app;
SQL