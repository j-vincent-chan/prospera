/** Preview by default. The only permitted write is the insert-only Fit RPC. */
import { config } from "dotenv";
import { createClient } from "@supabase/supabase-js";
import { checkFitProfiles } from "../src/lib/fit/v3/profile-gaps";

config({ path: ".env.local", quiet: true });

async function main() {
  const args = process.argv.slice(2);
  const apply = args.length === 1 && args[0] === "--apply";
  if (args.length && !apply) {
    console.error("Use npm run fit:missing-profiles for a preview, or append -- --apply. No other flags are supported.");
    process.exitCode = 1;
    return;
  }
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) {
    console.error("A Prospera service connection is required.");
    process.exitCode = 1;
    return;
  }
  const home = new URL(url);
  const db = createClient(url, key, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
    global: {
      fetch: async (input, init) => {
        const req = new Request(input, init);
        const target = new URL(req.url);
        const read = req.method === "GET" && target.pathname.startsWith("/rest/v1/") && !target.pathname.includes("/rpc/");
        const write = apply && req.method === "POST" && target.pathname === "/rest/v1/rpc/fit_v3_add_missing_profiles";
        if (target.origin !== home.origin || req.headers.has("x-http-method-override") || !(read || write))
          throw Error("Unexpected Fit operation");
        return fetch(req, { redirect: "error", cache: "no-store" });
      },
    },
  });
  console.log(JSON.stringify({ preview: !apply, ...(await checkFitProfiles(db, { apply })) }));
}

main().catch(() => {
  console.error("Fit profile check incomplete. Check the service connection, source, links and migration. Rerun the preview before retrying.");
  process.exitCode = 1;
});
