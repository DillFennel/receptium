// Запросы к БД

import type { DatabaseSync } from "node:sqlite";
import {
  ApiError,
  normalizeIngredient,
  type Category,
  type Ingredient,
  type ReceiptFull,
  type ReceiptHead,
  type RecipePage,
  type Review,
  type SearchFilters,
} from "../lib/types.ts";

type Row = Record<string, unknown>; // Одна строка результата SQL-запроса

// Преобразует значение в число, иначе null
const numberOrNull = (v: unknown) => (v == null ? null : Number(v));

// Поля у ингридиента в таблице
const ingredientFields = "i.id,i.name,i.normalized_name,i.aliases_json";
// Преобразует строку из БД в ингридиент
const asIngredient = (row: Row): Ingredient => ({
  id: String(row.id),
  name: String(row.name),
  normalized_name: String(row.normalized_name),
  aliases: JSON.parse(String(row.aliases_json)),
});

// Поля у отзыва в таблице
const reviewFields = "rating, text, created_at, updated_at";
// Преобразует строку из БД в отзыв
const asReview = (r: Row): Review => ({
  rating: Number(r.rating),
  text: r.text === null ? null : String(r.text),
  created_at: String(r.created_at),
  updated_at: String(r.updated_at),
});

// Поля у рецепта в таблице (расчитываем кол-во ингридиентов, рейтинг, кол-во оценок, есть ли в избраном)
const recipeFields = `r.id, r.title, r.category, r.description, r.cooking_time_minutes, r.image_url,
  (SELECT COUNT(*) FROM recipe_ingredients WHERE recipe_id=r.id) AS ingredient_count,
  (SELECT AVG(rating) FROM reviews WHERE recipe_id=r.id) AS rating,
  (SELECT COUNT(*) FROM reviews WHERE recipe_id=r.id) AS rating_count,
  EXISTS(SELECT 1 FROM favorites WHERE recipe_id=r.id AND session_hash=?) AS is_favorite`;

const eggs = {
  common: [
    "яйцо",
    "яйца",
    "яйцо куриное",
    "яйцо сырое",
    "яйцо отварное",
    "яйца отварные",
    "яйцо вареное",
  ],
  other: ["яйцо перепелиное", "перепелиные яйца"],
};
const productVariants = new Map([
  ["яйцо", eggs],
  ["яйца", eggs],
  [
    "лук",
    {
      common: ["лук репчатый", "лук репчастый", "луковица", "луковица большая"],
      other: [
        "лук белый",
        "лук красный",
        "лук репчатый красный",
        "лук зеленый",
        "лук-порей",
        "лук-шалот",
        "шнитт-лук",
        "порошок луковый",
      ],
    },
  ],
  [
    "сыр",
    {
      common: ["сыр твердый", "сыр полутвердый", "сыр голландский"],
      other: [
        "сыр плавленый",
        "сыр козий",
        "сыр голубой",
        "сыр адыгейский",
        "сыр сулугуни",
        "сыр копченый",
        "сыр сливочный",
        "сыр колбасный",
        "сыр мягкий",
        "сыр творожный",
        "моцарелла",
        "пармезан",
        "фета",
        "рикотта",
        "фетаки",
        "сырок плавленый",
        "плавленый сырок",
      ],
    },
  ],
]);

// Класс для работы с БД
export class RecipeRepository {
  // Общие названия в датасете имеют собственные ID. Для поиска учитываем
  // распространённые варианты, сохраняя точность явно выбранных видов.
  private productIds(item: Ingredient, exclude = false): string[] {
    const variants = productVariants.get(item.normalized_name);
    if (!variants) return [item.id];
    const names = exclude
      ? [...variants.common, ...variants.other]
      : variants.common;
    const rows = this.db
      .prepare(
        "SELECT id FROM ingredients WHERE normalized_name IN (SELECT value FROM json_each(?))",
      )
      .all(JSON.stringify(names));
    return [...new Set([item.id, ...rows.map((row) => String(row.id))])];
  }

  private readonly db: DatabaseSync; // открытое подключение к БД

  constructor(db: DatabaseSync) {
    this.db = db;
  }

  // Вернуть все ингридиенты
  listIngredients(): Ingredient[] {
    const rows = this.db
      .prepare(`SELECT ${ingredientFields} FROM ingredients i`) // подготовка SQL-запроса
      .all(); // выполнение запроса
    return rows
      .map(asIngredient) // преобразуем строки в ингридиенты
      .sort((a, b) => a.name.localeCompare(b.name, "ru")); // сортируем по названию
  }

  // Возвращаем продукты по их ID.
  ingredientsByIds(ids: string[]): Ingredient[] {
    const query = this.db.prepare(`
      SELECT ${ingredientFields}
      FROM json_each(?) input JOIN ingredients i ON i.id = input.value
      ORDER BY input.key`); // Тут ? еще не передали
    return query.all(JSON.stringify(ids)).map(asIngredient); // параметр передаем на этапе all
  }

