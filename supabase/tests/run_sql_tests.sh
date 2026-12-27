#!/usr/bin/env bash
# Ejecuta las pruebas SQL del catálogo contra una base LOCAL DESECHABLE.
# NUNCA lo apuntes a producción (aunque revierte la transacción, necesita
# tablas auth.* y roles de Supabase; usa una base local con el shim incluido
# o `supabase start`).
#
# Uso: DATABASE_URL=postgresql://postgres@localhost:54322/postgres ./run_sql_tests.sh
# La prueba de concurrencia escribe y borra filas de prueba (usda-98xx): solo en bases desechables.
set -euo pipefail
: "${DATABASE_URL:?Define DATABASE_URL de una base de pruebas}"
case "$DATABASE_URL" in *supabase.co*|*pooler.supabase.com*) echo "Rechazado: parece producción"; exit 2;; esac
cd "$(dirname "$0")"
psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -q -f catalog_tests.sql
psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -q -f catalog_fix_tests.sql
psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -q -f catalog_ronda2_tests.sql
./concurrency_test.sh
