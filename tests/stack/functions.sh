#!/usr/bin/env bash
# Runs the edge functions under Deno, with a mock of Meta's Graph API on :8200.
export DENO_NO_PACKAGE_JSON=1 # the functions do not use the app's package.json
cd "$(dirname "$0")/../.."; pkill -f 'functions/.*/index.ts' ; pkill -f mock-graph.mjs; sleep 0.3
export SUPABASE_URL=http://localhost:54321 SUPABASE_SERVICE_ROLE_KEY="$(node -e "import('./tests/lib.mjs').then(m=>console.log(m.SERVICE))")"
export WHATSAPP_API_URL=http://localhost:8200 WHATSAPP_TOKEN=test-token WHATSAPP_PHONE_NUMBER_ID=111 WHATSAPP_APP_SECRET=app-secret WHATSAPP_VERIFY_TOKEN=verify-me CRON_SECRET=cron-secret
nohup node tests/stack/mock-graph.mjs >/tmp/graph.log 2>&1 &
# Install Deno and the function dependencies once first: four cold starts at the same time break each other.
for f in admin-users whatsapp-send dispatch whatsapp-webhook; do npx -y deno cache --no-lock --node-modules-dir=none supabase/functions/$f/index.ts >/dev/null 2>&1 || { echo "could not load $f"; exit 1; }; done
i=8101; for f in admin-users whatsapp-send dispatch whatsapp-webhook; do PORT=$i nohup npx -y deno run -A --no-lock --node-modules-dir=none supabase/functions/$f/index.ts >/tmp/fn-$f.log 2>&1 & i=$((i+1)); done
for p in 8101 8102 8103 8104; do for n in $(seq 60); do curl -s -o /dev/null localhost:$p -X OPTIONS && break; [ $n = 60 ] && { echo "port $p did not start"; tail -n 20 /tmp/fn-*.log; exit 1; }; sleep 1; done; done; echo functions ready
