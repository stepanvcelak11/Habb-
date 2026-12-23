#!/usr/bin/env bash
# Vyžaduje běžící lokální Supabase: npx supabase start
set -euo pipefail
eval "$(npx --yes supabase status -o env 2>/dev/null | grep -E '^(API_URL|ANON_KEY)=')"
SUPABASE_URL="$API_URL" SUPABASE_ANON_KEY="$ANON_KEY" npx vitest run --config vitest.db.config.ts
