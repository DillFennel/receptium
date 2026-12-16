import test from "node:test";
import assert from "node:assert/strict";
import { once } from "node:events";
import type { AddressInfo } from "node:net";
import { createServer } from "node:http";
import { createMockModel, type MockMode } from "../mocks/model/service.ts";
import { catalog, createCatalogRepo } from "./fixtures.ts";
import { createQueryParser, resolveIds } from "../src/server/model.ts";
import { ApiError } from "../src/lib/types.ts";
import { contractValidator } from "../src/lib/contracts.ts";
const repo = createCatalogRepo();
async function withMock(
  mode: MockMode,
  work: (parseQuery: ReturnType<typeof createQueryParser>) => Promise<void>,
) {
  const server = createMockModel(catalog, { mode, delayMs: 1000 });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  try {
    const url = "http://127.0.0.1:" + (server.address() as AddressInfo).port;
    await work(createQueryParser(repo, url, mode === "timeout" ? 100 : 2000));
  } finally {
    server.closeAllConnections();
    await new Promise<void>((r) => server.close(() => r()));
  }
}
const errorIs = (status: number, code: string) => (error: unknown) =>
  error instanceof ApiError && error.status === status && error.code === code;
test("full text travels through HTTP; negated products go to exclude and require no third model array", async () => {
  await withMock("normal", async (parseQuery) => {
    const result = await parseQuery({
      text: "Есть куриные яйца, репчатый лук и рис. Хочу без молока и сыра.",
    });
    assert.deepEqual(
      result.include.map((i) => i.name),
      ["Яйцо куриное", "Лук репчатый", "Рис"],
    );
    assert.ok(result.exclude.some((i) => i.name === "Молоко"));
    assert.equal(
      result.include.some((i) => i.name === "Молоко"),
      false,
    );
    assert.ok(contractValidator("app", "ParseResponse")({ data: result }));
    const empty = await parseQuery({ text: "Подскажи что-нибудь вкусное" });
    assert.deepEqual(empty.include, []);
    assert.deepEqual(empty.exclude, []);
  });
});
test("ID mapping deduplicates ingredients and prioritizes exclusions", () => {
  const tomato = catalog.find((item) => item.name === "Томат")!;
  const rice = catalog.find((item) => item.name === "Рис")!;
  const potato = catalog.find((item) => item.name === "Картофель")!;
  const result = resolveIds(
    { include: [tomato.id, rice.id, rice.id, potato.id], exclude: [tomato.id] },
    repo,
  );
  assert.deepEqual(result, {
    include: [rice, potato],
    exclude: [tomato],
    required: [],
  });
});
test("unknown model IDs are rejected rather than silently removed", () => {
  assert.throws(
    () =>
      resolveIds(
        { include: ["00000000-0000-4000-8000-000000000000"], exclude: [] },
        repo,
      ),
    errorIs(502, "MODEL_INVALID_RESPONSE"),
  );
});
test("model catalog mismatch is reported instead of accepting incorrect IDs", async () => {
  const server = createServer((request, response) => {
    assert.match(
      String(request.headers["x-catalog-version"]),
      /^[a-f0-9]{64}$/,
    );
    response.writeHead(409, { "Content-Type": "application/json" });
    response.end(JSON.stringify({ detail: "catalog mismatch" }));
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  try {
    const url = "http://127.0.0.1:" + (server.address() as AddressInfo).port;
    await assert.rejects(
      createQueryParser(repo, url, 2000)({ text: "яйцо" }),
      errorIs(502, "MODEL_INVALID_RESPONSE"),
    );
  } finally {
    server.closeAllConnections();
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
});
test("model failures distinguish unavailability, timeout and invalid JSON shape", async () => {
  for (const [mode, status, code] of [
    ["unavailable", 503, "MODEL_UNAVAILABLE"],
    ["timeout", 504, "MODEL_TIMEOUT"],
    ["invalid-response", 502, "MODEL_INVALID_RESPONSE"],
  ] as const)
    await withMock(mode, async (parseQuery) => {
      await assert.rejects(
        parseQuery({ text: "Есть яйца" }),
        errorIs(status, code),
      );
    });
});
