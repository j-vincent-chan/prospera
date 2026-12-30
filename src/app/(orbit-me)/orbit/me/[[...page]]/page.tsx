import { notFound } from "next/navigation";
import { mePage } from "@/components/orbit/investigator/me-pages";
import { getOrbitContext } from "@/lib/orbit/context";
import { openAccountPages } from "@/lib/orbit/links/account";
import { OWN_ACCOUNT } from "@/lib/orbit/links/paths";

export const dynamic = "force-dynamic";
export const maxDuration = 30;

/**
 * /orbit/me: the Investigator view of an account that is also an
 * investigator. The same pages a personal link opens (`me-pages.tsx`); only
 * how the person is known differs. They come from the row stored for the
 * signed-in account (`links/account.ts`), and an account without one gets a
 * 404.
 */
export default async function OwnPages({ params, searchParams }: { params: { page?: string[] }; searchParams?: Record<string, string | string[] | undefined> }) {
  const context = await getOrbitContext();
  const opened = await openAccountPages(context);
  if (!opened && !context.fixtures) notFound();
  return (await mePage({ token: OWN_ACCOUNT, opened, context }, params.page ?? [], searchParams)) ?? notFound();
}
