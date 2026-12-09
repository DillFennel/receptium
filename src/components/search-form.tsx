"use client";
import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { api } from "../client/api.ts";
import {
  emptyFilters,
  filtersToParams,
  MAX_TEXT_LENGTH,
  type IngredientRef,
  type ParsedQuery,
} from "../domain/application.ts";
import {
  IngredientGroups,
  IngredientPicker,
  type Selection,
} from "./ingredient-picker.tsx";

export function SearchForm({ ingredients }: { ingredients: IngredientRef[] }) {
  const router = useRouter();
  const [text, setText] = useState(""),
    [selection, setSelection] = useState<Selection>({
      include: [],
      exclude: [],
      required: [],
    });
  const [unresolved, setUnresolved] = useState<ParsedQuery["unresolved"]>([]);
  const [open, setOpen] = useState<"include" | "exclude" | null>(null),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(""),
    [notice, setNotice] = useState(""),
    [ready, setReady] = useState(false);
  useEffect(() => {
    try {
      const raw = localStorage.getItem("recipe-search-v2");
      if (raw) {
        const saved = JSON.parse(raw),
          ids = new Set(ingredients.map((i) => i.id));
        const include = Array.isArray(saved.include)
          ? saved.include
              .filter((id: unknown) => typeof id === "string" && ids.has(id))
              .slice(0, 30)
          : [];
        const exclude = Array.isArray(saved.exclude)
          ? saved.exclude
              .filter((id: unknown) => typeof id === "string" && ids.has(id))
              .slice(0, 30 - include.length)
          : [];
        setText(
          typeof saved.text === "string"
            ? saved.text.slice(0, MAX_TEXT_LENGTH)
            : "",
        );
        setSelection({
          include,
          exclude,
          required: Array.isArray(saved.required)
            ? saved.required.filter((id: string) => include.includes(id))
            : [],
        });
        if (Array.isArray(saved.unresolved))
          setUnresolved(
            saved.unresolved
              .filter(
                (v: ParsedQuery["unresolved"][number]) =>
                  v &&
                  ["include", "exclude"].includes(v.group) &&
                  typeof v.name === "string",
              )
              .slice(0, 30),
          );
      }
    } catch {}
    setReady(true);
  }, [ingredients]);
  useEffect(() => {
    if (ready)
      try {
        localStorage.setItem(
          "recipe-search-v2",
          JSON.stringify({ text, ...selection, unresolved }),
        );
      } catch {}
  }, [text, selection, unresolved, ready]);
  async function parse() {
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const result = await api<ParsedQuery>("/ai/parse-query", {
        method: "POST",
        body: JSON.stringify({ text }),
      });
      setSelection({
        include: result.include.map((i) => i.id),
        exclude: result.exclude.map((i) => i.id),
        required: [],
      });
      setUnresolved(result.unresolved);
      setNotice(
        result.include.length || result.exclude.length
          ? "Проверьте продукты и отметьте обязательные. Затем можно искать рецепты."
          : "Не удалось выделить продукты. Уточните текст или выберите их из списка.",
      );
      if (result.conflicts.length)
        setError(
          "Некоторые продукты одновременно включены и исключены. Удалите лишние отметки.",
        );
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  function search() {
    if (unresolved.length) {
      setError(
        "Уточните нераспознанные продукты: добавьте нужный вариант из списка и уберите предупреждение.",
      );
      return;
    }
    if (selection.include.some((id) => selection.exclude.includes(id))) {
      setError("Продукт одновременно выбран и исключён. Уточните списки.");
      return;
    }
    const filters = { ...emptyFilters(), ...selection };
    router.push("/recipes/search?" + filtersToParams(filters));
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
          onChange={(e) => setText(e.target.value)}
          placeholder="Например: есть яйца, лук и рис. Хочу что-нибудь без молока."
        />
        <div className="query-actions">
          <button
            className="button primary"
            type="button"
            disabled={busy || !text.trim()}
            onClick={parse}
          >
            {busy ? (
              <>
                <span className="spinner" />
                Разбираем запрос…
              </>
            ) : (
              "Разобрать запрос"
            )}
          </button>
          <a className="manual-link" href="#products">
            Выбрать вручную <span aria-hidden="true">↓</span>
          </a>
        </div>
        {error && (
          <p role="alert" className="message error">
            {error}
          </p>
        )}
        {notice && (
          <p role="status" className="message success">
            {notice}
          </p>
        )}
        {!!unresolved.length && (
          <div className="message warning">
            <strong>Нужно уточнить</strong>
            {unresolved.map((u, index) => (
              <div className="unresolved" key={index}>
                <span>
                  {u.name} —{" "}
                  {u.group === "include" ? "есть в наличии" : "исключить"}
                </span>
                <button
                  type="button"
                  onClick={() =>
                    setUnresolved(unresolved.filter((_, i) => i !== index))
                  }
                >
                  Убрать предупреждение
                </button>
              </div>
            ))}
            <p>
              Выберите нужный продукт из словаря или уберите его из запроса.
            </p>
          </div>
        )}
      </section>
      <div className="kitchen-photo" aria-hidden="true" />
      <section className="selection-section" id="products" tabIndex={-1}>
        <div className="section-step">
          <div>
            <h2>Ваши продукты</h2>
            <p>Отметьте продукты, которые точно должны быть в рецепте.</p>
          </div>
        </div>
        <IngredientGroups
          ingredients={ingredients}
          selection={selection}
          onChange={setSelection}
          onOpen={setOpen}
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
              onClick={() => {
                setSelection({ include: [], exclude: [], required: [] });
                setUnresolved([]);
                setError("");
                setNotice("");
              }}
            >
              Очистить продукты
            </button>
          )}
        </div>
      </section>
      <IngredientPicker
        ingredients={ingredients}
        selection={selection}
        onChange={setSelection}
        open={open}
        onClose={() => setOpen(null)}
      />
    </div>
  );
}
