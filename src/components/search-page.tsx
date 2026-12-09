import Link from "next/link";
import { RecipeBrowser } from "./recipe-browser.tsx";
import { pageServices, searchParamsToURL } from "../server/page-data.ts";
import { parseFilters } from "../server/validation.ts";
import { ApiError } from "../lib/errors.ts";
export async function SearchPage({
  params,
  mode,
}: {
  params: Record<string, string | string[] | undefined>;
  mode: "catalog" | "results" | "favorites";
}) {
  const { services, hash, ingredients } = await pageServices(),
    query = searchParamsToURL(params);
  if (mode === "favorites") query.set("favorites_only", "true");
  try {
    const filters = parseFilters(query, services.catalog),
      data = services.repo.search(filters, hash);
    const heading =
      mode === "catalog"
        ? "Каталог рецептов"
        : mode === "favorites"
          ? "Ваше избранное"
          : "Результаты подбора";
    const sub =
      mode === "catalog"
        ? "Найдите блюдо по названию, категории или времени приготовления."
        : mode === "results"
          ? "Сравните, какие продукты уже есть и что нужно докупить."
          : null;
    return (
      <>
        <header className={`page-heading page-heading--${mode}`}>
          <h1>{heading}</h1>
          {sub && <p>{sub}</p>}
          {mode === "results" && (
            <Link href="/" className="text-link">
              ← Изменить текст запроса
            </Link>
          )}
        </header>
        <RecipeBrowser
          initial={data}
          initialFilters={filters}
          ingredients={ingredients}
          mode={mode}
        />
      </>
    );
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
}
