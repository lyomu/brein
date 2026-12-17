#!/bin/sh
# Creates the role the API connects as. It owns nothing, so row-level security always applies to it.
# Migrations run as the owner (POSTGRES_USER) and grant this role what it needs.
set -eu
psql -v ON_ERROR_STOP=1 --username "$POSTGRES_USER" --dbname "$POSTGRES_DB" \
  -v app_user="$DATABASE_APP_USER" -v app_password="$DATABASE_APP_PASSWORD" <<'SQL'
create role :"app_user" login password :'app_password';
SQL