  // Возвращаем продукты по их именам
  ingredientsByNames(names: string[]): Ingredient[] {
    if (!names.length) return [];
    const query = this.db.prepare(`
      SELECT ${ingredientFields}
      FROM json_each(?) input JOIN ingredients i
        ON i.normalized_name = input.value
        OR EXISTS (SELECT 1 FROM json_each(i.aliases_json) a WHERE a.value = input.value)
      GROUP BY i.id ORDER BY MIN(input.key)`);
    return query
      .all(JSON.stringify(names.map(normalizeIngredient)))
      .map(asIngredient);
  }

  // Проверяем, что рецепт существует
  private requireRecipe(id: string) {
    if (!this.db.prepare("SELECT 1 FROM recipes WHERE id=?").get(id))
      throw new ApiError(404, "RECIPE_NOT_FOUND", "Рецепт не найден.");
  }

  // Преобразует строку из ответа БД в объект ReceiptHead
  private summary(row: Row): ReceiptHead {
    return {
      id: String(row.id),
      title: String(row.title),
      description: String(row.description),
      category: row.category as Category,
      cooking_time_minutes: numberOrNull(row.cooking_time_minutes),
      image_url: row.image_url === null ? null : String(row.image_url),
      ingredient_count: Number(row.ingredient_count),
      rating: numberOrNull(row.rating),
      rating_count: Number(row.rating_count ?? 0),
      is_favorite: !!row.is_favorite,
      matched: [],
      missing: [],
    };
  }

  // Поиск рецептов
  search(filters: SearchFilters, sessionHash: string | null): RecipePage {
    // Собираем запрос с учётом фильтров.
    const groups = new Map(
      filters.include.map((item) => [item.id, this.productIds(item)]),
    );
    const available = new Set([...groups.values()].flat());
    const excluded = filters.exclude.flatMap((item) =>
      this.productIds(item, true),
    );
    const required = filters.required.map(
      (item) => groups.get(item.id) ?? [item.id],
    );
    const { from, params, order } = searchQuery(
      filters,
      sessionHash,
      available,
      excluded,
      required,
    );
    const { page, page_size } = filters;

    // Считаем все подходящие рецепты.
    const count = this.db.prepare(`SELECT COUNT(*) AS total ${from}`);
    const total = Number(count.get(...params)?.total);

    // Берем нужную страницу
    const offset = (page - 1) * page_size;
    const cards = this.db.prepare(`
      SELECT ${recipeFields} ${from}
      ORDER BY ${order} LIMIT ? OFFSET ?`);
    // Рецепты со страницы
    const items = cards
      .all(sessionHash, ...params, page_size, offset)
      .map(this.summary);

    if (filters.include.length && items.length)
      this.markIngredients(items, available);
    return {
      items,
      total,
      page,
      page_size,
      total_pages: Math.ceil(total / page_size),
    };
  }

  // Ингридиенты для рецептов
  private recipeIngredients(ids: string[]) {
    const query = this.db.prepare(`
      SELECT ri.recipe_id, ri.position, ri.amount_text, ${ingredientFields}
      FROM recipe_ingredients ri JOIN ingredients i ON i.id=ri.ingredient_id
      WHERE ri.recipe_id IN (SELECT value FROM json_each(?))
      ORDER BY ri.position`);
    return query.all(JSON.stringify(ids));
  }

  // Считает какие ингридиенты совпадают и сколько не хватает
  private markIngredients(items: ReceiptHead[], ids: Set<string>) {
    const recipes = new Map(items.map((item) => [item.id, item]));
    for (const row of this.recipeIngredients([...recipes.keys()])) {
      const recipe = recipes.get(String(row.recipe_id))!;
      const ingredient = asIngredient(row);
      if (ids.has(ingredient.id)) recipe.matched.push(ingredient);
      else recipe.missing.push(ingredient);
    }
  }

