# Как развернуть «Рецептиум» в Yandex Cloud

Инструкция для первого запуска и обновлений из [DillFennel/receptium](https://github.com/DillFennel/receptium), ветка `main`. Команды с пометкой **Mac** выполняй в терминале из корня проекта. Команды **ВМ** выполняй после подключения по SSH на Ubuntu. В примерах пользователь сервера — `ubuntu`. Замени адрес из примера и домен своими значениями.

**Что получится.** Одна ВМ запускает Nginx, Next.js с SQLite, FastAPI с deepvk/USER2-small и Ollama с Qwen 2.5 1.5B. GitHub Actions проверяет каждый push. ВМ раз в три минуты проверяет результат и забирает только успешно проверенную версию. Для публичного репозитория не нужны токен GitHub и ключ доступа к ВМ в GitHub Secrets.

**Расходы.** До создания ВМ проверь оценку в консоли вместе с диском и IPv4. Если используешь грант, проверь его остаток и срок действия перед запуском. При ориентире 5 838 ₽ за 30 дней гранта в 4 000 ₽ хватит примерно на 20 суток непрерывной работы. Срок гранта не равен сроку бесплатной работы. В [Биллинге](https://console.yandex.cloud/billing) создай [уведомления о потреблении](https://yandex.cloud/ru/docs/billing/operations/budgets) на 50, 80 и 95% бюджета. Проверь, что расчёт учитывает потребление до вычета гранта. Уведомления не выключают ВМ.

## 1. Подготовить GitHub до аренды сервера

**Mac.** Проверь, что в репозитории есть актуальный код, а полный набор рецептов доступен локально.

```bash
git status -sb
git remote -v
ls -lh data/recipes.jsonl
shasum -a 256 data/recipes.jsonl
```

Сохрани контрольную сумму. Если файла нет, используй [инструкцию набора данных](data/README.md). Файл занимает около 403 МиБ и исключён из Git. В репозиторий не добавляй базу, ключи, файлы `.env` и содержимое `.local`.

Проверки описаны в [check.yml](.github/workflows/check.yml). Сохрани имя файла, по нему ВМ запрашивает статус.

**Mac.** Если работаешь в `main` и нет других подготовленных к коммиту файлов, выполни команды ниже. При защищённой ветке добавь файл через pull request.

```bash
git add .github/workflows/check.yml .gitignore .dockerignore .env.example DEPLOYMENT.md
git diff --cached --stat
git commit -m "Проверять сборку и тесты Рецептиума в GitHub Actions"
git push origin main
```

В [Actions](https://github.com/DillFennel/receptium/actions) дождись зелёной отметки именно у последнего push в main. Эти проверки используют тестовые рецепты и заглушку. Настоящую модель проверим на ВМ. Ограничь право записи в main доверенными участниками и включи проверку изменений через pull request. Код из main будет выполняться на сервере с правами Docker.

## 2. Создать ВМ и настроить доступ

**Mac.** Сгенерируй отдельный ключ с парольной фразой. Если файл уже есть, не перезаписывай его. В консоль вставляй только содержимое файла с окончанием `.pub`.

```bash
ssh-keygen -t ed25519 -f ~/.ssh/receptium_yc -C receptium
pbcopy < ~/.ssh/receptium_yc.pub
```

В [консоли](https://console.yandex.cloud/) выбери каталог default → Compute Cloud → Виртуальные машины → Создать. Сверь форму с [инструкцией Yandex Cloud](https://yandex.cloud/ru/docs/compute/quickstart/quick-create-linux).

| Поле | Рекомендуемое значение |
|---|---|
| Имя | receptium |
| Образ | Ubuntu 24.04 LTS, x86-64 |
| Ресурсы | 4 vCPU, 100% доля, 8 ГБ RAM, без GPU |
| Диск | Сетевой SSD 50 ГБ |
| Прерываемая ВМ | Выключено |
| Сеть | Доступная подсеть default с выходом в интернет |
| Публичный IPv4 | Автоматически, затем [сделать статическим](https://yandex.cloud/ru/docs/vpc/operations/set-static-ip) |
| Доступ | Обычный SSH-ключ, логин ubuntu, вставить открытый ключ |

Для ВМ создай группу безопасности. Входящий TCP 22 разреши только со своего внешнего IPv4 с маской /32, TCP 80 и 443 — из 0.0.0.0/0. Разреши исходящий трафик для загрузки пакетов и моделей. Проверь, что другие привязанные группы не дают лишнего доступа. Порты 3000, 8000, 8080 и 11434 не открывай. Если домашний IP изменится, обнови правило SSH.

**Mac.** В новом окне терминала повторно задай IP. При первом подключении сверь отпечаток ключа хоста по доверенному каналу, например в консоли ВМ.

```bash
IP=203.0.113.10
ssh -i ~/.ssh/receptium_yc ubuntu@"$IP"
```

## 3. Установить Docker и забрать проект

**ВМ.** Команды рассчитаны на чистую Ubuntu. Источник — [репозиторий Docker для Ubuntu](https://docs.docker.com/engine/install/ubuntu/).

```bash
sudo apt-get update
sudo apt-get install -y ca-certificates curl git jq openssl certbot
sudo install -m 0755 -d /etc/apt/keyrings
sudo curl -fsSL https://download.docker.com/linux/ubuntu/gpg -o /etc/apt/keyrings/docker.asc
sudo chmod a+r /etc/apt/keyrings/docker.asc
echo "deb [arch=$(dpkg --print-architecture) signed-by=/etc/apt/keyrings/docker.asc] https://download.docker.com/linux/ubuntu $(. /etc/os-release && echo "$VERSION_CODENAME") stable" | sudo tee /etc/apt/sources.list.d/docker.list
sudo apt-get update
sudo apt-get install -y docker-ce docker-ce-cli containerd.io docker-buildx-plugin docker-compose-plugin
sudo systemctl enable --now docker
sudo docker compose version
git clone --branch main https://github.com/DillFennel/receptium.git ~/receptium
cd ~/receptium
git log -1 --oneline
```

Нужен Docker Compose версии 2.24.4 или новее из-за [синтаксиса !override](https://docs.docker.com/reference/compose-file/merge/). Сверь хеш последнего коммита с зелёной проверкой GitHub.

**Mac, второе окно.** Передай только файл рецептов. Рабочая SQLite с локальными отзывами остаётся на Mac.

```bash
IP=203.0.113.10
scp -i ~/.ssh/receptium_yc data/recipes.jsonl ubuntu@"$IP":receptium/data/recipes.jsonl
```

**ВМ.** Сравни хеш с шагом 1. При несовпадении повтори передачу. Создай отдельный серверный ключ сессий один раз. В дальнейшем сохраняй его, иначе браузеры потеряют доступ к своим отзывам и избранному.

```bash
cd ~/receptium
sha256sum data/recipes.jsonl
umask 077
if [ ! -e .env ]; then
  printf 'SESSION_SECRET=%s\nAPP_ORIGIN=http://localhost:8080\n' "$(openssl rand -hex 48)" > .env
fi
sudo docker compose -f compose.yaml -f compose.ai.yaml config --quiet
```

## 4. Первый запуск с настоящей моделью

**ВМ.** Для первого запуска используем HTTP только через SSH. Функция `dc` действует в текущем терминале. Каталог проекта и имя проекта Compose должны оставаться прежними, чтобы сохранялась привязка к томам.

```bash
cd ~/receptium
dc() { sudo docker compose -f compose.yaml -f compose.ai.yaml "$@"; }
dc up -d ollama
dc exec -T ollama ollama pull qwen2.5:1.5b
dc build model app
dc up -d model app
dc logs --tail=40 model app
dc ps
```

Сборка скачивает PyTorch и модель эмбеддингов. Первая проверка работоспособности приложения запускает импорт 154 158 рецептов в пустой том. Это может занять несколько минут. Временный статус unhealthy во время импорта возможен. Дождись `healthy` у app. Если статус не меняется, проверь логи и `df -h /`. Не удаляй том с базой.

```bash
dc exec -T ollama ollama list
dc exec -T app node -e "fetch('http://model:8000/health').then(r=>r.json()).then(console.log)"
dc up -d nginx
```

**Mac.** Оставь этот терминал открытым и перейди на [localhost:8080](http://localhost:8080). Используй именно localhost, как указано в APP_ORIGIN.

```bash
IP=203.0.113.10
ssh -i ~/.ssh/receptium_yc -N -L 8080:127.0.0.1:8080 ubuntu@"$IP"
```

Проверь «Есть куритца и рис, но без чеснока». Ожидаются курица и рис в наличии, чеснок в исключениях. Отметь рис обязательным, открой рецепт, проверь состав. Проверь добавление и удаление избранного. В логах `dc logs --tail=20 ollama model` должны быть обращения к модели. Замерь время повторного запроса на CPU. Скорость на Mac с Metal не служит прогнозом для ВМ.

Если нужен только показ через свой ноутбук, можно остановиться на этом этапе. Для общедоступной ссылки и автоматического обновления по инструкции ниже нужен домен.

## 5. Открыть сайт по HTTPS

В DNS своего домена создай A-запись на статический IPv4 ВМ. Для примеров ниже замени `food.example.org` реальным именем. Удали устаревшую AAAA-запись только для этого имени, если она указывает на другой сервер. Дождись обновления DNS. Порт 80 должен быть доступен извне и свободен на ВМ. Тестовый Nginx занимает только 8080.

**ВМ.** Сначала выпусти сертификат. Укажи свою почту и ознакомься с условиями Let's Encrypt. Если выпуск не удался, оставайся на шаге 4 до устранения ошибки.

```bash
cd ~/receptium
DOMAIN=food.example.org
getent ahostsv4 "$DOMAIN"
sudo certbot certonly --standalone --cert-name receptium -d "$DOMAIN"
```

Сертификаты Certbot — символьные ссылки. Скопируй сами файлы за пределы репозитория и контекста Docker. Создай обработчик для следующих продлений.

```bash
sudo tee /etc/letsencrypt/renewal-hooks/deploy/receptium >/dev/null <<'HOOK'
#!/bin/sh
set -eu
[ "$RENEWED_LINEAGE" = /etc/letsencrypt/live/receptium ] || exit 0
install -d -m 700 /etc/receptium/tls
install -m 644 "$RENEWED_LINEAGE/fullchain.pem" /etc/receptium/tls/fullchain.pem
install -m 600 "$RENEWED_LINEAGE/privkey.pem" /etc/receptium/tls/privkey.pem
HOOK
sudo chmod 755 /etc/letsencrypt/renewal-hooks/deploy/receptium
sudo env RENEWED_LINEAGE=/etc/letsencrypt/live/receptium /etc/letsencrypt/renewal-hooks/deploy/receptium
sed -i '/^APP_ORIGIN=/d; /^TLS_CERT_DIR=/d' .env
printf 'APP_ORIGIN=https://%s\nTLS_CERT_DIR=/etc/receptium/tls\n' "$DOMAIN" >> .env
dc() { sudo docker compose -f compose.yaml -f compose.ai.yaml -f compose.https.yaml "$@"; }
dc config --quiet
dc up -d --wait --wait-timeout 300
dc exec -T nginx nginx -t
curl -fsS "https://$DOMAIN/api/v1/ingredients" | jq '.data.items | length'
```

Ожидаемый результат — 1097. Открой сайт по HTTPS и повтори разбор текста. При ошибке 403 сравни фактический адрес в браузере с APP_ORIGIN. Значение должно содержать схему https и точное имя хоста без пути.

**ВМ.** Настрой [продление Certbot](https://eff-certbot.readthedocs.io/en/stable/using.html) для отдельной ВМ с одним сертификатом. Перед проверкой Certbot временно освободит порт 80, затем снова запустит Nginx. Во время продления сайт будет кратковременно недоступен. Команды для проверки ниже тоже вызывают этот перерыв.

```bash
for phase in pre post; do
  action=stop
  if [ "$phase" = post ]; then action=start; fi
  printf '%s\n' '#!/bin/sh' 'set -eu' 'cd /home/ubuntu/receptium' \
    "docker compose -f compose.yaml -f compose.ai.yaml -f compose.https.yaml $action nginx" \
    | sudo tee "/etc/letsencrypt/renewal-hooks/$phase/receptium" >/dev/null
  sudo chmod 755 "/etc/letsencrypt/renewal-hooks/$phase/receptium"
done
sudo systemctl enable --now certbot.timer
sudo certbot renew --dry-run
dc ps
```

## 6. Включить автоматическое обновление из GitHub

**ВМ.** Сначала сделай резервную копию по шагу 7. Включай автоматизацию только после успешной проверки HTTPS. Вариант ниже использует [публичный API GitHub Actions](https://docs.github.com/en/rest/actions/workflow-runs). На сервере не требуется вход в GitHub. Если репозиторий станет закрытым, обновления остановятся до настройки доступа.

Создай скрипт вне репозитория. Он проверяет результат workflow для точного хеша нового коммита. Если тесты ещё идут, GitHub недоступен или проверка завершилась ошибкой, работающий сайт остаётся на текущей версии. Изменения каталога и схемы требуют отдельного импорта или миграции. Для таких коммитов скрипт остановится до ручного обновления.

```bash
mkdir -p ~/bin
cat > ~/bin/receptium-update <<'UPDATE'
#!/bin/bash
set -euo pipefail
cd /home/ubuntu/receptium
dc() { sudo -n docker compose -f compose.yaml -f compose.ai.yaml -f compose.https.yaml "$@"; }
git fetch --quiet origin main
sha=$(git rev-parse origin/main)
previous=$(git rev-parse HEAD)
[ "$sha" != "$previous" ] || exit 0
git diff --quiet HEAD -- || { echo "Есть локальные изменения"; exit 1; }
git merge-base --is-ancestor HEAD "$sha"
api=https://api.github.com/repos/DillFennel/receptium/actions/workflows/check.yml/runs
result=$(curl -fsS --max-time 30 "$api?branch=main&event=push&head_sha=$sha&per_page=1")
jq -e --arg sha "$sha" '.workflow_runs[0] | .head_sha == $sha and .conclusion == "success"' <<<"$result" >/dev/null || exit 0
if ! git diff --quiet HEAD "$sha" -- database data/ingredient-catalog.json data/manifest.json; then
  echo "Требуется ручная проверка схемы и данных"
  exit 1
fi
printf '%s\n' "$previous" > "$HOME/receptium-previous"
git merge --ff-only "$sha"
dc config --quiet
dc build app model
dc up -d --wait --wait-timeout 300
dc exec -T nginx nginx -t
dc exec -T nginx nginx -s reload
ready=0
for attempt in {1..60}; do
  if dc exec -T app node -e "fetch('http://model:8000/health',{signal:AbortSignal.timeout(3000)}).then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"; then
    ready=1
    break
  fi
  sleep 3
done
[ "$ready" = 1 ] || { echo "FastAPI недоступен"; exit 1; }
origin=$(sed -n 's/^APP_ORIGIN=//p' .env)
curl -fsS --max-time 30 "$origin/api/v1/ingredients" >/dev/null
echo "Развёрнут $sha"
UPDATE
chmod 700 ~/bin/receptium-update
bash -n ~/bin/receptium-update
sudo -n docker version
```

Если последняя команда запрашивает пароль или выдаёт ошибку, таймер работать не сможет. Используй ручной запуск из шага 7 с обычным sudo до настройки прав. Не передавай пароль в скрипт. Доступ к Docker фактически даёт полный контроль над ВМ.

Создай службу и таймер. Они работают от имени ubuntu. Для другого логина измени пути и User во всех шагах.

```bash
sudo tee /etc/systemd/system/receptium-update.service >/dev/null <<'UNIT'
[Unit]
Description=Deploy checked Receptium commit
After=network-online.target docker.service

[Service]
Type=oneshot
User=ubuntu
Environment=HOME=/home/ubuntu
ExecStart=/home/ubuntu/bin/receptium-update
TimeoutStartSec=30min
UNIT

sudo tee /etc/systemd/system/receptium-update.timer >/dev/null <<'UNIT'
[Unit]
Description=Check Receptium updates

[Timer]
OnBootSec=2min
OnUnitInactiveSec=3min

[Install]
WantedBy=timers.target
UNIT
sudo systemctl daemon-reload
sudo systemctl enable --now receptium-update.timer
sudo systemctl start receptium-update.service
sudo journalctl -u receptium-update.service -n 25 --no-pager
```

**Проверка.** Отправь обычное небольшое изменение через GitHub. После успешного запуска Actions подожди до следующего срабатывания таймера и окончания сборки. Сравни `git -C ~/receptium log -1 --oneline` на ВМ с коммитом в GitHub и найди строку «Развёрнут» в журнале. Проверь сайт и разбор текста вручную. Зелёная отметка Actions подтверждает тесты, но не публикацию. После неудачной сборки HEAD уже может быть обновлён, поэтому повтори запуск вручную по шагу 7. Автоматического отката нет.

## 7. Резервные копии, ручной запуск и откат

**ВМ.** После нового входа по SSH задай команду для HTTPS заново. Делай копию до изменения схемы, импорта и важных обновлений. Копирование работающей базы выполняет SQLite Backup API.

```bash
cd ~/receptium
dc() { sudo docker compose -f compose.yaml -f compose.ai.yaml -f compose.https.yaml "$@"; }
dc exec -T app node scripts/backup.ts .local/backups/before-update.sqlite
dc cp app:/app/.local/backups/before-update.sqlite ~/receptium-backup.sqlite
chmod 600 ~/receptium-backup.sqlite
```

**Mac.** Сохрани отдельную копию вне ВМ, не в папке Git. Секрет сессии из серверного .env храни отдельно в защищённом хранилище, чтобы при восстановлении сохранить привязку к браузерам.

```bash
IP=203.0.113.10
scp -i ~/.ssh/receptium_yc ubuntu@"$IP":receptium-backup.sqlite "$HOME/receptium-$(date +%Y%m%d-%H%M%S).sqlite"
```

**ВМ.** Для повторного запуска после ошибки сначала проверь журнал, устрани причину, а затем пересобери текущий проверенный коммит. Дождись завершения уже запущенной службы перед ручными изменениями.

```bash
sudo systemctl stop receptium-update.timer
sudo systemctl is-active receptium-update.service
dc logs --tail=60 app model ollama nginx
df -h /
dc config --quiet && dc build app model && dc up -d --wait --wait-timeout 300
dc exec -T nginx nginx -s reload
dc ps
```

Для отката к предыдущему коду оставь таймер остановленным. Проверь хеш командой `cat ~/receptium-previous`, затем выполни `git switch --detach "$(cat ~/receptium-previous)"` и повтори сборку из блока выше. Это возвращает только код. Для несовместимых изменений БД нужна отдельная процедура восстановления из копии. Когда исправление в main пройдёт проверки, вернись командой `git switch main`, запусти `~/bin/receptium-update`, проверь сайт и включи `sudo systemctl start receptium-update.timer`.

**Не запускай** `docker compose down -v` для обновления. Параметр -v удаляет тома с SQLite и весами модели. Обычный перезапуск не импортирует новые рецепты в уже заполненную базу. Для смены набора следуй [инструкции импорта](data/README.md) на резервной копии и отдельно планируй перенос в том recipe-data.

## 8. После защиты

1. Скопируй нужные данные и проверь, что резервная копия открывается. Останови таймер обновлений.
2. Если сайт больше не нужен, после проверки копий [удали ВМ](https://yandex.cloud/ru/docs/compute/operations/vm-control/vm-delete). Проверь, какие диски выбраны для удаления. Остановка контейнеров не прекращает оплату ВМ.
3. Проверь в консоли оставшиеся диски, снимки, резервные копии и статический IP. Освободи ненужные ресурсы после проверки, что другие проекты ими не пользуются. Убери DNS-запись перед освобождением адреса.
4. В Биллинге проверь детализацию после обновления показателей. Если покупала домен, отдельно проверь его автопродление.
