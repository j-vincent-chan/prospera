import { OrbitSectionPage, type OrbitPageProps } from "../section-page";

export default function OrbitOpportunitiesPage({ searchParams }: OrbitPageProps) {
  return <OrbitSectionPage section="opportunities" searchParams={searchParams} />;
}
