import { SearchPage, type SearchPageProps } from "../search-page.tsx";

export const dynamic = "force-dynamic";
export const metadata = { title: "Избранное" };

export default function Favorites({ searchParams }: SearchPageProps) {
  return <SearchPage mode="favorites" searchParams={searchParams} />;
}
