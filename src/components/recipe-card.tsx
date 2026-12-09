"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import { CATEGORIES, type RecipeSummary } from "../domain/application.ts";
import { api } from "../client/api.ts";

export function FavoriteButton({
  id,
  initial,
  full = false,
  onChange,
}: {
  id: string;
  initial: boolean;
  full?: boolean;
  onChange?: (value: boolean) => void;
}) {
  const [saved, setSaved] = useState(initial),
    [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  useEffect(() => setSaved(initial), [initial]);
  async function toggle() {
    setBusy(true);
    setError("");
    try {
      await api("/recipes/" + id + "/favorite", {
        method: saved ? "DELETE" : "PUT",
      });
      setSaved(!saved);
      onChange?.(!saved);
      window.dispatchEvent(
        new CustomEvent("favorite-change", { detail: { id, saved: !saved } }),
      );
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <span className={full ? "favorite-full" : "favorite-wrap"}>
      <button
        type="button"
        className={full ? "button secondary" : "favorite-button"}
        disabled={busy}
        onClick={toggle}
        aria-label={saved ? "Удалить из избранного" : "Добавить в избранное"}
        aria-pressed={saved}
      >
        <svg
          viewBox="0 0 24 24"
          width="21"
          height="21"
          aria-hidden="true"
          fill={saved ? "currentColor" : "none"}
          stroke="currentColor"
          strokeWidth="1.6"
        >
          <path d="M6 4h12v17l-6-4-6 4V4Z" />
        </svg>
        {full && (busy ? "Сохраняем…" : saved ? "В избранном" : "В избранное")}
      </button>
      {error && (
        <span className="favorite-error" role="alert">
          {error}
        </span>
      )}
    </span>
  );
}
export function FoodImage({
  src,
  title,
}: {
  src: string | null;
  title: string;
}) {
  const [failed, setFailed] = useState(false);
  return src && !failed ? (
    <img
      src={src}
      alt={title}
      loading="lazy"
      onError={() => setFailed(true)}
      referrerPolicy="no-referrer"
    />
  ) : (
    <div className="image-placeholder">
      <span aria-hidden="true">◌</span>
      <span>Фото отсутствует</span>
    </div>
  );
}
export function RecipeCard({ recipe }: { recipe: RecipeSummary }) {
  return (
    <article className="recipe-card">
      <div className="recipe-image">
        <Link href={"/recipes/" + recipe.id} tabIndex={-1} aria-hidden="true">
          <FoodImage src={recipe.image_url} title="" />
        </Link>
        <FavoriteButton id={recipe.id} initial={recipe.is_favorite} />
        <span className="category-badge">{CATEGORIES[recipe.category]}</span>
      </div>
      <div className="recipe-card-body">
        <div className="card-meta">
          <span>
            {recipe.cooking_time_minutes === null
              ? "Время не указано"
              : recipe.cooking_time_minutes + " мин"}
          </span>
          <span>
            {recipe.rating === null
              ? "Пока без оценок"
              : "★ " + recipe.rating.toFixed(1) + " · " + recipe.rating_count}
          </span>
        </div>
        <h3>
          <Link href={"/recipes/" + recipe.id}>{recipe.title}</Link>
        </h3>
        {recipe.score !== null ? (
          <div className="match-info">
            <div className="match-label">
              <strong>{Math.round(recipe.score * 100)}% совпадение</strong>
              <span>
                {recipe.matched_count} из {recipe.ingredient_count}
              </span>
            </div>
            <div className="match-track" aria-hidden="true">
              <span style={{ width: recipe.score * 100 + "%" }} />
            </div>
            <p>
              <span className="muted">Есть:</span>{" "}
              {recipe.matched.map((i) => i.name).join(", ")}
            </p>
            <p className={recipe.missing.length ? "missing" : "all-ready"}>
              {recipe.missing.length ? (
                <>
                  <strong>Докупить {recipe.missing_count}:</strong>{" "}
                  {recipe.missing.map((i) => i.name).join(", ")}
                </>
              ) : (
                "Всё необходимое уже есть"
              )}
            </p>
          </div>
        ) : (
          <p className="card-description">
            {recipe.description || "Посмотрите состав и пошаговый рецепт."}
          </p>
        )}
        <Link className="text-link" href={"/recipes/" + recipe.id}>
          Открыть рецепт <span aria-hidden="true">↗</span>
        </Link>
      </div>
    </article>
  );
}
