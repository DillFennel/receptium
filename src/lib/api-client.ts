// Как фронтенд обращается к бекенду

// Запросы на запись в одной вкладке выполняются по очереди
let pendingWrite: Promise<Response | null> | null = null;

// Nginx может вернуть ошибку без сообщения
const errorMessages: Record<number, string> = {
  413: "Запрос слишком длинный. Сократите текст.",
  429: "Слишком много запросов. Попробуйте через минуту.",
};

export async function api<T>(
  path: string,
  method: "POST" | "PUT" | "DELETE",
  data?: unknown,
): Promise<T> {
  // Ждём предыдущую запись, чтобы браузер успел получить cookie сессии.
  while (pendingWrite) await pendingWrite;

  pendingWrite = fetch("/api/v1" + path, {
    method,
    headers: data === undefined ? {} : { "Content-Type": "application/json" },
    body: JSON.stringify(data),
  }).catch(() => null); // при сетевой ошибке - null

  const response = await pendingWrite;
  pendingWrite = null;

  if (!response) {
    throw new Error(
      "Нет соединения с сервером. Введённые данные сохранены — повторите попытку.",
    );
  }
  // Запрос вернул пустоту
  if (response.status === 204) return undefined as T;

  const body = await response.json().catch(() => null);
  if (response.ok && body) return body.data as T;

  throw new Error(
    body?.error?.message ??
      errorMessages[response.status] ??
      "Сервер временно недоступен. Повторите попытку.",
  );
}
