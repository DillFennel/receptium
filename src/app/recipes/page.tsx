import { SearchPage } from "../../components/search-page.tsx";
export const dynamic = "force-dynamic";
export const metadata = { title: "Каталог рецептов" };
export default async function Catalog({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  return <SearchPage params={await searchParams} mode="catalog" />;
}
