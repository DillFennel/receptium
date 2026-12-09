let sessionReady: Promise<void> | null = null;
export async function ensureSession(): Promise<void> {
  if (!sessionReady)
    sessionReady = fetch("/api/v1/ingredients", {
      cache: "no-store",
      credentials: "same-origin",
    })
      .then(async (r) => {
        if (!r.ok)
          throw new Error("Не удалось подготовить сеанс. Повторите попытку.");
      })
      .catch(() => {
        sessionReady = null;
        throw new Error(
          "Не удалось подготовить сеанс. Проверьте соединение и повторите попытку.",
        );
      });
  return sessionReady;
}
export async function api<T>(
  path: string,
  options: RequestInit = {},
): Promise<T> {
  if (options.method && options.method !== "GET") await ensureSession();
  let response: Response;
  try {
    response = await fetch("/api/v1" + path, {
      ...options,
      cache: "no-store",
      credentials: "same-origin",
      headers: {
        ...(options.body ? { "Content-Type": "application/json" } : {}),
        ...options.headers,
      },
    });
  } catch (error) {
    if (options.signal?.aborted) throw error;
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
