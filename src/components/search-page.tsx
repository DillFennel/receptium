import Link from "next/link";
import { redirect } from "next/navigation";
import { searchUrl, type SearchMode } from "../lib/recipes.ts";
import { RecipeBrowser } from "./recipe-browser.tsx";
import {
  pageServices,
  searchParamsToURL,
  type SearchParams,
} from "../server/services.ts";
import { parseFilters } from "../server/api.ts";
import { ApiError } from "../lib/errors.ts";

export type SearchPageProps = { searchParams: Promise<SearchParams> };

const headings = {
  catalog: {
    title: "Каталог рецептов",
    description:
      "Найдите блюдо по названию, категории или времени приготовления.",
  },
  results: {
    title: "Результаты подбора",
    description: "Сравните, какие продукты уже есть и что нужно докупить.",
  },
  favorites: { title: "Ваше избранное", description: null },
};

export async function SearchPage({
  searchParams,
  mode,
}: SearchPageProps & { mode: SearchMode }) {
  const { title, description } = headings[mode];
  const { repo, catalog, sessionHash } = await pageServices();
  const query = searchParamsToURL(await searchParams);
  if (mode === "favorites") query.set("favorites_only", "true");

  let filters;
  try {
    filters = parseFilters(query, catalog);
  } catch (error) {
    if (!(error instanceof ApiError)) throw error;
    return (
      <section className="empty-state">
        <h1>Проверьте условия поиска</h1>
        <p role="alert">{error.message}</p>
        <Link href="/" className="button primary">
          Вернуться к продуктам
        </Link>
      </section>
    );
  }

  const data = repo.search(filters, sessionHash);
  // Последняя страница может исчезнуть после удаления из избранного.
  const lastPage = Math.max(1, data.total_pages);
  if (filters.page > lastPage) {
    redirect(searchUrl(mode, { ...filters, page: lastPage }));
  }
  return (
    <>
      <header className={`page-heading page-heading--${mode}`}>
        <h1>{title}</h1>
        {description && <p>{description}</p>}
        {mode === "results" && (
          <Link href="/" className="text-link">
            ← Изменить текст запроса
          </Link>
        )}
      </header>
      <RecipeBrowser
        key={query.toString()}
        data={data}
        applied={filters}
        ingredients={mode === "results" ? catalog.options : []}
        mode={mode}
      />
    </>
  );
}
