/** ru-v1; deliberately no stemming, substitutions or removal of punctuation. */
export function normalizeIngredient(text: string): string {
  return text
    .normalize("NFKC")
    .toLowerCase()
    .replaceAll("ё", "е")
    .replace(/\p{White_Space}+/gu, " ")
    .replace(/^ +| +$/g, "");
}
