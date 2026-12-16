import { SearchPage, type SearchPageProps } from "../../search-page.tsx";

export const dynamic = "force-dynamic";
export const metadata = { title: "Результаты подбора" };

export default function Results({ searchParams }: SearchPageProps) {
  return <SearchPage mode="results" searchParams={searchParams} />;
}
