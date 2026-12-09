<h1 align="center">Lampa Track & Subtitles Remember</h1>

<p align="center">
  <b>Плагин для Lampa, автоматически запоминающий выбранную аудиодорожку и субтитры между сериями</b><br>
  Поддерживает LG webOS Luna IPC, HTML5 video, TorrServer (MKV/MP4 + внешние ASS/VTT) и онлайн-балансеры HLS/DASH/voiceovers.
</p>

<p align="center">
  <a href="https://github.com/emoorpheus/lampa-track-remember/releases/latest"><img src="https://img.shields.io/badge/%D1%80%D0%B5%D0%BB%D0%B8%D0%B7-v1.1.0-14B8A6.svg?style=flat-square" alt="Последний релиз" /></a>
  <img src="https://img.shields.io/badge/Lampa-webOS%20%7C%20HTML5%20%7C%20HLS%2FDASH-brightgreen.svg?style=flat-square" alt="Поддерживаемые платформы" />
  <img src="https://img.shields.io/badge/JS-ES5%20Compatible-blue.svg?style=flat-square" alt="Совместимость с ES5" />
  <img src="https://img.shields.io/badge/%D1%8F%D0%B7%D1%8B%D0%BA-%D0%A0%D1%83%D1%81%D1%81%D0%BA%D0%B8%D0%B9%20%7C%20English-orange.svg?style=flat-square" alt="Языки" />
</p>

<p align="center">
  <a href="README.md"><b>🇬🇧 Read documentation in English</b></a>
</p>

---

## 🌟 О проекте

**Lampa Track & Subtitles Remember** (`track_remember.js`) — плагин для медиацентра [Lampa](https://github.com/yumata/lampa) (включая LG webOS 24 / Luna IPC, HTML5 video и онлайн-балансеры HLS/DASH), который автоматически запоминает выбранную пользователем аудиодорожку (озвучку) и субтитры (включая состояние «Отключено») и применяет их на следующих сериях и сезонах сериала.

---

## ✨ Основные возможности

- 📺 **LG webOS Luna IPC**: корректно обрабатывает пересоздание `<video>` (`reset_continue`), сохраняет активные субтитры после перемотки (`WebOSManager.rewound()`), синхронизируется с `PlayerVideo.setParams` (устраняет конфликт с `subtitles_start` и баг «двух галочек») и подтверждает аппаратное переключение на старте воспроизведения (`timeupdate` / `playing`) с ограничением числа попыток.
- 🎬 **Торренты (TorrServer) и онлайн-балансеры (HLS/DASH/Voiceovers)**: работает с нативными потоками контейнеров (MKV/MP4), внешними ASS/SRT субтитрами TorrServer (`customSubs`), `blob:` / `.m3u8` / `.mpd` потоками и меню «Перевод» (`voiceovers`) онлайн-балансеров (с защитой от рекурсивного перезапуска).
- 🎯 **Умное сопоставление дорожек и названий**: учитывает студию озвучки, название, язык (BCP-47, ISO 639-1/2, русские/украинские формы), каналы (`5.1`/`2.0`), кодек и индекс; подхватывает переводы из `data.translate` (`ffprobe`), событий `PlayerVideo` `translate`, `PlayerPanel.setTranslate` и `PlayerPanel.updateTranslate`; корректно нормализует русские, украинские, европейские (с диакритикой) и азиатские (CJK) названия тайтлов.
- 🎛️ **Локализованные настройки в Lampa (`ru` / `en`)**: раздел *«Запоминание дорожек»* (*Track Remember*) через `Lampa.Lang` (вкл/выкл аудио, субтитров, язык по умолчанию, уведомления, опциональный журнал отладки, очистка истории).
- 🧩 **Строгий ES5 и бережная работа с ТВ**: без внешних зависимостей, HTML-экранирование уведомлений (защита от XSS), строгая изоляция сессий разных сериалов и хранение журнала в RAM по умолчанию (без лишней записи на флеш-память ТВ).

---

## 🚀 Установка (Lampac)

1. Скопируйте `track_remember.js` в `/opt/lampac/wwwroot/plugins/track_remember.js`.
2. Подключите плагин в `/opt/lampac/init.conf` (в `customPlugins`):

```json
{
  "name": "Запоминание дорожек и субтитров",
  "url": "{localhost}/plugins/track_remember.js?v=1.1.0",
  "status": 1
}
```

---

## 🎛️ Настройки

В Lampa откройте **Настройки → Запоминание дорожек**:

| Параметр | По умолчанию | Назначение |
|---|---|---|
| `track_remember_enabled` | `true` | Включить/выключить запоминание аудиодорожек |
| `track_remember_subs` | `true` | Включить/выключить запоминание субтитров (включая «Отключено») |
| `track_remember_default_lang` | `ru` | Язык аудиодорожки по умолчанию (`ru`, `en`, `orig`) |
| `track_remember_notify` | `true` | Показывать уведомления при восстановлении дорожек |
| `track_remember_debug` | `false` | Сохранять диагностический журнал в `Lampa.Storage` (по умолчанию только в RAM) |
| `track_remember_clear` | — | Очистить сохранённую историю дорожек и журнал |

---

## 🛠️ Тестирование и деплой

**Требования:** Node.js 18+.

```bash
# Проверка синтаксиса и запуск unit-тестов
npm run check
# или напрямую без npm:
node -c track_remember.js && node --test tests/track_remember.test.js

# Деплой через .env.deploy (рекомендуется)
cp .env.example .env.deploy
# Укажите параметры подключения в .env.deploy и запустите:
./scripts/deploy.sh

# Или деплой с передачей переменных окружения в строке запуска
HOMELAB_HOST="lampac.example.internal" SSH_KEY="~/.ssh/id_ed25519" ./scripts/deploy.sh
```

---

## 📜 Авторы и примечания

- Разработано [emoorpheus](https://github.com/emoorpheus) для медиацентра [Lampa](https://github.com/yumata/lampa).
- *Примечание:* Данный проект является независимым плагином сообщества и не связан с авторами Lampa, Lampac, TorrServer или LG Electronics.
