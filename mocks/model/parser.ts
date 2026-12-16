import { normalizeIngredient, type Ingredient } from "../../src/lib/types.ts";

/** Deterministic development mock. It is not a trained model or an accuracy claim. */
export function mockParse(
  text: string,
  catalog: Ingredient[],
): { include: string[]; exclude: string[] } {
  const normalized = normalizeIngredient(text);
  const variants: Record<string, string[]> = {
    "Яйцо куриное": ["яйцо", "яйца", "яиц", "яйцами", "яйцами куриными"],
    "Лук репчатый": ["лук", "лука", "луком", "луком репчатым"],
    Молоко: ["молока", "молоком"],
    "Сыр твердый": ["сыром твердым", "твердого сыра"],
    Сыр: ["сыра", "сыром"],
    Томат: ["томатов", "помидоров", "помидорки", "помидорами"],
    Картофель: ["картофеля", "картошки", "картошку"],
    Морковь: ["моркови", "морковкой", "морковка"],
    Чеснок: ["чеснока", "чесноком"],
    Рис: ["риса", "рисом"],
    Сахар: ["сахара"],
    Курица: ["курицы", "курицу"],
    Сметана: ["сметаны", "сметаной"],
    "Мука пшеничная": ["пшеничной муки"],
    "Масло сливочное": ["сливочного масла"],
    "Масло растительное": ["растительного масла"],
  };
  const occurrences: { start: number; end: number; name: string }[] = [];
  function find(phrase: string, name: string) {
    let at = normalized.indexOf(phrase);
    while (at !== -1) {
      const before = normalized[at - 1] ?? "",
        after = normalized[at + phrase.length] ?? "";
      if (!/[\p{L}\p{N}]/u.test(before) && !/[\p{L}\p{N}]/u.test(after))
        occurrences.push({ start: at, end: at + phrase.length, name });
      at = normalized.indexOf(phrase, at + 1);
    }
  }
  // При совпадении сначала выбираем название из словаря, затем форму слова из мока.
  for (const { name, normalized_name, aliases } of catalog) {
    find(normalized_name, name);
    for (const alias of aliases) find(alias, name);
  }
  for (const { name } of catalog)
    for (const variant of variants[name] ?? []) find(variant, name);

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
  const ids = new Map(catalog.map(({ name, id }) => [name, id]));
  return {
    include: [...include].map((name) => ids.get(name)!),
    exclude: [...exclude].map((name) => ids.get(name)!),
  };
}
