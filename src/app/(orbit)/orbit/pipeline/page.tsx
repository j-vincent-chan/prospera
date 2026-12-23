import { OrbitSectionPage, type OrbitPageProps } from "../section-page";

export default function OrbitPipelinePage({ searchParams }: OrbitPageProps) {
  return <OrbitSectionPage section="pipeline" searchParams={searchParams} />;
}
