import { OrbitSectionPage, type OrbitPageProps } from "../section-page";

export default function OrbitLandscapePage({ searchParams }: OrbitPageProps) {
  return <OrbitSectionPage section="landscape" searchParams={searchParams} />;
}