  // Получаем полную информацию о рецепте
  detail(id: string, sessionHash: string | null): ReceiptFull {
    const query = this.db.prepare(`
      SELECT ${recipeFields}, r.servings, r.steps_json, r.source_url,
             r.source_dataset, r.source_record_id, r.source_license
      FROM recipes r WHERE r.id=?`);
    const row = query.get(sessionHash, id);
    if (!row) throw new ApiError(404, "RECIPE_NOT_FOUND", "Рецепт не найден.");
    // Находим ингридиенты
    const ingredients = this.recipeIngredients([id]).map((line) => ({
      ...asIngredient(line),
      position: Number(line.position),
      amount: line.amount_text === null ? null : String(line.amount_text),
    }));

    // Находим отзывы
    const reviews = this.db.prepare(`
      SELECT ${reviewFields} FROM reviews WHERE recipe_id=? AND text IS NOT NULL
      ORDER BY created_at DESC, session_hash`);
    const ownReview = this.db.prepare(`
      SELECT ${reviewFields} FROM reviews WHERE recipe_id=? AND session_hash=?`);
    const own = sessionHash && ownReview.get(id, sessionHash);
    return {
      ...this.summary(row),
      ingredients,
      servings: numberOrNull(row.servings),
      steps: JSON.parse(String(row.steps_json)),
      source: {
        url: String(row.source_url),
        dataset: String(row.source_dataset),
        record_id: String(row.source_record_id),
        license: String(row.source_license),
      },
      own_review: own ? asReview(own) : null,
      reviews: reviews.all(id).map(asReview),
    };
  }

  // Добавить или удалить рецепт из избраного
  setFavorite(id: string, sessionHash: string, saved: boolean) {
    this.requireRecipe(id);
    const sql = saved
      ? "INSERT INTO favorites(session_hash,recipe_id) VALUES(?,?) ON CONFLICT DO NOTHING"
      : "DELETE FROM favorites WHERE session_hash=? AND recipe_id=?";
    this.db.prepare(sql).run(sessionHash, id);
    return { is_favorite: saved };
  }

  // Добавить отзыв
  saveReview(
    id: string,
    sessionHash: string,
    review: { rating: number; text: string | null },
  ): Review {
    this.requireRecipe(id);
    const save = this.db.prepare(`
      INSERT INTO reviews(session_hash, recipe_id, rating, text) VALUES(?,?,?,?)
      ON CONFLICT(session_hash, recipe_id) DO UPDATE SET
        rating=excluded.rating, text=excluded.text, updated_at=strftime('%Y-%m-%dT%H:%M:%fZ','now')
      RETURNING ${reviewFields}`);
    return asReview(save.get(sessionHash, id, review.rating, review.text)!);
  }

  // Удалить отзыв
  deleteReview(id: string, sessionHash: string) {
    this.requireRecipe(id);
    this.db
      .prepare("DELETE FROM reviews WHERE session_hash=? AND recipe_id=?")
      .run(sessionHash, id);
  }
}

// Для фильтры для поиска рецептов
function searchQuery(
  filters: SearchFilters,
  sessionHash: string | null,
  available: Set<string>,
  excluded: string[],
  required: string[][],
) {
  let from = "FROM recipes r";
  let order = "r.normalized_title, r.id";
  const params: (string | number)[] = [];
  const conditions: string[] = [];
  function filter(condition: string, value: string | number) {
    conditions.push(condition);
    params.push(value);
  }

  // Если пользователь выбрал хоть один include
  if (filters.include.length) {
    from += ` JOIN (
      SELECT ri.recipe_id, COUNT(*) AS matched,
        (SELECT COUNT(*) FROM recipe_ingredients WHERE recipe_id=ri.recipe_id) AS size
      FROM recipe_ingredients ri
      WHERE ingredient_id IN (SELECT value FROM json_each(?))
      GROUP BY ri.recipe_id
    ) products ON products.recipe_id=r.id`;
    params.push(JSON.stringify([...available]));
    const overlap = "1.0 * products.matched / products.size DESC"; // Доля совпавших
    const missing = "products.size - products.matched"; // Кол-во недостающих
    order =
      filters.sort === "missing"
        ? `${missing}, ${overlap}`
        : `${overlap}, ${missing}`;
    order += ", r.cooking_time_minutes IS NULL, r.cooking_time_minutes, r.id";
  }

  const query = normalizeIngredient(filters.query);
  if (query) filter("instr(r.normalized_title, ?) > 0", query); // По подстроке названия
  if (filters.category) filter("r.category=?", filters.category); // По категории
  if (filters.max_time !== null)
    filter("r.cooking_time_minutes<=?", filters.max_time); // По времени приготовления
  if (filters.favorites_only)
    // Только избраное
    filter(
      "EXISTS (SELECT 1 FROM favorites WHERE recipe_id=r.id AND session_hash=?)",
      sessionHash ?? "",
    );

  const composition = "SELECT 1 FROM recipe_ingredients WHERE recipe_id=r.id";
  // Хотя бы один вариант каждого обязательного продукта.
  for (const group of required)
    filter(
      `EXISTS (${composition} AND ingredient_id IN (SELECT value FROM json_each(?)))`,
      JSON.stringify(group),
    );
  if (excluded.length)
    filter(
      `NOT EXISTS (${composition} AND ingredient_id IN (SELECT value FROM json_each(?)))`,
      JSON.stringify(excluded),
    );
  if (conditions.length) from += " WHERE " + conditions.join(" AND ");
  return { from, params, order };
}
