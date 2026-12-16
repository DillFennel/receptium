"use client";
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import {
  CATEGORIES,
  searchUrl,
  type Ingredient,
  type RecipePage,
  type SearchFilters,
  type SearchMode,
} from "../lib/types.ts";
import { IngredientPicker } from "./ingredient-picker.tsx";
import { RecipeCard } from "./recipe-card.tsx";

// На телефоне фильтры изначально свернуты.
function openFilters(panel: HTMLDetailsElement | null) {
  if (panel) panel.open = window.innerWidth > 700;
}

export function RecipeBrowser({
  data,
  applied,
  ingredients,
  mode,
}: {
  data: RecipePage;
  applied: SearchFilters;
  ingredients: Ingredient[];
  mode: SearchMode;
}) {
  const router = useRouter();
  const [busy, startTransition] = useTransition();
  // В форме можно менять фильтры, пока список показывает предыдущий результат.
  const [filters, setFilters] = useState(applied);

  function change(values: Partial<SearchFilters>) {
    setFilters({ ...filters, ...values });
  }

  function apply(next: SearchFilters, page = 1) {
    startTransition(() => {
      router.push(searchUrl(mode, { ...next, page }), { scroll: false });
    });
  }

  function reset() {
    const next = {
      ...filters,
      query: "",
      category: "",
      max_time: null,
      sort: "overlap" as const,
    };
    setFilters(next);
    apply(next);
  }
  return (
    <>
      {mode === "results" && (
        <details className="products-panel" open>
          <summary>
            Продукты и обязательные ингредиенты{" "}
            <span>
              {filters.include.length} в наличии · {filters.exclude.length}{" "}
              исключено
            </span>
          </summary>
          <IngredientPicker
            ingredients={ingredients}
            selection={filters}
            onChange={change}
          />
          <button
            type="button"
            className="button secondary"
            onClick={() => apply(filters)}
            disabled={busy}
          >
            Обновить подбор
          </button>
        </details>
      )}
      <div className="browser-layout">
        <details className="filters" ref={openFilters}>
          <summary>Фильтры и сортировка</summary>
          <form
            className="filter-form"
            onSubmit={(event) => {
              event.preventDefault();
              apply(filters);
            }}
          >
            <label>
              Название блюда
              <input
                value={filters.query}
                maxLength={200}
                onChange={(event) => change({ query: event.target.value })}
                placeholder="Например, сырники"
              />
            </label>
            <label>
              Категория
              <select
                value={filters.category}
                onChange={(event) => change({ category: event.target.value })}
              >
                <option value="">Все категории</option>
                {Object.entries(CATEGORIES).map(([id, name]) => (
                  <option key={id} value={id}>
                    {name}
                  </option>
                ))}
              </select>
            </label>
            <label>
              Время, не более
              <input
                type="number"
                min={1}
                max={10080}
                placeholder="Минут"
                value={filters.max_time ?? ""}
                onChange={(event) =>
                  change({
                    max_time: event.target.value
                      ? event.target.valueAsNumber
                      : null,
                  })
                }
              />
            </label>
            {mode === "results" && filters.include.length > 0 && (
              <label>
                Сортировка
                <select
                  value={filters.sort}
                  onChange={(event) =>
                    change({
                      sort: event.target.value as SearchFilters["sort"],
                    })
                  }
                >
                  <option value="overlap">По совпадению продуктов</option>
                  <option value="missing">Минимальные докупки</option>
                </select>
              </label>
            )}
            <button type="submit" className="button primary" disabled={busy}>
              Применить фильтры
            </button>
            <button type="button" className="quiet-button" onClick={reset}>
              Сбросить фильтры
            </button>
          </form>
        </details>
        <div className="results-area">
          <div className="results-toolbar">
            <p role="status">
              {busy ? "Обновляем рецепты…" : `Найдено рецептов: ${data.total}`}
            </p>
            {data.total_pages > 0 && (
              <span>
                Страница {data.page} из {data.total_pages}
              </span>
            )}
          </div>
          <div aria-busy={busy} className={busy ? "results-loading" : ""}>
            {data.items.length ? (
              <div className="recipe-grid">
                {data.items.map((recipe) => (
                  <RecipeCard key={recipe.id} recipe={recipe} />
                ))}
              </div>
            ) : (
              <div className="empty-state">
                <h2>
                  {mode === "favorites"
                    ? "Здесь будут любимые рецепты"
                    : "Подходящих рецептов пока нет"}
                </h2>
                <p>
                  {mode === "favorites"
                    ? "Сохраните блюдо с помощью значка закладки на его карточке."
                    : "Попробуйте изменить продукты, обязательные ингредиенты или фильтры."}
                </p>
                {mode === "favorites" && (
                  <a href="/recipes" className="button secondary">
                    Открыть каталог
                  </a>
                )}
              </div>
            )}
          </div>
          {data.total_pages > 1 && (
            <nav className="pagination" aria-label="Страницы рецептов">
              <button
                className="button secondary"
                disabled={busy || data.page === 1}
                onClick={() => apply(applied, data.page - 1)}
              >
                ← Назад
              </button>
              <span>
                {data.page} / {data.total_pages}
              </span>
              <button
                className="button secondary"
                disabled={busy || data.page >= data.total_pages}
                onClick={() => apply(applied, data.page + 1)}
              >
                Далее →
              </button>
            </nav>
          )}
        </div>
      </div>
    </>
  );
}
