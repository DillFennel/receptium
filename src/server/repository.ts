import type { DatabaseSync } from "node:sqlite";
import { normalizeIngredient } from "../domain/normalize.ts";
import type {
  Category,
  IngredientRef,
  RecipeDetail,
  RecipePage,
  RecipeSummary,
  Review,
  SearchFilters,
} from "../domain/application.ts";
import { ApiError } from "../lib/errors.ts";

type Row = Record<string, unknown>;
const numberOrNull = (v: unknown) =>
  v === null || v === undefined ? null : Number(v);
const asReview = (r: Row): Review => ({
  rating: Number(r.rating),
  text: r.text === null ? null : String(r.text),
  created_at: String(r.created_at),
  updated_at: String(r.updated_at),
});
export class RecipeRepository {
  db: DatabaseSync;
  constructor(db: DatabaseSync) {
    this.db = db;
  }
  requireRecipe(id: string) {
    if (!this.db.prepare("SELECT 1 FROM recipes WHERE id=?").get(id))
      throw new ApiError(404, "RECIPE_NOT_FOUND", "Рецепт не найден.");
  }
  private summary(row: Row): RecipeSummary {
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
      matched_count: null,
      missing_count: null,
      score: null,
    };
  }
  search(f: SearchFilters, sessionHash: string | null): RecipePage {
    // Aggregate only recipes containing available ingredients. The plain catalog
    // uses the title/category indexes without scanning all ingredient rows.
    const cte = f.include.length
      ? `WITH matches AS (SELECT recipe_id,COUNT(*) AS matched_count FROM recipe_ingredients
        WHERE ingredient_id IN (SELECT value FROM json_each(?)) GROUP BY recipe_id) `
      : "";
    const params: (string | number)[] = f.include.length
      ? [JSON.stringify(f.include)]
      : [];
    const conditions: string[] = [];
    const q = normalizeIngredient(f.q);
    if (q) {
      conditions.push("instr(r.normalized_title,?)>0");
      params.push(q);
    }
    if (f.category) {
      conditions.push("r.category=?");
      params.push(f.category);
    }
    if (f.max_time !== null) {
      conditions.push("r.cooking_time_minutes<=?");
      params.push(f.max_time);
    }
    if (f.exclude.length) {
      conditions.push(`NOT EXISTS(SELECT 1 FROM recipe_ingredients ri
        WHERE ri.recipe_id=r.id AND ri.ingredient_id IN (SELECT value FROM json_each(?)))`);
      params.push(JSON.stringify(f.exclude));
      // An unknown composition cannot be treated as free of excluded ingredients.
      conditions.push(
        "EXISTS(SELECT 1 FROM recipe_ingredients ri WHERE ri.recipe_id=r.id)",
      );
    }
    for (const id of f.required) {
      conditions.push(
        "EXISTS(SELECT 1 FROM recipe_ingredients ri WHERE ri.recipe_id=r.id AND ri.ingredient_id=?)",
      );
      params.push(id);
    }
    if (f.favorites_only) {
      conditions.push(
        "EXISTS(SELECT 1 FROM favorites WHERE recipe_id=r.id AND session_hash=?)",
      );
      params.push(sessionHash ?? "");
    }
    const where =
      " FROM recipes r " +
      (f.include.length ? "JOIN matches c ON c.recipe_id=r.id " : "") +
      (conditions.length ? "WHERE " + conditions.join(" AND ") : "");
    const total = Number(
      this.db.prepare(cte + "SELECT COUNT(*) AS n" + where).get(...params)?.n ??
        0,
    );
    const ingredientCount =
      "(SELECT COUNT(*) FROM recipe_ingredients ri WHERE ri.recipe_id=r.id)";
    const score = "CAST(c.matched_count AS REAL)/" + ingredientCount;
    const missing = "(" + ingredientCount + "-c.matched_count)";
    const order = f.include.length
      ? (f.sort === "missing"
          ? `${missing} ASC,${score} DESC`
          : `${score} DESC,${missing} ASC`) +
        ",r.cooking_time_minutes IS NULL ASC,r.cooking_time_minutes ASC,r.id ASC"
      : "r.normalized_title ASC,r.id ASC";
    const rows = this.db
      .prepare(
        cte +
          `SELECT r.*,${ingredientCount} AS ingredient_count,
      (SELECT AVG(rating) FROM reviews WHERE recipe_id=r.id) AS rating,
      (SELECT COUNT(*) FROM reviews WHERE recipe_id=r.id) AS rating_count,
      EXISTS(SELECT 1 FROM favorites WHERE recipe_id=r.id AND session_hash=?) AS is_favorite` +
          where +
          ` ORDER BY ${order} LIMIT ? OFFSET ?`,
      )
      .all(
        ...params.slice(0, f.include.length ? 1 : 0),
        sessionHash ?? "",
        ...params.slice(f.include.length ? 1 : 0),
        f.page_size,
        (f.page - 1) * f.page_size,
      );
    const items = rows.map((row) => this.summary(row));
    if (f.include.length && items.length) {
      const byRecipe = new Map<string, IngredientRef[]>();
      const lines = this.db
        .prepare(
          `SELECT ri.recipe_id,i.id,i.name FROM recipe_ingredients ri
        JOIN ingredients i ON i.id=ri.ingredient_id WHERE ri.recipe_id IN (SELECT value FROM json_each(?))
        ORDER BY ri.position`,
        )
        .all(JSON.stringify(items.map((r) => r.id)));
      for (const line of lines) {
        const list = byRecipe.get(String(line.recipe_id)) ?? [];
        list.push({ id: String(line.id), name: String(line.name) });
        byRecipe.set(String(line.recipe_id), list);
      }
      const available = new Set(f.include);
      for (const recipe of items) {
        const ingredients = byRecipe.get(recipe.id) ?? [];
        recipe.matched = ingredients.filter((i) => available.has(i.id));
        recipe.missing = ingredients.filter((i) => !available.has(i.id));
        recipe.matched_count = recipe.matched.length;
        recipe.missing_count = recipe.missing.length;
        recipe.score = recipe.matched.length / recipe.ingredient_count;
      }
    }
    return {
      items,
      total,
      page: f.page,
      page_size: f.page_size,
      total_pages: Math.ceil(total / f.page_size),
    };
  }
  detail(
    id: string,
    sessionHash: string | null,
    page = 1,
    pageSize = 10,
  ): RecipeDetail {
    const row = this.db
      .prepare(
        `SELECT r.*,
      (SELECT COUNT(*) FROM recipe_ingredients WHERE recipe_id=r.id) AS ingredient_count,
      (SELECT AVG(rating) FROM reviews WHERE recipe_id=r.id) AS rating,
      (SELECT COUNT(*) FROM reviews WHERE recipe_id=r.id) AS rating_count,
      EXISTS(SELECT 1 FROM favorites WHERE recipe_id=r.id AND session_hash=?) AS is_favorite
      FROM recipes r WHERE r.id=?`,
      )
      .get(sessionHash ?? "", id);
    if (!row) throw new ApiError(404, "RECIPE_NOT_FOUND", "Рецепт не найден.");
    const ingredients = this.db
      .prepare(
        `SELECT ri.*,i.name FROM recipe_ingredients ri
      JOIN ingredients i ON i.id=ri.ingredient_id WHERE ri.recipe_id=? ORDER BY ri.position`,
      )
      .all(id)
      .map((line) => ({
        ingredient: { id: String(line.ingredient_id), name: String(line.name) },
        position: Number(line.position),
        original_name: String(line.original_name),
        amount_text:
          line.amount_text === null ? null : String(line.amount_text),
      }));
    const total = Number(
      this.db
        .prepare(
          "SELECT COUNT(*) AS n FROM reviews WHERE recipe_id=? AND text IS NOT NULL",
        )
        .get(id)?.n ?? 0,
    );
    const reviews = this.db
      .prepare(
        `SELECT rating,text,created_at,updated_at FROM reviews
      WHERE recipe_id=? AND text IS NOT NULL ORDER BY created_at DESC,session_hash ASC LIMIT ? OFFSET ?`,
      )
      .all(id, pageSize, (page - 1) * pageSize)
      .map(asReview);
    const own = sessionHash
      ? this.db
          .prepare(
            "SELECT rating,text,created_at,updated_at FROM reviews WHERE recipe_id=? AND session_hash=?",
          )
          .get(id, sessionHash)
      : undefined;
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
      reviews: {
        items: reviews,
        total,
        page,
        page_size: pageSize,
        total_pages: Math.ceil(total / pageSize),
      },
    };
  }
  setFavorite(id: string, sessionHash: string, saved: boolean) {
    this.requireRecipe(id);
    if (saved) {
      this.db
        .prepare(
          "INSERT INTO favorites(session_hash,recipe_id) VALUES(?,?) ON CONFLICT DO NOTHING",
        )
        .run(sessionHash, id);
    } else
      this.db
        .prepare("DELETE FROM favorites WHERE session_hash=? AND recipe_id=?")
        .run(sessionHash, id);
    return { is_favorite: saved };
  }
  saveReview(
    id: string,
    sessionHash: string,
    review: { rating: number; text: string | null },
  ): Review {
    this.requireRecipe(id);
    this.db
      .prepare(
        `INSERT INTO reviews(session_hash,recipe_id,rating,text) VALUES(?,?,?,?)
      ON CONFLICT(session_hash,recipe_id) DO UPDATE SET rating=excluded.rating,text=excluded.text,
      updated_at=strftime('%Y-%m-%dT%H:%M:%fZ','now')`,
      )
      .run(sessionHash, id, review.rating, review.text);
    return asReview(
      this.db
        .prepare(
          "SELECT rating,text,created_at,updated_at FROM reviews WHERE session_hash=? AND recipe_id=?",
        )
        .get(sessionHash, id)!,
    );
  }
  deleteReview(id: string, sessionHash: string) {
    this.requireRecipe(id);
    this.db
      .prepare("DELETE FROM reviews WHERE session_hash=? AND recipe_id=?")
      .run(sessionHash, id);
  }
}
