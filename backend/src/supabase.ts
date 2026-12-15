import { createClient } from "@supabase/supabase-js";
import { z } from "zod";

export function createAdminClient() {
  const env = z
    .object({
      SUPABASE_URL: z.url(),
      SUPABASE_SERVICE_ROLE_KEY: z.string().trim().min(1),
    })
    .parse(process.env);

  return createClient(env.SUPABASE_URL, env.SUPABASE_SERVICE_ROLE_KEY, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}
