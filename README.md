<h1 align="center">Lampa Track & Subtitles Remember</h1>

<p align="center">
  <b>Lampa plugin that automatically remembers your selected audio track and subtitles across episodes</b><br>
  Supports LG webOS Luna IPC, HTML5 video, TorrServer (MKV/MP4 + external ASS/VTT), and HLS/DASH/voiceover online balancers.
</p>

<p align="center">
  <a href="https://github.com/emoorpheus/lampa-track-remember/releases/latest"><img src="https://img.shields.io/badge/release-v1.1.0-14B8A6.svg?style=flat-square" alt="Latest Release" /></a>
  <img src="https://img.shields.io/badge/Lampa-webOS%20%7C%20HTML5%20%7C%20HLS%2FDASH-brightgreen.svg?style=flat-square" alt="Supported Platforms" />
  <img src="https://img.shields.io/badge/JS-ES5%20Compatible-blue.svg?style=flat-square" alt="ES5 Compatible" />
  <img src="https://img.shields.io/badge/lang-English%20%7C%20%D0%A0%D1%83%D1%81%D1%81%D0%BA%D0%B8%D0%B9-orange.svg?style=flat-square" alt="Languages" />
</p>

<p align="center">
  <a href="README.ru.md"><b>🇷🇺 Читать документацию на русском языке</b></a>
</p>

---

## 🌟 Overview

**Lampa Track & Subtitles Remember** (`track_remember.js`) is a plugin for the [Lampa](https://github.com/yumata/lampa) media center that remembers the audio track (voiceover/dub) and subtitle track (including the "Off" state) you select and automatically restores them across episodes and seasons of a series.

---

## ✨ Features

- 📺 **LG webOS Luna IPC Support**: Handles `<video>` element recreation (`reset_continue`), preserves subtitle state across `WebOSManager.rewound()` seeks, synchronizes with `PlayerVideo.setParams` (eliminating conflicts with `subtitles_start` and the "double checkmark" UI bug), and verifies hardware track switching on playback start (`timeupdate` / `playing`) with bounded retry attempts.
- 🎬 **Torrents (TorrServer) & Online Balancers (HLS/DASH/Voiceovers)**: Works with native container streams (MKV/MP4), external TorrServer ASS/SRT `customSubs`, `blob:` / `.m3u8` / `.mpd` streams, and online balancer `voiceovers` menus (with loop protection).
- 🎯 **Smart Track & Title Matching**: Matches tracks by voiceover studio, track title, language (BCP-47, ISO 639-1/2, Cyrillic/Ukrainian forms), audio channels (`5.1`/`2.0`), codec, and track index; pulls metadata from `data.translate` (`ffprobe`), `PlayerVideo` `translate` events, `PlayerPanel.setTranslate`, and `PlayerPanel.updateTranslate`; supports Cyrillic, Ukrainian, European diacritics, and CJK series titles.
- 🎛️ **Localized Lampa Settings (`ru` / `en`)**: Dedicated *Track Remember* (*«Запоминание дорожек»*) settings section registered via `Lampa.Lang` with toggles for audio, subtitles, default language, toast notifications, optional debug journal persistence, and history clearing.
- 🧩 **Strict ES5 & Safe by Design**: Zero external dependencies, XSS-escaped toast notifications, strict session isolation across titles, and in-memory logging by default to avoid unnecessary Smart TV flash writes.

---

## 🚀 Installation (Lampac)

1. Copy `track_remember.js` to `/opt/lampac/wwwroot/plugins/track_remember.js`.
2. Register the plugin in `/opt/lampac/init.conf` inside `customPlugins`:

```json
{
  "name": "Track & Subtitles Remember",
  "url": "{localhost}/plugins/track_remember.js?v=1.1.0",
  "status": 1
}
```

---

## 🎛️ Settings

In Lampa, open **Settings → Track Remember** (*«Запоминание дорожек»*):

| Setting | Default | Description |
|---|---|---|
| `track_remember_enabled` | `true` | Enable/disable remembering audio tracks |
| `track_remember_subs` | `true` | Enable/disable remembering subtitles (including "Off") |
| `track_remember_default_lang` | `ru` | Fallback default audio language (`ru`, `en`, `orig`) |
| `track_remember_notify` | `true` | Show notifications when tracks are restored |
| `track_remember_debug` | `false` | Persist diagnostic journal to `Lampa.Storage` (RAM-only when disabled) |
| `track_remember_clear` | — | Clear saved track history and diagnostic journal |

---

## 🛠️ Testing & Deployment

**Requirements:** Node.js 18+.

```bash
# Run syntax checks and unit tests
npm run check
# or directly without npm:
node -c track_remember.js && node --test tests/track_remember.test.js

# Deploy remotely via .env.deploy (recommended)
cp .env.example .env.deploy
# Edit .env.deploy with your host/port/key, then run:
./scripts/deploy.sh

# Or deploy with inline environment variables
HOMELAB_HOST="lampac.example.internal" SSH_KEY="~/.ssh/id_ed25519" ./scripts/deploy.sh
```

---

## 📜 Credits & Disclaimer

- Created by [emoorpheus](https://github.com/emoorpheus) for the [Lampa](https://github.com/yumata/lampa) media center.
- *Disclaimer:* This is an independent community plugin and is not affiliated with or endorsed by the authors of Lampa, Lampac, TorrServer, or LG Electronics.
