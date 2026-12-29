# Развёртывание на Ubuntu 26.04 через GitHub Actions

Инструкция для одного VPS, ветки `main` и открытого доступа к дашборду по HTTP.
Команды выполняются по порядку. Команды для VPS вводятся в SSH-сеансе, если не
указано иное.

> **Внимание:** в приложении нет авторизации. Любой пользователь интернета
> сможет просматривать данные и совершать операции через дашборд и API. HTTP не
> шифрует трафик. Используйте только ключ демо-счёта и не вводите реальные
> данные. После тестирования закройте порт 3000 до добавления защиты.

## 1. Подготовить VPS

Подключитесь к VPS под пользователем с правами `sudo`. Установите необходимые
утилиты:

```bash
sudo apt update
sudo apt install -y git curl xz-utils ca-certificates
```

Установите Node.js 24 системно, чтобы он был доступен и в systemd, и при
подключении GitHub Actions по SSH. Следующий пример использует официальную
сборку Node.js для архитектур x64 и ARM64:

```bash
case "$(uname -m)" in
  x86_64) NODE_ARCH=x64 ;;
  aarch64) NODE_ARCH=arm64 ;;
  *) echo "Неподдерживаемая архитектура"; exit 1 ;;
esac

NODE_TMP="$(mktemp -d)"
cd "$NODE_TMP"
curl -fsSLO https://nodejs.org/dist/latest-v24.x/SHASUMS256.txt
NODE_ARCHIVE="$(awk -v arch="$NODE_ARCH" '$2 ~ ("^node-v24\\.[0-9]+\\.[0-9]+-linux-" arch "\\.tar\\.xz$") { print $2; exit }' SHASUMS256.txt)"
test -n "$NODE_ARCHIVE" || { echo "Архив Node.js не найден"; exit 1; }
curl -fsSLO "https://nodejs.org/dist/latest-v24.x/$NODE_ARCHIVE"
grep -F "  $NODE_ARCHIVE" SHASUMS256.txt | sha256sum --check
```

Продолжайте, только если проверка вывела `OK`. Следующие команды рассчитаны на
первую установку; если `/opt/node24` уже существует, не перезаписывайте его.

```bash
sudo mkdir /opt/node24
sudo tar -xJf "$NODE_ARCHIVE" -C /opt/node24 --strip-components=1
/opt/node24/bin/node --version
PATH="/opt/node24/bin:$PATH" npm --version
cd ~
rm "$NODE_TMP/$NODE_ARCHIVE" "$NODE_TMP/SHASUMS256.txt"
rmdir "$NODE_TMP"
```

Создайте отдельного пользователя для приложения и деплоя:

```bash
sudo adduser deploy
```

## 2. Установить приложение

Переключитесь на пользователя `deploy`:

```bash
sudo -iu deploy
git clone https://github.com/Vpride2000/ChelTumJs.git ~/ChelTumJs
cd ~/ChelTumJs
PATH="/opt/node24/bin:$PATH" npm ci
cp .env.example .env
chmod 600 .env
nano .env
```

В `.env` укажите ключ **демо-счёта** и порт:

```dotenv
UPSCALE_API_KEY=ваш_ключ_демо_счёта
# Необязательно: второй счёт для переключения в блоке «Аккаунт»
UPSCALE_API_KEY2=ваш_второй_ключ
PORT=3000
```

Не добавляйте `.env` в Git и не передавайте ключ в GitHub Actions. Если
репозиторий приватный, настройте для пользователя `deploy` отдельный
**read-only deploy key** GitHub и используйте SSH-адрес репозитория вместо
HTTPS. Этот ключ отличается от ключа доступа GitHub Actions к VPS.

Вернитесь к пользователю с `sudo`:

```bash
exit
```

## 3. Настроить запуск через systemd

Создайте файл сервиса:

```bash
sudo nano /etc/systemd/system/cheltum.service
```

Вставьте:

```ini
[Unit]
Description=ChelTumJs demo dashboard
After=network.target

[Service]
Type=simple
User=deploy
Group=deploy
WorkingDirectory=/home/deploy/ChelTumJs
Environment=NODE_ENV=production
Environment=PATH=/opt/node24/bin:/usr/bin:/bin
ExecStart=/opt/node24/bin/node /home/deploy/ChelTumJs/server.js
Restart=on-failure
RestartSec=5

[Install]
WantedBy=multi-user.target
```

Сохраните файл, включите и проверьте сервис:

