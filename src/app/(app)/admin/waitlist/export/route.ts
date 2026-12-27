import { loadAllForExport, requireBetaAdmin, supabaseBetaStore } from "@/lib/beta/admin";
import { parseView } from "@/lib/beta/admin-view";
import { accessCsv } from "@/lib/beta/csv";

export const dynamic = "force-dynamic";

/**
 * The list as a CSV file: what the current search and status show, every
 * page of it. Beta administrators only, checked here and not by the page that
 * links to it. Each export is written to the audit log with who made it and
 * how many addresses it held. The file is never cached.
 */
export async function GET(request: Request): Promise<Response> {
  const admin = await requireBetaAdmin();
  if (!admin.ok) return Response.json({ error: admin.error }, { status: admin.status, headers: { "cache-control": "no-store" } });

  const view = parseView(Object.fromEntries(new URL(request.url).searchParams));
  const rows = await loadAllForExport(admin.db, view);
  if (!rows) return Response.json({ error: "The list could not be read." }, { status: 500, headers: { "cache-control": "no-store" } });

  await supabaseBetaStore(admin.db).record({ accessId: null, action: "exported", actor: admin.actor, detail: { rows: rows.length, status: view.status, searched: Boolean(view.q) } });
  const stamp = new Date().toISOString().slice(0, 10);
  return new Response(accessCsv(rows), {
    status: 200,
    headers: {
      "content-type": "text/csv; charset=utf-8",
      "content-disposition": `attachment; filename="prospera-waitlist-${stamp}.csv"`,
      "cache-control": "private, no-store",
      "x-content-type-options": "nosniff",
    },
  });
}
