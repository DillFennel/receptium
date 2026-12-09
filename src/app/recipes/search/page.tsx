import { SearchPage } from "../../../components/search-page.tsx";
export const dynamic = "force-dynamic";
export const metadata = { title: "Результаты подбора" };
export default async function Results({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  return <SearchPage params={await searchParams} mode="results" />;
}
