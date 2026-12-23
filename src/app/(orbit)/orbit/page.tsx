import { OrbitSectionPage, type OrbitPageProps } from "./section-page";

export default function OrbitTodayPage({ searchParams }: OrbitPageProps) {
  return <OrbitSectionPage section="today" searchParams={searchParams} />;
}
