# Запуск и развёртывание

## Локальная разработка
Нужен Node.js 24+. Из корня проекта:
~~~sh
npm ci
npm run dev
~~~
Открыть http://localhost:3000. Next.js и отдельный mock завершаются по Ctrl+C. При первом обращении автоматически создаются SQLite и локальный секрет анонимных сессий в .local. Повторный импорт сохраняет ID, избранное и отзывы.

Для изменения настроек скопировать .env.example в .env. Если задан MODEL_URL, npm run dev не запускает mock. Обычная разработка не требует Docker. .env, SQLite и секрет исключены из Git.

## Production без Docker
~~~sh
npm ci
npm run build
~~~
Задать APP_ORIGIN (точный origin), SESSION_SECRET (случайные 48 байт в base64url), MODEL_URL и DATABASE_PATH. Запускать отдельный сервис модели и npm start за Nginx. Для standalone используется .next/standalone/server.js с копированием .next/static, data, contracts и database; Dockerfile уже выполняет эти операции.

SESSION_SECRET обязателен при NODE_ENV=production. Утрата или замена секрета лишает посетителей доступа к редактированию прежних записей. Саму базу это не удаляет.

## Docker Compose
Нужны Docker Engine и Docker Compose 2.24.4+ (HTTPS override использует !override). В .env задать:
~~~dotenv
APP_ORIGIN=http://localhost:8080
SESSION_SECRET=заменить-на-случайный-секрет-длиной-минимум-32-символа
~~~
Генерация секрета: node -e "console.log(require('crypto').randomBytes(48).toString('base64url'))".
~~~sh
docker compose up --build -d
docker compose logs -f app model nginx
~~~
Адрес — http://localhost:8080. SQLite хранится в томе recipe-data. Приложение и mock не публикуют свои порты наружу. При сбое модели приложение продолжает обслуживать каталог, ручной подбор, избранное и отзывы.

HTTP-конфигурация предназначена для локальной проверки контейнеров. Публичный вариант — HTTPS ниже.

## Домен и HTTPS
1. Направить DNS домена на сервер; открыть порты 80 и 443.
2. Получить сертификат домена, например через Certbot/DNS challenge. Подготовить каталог с fullchain.pem и privkey.pem. Приватный ключ не добавлять в Git.
3. В .env задать APP_ORIGIN=https://ваш-домен и TLS_CERT_DIR с абсолютным путём к каталогу сертификата.
4. Запустить:
~~~sh
docker compose -f compose.yaml -f compose.https.yaml up --build -d
~~~
Проверить редирект HTTP → HTTPS, сертификат, загрузку каталога, Secure/HttpOnly cookie и сохранение избранного. Для автоматического обновления сертификата настроить Certbot timer и reload Nginx. Домен и сертификат определяются фактическим сервером.

Nginx ограничивает частоту AI-запросов и размер тела, передаёт проверенный X-Real-IP. Включать TRUST_PROXY=true следует только за таким прокси. Приложение дополнительно ограничивает AI-запросы по сессии и IP, проверяет Origin у изменений. Персональные ответы не попадают в общий кэш.

## Резервная копия
Онлайн-копия использует SQLite backup API, поэтому согласованна и при WAL:
~~~sh
npm run backup
# В контейнере:
docker compose exec app node scripts/backup.ts /app/.local/backups/recipes.sqlite
docker compose cp app:/app/.local/backups/recipes.sqlite ./recipes-backup.sqlite
~~~
Для восстановления остановить приложение, сохранить текущий том отдельной копией, заменить SQLite проверенной резервной копией, убрать старые -wal/-shm только при остановленном приложении и вернуть исходный SESSION_SECRET. После запуска проверить PRAGMA integrity_check, количество рецептов, избранное и отзывы. docker compose down сохраняет том; down -v удаляет его.

## Настоящая модель
Заменить сервис model образом сокомандника с внутренним портом 8000 либо направить MODEL_URL на другой HTTP-сервис. Приложение использует POST /v1/parse-query с телом {"text":"полный запрос"} и ожидает {"include":["названия"],"exclude":["названия"]}. Общий словарь — data/ingredient-catalog.json. Подробнее: contracts/model.openapi.json и docs/model-integration.md.

