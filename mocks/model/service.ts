import {
  createServer,
  type IncomingMessage,
  type ServerResponse,
} from "node:http";
import { setTimeout as delay } from "node:timers/promises";
import { queryText, readJsonBody } from "../../src/lib/contracts.ts";
import { ApiError, type Ingredient } from "../../src/lib/types.ts";
import { mockParse } from "./parser.ts";

export type MockMode =
  "normal" | "unavailable" | "timeout" | "invalid-response";

export function createMockModel(
  catalog: Ingredient[],
  options: { mode?: MockMode; delayMs?: number } = {},
) {
  const mode = options.mode ?? "normal";

  async function handleRequest(req: IncomingMessage, res: ServerResponse) {
    try {
      if (req.method === "GET" && req.url === "/health/ready") {
        handleHealth(res);
      } else if (req.method === "POST" && req.url === "/v1/parse-query") {
        await handleParseQuery(req, res);
      } else {
        send(res, 404, {
          error: { code: "NOT_FOUND", message: "Маршрут не найден." },
        });
      }
    } catch (error) {
      const known =
        error instanceof ApiError
          ? error
          : new ApiError(500, "INTERNAL_ERROR", "Ошибка mock-сервиса.");
      send(res, known.status, known.toResponseBody());
    }
  }

  function handleHealth(res: ServerResponse) {
    const unavailable = mode === "unavailable";
    send(res, unavailable ? 503 : 200, {
      status: unavailable ? "unavailable" : "ready",
    });
  }

  async function handleParseQuery(req: IncomingMessage, res: ServerResponse) {
    if (mode === "unavailable") {
      throw new ApiError(503, "MODEL_UNAVAILABLE", "Mock: сервис недоступен.");
    }

    const body = await readJsonBody(req);
    const text = queryText(body);

    if (mode === "timeout") {
      return simulateTimeout(res, options.delayMs ?? 12000);
    }
    if (mode === "invalid-response") {
      return send(res, 200, { include: "не массив", exclude: [] });
    }
    send(res, 200, mockParse(text, catalog));
  }

  function send(res: ServerResponse, status: number, body: unknown) {
    res.writeHead(status, {
      "Content-Type": "application/json; charset=utf-8",
    });
    res.end(JSON.stringify(body));
  }

  const server = createServer(handleRequest);
  server.requestTimeout = 15000;
  server.headersTimeout = 10000;
  return server;
}

async function simulateTimeout(res: ServerResponse, delayMs: number) {
  const abort = new AbortController();
  res.once("close", () => abort.abort());
  try {
    await delay(delayMs, undefined, { signal: abort.signal });
  } catch {
    return;
  }
  throw new ApiError(504, "MODEL_TIMEOUT", "Mock: таймаут.");
}
