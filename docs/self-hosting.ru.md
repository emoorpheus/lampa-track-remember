# Плагин на своём сервере (Lampac, домашний сервер, любой веб-сервер)

[Версия на английском](self-hosting.md)

Подходит, если Lampa должна загружать `track_remember.js` с вашего локального сервера (например, Lampac), а не с GitHub Pages или jsDelivr.

| Обозначение | Что подставить |
|---|---|
| `<YOUR_SERVER_IP>` | адрес сервера в локальной сети (например, из `ip -4 addr` в Linux) |
| `<PORT>` | порт веб-сервера, который раздаёт файл (например, порт Lampac) |
| `<PLUGINS_DIR>` | папка, которую веб-сервер публикует как `/plugins/` (в Lampac: `/opt/lampac/wwwroot/plugins`) |

## 1. Скачать и проверить

```sh
VERSION=v1.1.0
curl -fsSLO "https://cdn.jsdelivr.net/gh/emoorpheus/lampa-track-remember@$VERSION/track_remember.js"
head -n 8 track_remember.js     # "Track & Subtitles Remember for Lampa v1.1.0 …"
```

Если репозиторий склонирован локально, можно выкатить обновление одной командой через `scripts/deploy.sh`:

```sh
cp .env.example .env.deploy
# Заполните HOMELAB_HOST, HOMELAB_PORT, HOMELAB_USER и SSH_KEY в .env.deploy
./scripts/deploy.sh
```

Скрипт проверяет синтаксис и прогоняет 31 unit-тест, создаёт резервные копии `.bak` старого файла плагина и конфигов Lampac
(`init.conf` / `current.conf`), атомарно заменяет `track_remember.js`, обновляет параметр `?v=` и при наличии `LAMPAC_HEALTHCHECK_URL`
проверяет отдачу по HTTP.

## 2. Ручная установка (с резервной копией)

```sh
cd <PLUGINS_DIR>
[ -f track_remember.js ] && sudo cp -a track_remember.js "track_remember.js.bak-$(date +%F)"
sudo install -m 644 /path/to/downloaded/track_remember.js track_remember.js
```

Проверьте отдачу с другого устройства в той же сети:

```sh
curl -s "http://<YOUR_SERVER_IP>:<PORT>/plugins/track_remember.js" | head -n 8
```

## 3. Подключить в Lampa или Lampac

- **Через интерфейс Lampa (**Настройки → Расширения → Добавить плагин**):**
  `http://<YOUR_SERVER_IP>:<PORT>/plugins/track_remember.js?v=1.1.0`, затем перезапустите Lampa.
- **Через конфиг Lampac `/opt/lampac/init.conf` (`customPlugins`):**

  ```json
  {
    "name": "Запоминание дорожек и субтитров",
    "url": "{localhost}/plugins/track_remember.js?v=1.1.0",
    "status": 1
  }
  ```

Если сама Lampa открывается по `https://`, адрес плагина тоже должен быть `https://` — браузеры блокируют загрузку `http://` скриптов на
страницах `https://` ([смешанное содержимое](https://developer.mozilla.org/en-US/docs/Web/Security/Mixed_content)).

## Обновление и кэш

Lampa добавляет к адресу плагина параметры `reset=…` (обход кэша), `logged`, `origin` и `email` (при входе в CUB) **только если в URL нет
IPv4-адреса** (функция `addPluginParams` в [веб-сборке Lampa](https://github.com/yumata/lampa)). При подключении по локальному IP вида
`http://<YOUR_SERVER_IP>:<PORT>/…` эти параметры не отправляются (почта аккаунта остаётся на устройстве), но WebView телевизора может
продолжать использовать старую закэшированную версию файла.

Чтобы телевизор гарантированно загрузил обновлённый скрипт:
1. Меняйте параметр `?v=<новая версия>` в URL плагина при каждом обновлении (`scripts/deploy.sh` делает это автоматически).
2. Полностью закройте приложение Lampa на ТВ и запустите заново.
3. При наличии консоли разработчика проверьте `window.track_remember_plugin.version` или строку `TrackRemember Plugin v1.1.0 initialized successfully`.

## Откат

```sh
cd <PLUGINS_DIR>
sudo cp -a track_remember.js.bak track_remember.js
```
