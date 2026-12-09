"use client";
export default function ErrorPage({ reset }: { reset: () => void }) {
  return (
    <section className="empty-state">
      <h1>Не удалось загрузить страницу</h1>
      <p>Попробуйте ещё раз через несколько секунд.</p>
      <button className="button primary" onClick={reset}>
        Повторить
      </button>
    </section>
  );
}
