BEGIN;
ALTER TABLE public.agents ADD COLUMN IF NOT EXISTS permissions text[];
ALTER TABLE public.agents ADD COLUMN IF NOT EXISTS revoked_at timestamptz;
ALTER TABLE public.users DROP CONSTRAINT IF EXISTS users_role_check;
ALTER TABLE public.users ADD CONSTRAINT users_role_check CHECK(role IN ('admin','manager','analyst'));
CREATE INDEX IF NOT EXISTS audit_agent_time ON public.audit_logs(agent_id,created_at DESC);
COMMIT;
