import type { Metadata } from "next";
import Link from "next/link";
import { SearchForm } from "../components/search-form.tsx";
import { pageServices } from "../server/page-data.ts";
import { CATEGORIES } from "../domain/application.ts";
export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Подбор рецептов" };
export default async function Home() {
  const { ingredients } = await pageServices();
  return (
    <>
      <SearchForm ingredients={ingredients} />
      <section className="browse-kitchen" aria-labelledby="browse-title">
        <div className="browse-heading">
          <h2 id="browse-title">Рецепты по категориям</h2>
          <Link className="text-link" href="/recipes">
            Весь каталог <span aria-hidden="true">↗</span>
          </Link>
        </div>
        <ul className="category-links">
          {(
            [
              "breakfast",
              "salads",
              "soups",
              "main",
              "baking",
              "desserts",
            ] as const
          ).map((category, index) => (
            <li key={category}>
              <Link href={`/recipes?category=${category}`}>
                <span className="category-emoji" aria-hidden="true">
                  {["🍳", "🥗", "🍲", "🍝", "🥐", "🍰"][index]}
                </span>
                <span>{CATEGORIES[category]}</span>
                <span className="category-arrow" aria-hidden="true">
                  ↗
                </span>
              </Link>
            </li>
          ))}
        </ul>
      </section>
    </>
  );
}
