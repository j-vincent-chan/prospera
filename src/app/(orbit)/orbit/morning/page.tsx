import { redirect } from "next/navigation";
import { getOrbitContext } from "@/lib/orbit/context";
import { movedTo, ORBIT_ROOT } from "@/lib/orbit/paths";
import type { OrbitPageProps } from "../section-page";

/** The morning brief was at this address before it became Today. */
export default async function OrbitMorningPage({ searchParams }: OrbitPageProps) {
  await getOrbitContext();
  redirect(movedTo(ORBIT_ROOT, searchParams));
}
