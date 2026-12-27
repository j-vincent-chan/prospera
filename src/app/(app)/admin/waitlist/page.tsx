import type { Metadata } from "next";
import { WaitlistAdmin } from "@/components/beta/waitlist-admin";
import { EmptyState } from "@/components/ui/empty-state";
import { loadCounts, loadDatabaseGate, loadPage, requireBetaAdmin } from "@/lib/beta/admin";
import { parseView } from "@/lib/beta/admin-view";
import { betaEmailDelivery, inviteOnlyMode } from "@/lib/beta/mode";

export const metadata: Metadata = { title: "Waitlist · Prospera" };
export const dynamic = "force-dynamic";

/**
 * The private beta's list, for the people who decide who gets in
 * (`BETA_ADMIN_EMAILS`). Everyone else, signed in or not, is refused here on
 * the server, and so is every action and the export behind this page: the
 * address being hard to guess protects nothing.
 *
 * The search, the status, the sort and the page are in the address, so the
 * list is read on the server a page at a time and a view can be bookmarked.
 */
export default async function WaitlistAdminPage({ searchParams }: { searchParams: Record<string, string | string[] | undefined> }) {
  const admin = await requireBetaAdmin();
  if (!admin.ok) {
    return <EmptyState title="Beta administrators only" description="This page decides who can use Prospera during the private beta. Ask a beta administrator if you need someone let in." />;
  }

  const view = parseView(searchParams);
  const [counts, page, databaseGate] = await Promise.all([loadCounts(admin.db), loadPage(admin.db, view), loadDatabaseGate(admin.db)]);
  if (!counts || !page || databaseGate === null) {
    return (
      <EmptyState
        title="The waitlist is not set up on this database yet"
        description="The private-beta migration (20270106100000_beta_access.sql) has not been applied, or the list could not be read. Nothing is gated until it is."
      />
    );
  }

  return <WaitlistAdmin view={view} counts={counts} rows={page.rows} total={page.total} now={Date.now()} appGate={inviteOnlyMode()} databaseGate={databaseGate} delivers={betaEmailDelivery() === "send"} />;
}
