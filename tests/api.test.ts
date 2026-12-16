import test from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { importSample, recipes } from "./fixtures.ts";
import { RecipeRepository } from "../src/server/database.ts";
import { createQueryParser } from "../src/server/model.ts";
import {
  createModelLimit,
  createSessionReader,
} from "../src/server/services.ts";
import { handleApi } from "../src/server/api.ts";
import { contractValidator } from "../src/lib/contracts.ts";
import { emptySelection } from "../src/lib/types.ts";

function testServices(db: DatabaseSync) {
  importSample(db);
  const repo = new RecipeRepository(db);
  return {
    repo,
    parseQuery: createQueryParser(repo, "http://127.0.0.1:1"),
    getSession: createSessionReader("test-secret-only".repeat(4)),
    checkModelLimit: createModelLimit(),
    origin: "http://localhost:3000",
  };
}

test("anonymous sessions isolate favorites/review editing while sharing aggregate rating and public text", async () => {
  const db = new DatabaseSync(":memory:");
  const services = testServices(db);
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
    const ingredients = await call("GET", "/ingredients");
    assert.equal(ingredients.headers.has("set-cookie"), false);
    await json(ingredients, "IngredientListResponse");
    const id = recipes[0].id;
    const first = await call("PUT", "/recipes/" + id + "/favorite"),
      second = await call("PUT", "/recipes/" + id + "/review", "", {
        rating: 3,
      });
    const ca = first.headers.get("set-cookie")!.split(";")[0],
      cb = second.headers.get("set-cookie")!.split(";")[0];
    assert.notEqual(ca, cb);
    assert.match(first.headers.get("set-cookie")!, /HttpOnly/);
    await json(first, "FavoriteResponse");
    await json(second, "ReviewResponse");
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
    let detail = await json(
      await call("GET", "/recipes/" + id, ca),
      "RecipeDetailResponse",
    );
    assert.equal(detail.rating, 4);
    assert.equal(detail.rating_count, 2);
    assert.equal(detail.reviews.length, 1);
    assert.equal(detail.own_review.rating, 5);
    assert.equal(detail.reviews[0].text, "<script>test</script>");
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
    assert.equal(detail.reviews.length, 0);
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
    importSample(db);
    assert.equal(
      services.repo.detail(id, services.getSession(ca).hash).own_review?.rating,
      1,
    );
  } finally {
    db.close();
  }
});
test("direct AI requests are limited per session and do not block catalog reads", async () => {
  const db = new DatabaseSync(":memory:");
  const services = testServices(db);
  services.parseQuery = async () => emptySelection();
  const parse = (cookie = "") =>
    handleApi(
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
  try {
    const first = await parse();
    const cookie = first.headers.get("set-cookie")!.split(";")[0];
    for (let i = 1; i < 10; i++)
      assert.equal((await parse(cookie)).status, 200);
    const response = await parse(cookie);
    assert.equal(response.status, 429);
    assert.equal(response.headers.get("retry-after"), "60");
    // У другого посетителя свой лимит даже при запуске без Nginx.
    for (let i = 0; i < 11; i++) assert.equal((await parse()).status, 200);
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