```bash
sudo systemctl daemon-reload
sudo systemctl enable --now cheltum.service
sudo systemctl status cheltum.service --no-pager
curl -fsS http://127.0.0.1:3000/api/health
sudo journalctl -u cheltum.service -n 50 --no-pager
```

Ответ `/api/health` показывает состояние процесса, но сам по себе не подтверждает
подключение к торговому API. После запуска работа остановлена: откройте
дашборд и нажмите **«СТАРТ»**. После успешного подключения поле
`manager_initialized` в `/api/health` станет `true`.

## 4. Открыть доступ по HTTP

Откройте входящий TCP-порт `3000` в firewall VPS и, если требуется, в сетевых
правилах провайдера. Если используете UFW, **до его включения** убедитесь, что
правило разрешает текущий SSH-порт, иначе можно потерять доступ к серверу:

```bash
sudo ufw allow 22/tcp
sudo ufw allow 3000/tcp
sudo ufw status
```

Если SSH использует не порт 22, разрешите именно свой порт. При необходимости
включите UFW только после проверки всех правил: `sudo ufw enable`.

Откройте в браузере `http://IP_ВАШЕГО_VPS:3000`. Домен для этого не нужен.
Для подключения к UPSACEL нажмите **«СТАРТ»** в блоке «Аккаунт».

## 5. Разрешить деплой по SSH

На **своём компьютере**, в PowerShell, создайте отдельный SSH-ключ для
GitHub Actions:

```powershell
ssh-keygen -t ed25519 -f "$HOME\.ssh\cheltum_actions"
```

Дважды нажмите Enter при запросе парольной фразы: для автоматического запуска
она должна быть пустой.
Приватный ключ `cheltum_actions` храните в секрете. Публичный ключ находится в
файле `cheltum_actions.pub`.

На VPS добавьте **публичный** ключ отдельной строкой в
`/home/deploy/.ssh/authorized_keys`:

```bash
sudo install -d -m 700 -o deploy -g deploy /home/deploy/.ssh
sudo touch /home/deploy/.ssh/authorized_keys
sudo chown deploy:deploy /home/deploy/.ssh/authorized_keys
sudo chmod 600 /home/deploy/.ssh/authorized_keys
sudo nano /home/deploy/.ssh/authorized_keys
```

Не удаляйте существующие ключи. Для перезапуска только этого сервиса разрешите пользователю `deploy` выполнять
одну команду через sudo. На VPS откройте:

```bash
sudo visudo -f /etc/sudoers.d/cheltum-deploy
```

Добавьте строку и сохраните файл:

```text
deploy ALL=(root) NOPASSWD: /usr/bin/systemctl restart cheltum.service
```

## 6. Проверить ключ сервера

На VPS получите отпечаток его публичного SSH host key:

```bash
sudo ssh-keygen -lf /etc/ssh/ssh_host_ed25519_key.pub
```

На компьютере в PowerShell получите ключ сервера, указав свой IP и SSH-порт:

```powershell
ssh-keyscan -t ed25519 -p 22 IP_ВАШЕГО_VPS | Set-Content -Encoding ascii "$HOME\.ssh\cheltum_known_hosts"
ssh-keygen -lf "$HOME\.ssh\cheltum_known_hosts"
```

Сравните отпечатки: они должны совпадать. Если не совпадают, не продолжайте,
пока не выясните причину. Содержимое `cheltum_known_hosts` понадобится на
следующем шаге. После проверки проверьте подключение с компьютера:

```powershell
ssh -o "UserKnownHostsFile=$HOME\.ssh\cheltum_known_hosts" -o StrictHostKeyChecking=yes -i "$HOME\.ssh\cheltum_actions" -p 22 deploy@IP_ВАШЕГО_VPS
```

## 7. Добавить секреты в GitHub

Откройте репозиторий → **Settings → Secrets and variables → Actions** и
создайте repository secrets:

| Имя | Значение |
| --- | --- |
| `VPS_HOST` | IP-адрес VPS, без `http://` |
| `VPS_PORT` | SSH-порт, например `22` |
| `VPS_USER` | `deploy` |
| `VPS_SSH_KEY` | Полное содержимое **приватного** файла `cheltum_actions` |
| `VPS_KNOWN_HOSTS` | Полное содержимое проверенного файла `cheltum_known_hosts` |
| `TELEGRAM_BOT_TOKEN` | Токен существующего CHELTUM-бота |
| `TELEGRAM_CHAT_ID` | ID личного чата или группы для уведомлений о завершении деплоя |

