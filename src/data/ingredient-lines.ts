import type { Recipe } from "../domain/types.ts";
type Line = Recipe["ingredients"][number];
/** Preserve the amounts as written; do not add unlike units or invent quantities. */
export function mergeIngredientLines(lines: Line[]): Line[] {
  const groups = new Map<string, Line[]>();
  for (const line of lines) {
    const group = groups.get(line.ingredient_id) ?? [];
    group.push(line);
    groups.set(line.ingredient_id, group);
  }
  return [...groups.values()].map((group) => ({
    ...group[0],
    amount_text:
      group.length === 1
        ? group[0].amount_text
        : group
            .map((line) => line.amount_text ?? "количество не указано")
            .join(" + "),
  }));
}
