import type { Metadata } from "next";
import Link from "next/link";
import { SearchForm } from "../components/search-form.tsx";
import { getServices } from "../server/services.ts";
import { CATEGORIES } from "../lib/types.ts";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Подбор рецептов" };

const featuredCategories = [
  ["breakfast", "🍳"],
  ["salads", "🥗"],
  ["soups", "🍲"],
  ["main", "🍝"],
  ["baking", "🥐"],
  ["desserts", "🍰"],
] as const;

export default function Home() {
  const { repo } = getServices();
  return (
    <>
      <SearchForm ingredients={repo.listIngredients()} />
      <section className="browse-kitchen" aria-labelledby="browse-title">
        <div className="browse-heading">
          <h2 id="browse-title">Рецепты по категориям</h2>
          <Link className="text-link" href="/recipes">
            Весь каталог <span aria-hidden="true">↗</span>
          </Link>
        </div>
        <ul className="category-links">
          {featuredCategories.map(([category, emoji]) => (
            <li key={category}>
              <Link href={`/recipes?category=${category}`}>
                <span className="category-emoji" aria-hidden="true">
                  {emoji}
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
