#!/bin/bash
# Запускать от ubuntu после проверки сайта и резервного копирования SQLite.
set -euo pipefail
cd /home/ubuntu/receptium
[[ $(id -un) == ubuntu && $(git branch --show-current) == main ]]
git diff --quiet HEAD -- || { echo "Есть локальные изменения"; exit 1; }
sudo -kn docker info >/dev/null
sudo -n docker compose -f compose.yaml -f compose.ai.yaml -f compose.https.yaml config --quiet
if systemctl is-active --quiet receptium-update.service; then
  echo "Дождись завершения текущего обновления"
  exit 1
fi
mkdir -p ~/bin
cat > ~/bin/receptium-update <<'UPDATE'
#!/bin/bash
set -euo pipefail
cd /home/ubuntu/receptium
exec 9>"$HOME/.receptium-update.lock"
flock -n 9 || exit 0
dc() { sudo -n docker compose -f compose.yaml -f compose.ai.yaml -f compose.https.yaml "$@"; }
[[ $(git branch --show-current) == main ]] || exit 1
git diff --quiet HEAD -- || { echo "Есть локальные изменения"; exit 1; }
git fetch --quiet origin refs/heads/main:refs/remotes/origin/main
sha=$(git rev-parse origin/main)
previous=$(cat "$HOME/receptium-deployed")
if [[ "$sha" == "$previous" && $(git rev-parse HEAD) == "$previous" ]]; then
  echo "Уже развёрнут $sha"
  exit 0
fi
git merge-base --is-ancestor "$previous" HEAD
git merge-base --is-ancestor HEAD "$sha"
api=https://api.github.com/repos/DillFennel/receptium/actions/workflows/check.yml/runs
result=$(curl -fsS --max-time 30 "$api?branch=main&event=push&head_sha=$sha&per_page=1")
if ! jq -e --arg sha "$sha" '.workflow_runs[0] | .head_sha == $sha and .conclusion == "success"' <<<"$result" >/dev/null; then
  echo "Нет успешной проверки GitHub Actions для $sha"
  exit 0
fi
if ! git diff --quiet "$previous" "$sha" -- database data compose.yaml compose.ai.yaml compose.https.yaml deploy/nginx; then
  echo "Нужна ручная проверка данных или конфигурации сервера"
  exit 1
fi
printf '%s\n' "$previous" > "$HOME/receptium-previous"
git merge --ff-only "$sha"
dc config --quiet
if git diff --quiet "$previous" "$sha" -- ai-service contracts .dockerignore; then
  dc build app
else
  dc build app model
fi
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
# Проверяем HTTPS через локальный Nginx с сохранением адреса в сертификате.
curl -fsS --connect-to "::127.0.0.1:443" --retry 3 --max-time 30 "$origin/api/v1/ingredients" >/dev/null
printf '%s\n' "$sha" > "$HOME/receptium-deployed.tmp"
mv "$HOME/receptium-deployed.tmp" "$HOME/receptium-deployed"
echo "Развёрнут $sha"
UPDATE
chmod 700 ~/bin/receptium-update
bash -n ~/bin/receptium-update
# При первой установке HEAD соответствует уже запущенной версии.
if [[ ! -e ~/receptium-deployed ]]; then
  git rev-parse HEAD > ~/receptium-deployed
fi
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
OnActiveSec=3min
OnUnitInactiveSec=3min

[Install]
WantedBy=timers.target
UNIT
sudo systemctl daemon-reload
sudo systemctl start receptium-update.service
sudo systemctl enable --now receptium-update.timer
sudo journalctl -u receptium-update.service -n 10 --no-pager
systemctl list-timers receptium-update.timer
