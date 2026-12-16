"use client";
import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { api } from "../lib/api-client.ts";
import {
  emptyFilters,
  emptySelection,
  ingredientIds,
  cleanSelection,
  searchUrl,
  MAX_TEXT_LENGTH,
  type IngredientSelection,
  type Ingredient,
} from "../lib/types.ts";
import { IngredientPicker } from "./ingredient-picker.tsx";

const storageKey = "recipe-search-v2";

type Draft = {
  text: string;
  selection: IngredientSelection;
  notice?: string;
  error?: string;
};

function restoreDraft(ingredients: Ingredient[]): Draft {
  const saved = JSON.parse(localStorage.getItem(storageKey) ?? "{}");
  // В браузере сохраняем только ID, названия берём из текущего словаря.
  function restore(ids: string[]) {
    return ingredients.filter((item) => ids?.includes(item.id));
  }
  return {
    text:
      typeof saved.text === "string"
        ? saved.text.slice(0, MAX_TEXT_LENGTH)
        : "",
    selection: cleanSelection({
      include: restore(saved.include),
      exclude: restore(saved.exclude),
      required: restore(saved.required),
    }),
  };
}

export function SearchForm({ ingredients }: { ingredients: Ingredient[] }) {
  const router = useRouter();
  const [draft, setDraft] = useState<Draft>();
  const [busy, setBusy] = useState(false);
  const { text, selection } = draft ?? {
    text: "",
    selection: emptySelection(),
  };

  useEffect(() => {
    try {
      setDraft(restoreDraft(ingredients));
    } catch {}
  }, [ingredients]);

  useEffect(() => {
    if (!draft) return;
    const { text, selection } = draft;
    try {
      localStorage.setItem(
        storageKey,
        JSON.stringify({
          text,
          include: ingredientIds(selection.include),
          exclude: ingredientIds(selection.exclude),
          required: ingredientIds(selection.required),
        }),
      );
    } catch {}
  }, [draft]);

  async function parse() {
    setBusy(true);
    let next: Draft;
    try {
      const result = await api<IngredientSelection>("/ai/parse-query", "POST", {
        text,
      });
      const notice =
        result.include.length || result.exclude.length
          ? "Проверьте продукты и отметьте обязательные. Затем можно искать рецепты."
          : "Не удалось выделить продукты. Уточните текст или выберите их из списка.";
      next = { text, selection: result, notice };
    } catch (e) {
      next = { text, selection, error: (e as Error).message };
    }
    // Пока модель отвечала, пользователь мог изменить текст или выбрать продукты.
    setDraft((current) => (current === draft ? next : current));
    setBusy(false);
  }
  function search() {
    router.push(searchUrl("results", { ...emptyFilters(), ...selection }));
  }

  return (
    <div className="search-workspace">
      <section className="text-query">
        <div className="query-intro">
          <h1>
            Не знаете,
            <br />
            что приготовить?
          </h1>
          <p>
            Напишите, какие продукты есть дома и чего в блюде быть не должно, а
            мы подберём вам рецепты.
          </p>
        </div>
        <label className="sr-only" htmlFor="query">
          Ваш запрос
        </label>
        <textarea
          id="query"
          rows={3}
          maxLength={MAX_TEXT_LENGTH}
          value={text}
          onChange={(e) => setDraft({ text: e.target.value, selection })}
          placeholder="Например: есть яйца, лук и рис. Хочу что-нибудь без молока."
        />
        <div className="query-actions">
          <button
            className="button primary"
            type="button"
            disabled={busy || !text.trim()}
            onClick={parse}
          >
            {busy ? "Разбираем запрос…" : "Разобрать запрос"}
          </button>
          <a className="manual-link" href="#products">
            Выбрать вручную <span aria-hidden="true">↓</span>
          </a>
        </div>
        {(draft?.error || draft?.notice) && (
          <p
            role={draft.error ? "alert" : "status"}
            className={draft.error ? "message error" : "message success"}
          >
            {draft.error || draft.notice}
          </p>
        )}
      </section>
      <div className="kitchen-photo" aria-hidden="true" />
      <section className="selection-section" id="products" tabIndex={-1}>
        <div className="section-step">
          <h2>Ваши продукты</h2>
          <p>Отметьте продукты, которые точно должны быть в рецепте.</p>
        </div>
        <IngredientPicker
          ingredients={ingredients}
          selection={selection}
          onChange={(selection) => setDraft({ text, selection })}
        />
        <div className="search-bottom">
          <button
            type="button"
            className="button primary large"
            onClick={search}
            disabled={busy}
          >
            Найти рецепты <span aria-hidden="true">→</span>
          </button>
          {(selection.include.length > 0 || selection.exclude.length > 0) && (
            <button
              type="button"
              className="quiet-button"
              onClick={() => setDraft({ text, selection: emptySelection() })}
            >
              Очистить продукты
            </button>
          )}
        </div>
      </section>
    </div>
  );
}
