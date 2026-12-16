"use client";
import Link from "next/link";
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { CATEGORIES, type ReceiptHead } from "../lib/types.ts";
import { api } from "../lib/api-client.ts";

export function FavoriteButton({
  id,
  saved,
  full = false,
}: {
  id: string;
  saved: boolean;
  full?: boolean;
}) {
  const router = useRouter();
  const [busy, startTransition] = useTransition();
  const [error, setError] = useState("");

  function toggle() {
    setError("");
    startTransition(async () => {
      try {
        await api("/recipes/" + id + "/favorite", saved ? "DELETE" : "PUT");
        router.refresh();
      } catch (e) {
        setError((e as Error).message);
      }
    });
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

export function RecipeCard({ recipe }: { recipe: ReceiptHead }) {
  const href = "/recipes/" + recipe.id;
  const matchPercent = recipe.ingredient_count
    ? (recipe.matched.length / recipe.ingredient_count) * 100
    : 0;
  return (
    <article className="recipe-card">
      <div className="recipe-image">
        <Link href={href} tabIndex={-1} aria-hidden="true">
          <FoodImage src={recipe.image_url} title="" />
        </Link>
        <FavoriteButton id={recipe.id} saved={recipe.is_favorite} />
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
          <Link href={href}>{recipe.title}</Link>
        </h3>
        {matchPercent > 0 ? (
          <div className="match-info">
            <div className="match-label">
              <strong>{Math.round(matchPercent)}% совпадение</strong>
              <span>
                {recipe.matched.length} из {recipe.ingredient_count}
              </span>
            </div>
            <div className="match-track" aria-hidden="true">
              <span style={{ width: matchPercent + "%" }} />
            </div>
            <p>
              <span className="muted">Есть:</span>{" "}
              {recipe.matched.map((i) => i.name).join(", ")}
            </p>
            <p className={recipe.missing.length ? "missing" : "all-ready"}>
              {recipe.missing.length ? (
                <>
                  <strong>Докупить {recipe.missing.length}:</strong>{" "}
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
        <Link className="text-link" href={href}>
          Открыть рецепт <span aria-hidden="true">↗</span>
        </Link>
      </div>
    </article>
  );
}
