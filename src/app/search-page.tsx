import Link from "next/link";
import { redirect } from "next/navigation";
import { ApiError, searchUrl, type SearchMode } from "../lib/types.ts";
import { RecipeBrowser } from "../components/recipe-browser.tsx";
import { pageServices } from "../server/services.ts";
import { parseFilters } from "../server/api.ts";

type SearchParams = Record<string, string | string[] | undefined>;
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
  const { repo, sessionHash } = await pageServices();
  let filters;
  try {
    filters = parseFilters(Object.entries(await searchParams), repo);
    if (mode === "favorites") filters.favorites_only = true;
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
        key={searchUrl(mode, filters)}
        data={data}
        applied={filters}
        ingredients={mode === "results" ? repo.listIngredients() : []}
        mode={mode}
      />
    </>
  );
}
