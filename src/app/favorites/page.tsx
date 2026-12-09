import { SearchPage } from "../../components/search-page.tsx";
export const dynamic = "force-dynamic";
export const metadata = { title: "Избранное" };
export default async function Favorites({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  return <SearchPage params={await searchParams} mode="favorites" />;
}
