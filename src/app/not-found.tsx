import Link from "next/link";
export default function NotFound() {
  return (
    <section className="empty-state">
      <p className="eyebrow">404</p>
      <h1>Такой страницы нет</h1>
      <p>Но в каталоге ещё много вкусных идей.</p>
      <Link href="/recipes" className="button primary">
        Открыть каталог
      </Link>
    </section>
  );
}
