import {
  SearchPage,
  type SearchPageProps,
} from "../../components/search-page.tsx";

export const dynamic = "force-dynamic";
export const metadata = { title: "Каталог рецептов" };

export default function Catalog({ searchParams }: SearchPageProps) {
  return <SearchPage mode="catalog" searchParams={searchParams} />;
}
