#!/bin/sh
# Creates the roles the API connects as. They own nothing, so row-level security always applies to them:
# one for the product, and one for the platform console, which never sees workspace content (ADR 0041).
# Migrations run as the owner (POSTGRES_USER) and grant these roles what they need.
set -eu
psql -v ON_ERROR_STOP=1 --username "$POSTGRES_USER" --dbname "$POSTGRES_DB" \
  -v app_user="$DATABASE_APP_USER" -v app_password="$DATABASE_APP_PASSWORD" \
  -v platform_user="$DATABASE_PLATFORM_USER" -v platform_password="$DATABASE_PLATFORM_PASSWORD" <<'SQL'
create role :"app_user" login password :'app_password';
create role :"platform_user" login password :'platform_password';
SQL
