import test from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { loadCatalog } from "../src/domain/catalog.ts";
import { loadSeed } from "../src/data/seed.ts";
import { importRecipes } from "../src/data/importer.ts";
import { RecipeRepository } from "../src/server/repository.ts";
import { QueryParser } from "../src/server/query-parser.ts";
import { Sessions } from "../src/server/session.ts";
import { RateLimiter } from "../src/server/rate-limit.ts";
import { handleApi } from "../src/server/api.ts";
import { contractValidator } from "../src/lib/contracts.ts";
const catalog = loadCatalog(),
  recipes = loadSeed(catalog);
test("anonymous sessions isolate favorites/review editing while sharing aggregate rating and public text", async () => {
  const db = new DatabaseSync(":memory:");
  importRecipes(db, catalog, recipes);
  const services = {
    catalog,
    repo: new RecipeRepository(db),
    parser: new QueryParser(catalog, { modelUrl: "http://127.0.0.1:1" }),
    sessions: new Sessions("test-secret-only".repeat(4)),
    limiter: new RateLimiter(),
    origin: "http://localhost:3000",
    trustProxy: false,
  };
  const call = (
    method: string,
    path: string,
    cookie = "",
    body?: unknown,
    origin = services.origin,
  ) =>
    handleApi(
      new Request(services.origin + "/api/v1" + path, {
        method,
        headers: {
          cookie,
          origin,
          ...(body === undefined ? {} : { "content-type": "application/json" }),
        },
        body: body === undefined ? undefined : JSON.stringify(body),
      }),
      services,
    );
  const json = async (response: Response, schema: string) => {
    const v = await response.json();
    const valid = contractValidator("app", schema)(v);
    assert.equal(valid, true, JSON.stringify(v));
    return v.data;
  };
  try {
    assert.equal(
      (await call("GET", "/recipes")).headers.has("set-cookie"),
      false,
    );
    const first = await call("GET", "/ingredients"),
      second = await call("GET", "/ingredients");
    const ca = first.headers.get("set-cookie")!.split(";")[0],
      cb = second.headers.get("set-cookie")!.split(";")[0];
    assert.notEqual(ca, cb);
    assert.match(first.headers.get("set-cookie")!, /HttpOnly/);
    await json(first, "IngredientListResponse");
    const id = recipes[0].id;
    await json(
      await call("PUT", "/recipes/" + id + "/favorite", ca),
      "FavoriteResponse",
    );
    await call("PUT", "/recipes/" + id + "/favorite", ca);
    assert.equal(
      (
        await json(
          await call("GET", "/recipes?favorites_only=true", ca),
          "RecipeListResponse",
        )
      ).total,
      1,
    );
    assert.equal(
      (
        await json(
          await call("GET", "/recipes?favorites_only=true", cb),
          "RecipeListResponse",
        )
      ).total,
      0,
    );
    await json(
      await call("PUT", "/recipes/" + id + "/review", ca, {
        rating: 5,
        text: "<script>test</script>",
      }),
      "ReviewResponse",
    );
    await call("PUT", "/recipes/" + id + "/review", cb, { rating: 3 });
    let detail = await json(
      await call("GET", "/recipes/" + id, ca),
      "RecipeDetailResponse",
    );
    assert.equal(detail.rating, 4);
    assert.equal(detail.rating_count, 2);
    assert.equal(detail.reviews.total, 1);
    assert.equal(detail.own_review.rating, 5);
    assert.equal(detail.reviews.items[0].text, "<script>test</script>");
    assert.equal(JSON.stringify(detail).includes("session_hash"), false);
    await call("PUT", "/recipes/" + id + "/review", ca, {
      rating: 1,
      text: "",
    });
    detail = await json(
      await call("GET", "/recipes/" + id, ca),
      "RecipeDetailResponse",
    );
    assert.equal(detail.rating, 2);
    assert.equal(detail.rating_count, 2);
    assert.equal(detail.reviews.total, 0);
    await call("DELETE", "/recipes/" + id + "/review", cb);
    detail = await json(
      await call("GET", "/recipes/" + id, ca),
      "RecipeDetailResponse",
    );
    assert.equal(detail.rating_count, 1);
    assert.equal(detail.own_review.rating, 1);
    assert.equal(detail.is_favorite, true);
    await call("DELETE", "/recipes/" + id + "/favorite", ca);
    assert.equal(
      (
        await json(
          await call("GET", "/recipes/" + id, ca),
          "RecipeDetailResponse",
        )
      ).own_review.rating,
      1,
    );
    assert.equal(
      (
        await call("PUT", "/recipes/" + id + "/review", ca, {
          rating: 5,
          session_hash: "b".repeat(64),
        })
      ).status,
      422,
    );
    assert.equal(
      (
        await call("PUT", "/recipes/" + id + "/review", ca, {
          rating: 2,
          text: "x".repeat(1001),
        })
      ).status,
      422,
    );
    assert.equal(
      (
        await call(
          "PUT",
          "/recipes/" + id + "/favorite",
          ca,
          undefined,
          "https://other.invalid",
        )
      ).status,
      403,
    );
    const forged = ca.slice(0, -1) + (ca.endsWith("a") ? "b" : "a");
    assert.equal(
      (
        await json(
          await call("GET", "/recipes/" + id, forged),
          "RecipeDetailResponse",
        )
      ).own_review,
      null,
    );
    assert.equal(
      (await call("POST", "/ai/parse-query", ca, { text: "Есть яйца" })).status,
      503,
    );
    assert.equal((await call("GET", "/recipes", ca)).status, 200);
    importRecipes(db, catalog, recipes);
    assert.equal(
      services.repo.detail(id, services.sessions.read(ca)!.hash).own_review
        ?.rating,
      1,
    );
  } finally {
    db.close();
  }
});
test("AI rate limit is independent of ordinary catalog reads", async () => {
  const db = new DatabaseSync(":memory:");
  importRecipes(db, catalog, recipes);
  const limiter = new RateLimiter(),
    sessions = new Sessions("rate-test".repeat(8)),
    session = sessions.ensure(null),
    cookie = session.setCookie!.split(";")[0];
  const services = {
    catalog,
    repo: new RecipeRepository(db),
    parser: new QueryParser(catalog, { modelUrl: "http://127.0.0.1:1" }),
    sessions,
    limiter,
    origin: "http://localhost:3000",
    trustProxy: false,
  };
  try {
    for (let i = 0; i < 10; i++)
      limiter.check("ai:session:" + session.hash, 10);
    const response = await handleApi(
      new Request(services.origin + "/api/v1/ai/parse-query", {
        method: "POST",
        headers: {
          cookie,
          origin: services.origin,
          "content-type": "application/json",
        },
        body: JSON.stringify({ text: "Есть яйца" }),
      }),
      services,
    );
    assert.equal(response.status, 429);
    assert.equal(response.headers.get("retry-after"), "60");
    assert.equal(
      (
        await handleApi(
          new Request(services.origin + "/api/v1/recipes", {
            headers: { cookie },
          }),
          services,
        )
      ).status,
      200,
    );
  } finally {
    db.close();
  }
});
