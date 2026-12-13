"use client";
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import {
  CATEGORIES,
  searchUrl,
  type SearchMode,
  type IngredientRef,
  type RecipePage,
  type SearchFilters,
} from "../lib/recipes.ts";
import { IngredientPicker } from "./ingredient-picker.tsx";
import { Pagination } from "./pagination.tsx";
import { RecipeCard } from "./recipe-card.tsx";

export function RecipeBrowser({
  data,
  applied,
  ingredients,
  mode,
}: {
  data: RecipePage;
  applied: SearchFilters;
  ingredients: IngredientRef[];
  mode: SearchMode;
}) {
  const router = useRouter();
  const [busy, startTransition] = useTransition();
  // В форме можно менять фильтры, пока список показывает предыдущий результат.
  const [filters, setFilters] = useState(applied);

  function applyFilters(next: SearchFilters) {
    setFilters(next);
    startTransition(() => {
      router.push(searchUrl(mode, next), { scroll: false });
    });
  }

  const filterForm = (desktop = false) => (
    <form
      className="filter-form"
      onSubmit={(e) => {
        e.preventDefault();
        applyFilters({ ...filters, page: 1 });
      }}
    >
      <label>
        Название блюда
        <input
          value={filters.q}
          maxLength={200}
          onChange={(e) => setFilters({ ...filters, q: e.target.value })}
          placeholder="Например, сырники"
        />
      </label>
      {desktop && mode === "catalog" ? (
        <fieldset className="catalog-categories">
          <legend>Категории</legend>
          {[["", "Все рецепты"], ...Object.entries(CATEGORIES)].map(
            ([id, name]) => (
              <button
                key={id}
                type="button"
                aria-pressed={applied.category === id}
                disabled={busy}
                onClick={() =>
                  applyFilters({ ...filters, category: id, page: 1 })
                }
              >
                {name}
              </button>
            ),
          )}
        </fieldset>
      ) : (
        <label>
          Категория
          <select
            value={filters.category}
            onChange={(e) =>
              setFilters({ ...filters, category: e.target.value })
            }
          >
            <option value="">Все категории</option>
            {Object.entries(CATEGORIES).map(([id, name]) => (
              <option key={id} value={id}>
                {name}
              </option>
            ))}
          </select>
        </label>
      )}
      <label>
        Время, не более
        <input
          type="number"
          min={1}
          max={10080}
          value={filters.max_time ?? ""}
          onChange={(e) =>
            setFilters({
              ...filters,
              max_time: e.target.value === "" ? null : Number(e.target.value),
            })
          }
          placeholder="Минут"
        />
      </label>
      {mode === "results" && (
        <label>
          Сортировка
          <select
            value={filters.sort}
            onChange={(e) =>
              setFilters({
                ...filters,
                sort: e.target.value as SearchFilters["sort"],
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
      <button
        type="button"
        className="quiet-button"
        onClick={() => {
          applyFilters({
            ...filters,
            q: "",
            category: "",
            max_time: null,
            sort: "overlap",
            page: 1,
          });
        }}
      >
        Сбросить фильтры
      </button>
    </form>
  );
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
            onChange={(value) => setFilters({ ...filters, ...value })}
          />
          <button
            type="button"
            className="button secondary"
            onClick={() => applyFilters({ ...filters, page: 1 })}
            disabled={busy}
          >
            Обновить подбор
          </button>
        </details>
      )}
      <div className="browser-layout">
        <aside className="filters-desktop">
          <h2>Фильтры</h2>
          {filterForm(true)}
        </aside>
        <div className="results-area">
          <details className="filters-mobile">
            <summary>Фильтры и сортировка</summary>
            {filterForm()}
          </details>
          <div className="results-toolbar">
            <p role="status">
              {busy ? "Обновляем рецепты…" : `Найдено рецептов: ${data.total}`}
            </p>
            <span>
              {data.total_pages > 0
                ? `Страница ${data.page} из ${data.total_pages}`
                : ""}
            </span>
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
                <span className="empty-symbol" aria-hidden="true">
                  ◌
                </span>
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
          <Pagination
            label="Страницы рецептов"
            page={data.page}
            total={data.total_pages}
            busy={busy}
            onChange={(page) => applyFilters({ ...applied, page })}
          />
        </div>
      </div>
    </>
  );
}
