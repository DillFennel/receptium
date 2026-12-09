import { cookies } from "next/headers";
import { getServices } from "./services.ts";
export async function pageServices() {
  const services = getServices();
  const jar = await cookies();
  const hash = services.sessions.read(jar.toString())?.hash ?? null;
  const ingredients = services.catalog.data.ingredients
    .map(({ id, name }) => ({ id, name }))
    .sort((a, b) => a.name.localeCompare(b.name, "ru"));
  return { services, hash, ingredients };
}
export function searchParamsToURL(
  params: Record<string, string | string[] | undefined>,
) {
  const out = new URLSearchParams();
  for (const [key, value] of Object.entries(params))
    if (value !== undefined)
      for (const item of Array.isArray(value) ? value : [value])
        out.append(key, item);
  return out;
}