Не отправляйте приватный ключ или API-ключ в чат и не сохраняйте их в
репозитории.

## 8. Проверить workflow деплоя

В репозитории уже есть файл `.github/workflows/deploy.yml` со следующим
содержимым:

```yaml
name: Deploy demo

on:
  push:
    branches: [main]
  workflow_dispatch:

permissions:
  contents: read

concurrency:
  group: deploy-demo
  cancel-in-progress: false

jobs:
  test:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - uses: actions/setup-node@v4
        with:
          node-version: 24
          cache: npm
      - run: npm ci
      - run: npm test
      - run: npm run lint

  deploy:
    needs: test
    if: github.ref == 'refs/heads/main'
    runs-on: ubuntu-latest
    steps:
      - name: Configure SSH
        env:
          SSH_KEY: ${{ secrets.VPS_SSH_KEY }}
          KNOWN_HOSTS: ${{ secrets.VPS_KNOWN_HOSTS }}
        run: |
          test -n "$SSH_KEY" || { echo "::error::VPS_SSH_KEY is missing"; exit 1; }
          test -n "$KNOWN_HOSTS" || { echo "::error::VPS_KNOWN_HOSTS is missing"; exit 1; }
          mkdir -p ~/.ssh
          chmod 700 ~/.ssh
          printf '%s\n' "$SSH_KEY" > ~/.ssh/id_ed25519
          printf '%s\n' "$KNOWN_HOSTS" > ~/.ssh/known_hosts
          chmod 600 ~/.ssh/id_ed25519 ~/.ssh/known_hosts
      - name: Deploy tested commit
        env:
          VPS_HOST: ${{ secrets.VPS_HOST }}
          VPS_PORT: ${{ secrets.VPS_PORT }}
          VPS_USER: ${{ secrets.VPS_USER }}
        run: |
          test -n "$VPS_HOST" || { echo "::error::VPS_HOST is missing"; exit 1; }
          test -n "$VPS_PORT" || { echo "::error::VPS_PORT is missing"; exit 1; }
          test -n "$VPS_USER" || { echo "::error::VPS_USER is missing"; exit 1; }
          ssh -o StrictHostKeyChecking=yes -p "$VPS_PORT" "$VPS_USER@$VPS_HOST" \
            bash -s -- "$GITHUB_SHA" <<'REMOTE'
          set -eu
          export PATH="/opt/node24/bin:$PATH"
          cd /home/deploy/ChelTumJs
          git fetch origin main
          git checkout --detach "$1"
          npm ci
          sudo -n /usr/bin/systemctl restart cheltum.service
          curl --fail --silent --show-error --retry 10 --retry-delay 2 \
            --retry-connrefused http://127.0.0.1:3000/api/health
          REMOTE
```

Этот workflow повторно запускает тесты перед деплоем независимо от уже
существующего CI. Деплой выполняется только для `main`, в том числе при ручном
запуске. Изменения в pull request на сервер не выкладываются.

После добавления секретов откройте вкладку **Actions**, выберите `Deploy demo`
и запустите workflow вручную для ветки `main`. Убедитесь, что задания `test` и
`deploy` завершились успешно. При ошибке откройте журнал соответствующего
задания.

Workflow перезапускает только сайт. После обновления кода Telegram-бота также
перезапустите его отдельный процесс или сервис. Оба процесса должны работать
на Node.js 24 и использовать общую базу `.data/signals.sqlite` с правами
чтения и записи; подробнее — раздел заявок Telegram в README. База не
добавляется в Git и сохраняется при обычном деплое.

## 9. Проверка и откат

На VPS:

```bash
sudo systemctl status cheltum.service --no-pager
sudo journalctl -u cheltum.service -n 100 --no-pager
curl -fsS http://127.0.0.1:3000/api/health
```

Автоматического отката нет. Если новая версия не работает, исправьте проблему
и отправьте исправление в `main` либо вручную вернитесь к известному рабочему
коммиту. Для ручного отката под пользователем `deploy`:

```bash
cd ~/ChelTumJs
git checkout --detach ХЕШ_РАБОЧЕГО_КОММИТА
PATH="/opt/node24/bin:$PATH" npm ci
sudo -n /usr/bin/systemctl restart cheltum.service
```

После этого проверьте статус сервиса и журнал. Следующий успешный деплой снова
установит коммит из `main`.
