import { OrbitSectionPage, type OrbitPageProps } from "../section-page";

export default function OrbitPeoplePage({ searchParams }: OrbitPageProps) {
  return <OrbitSectionPage section="people" searchParams={searchParams} />;
}
