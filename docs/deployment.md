# Stockroom on Render

This repository contains a preparation blueprint only. No service has been provisioned by this change.

## Before deployment

1. Review a Supabase backup and rehearse on a disposable project. For the existing Nike database **do not rerun schema.sql or seed.sql**. The new transactional script in backend/sql/002-agents.sql adds nullable permissions and revocation fields, allows the analyst role and indexes agent activity. Existing null permissions represent legacy reader keys.
2. Keep PROVISION_DEMO=false. Use a private root .env with DB_MODE=supabase, DATABASE_URL, DATABASE_CA_FILE, JWT_SECRET and a unique ANALYST_PASSWORD. Only use an authorized database connection. Do not commit .env or .private. To initialize a completely blank project first follow setup.txt for schema and baseline data.
3. Run npm.cmd ci and npm.cmd run build. When authorized, run **npm.cmd run migrate:agents -- --apply** against the intended project. This command wraps migration 002 and analyst@demo.test creation in a transaction, requires verified TLS, preserves existing passwords, and never seeds products. Existing human accounts remain usable. The migration needs table ownership and a short exclusive lock. Without this step key management returns 503 on a baseline cloud schema. Embedded databases upgrade automatically.
4. Keep runtime credentials separate from migration privileges. On hosted PostgreSQL ensure the server role has explicit access and the public anon and authenticated roles have no policies exposing internal tables. Check access in staging. Use a verified Supabase CA certificate and a session pooler URL with a percent-encoded password and no query string.
5. Verify npm.cmd run typecheck, npm.cmd run test:agents, npm.cmd run test:brand, npm.cmd run test:ai and npm.cmd run test:browser. Only opt in to test:ai:live when Gemini quota use is acceptable.

## Render configuration

After approval, connect the repository as a Node web service using render.yaml. Automatic deploys are off. The initial creation of a Blueprint can itself start deployment. Use one instance because chat and approvals are held in memory. Add the public Supabase root CA as a Render secret file named supabase-ca.crt at /etc/secrets/supabase-ca.crt before first startup. Set DATABASE_URL, GEMINI_API_KEY and PUBLIC_ORIGIN through the dashboard. PUBLIC_ORIGIN must match the exact HTTPS origin without a trailing slash. Persist a random JWT_SECRET of at least 32 characters. Do not provide demo passwords or agent keys to Render after provisioning.

The service builds with npm ci --include=dev and npm run build, starts with npm start, binds to Render's PORT on 0.0.0.0, and serves the Vite build and API together. /api/health reports process health after successful initialization. It is not a continuous database check. Keep the default server-side model or override GEMINI_MODEL.

## Verification and recovery

Verify HTTPS, /api/health, /openapi.json, both human read and write restrictions, an analyst export, an authenticated scoped GET, Streamable HTTP initialization and tools/list. Test approval and revocation on staging before exposing any write tools. Do not log request headers, prompts, files, API keys or database connection details.

Before restarting, complete or reject pending approvals. Restarts clear pending requests and sessions held in memory. If the release fails, roll back the application image while retaining the additive database migration. Preserve revocation enforcement when rolling back. Never restore an older build that ignores revoked keys without first disabling agent access. Do not reset the database or reseed to repair deployment.
