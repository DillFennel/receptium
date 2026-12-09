import test from "node:test";
import assert from "node:assert/strict";
import { once } from "node:events";
import type { AddressInfo } from "node:net";
import { createMockModel, type MockMode } from "../mocks/model/service.ts";
import { loadCatalog, IngredientCatalog } from "../src/domain/catalog.ts";
import { QueryParser, resolveNames } from "../src/server/query-parser.ts";
import { ApiError } from "../src/lib/errors.ts";
import { contractValidator } from "../src/lib/contracts.ts";
const catalog = loadCatalog();
async function withMock(
  mode: MockMode,
  work: (parser: QueryParser) => Promise<void>,
  modelCatalog = catalog,
) {
  const server = createMockModel(modelCatalog, { mode, delayMs: 1000 });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  try {
    await work(
      new QueryParser(catalog, {
        modelUrl: "http://127.0.0.1:" + (server.address() as AddressInfo).port,
        timeoutMs: mode === "timeout" ? 100 : 2000,
      }),
    );
  } finally {
    server.closeAllConnections();
    await new Promise<void>((r) => server.close(() => r()));
  }
}
const errorIs = (status: number, code: string) => (error: unknown) =>
  error instanceof ApiError && error.status === status && error.code === code;
test("full text travels through HTTP; negated products go to exclude and require no third model array", async () => {
  await withMock("normal", async (parser) => {
    const result = await parser.parse(
      {
        text: "Есть куриные яйца, репчатый лук и рис. Хочу без молока и сыра.",
      },
      "request-test",
    );
    assert.deepEqual(
      result.include.map((i) => i.name),
      ["Яйцо куриное", "Лук репчатый", "Рис"],
    );
    assert.ok(result.exclude.some((i) => i.name === "Молоко"));
    assert.equal(
      result.include.some((i) => i.name === "Молоко"),
      false,
    );
    assert.ok(
      contractValidator(
        "app",
        "ParseResponse",
      )({ data: result, request_id: "5dff2d17-0b2f-4f3a-ad3c-7835c28ee106" }),
    );
    const empty = await parser.parse(
      { text: "Подскажи что-нибудь вкусное" },
      "request-empty",
    );
    assert.deepEqual(empty.include, []);
    assert.deepEqual(empty.exclude, []);
  });
});
test("dictionary mapping deduplicates aliases and preserves unresolved/conflicting names for confirmation", () => {
  const result = resolveNames(
    { include: ["помидор", "Томат", "масло"], exclude: ["томаты"] },
    catalog,
  );
  assert.equal(result.include.length, 1);
  assert.equal(result.conflicts.length, 1);
  assert.deepEqual(result.unresolved, [{ group: "include", name: "масло" }]);
});
test("model failures distinguish unavailability, timeout and invalid JSON shape", async () => {
  for (const [mode, status, code] of [
    ["unavailable", 503, "MODEL_UNAVAILABLE"],
    ["timeout", 504, "MODEL_TIMEOUT"],
    ["invalid-response", 502, "MODEL_INVALID_RESPONSE"],
  ] as const)
    await withMock(mode, async (parser) => {
      await assert.rejects(
        parser.parse({ text: "Есть яйца" }, "request"),
        errorIs(status, code),
      );
    });
});
test("a different shared dictionary is reported as an integration error", async () => {
  const other = new IngredientCatalog(JSON.stringify(catalog.data));
  await withMock(
    "normal",
    async (parser) => {
      await assert.rejects(
        parser.parse({ text: "Есть яйца" }, "request"),
        errorIs(503, "MODEL_CATALOG_MISMATCH"),
      );
    },
    other,
  );
});
