import { notFound } from "next/navigation";
import { pageServices } from "../../../server/page-data.ts";
import { RecipeDetail } from "../../../components/recipe-detail.tsx";
import { ApiError } from "../../../lib/errors.ts";
export const dynamic = "force-dynamic";
export async function generateMetadata({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params,
    { services, hash } = await pageServices();
  try {
    return { title: services.repo.detail(id, hash).title };
  } catch {
    return { title: "Рецепт" };
  }
}
export default async function Recipe({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params,
    { services, hash } = await pageServices();
  try {
    return <RecipeDetail initial={services.repo.detail(id, hash)} />;
  } catch (error) {
    if (error instanceof ApiError && error.status === 404) notFound();
    throw error;
  }
}
