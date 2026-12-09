import type { IngredientCatalog } from "../../src/domain/catalog.ts";
import { normalizeIngredient } from "../../src/domain/normalize.ts";

/** Deterministic development mock. It is not a trained model or an accuracy claim. */
export function mockParse(
  text: string,
  catalog: IngredientCatalog,
): { include: string[]; exclude: string[] } {
  const normalized = normalizeIngredient(text);
  const variants: Record<string, string[]> = {
    "Яйцо куриное": ["яйцо", "яйца", "яиц", "яйцами", "яйцами куриными"],
    "Лук репчатый": ["лук", "лука", "луком", "луком репчатым"],
    Молоко: ["молока", "молоком"],
    "Сыр твердый": ["сыр", "сыра", "сыром"],
    Томат: ["томатов", "помидоров", "помидорки", "помидорами"],
    Картофель: ["картофеля", "картошки", "картошку"],
    Морковь: ["моркови", "морковкой"],
    Рис: ["риса", "рисом"],
    Сахар: ["сахара"],
    Курица: ["курицы", "курицу"],
    Сметана: ["сметаны", "сметаной"],
    "Мука пшеничная": ["пшеничной муки"],
    "Масло сливочное": ["сливочного масла"],
    "Масло растительное": ["растительного масла"],
  };
  const names = new Map<string, string>();
  for (const ingredient of catalog.data.ingredients)
    for (const alias of [
      ingredient.normalized_name,
      ...ingredient.aliases,
      ...(variants[ingredient.name] ?? []),
    ])
      names.set(normalizeIngredient(alias), ingredient.name);
  // An exact catalog name or curated alias always wins over a mock-only inflection.
  for (const [name, ingredient] of catalog.exact)
    names.set(name, ingredient.name);
  // Ambiguous words remain unresolved for the UI, not guessed as a particular product.
  for (const name of ["масло", "перец", "мука"])
    if (!names.has(name)) names.set(name, name);
  const occurrences: { start: number; end: number; name: string }[] = [];
  for (const [phrase, name] of names) {
    let at = normalized.indexOf(phrase);
    while (at !== -1) {
      const before = normalized[at - 1] ?? "",
        after = normalized[at + phrase.length] ?? "";
      if (!/[\p{L}\p{N}]/u.test(before) && !/[\p{L}\p{N}]/u.test(after))
        occurrences.push({ start: at, end: at + phrase.length, name });
      at = normalized.indexOf(phrase, at + 1);
    }
  }
  occurrences.sort((a, b) => a.start - b.start || b.end - a.end);
  const matched: typeof occurrences = [];
  let end = -1;
  for (const row of occurrences)
    if (row.start >= end) {
      matched.push(row);
      end = row.end;
    }
  const include = new Set<string>(),
    exclude = new Set<string>();
  let excluded = false,
    previous = 0;
  for (const match of matched) {
    const gap = normalized.slice(previous, match.start);
    if (/[.!?;\n]/.test(gap)) excluded = false;
    const cues = [
      ...gap.matchAll(
        /без|исключ(?:и|ить|аю|аем)|не\s+(?:хочу|добавляй|добавлять|нужно|надо|люблю)|не\s+использ(?:уй|овать)|у\s+меня|имеется|имеются|есть|добав(?:ь|ить|ляем)|с\s+(?=\S)/gu,
      ),
    ];
    for (const cue of cues) excluded = /^(без|исключ|не\s)/.test(cue[0]);
    (excluded ? exclude : include).add(match.name);
    previous = match.end;
  }
  return { include: [...include], exclude: [...exclude] };
}
