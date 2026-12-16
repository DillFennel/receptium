"use client";
import Link from "next/link";
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { api } from "../lib/api-client.ts";
import { CATEGORIES, type ReceiptFull, type Review } from "../lib/types.ts";
import { FavoriteButton, FoodImage } from "./recipe-card.tsx";

const date = new Intl.DateTimeFormat("ru-RU", {
  day: "numeric",
  month: "long",
  year: "numeric",
  timeZone: "Europe/Moscow",
});

export function RecipeDetail({ data }: { data: ReceiptFull }) {
  return (
    <article className="recipe-detail">
      <Link className="back-link" href="/recipes">
        ← К каталогу
      </Link>
      <div className="detail-top">
        <div className="detail-heading">
          <p className="eyebrow">{CATEGORIES[data.category]}</p>
          <h1>{data.title}</h1>
          <p className="detail-description">{data.description}</p>
          <div className="detail-stats">
            <span>
              <strong>{data.cooking_time_minutes ?? "—"}</strong>минут
            </span>
            <span>
              <strong>{data.servings ?? "—"}</strong>порций
            </span>
            <span>
              <strong>
                {data.rating === null ? "—" : data.rating.toFixed(1)}
              </strong>
              Оценок {data.rating_count}
            </span>
          </div>
          <FavoriteButton id={data.id} saved={data.is_favorite} full />
        </div>
        <div className="detail-photo">
          <FoodImage src={data.image_url} title={data.title} />
        </div>
      </div>
      <div className="recipe-content">
        <aside className="ingredients-sheet">
          <h2>Ингредиенты</h2>
          <ul>
            {data.ingredients.map((line) => (
              <li key={line.id}>
                <span>{line.name}</span>
                <strong>{line.amount ?? "Не указано"}</strong>
              </li>
            ))}
          </ul>
          {!data.ingredients.length && (
            <p className="muted">
              В датасете нет списка ингредиентов. Проверьте состав в
              первоисточнике.
            </p>
          )}
        </aside>
        <section className="steps">
          <h2>Шаг за шагом</h2>
          {!data.steps.length && (
            <p className="muted">
              В датасете нет шагов приготовления. Откройте первоисточник по
              ссылке ниже.
            </p>
          )}
          <ol>
            {data.steps.map((step, i) => (
              <li key={i}>{step}</li>
            ))}
          </ol>
          <p className="source-note">
            Рецепт из открытого набора «Поварёнок».{" "}
            <a href={data.source.url} target="_blank" rel="noopener noreferrer">
              Открыть первоисточник ↗
            </a>
          </p>
        </section>
      </div>
      <Reviews data={data} />
    </article>
  );
}

function Reviews({ data }: { data: ReceiptFull }) {
  const router = useRouter();
  const [busy, startTransition] = useTransition();
  const [draft, setDraft] = useState({
    rating: data.own_review?.rating ?? 0,
    text: data.own_review?.text ?? "",
  });
  const [message, setMessage] = useState<{
    type: "error" | "success";
    text: string;
  }>();
  function save(remove = false) {
    const path = "/recipes/" + data.id + "/review";
    setMessage(undefined);
    startTransition(async () => {
      try {
        const saved = remove
          ? await api<void>(path, "DELETE")
          : await api<Review>(path, "PUT", draft);
        setDraft({ rating: saved?.rating ?? 0, text: saved?.text ?? "" });
        router.refresh();
        setMessage({
          type: "success",
          text: remove
            ? "Оценка и отзыв удалены."
            : "Спасибо! Ваша оценка сохранена.",
        });
      } catch (e) {
        setMessage({ type: "error", text: (e as Error).message });
      }
    });
  }

  return (
    <section className="reviews-section">
      <h2>Оценки и отзывы</h2>
      <div className="reviews-layout">
        <form
          className="review-form"
          onSubmit={(e) => {
            e.preventDefault();
            save();
          }}
        >
          <h3>{data.own_review ? "Ваша оценка" : "Поделитесь впечатлением"}</h3>
          <fieldset disabled={busy}>
            <legend>Оценка блюда</legend>
            <div className="star-picker">
              {[1, 2, 3, 4, 5].map((n) => (
                <button
                  type="button"
                  key={n}
                  className={n <= draft.rating ? "selected" : ""}
                  aria-label={"Оценить на " + n}
                  aria-pressed={draft.rating === n}
                  onClick={() => setDraft({ ...draft, rating: n })}
                >
                  ★
                </button>
              ))}
            </div>
          </fieldset>
          <label htmlFor="review-text">
            Отзыв <span className="muted">необязательно</span>
          </label>
          <textarea
            id="review-text"
            rows={4}
            maxLength={1000}
            value={draft.text}
            disabled={busy}
            onChange={(e) => setDraft({ ...draft, text: e.target.value })}
            placeholder="Что понравилось? Что бы вы добавили?"
          />
          <div className="review-counter">{[...draft.text].length} / 1000</div>
          <button
            className="button primary"
            type="submit"
            disabled={busy || !draft.rating}
          >
            {busy
              ? "Сохраняем…"
              : data.own_review
                ? "Обновить оценку"
                : "Оставить оценку"}
          </button>
          {data.own_review && (
            <button
              type="button"
              className="quiet-button danger"
              disabled={busy}
              onClick={() => save(true)}
            >
              Удалить оценку и отзыв
            </button>
          )}
          <p className="small muted">
            Оценка сохраняется для этого браузера. После очистки cookie доступ к
            её изменению будет утрачен.
          </p>
          {message && (
            <p
              role={message.type === "error" ? "alert" : "status"}
              className={`message ${message.type}`}
            >
              {message.text}
            </p>
          )}
        </form>
        <div className="reviews-list" aria-live="polite">
          {data.reviews.length ? (
            data.reviews.map((review, i) => (
              <article className="review" key={review.created_at + ":" + i}>
                <div className="review-meta">
                  <strong>Посетитель</strong>
                  <time dateTime={review.created_at}>
                    {date.format(new Date(review.created_at))}
                  </time>
                </div>
                <span
                  className="review-stars"
                  aria-label={"Оценка " + review.rating + " из 5"}
                >
                  {"★".repeat(review.rating)}
                  {"☆".repeat(5 - review.rating)}
                </span>
                <p>{review.text}</p>
              </article>
            ))
          ) : (
            <p className="muted">
              Пока нет текстовых отзывов. Оценки без комментария учитываются в
              общем рейтинге.
            </p>
          )}
        </div>
      </div>
    </section>
  );
}
