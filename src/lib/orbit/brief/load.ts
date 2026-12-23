/**
 * What the strategist's brief page reads (plan PR 9). Server only. A dry
 * run: it reads, and writes and sends nothing.
 */
import type { BriefPlan } from "@/lib/orbit/brief/model";
import { planBrief } from "@/lib/orbit/brief/run";
import type { OrbitContext } from "@/lib/orbit/context";
import { fixtureBriefPlan } from "@/lib/orbit/fixtures/brief";
import { createServiceRoleClient } from "@/lib/supabase/admin-service";

export async function loadBriefPlan(context: OrbitContext): Promise<BriefPlan> {
  if (context.fixtures) return fixtureBriefPlan();
  const admin = createServiceRoleClient();
  if (!admin) return { available: false, teamOn: false, rows: [], summary: "" };
  return planBrief(admin, context.team.id, context.today);
}
