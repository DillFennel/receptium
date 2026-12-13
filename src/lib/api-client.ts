// Одновременные первые записи должны использовать одну и ту же сессию.
let sessionReady: Promise<void> | null = null;
async function ensureSession() {
  const response = await fetch("/api/v1/ingredients", { cache: "no-store" });
  if (!response.ok) throw new Error("Не удалось подготовить сеанс.");
}

export async function api<T>(
  path: string,
  method: "GET" | "POST" | "PUT" | "DELETE" = "GET",
  data?: unknown,
): Promise<T> {
  if (method !== "GET") {
    sessionReady ??= ensureSession().catch(() => {
      sessionReady = null;
      throw new Error("Не удалось подготовить сеанс. Повторите попытку.");
    });
    await sessionReady;
  }

  let response: Response;
  try {
    response = await fetch("/api/v1" + path, {
      method,
      cache: "no-store",
      headers: data === undefined ? {} : { "Content-Type": "application/json" },
      body: JSON.stringify(data),
    });
  } catch {
    throw new Error(
      "Нет соединения с сервером. Введённые данные сохранены — повторите попытку.",
    );
  }
  if (response.status === 204) return undefined as T;
  let body;
  try {
    body = await response.json();
  } catch {
    throw new Error(
      response.status === 429
        ? "Слишком много запросов. Попробуйте через минуту."
        : response.status === 413
          ? "Запрос слишком длинный. Сократите текст."
          : "Сервер временно недоступен. Повторите попытку.",
    );
  }
  if (!response.ok)
    throw new Error(body.error?.message ?? "Не удалось выполнить запрос.");
  return body.data as T;
}
