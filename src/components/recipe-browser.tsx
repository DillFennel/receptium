"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { api } from "../client/api.ts";
import {
  CATEGORIES,
  emptyFilters,
  filtersToParams,
  type IngredientRef,
  type RecipePage,
  type SearchFilters,
} from "../domain/application.ts";
import { IngredientGroups, IngredientPicker } from "./ingredient-picker.tsx";
import { RecipeCard } from "./recipe-card.tsx";

export function RecipeBrowser({
  initial,
  initialFilters,
  ingredients,
  mode,
}: {
  initial: RecipePage;
  initialFilters: SearchFilters;
  ingredients: IngredientRef[];
  mode: "catalog" | "results" | "favorites";
}) {
  const [data, setData] = useState(initial),
    [filters, setFilters] = useState(initialFilters),
    [applied, setApplied] = useState(initialFilters);
  const [busy, setBusy] = useState(false),
    [error, setError] = useState(""),
    [open, setOpen] = useState<"include" | "exclude" | null>(null);
  const controller = useRef<AbortController | null>(null),
    requestNumber = useRef(0),
    appliedRef = useRef(applied);
  appliedRef.current = applied;
  const load = useCallback(async (next: SearchFilters, updateUrl = true) => {
    controller.current?.abort();
    const abort = new AbortController();
    controller.current = abort;
    const request = ++requestNumber.current;
    setBusy(true);
    setError("");
    try {
      let requested = next;
      let result = await api<RecipePage>(
        "/recipes?" + filtersToParams(requested),
        { signal: abort.signal },
      );
      if (result.total_pages > 0 && requested.page > result.total_pages) {
        requested = { ...requested, page: result.total_pages };
        result = await api<RecipePage>(
          "/recipes?" + filtersToParams(requested),
          { signal: abort.signal },
        );
      }
      if (request !== requestNumber.current) return;
      setData(result);
      setApplied(requested);
      setFilters(requested);
      if (updateUrl)
        window.history.pushState(
          null,
          "",
          window.location.pathname + "?" + filtersToParams(requested),
        );
    } catch (e) {
      if (!abort.signal.aborted) setError((e as Error).message);
    } finally {
      if (request === requestNumber.current) setBusy(false);
    }
  }, []);
  useEffect(() => {
    setData(initial);
    setFilters(initialFilters);
    setApplied(initialFilters);
    void load(initialFilters, false);
    return () => {
      controller.current?.abort();
    };
  }, [initial, initialFilters, load]);
  useEffect(() => {
    const reload = () => {
      void load(appliedRef.current, false);
    };
    const back = () => {
      const p = new URLSearchParams(location.search);
      const next = { ...emptyFilters(), favorites_only: mode === "favorites" };
      for (const key of ["include", "exclude", "required"] as const)
        next[key] = (p.get(key) || "").split(",").filter(Boolean);
      next.q = p.get("q") ?? "";
      next.category = p.get("category") ?? "";
      next.max_time = p.has("max_time") ? Number(p.get("max_time")) : null;
      next.sort = p.get("sort") === "missing" ? "missing" : "overlap";
      next.page = Number(p.get("page") ?? 1);
      next.page_size = Number(p.get("page_size") ?? 12);
      void load(next, false);
    };
    window.addEventListener("favorite-change", reload);
    window.addEventListener("popstate", back);
    return () => {
      window.removeEventListener("favorite-change", reload);
      window.removeEventListener("popstate", back);
    };
  }, [load, mode]);
  const filterForm = (desktop = false) => (
    <form
      className="filter-form"
      onSubmit={(e) => {
        e.preventDefault();
        void load({ ...filters, page: 1 });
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
                onClick={() => void load({ ...filters, category: id, page: 1 })}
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
          const next = {
            ...filters,
            q: "",
            category: "",
            max_time: null,
            sort: "overlap" as const,
            page: 1,
          };
          void load(next);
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
          <IngredientGroups
            ingredients={ingredients}
            selection={filters}
            onChange={(value) => setFilters({ ...filters, ...value })}
            onOpen={setOpen}
          />
          <button
            type="button"
            className="button secondary"
            onClick={() => void load({ ...filters, page: 1 })}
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
          {error && (
            <div role="alert" className="message error">
              {error}{" "}
              <button type="button" onClick={() => void load(filters)}>
                Повторить
              </button>
            </div>
          )}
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
          {data.total_pages > 1 && (
            <nav className="pagination" aria-label="Страницы рецептов">
              <button
                type="button"
                className="button secondary"
                disabled={busy || data.page <= 1}
                onClick={() => void load({ ...applied, page: data.page - 1 })}
              >
                ← Назад
              </button>
              <span>
                {data.page} / {data.total_pages}
              </span>
              <button
                type="button"
                className="button secondary"
                disabled={busy || data.page >= data.total_pages}
                onClick={() => void load({ ...applied, page: data.page + 1 })}
              >
                Далее →
              </button>
            </nav>
          )}
        </div>
      </div>
      <IngredientPicker
        open={open}
        onClose={() => setOpen(null)}
        ingredients={ingredients}
        selection={filters}
        onChange={(value) => setFilters({ ...filters, ...value })}
      />
    </>
  );
}
