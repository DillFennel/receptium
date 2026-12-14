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
  method: "GET" | "POST" | "PUT" | "DELETE" = "GET",
  data?: unknown,
): Promise<T> {
  const isWrite = method !== "GET";
  // Ждем пока предыдуший зпрос на запись не закончится
  while (isWrite && pendingWrite) await pendingWrite;

  const request = fetch("/api/v1" + path, {
    method,
    cache: "no-store",
    headers: data === undefined ? {} : { "Content-Type": "application/json" },
    body: JSON.stringify(data),
  }).catch(() => null); // при сетевой ошибке - null

  if (isWrite) pendingWrite = request; // сохраняем запрос в Promise
  const response = await request; // Ждем ответа от сервера
  if (isWrite) pendingWrite = null; // Убираем запрос из Promise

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
