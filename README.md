# Lampa Track & Subtitles Remember (`track_remember.js`)

Плагин для **Lampa** (включая LG webOS 24 / Luna IPC, HTML5 video и HLS/DASH онлайн-балансеры), который автоматически запоминает выбранную пользователем аудиодорожку (озвучку) и субтитры (включая состояние «Отключено») и применяет их на следующих сериях сериала.

## Возможности

- **LG webOS Luna IPC:** корректно обрабатывает пересоздание `<video>` (`reset_continue`), синхронизируется с `PlayerVideo.setParams` (устраняет конфликт с `subtitles_start` и баг «двух галочек») и подтверждает аппаратное переключение на старте воспроизведения (`timeupdate` / `playing`) с ограничением числа попыток.
- **Торренты (TorrServer) и онлайн-балансеры (HLS/DASH/HTML5):** работает как с нативными потоками контейнеров (MKV/MP4), так и с `blob:` / `.m3u8` / `.mpd` потоками.
- **Умное сопоставление дорожек:** учитывает студию озвучки, название, язык, каналы (5.1/2.0), кодек и индекс; переводы подтягиваются из `PlayerPanel.setTranslate` и `PlayerPanel.updateTranslate`.
- **Настройки в интерфейсе Lampa:** раздел *«Запоминание дорожек»* (вкл/выкл аудио, субтитров, язык по умолчанию, уведомления, очистка истории).
- **ES5-совместимость:** работает на старых и новых WebKit/Chromium движках Smart TV.

## Установка (Lampac)

1. Скопируйте `track_remember.js` в `/opt/lampac/wwwroot/plugins/track_remember.js`.
2. Подключите плагин в `/opt/lampac/init.conf` (в `customPlugins`):
   ```json
   {
     "name": "Запоминание дорожек и субтитров",
     "url": "{localhost}/plugins/track_remember.js?v=1.0.0",
     "status": 1
   }
   ```

## Тестирование и деплой

```bash
# Проверка синтаксиса
node -c track_remember.js

# Запуск unit-тестов (Node.js 18+)
node --test tests/track_remember.test.js

# Деплой на homelab
SSH_KEY="/path/to/id_ed25519" ./scripts/deploy.sh
```
