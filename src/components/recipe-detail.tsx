"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import { api } from "../client/api.ts";
import {
  CATEGORIES,
  type RecipeDetail as Detail,
} from "../domain/application.ts";
import { FavoriteButton, FoodImage } from "./recipe-card.tsx";
const date = (value: string) =>
  new Intl.DateTimeFormat("ru-RU", {
    day: "numeric",
    month: "long",
    year: "numeric",
    timeZone: "Europe/Moscow",
  }).format(new Date(value));

export function RecipeDetail({ initial }: { initial: Detail }) {
  const [data, setData] = useState(initial),
    [rating, setRating] = useState(initial.own_review?.rating ?? 0),
    [text, setText] = useState(initial.own_review?.text ?? "");
  const [busy, setBusy] = useState(false),
    [error, setError] = useState(""),
    [notice, setNotice] = useState("");
  useEffect(() => {
    setData(initial);
    setRating(initial.own_review?.rating ?? 0);
    setText(initial.own_review?.text ?? "");
  }, [initial]);
  async function reload(page = 1) {
    const next = await api<Detail>(
      "/recipes/" + data.id + "?reviews_page=" + page,
    );
    setData(next);
    return next;
  }
  async function save(remove = false) {
    setBusy(true);
    setError("");
    setNotice("");
    try {
      await api("/recipes/" + data.id + "/review", {
        method: remove ? "DELETE" : "PUT",
        ...(remove ? {} : { body: JSON.stringify({ rating, text }) }),
      });
      const next = await reload(1);
      setRating(next.own_review?.rating ?? 0);
      setText(next.own_review?.text ?? "");
      setNotice(
        remove ? "Оценка и отзыв удалены." : "Спасибо! Ваша оценка сохранена.",
      );
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  async function changePage(page: number) {
    setBusy(true);
    setError("");
    try {
      await reload(page);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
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
              {data.rating_count} оценок
            </span>
          </div>
          <FavoriteButton id={data.id} initial={data.is_favorite} full />
        </div>
        <div className="detail-photo">
          <FoodImage src={data.image_url} title={data.title} />
        </div>
      </div>
      <div className="recipe-content">
        <aside className="ingredients-sheet">
          <h2>Ингредиенты</h2>
          <p className="muted">
            {data.servings
              ? "На " + data.servings + " порций"
              : "Количество порций не указано"}
          </p>
          <ul>
            {data.ingredients.map((line) => (
              <li key={line.ingredient.id}>
                <span>{line.ingredient.name}</span>
                <strong>{line.amount_text ?? "Не указано"}</strong>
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
              <li key={i}>
                <span className="step-number">
                  {String(i + 1).padStart(2, "0")}
                </span>
                <p>{step}</p>
              </li>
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
      <section className="reviews-section">
        <div className="reviews-heading">
          <div>
            <p className="eyebrow">Как получилось у вас?</p>
            <h2>Оценки и отзывы</h2>
          </div>
          <div className="rating-total">
            <strong>
              {data.rating === null
                ? "Нет оценок"
                : "★ " + data.rating.toFixed(1)}
            </strong>
            <span>{data.rating_count} голосов</span>
          </div>
        </div>
        <div className="reviews-layout">
          <form
            className="review-form"
            onSubmit={(e) => {
              e.preventDefault();
              void save();
            }}
          >
            <h3>
              {data.own_review ? "Ваша оценка" : "Поделитесь впечатлением"}
            </h3>
            <fieldset disabled={busy}>
              <legend>Оценка блюда</legend>
              <div className="star-picker">
                {[1, 2, 3, 4, 5].map((n) => (
                  <button
                    type="button"
                    key={n}
                    className={n <= rating ? "selected" : ""}
                    aria-label={"Оценить на " + n}
                    aria-pressed={rating === n}
                    onClick={() => setRating(n)}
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
              value={text}
              onChange={(e) => setText(e.target.value)}
              placeholder="Что понравилось? Что бы вы добавили?"
            />
            <div className="review-counter">{[...text].length} / 1000</div>
            <button
              className="button primary"
              type="submit"
              disabled={busy || !rating}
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
                onClick={() => void save(true)}
              >
                Удалить оценку и отзыв
              </button>
            )}
            <p className="small muted">
              Оценка сохраняется для этого браузера. После очистки cookie доступ
              к её изменению будет утрачен.
            </p>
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
          </form>
          <div className="reviews-list" aria-live="polite">
            {data.reviews.items.length ? (
              data.reviews.items.map((review, i) => (
                <article className="review" key={review.created_at + ":" + i}>
                  <div className="review-meta">
                    <strong>Посетитель</strong>
                    <time dateTime={review.created_at}>
                      {date(review.created_at)}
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
              <div className="empty-reviews">
                <h3>Первый отзыв может быть вашим</h3>
                <p>Оценки без комментария учитываются в общем рейтинге.</p>
              </div>
            )}
            {data.reviews.total_pages > 1 && (
              <div className="pagination">
                <button
                  type="button"
                  className="button secondary"
                  disabled={busy || data.reviews.page <= 1}
                  onClick={() => void changePage(data.reviews.page - 1)}
                >
                  Назад
                </button>
                <span>
                  {data.reviews.page} / {data.reviews.total_pages}
                </span>
                <button
                  type="button"
                  className="button secondary"
                  disabled={
                    busy || data.reviews.page >= data.reviews.total_pages
                  }
                  onClick={() => void changePage(data.reviews.page + 1)}
                >
                  Далее
                </button>
              </div>
            )}
          </div>
        </div>
      </section>
    </article>
  );
}
