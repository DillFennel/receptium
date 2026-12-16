import { cache } from "react";
import { notFound } from "next/navigation";
import { pageServices } from "../../../server/services.ts";
import { RecipeDetail } from "../../../components/recipe-detail.tsx";
import { ApiError } from "../../../lib/types.ts";

export const dynamic = "force-dynamic";
type RecipeProps = { params: Promise<{ id: string }> };

// Заголовок вкладки и страница используют один рецепт в рамках запроса.
const getRecipe = cache(async (id: string) => {
  const { repo, sessionHash } = await pageServices();
  try {
    return repo.detail(id, sessionHash);
  } catch (error) {
    if (error instanceof ApiError && error.status === 404) notFound();
    throw error;
  }
});

export async function generateMetadata({ params }: RecipeProps) {
  const recipe = await getRecipe((await params).id);
  return { title: recipe.title };
}

export default async function Recipe({ params }: RecipeProps) {
  const recipe = await getRecipe((await params).id);
  return <RecipeDetail key={recipe.id} data={recipe} />;
}
