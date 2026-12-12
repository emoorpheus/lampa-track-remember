<h1 align="center">Track & Subtitles Remember for Lampa</h1>

<p align="center">
  <b>Lampa plugin that automatically remembers your selected audio track and subtitles across episodes and seasons</b><br>
  Supports LG webOS Luna IPC, TorrServer (MKV/MP4 + external ASS/SRT), HTML5 video, and HLS/DASH/voiceover online balancers.
</p>

<p align="center">
  <a href="https://github.com/emoorpheus/lampa-track-remember/releases/latest"><img src="https://img.shields.io/github/v/release/emoorpheus/lampa-track-remember?style=flat-square&color=14B8A6" alt="Latest Release" /></a>
  <a href="https://github.com/emoorpheus/lampa-track-remember/actions/workflows/ci.yml"><img src="https://img.shields.io/github/actions/workflow/status/emoorpheus/lampa-track-remember/ci.yml?style=flat-square&label=CI" alt="CI" /></a>
  <img src="https://img.shields.io/badge/Lampa-webOS%20%7C%20Android%20TV%20%7C%20Tizen%20%7C%20HTML5-brightgreen.svg?style=flat-square" alt="Supported Platforms" />
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-MIT-blue.svg?style=flat-square" alt="License" /></a>
  <img src="https://img.shields.io/badge/lang-English%20%7C%20%D0%A0%D1%83%D1%81%D1%81%D0%BA%D0%B8%D0%B9-orange.svg?style=flat-square" alt="Languages" />
</p>

<p align="center">
  <a href="README.ru.md"><b>🇷🇺 Читать документацию на русском языке</b></a>
</p>

---

> **Version 1.1.0** — online balancer **`voiceovers`** & *Voiceover* menu support (with single-switch reload loop protection), external
> TorrServer ASS/SRT **`customSubs`** activation on LG webOS, `ffprobe` (`data.translate`) and `HlsStream` `translate` integration,
> LG webOS embedded subtitle persistence across `WebOSManager.rewound()` seeks, **Russian & English UI** following Lampa's language,
> Unicode/Ukrainian/CJK title & BCP-47 language matching, DOM XSS protection in toast notifications, and cross-season session continuity.
> Tested on an **LG OLED TV (webOS)** in 1.0.0 and verified by 31 automated simulator tests in 1.1.0 — see
> [Tested devices](#tested-devices).

---

## 📑 Contents

[Overview](#overview) · [Features](#features) · [Architecture](#architecture) · [Tested devices](#tested-devices) ·
[Installation](#installation) · [Settings](#settings) · [Language](#language) · [Privacy](#privacy) · [Known issues](#known-issues) ·
[Troubleshooting](#troubleshooting) · [For plugin developers](#for-plugin-developers) · [Development](#development)

---

<a id="overview"></a>
## 🌟 Overview

When binge-watching a series in [Lampa](https://github.com/yumata/lampa), track numbering and default stream flags often vary between
episodes or release groups — forcing you to re-open the player menu on every episode to pick your preferred dubbing studio or turn off
unwanted auto-enabled subtitles.

**Track & Subtitles Remember** (`track_remember.js`) hooks into Lampa's player lifecycle and selection menus, learns which audio track
(voiceover studio, language, channel layout) and subtitle state (a specific track or **Off**) you chose, and automatically restores them on
every subsequent episode or season:

- **Audio tracks & voiceovers** → fuzzy-matched by studio name (*LostFilm*, *Кубик в Кубе*, *Red Head Sound*, *TVShows*, *Пифагор*,
  *AniLibria*, etc.), track label, normalized language, channel count (`5.1` / `2.0`), codec, and stream index;
- **Subtitles (including "Off")** → matched by label, language, and `Forced` vs full flag, preventing unrelated foreign subtitles from
  turning on when your language is absent and blocking Lampa's global `subtitles_start` when you explicitly turned subtitles **Off**;
- **LG webOS hardware pipeline** → switches embedded container tracks directly through `luna://com.webos.media`, survives `<video>`
  recreation (`reset_continue`) and `WebOSManager.rewound()` seeks, and confirms hardware readiness on playback start.

---

<a id="features"></a>
## ✨ Features

- **Multi-criteria smart scoring** instead of brittle index-only lookup:
  - **Audio:** studio match (`+100`, with specific dubbing studios prioritized ahead of generic `Дубляж` / `Original` markers) → exact or
    substring label (`+80` / `+50`) → normalized language (`+40`) → channels (`+15`) → codec (`+10`) → stream index (`+10`).
  - **Subtitles:** exact or substring label (`+70` / `+40`) → normalized language (`+50`) → `Forced` vs full agreement (`+30` / `-20` only
    when language or label matches, eliminating foreign-language false positives) → stream index (`+15`).
- **All stream & subtitle types supported by Lampa's built-in player:**
  - Native container streams via **TorrServer** (MKV / MP4 / AVI);
  - External ASS / SRT / VTT subtitles (`video.customSubs` from TorrServer `/subs` or online balancers), including on LG webOS;
  - Multi-audio **HLS (`.m3u8`)** and **DASH (`.mpd`)** streams (`blob:` MSE URLs and `hls.js` tracks keyed by `id` without `.index`);
  - Online balancer **`data.voiceovers`** arrays and Lampa's *Voiceover* (*«Перевод»*) menu, with loop protection when `onSelect` reloads
    the player.
- **Asynchronous `ffprobe` & parser metadata upgrade:** ingests `data.translate` on `Player.start`, `PlayerVideo` `translate` events, and
  `PlayerPanel.setTranslate` / `updateTranslate`. If rich studio names arrive after raw tracks were already listed, the plugin upgrades its
  selection automatically when a higher-scoring match appears.
- **LG webOS Luna IPC hardening:**
  - Single direct `luna://com.webos.media` (`selectTrack`, `setSubtitleEnable`) call path without triggering duplicate setter IPC spam;
  - Synchronizes Lampa's internal `WebOSManager` `mode` setter so `subtitle_visible` survives `rewind` (`WebOSManager.rewound()`), backed by
    a 1150 ms post-rewind guard;
  - Bounded hardware confirmation on `timeupdate` / `playing` (`MAX_CONFIRM_ATTEMPTS = 3`) and timer cancellation on `reset_continue`;
  - Single-checkmark sanitization (`enforceSingleSelection`) in `Lampa.Select.show` and synchronization with `PlayerVideo.setParams` /
    `saveParams`.
- **Cross-season continuity & strict show isolation:** preferences are stored under `card_<id>`, `torr_<hash>`, and normalized
  `title_<clean>` (LRU-capped at 300 entries) plus a 30-minute active session. Moving from Season 1 to Season 2 under the same TMDB card
  keeps your preference, while switching to another title resets the session cleanly without cross-show history poisoning.
- **Unicode & BCP-47 language support:** preserves Cyrillic, Ukrainian (`іїєґ`), European diacritics, and CJK characters in series titles;
  normalizes BCP-47 tags (`ru-RU`, `jpn-JP`, `en-US`), ISO 639-1/2 (`deu`, `fra`, `zho`), and Cyrillic names (`Українська`, `Русская`), while
  ignoring undetermined (`und`, `mul`) tags.
- **Safe default language fallback:** optional fallback (`ru` / `en` / `orig`) for new titles that never overrides an explicitly saved
  preference for another language (such as original Japanese audio in anime) and never spams toasts when the default track is already active.
- **Interface in Russian or English**, following Lampa's language setting ([Language](#language)).
- **Smart TV friendly & secure:** strict ES5, zero dependencies, zero external network requests, HTML-escaped toast notifications, and
  RAM-only diagnostic logging by default to avoid unnecessary Smart TV eMMC flash writes.

---

<a id="architecture"></a>
## ⚙️ Architecture

The plugin ships as a single standalone ES5 file, `track_remember.js`, with no server component and no runtime dependencies. Everything runs
locally inside Lampa on your device.

```mermaid
flowchart LR
    U["User choice in player<br/>Lampa.Select.show"] --> S["Preference Store<br/>active_session + Lampa.Storage (LRU 300)"]
    P["Lampa Player & Video<br/>start · tracks · subs · translate"] --> M["Matcher & Scorer<br/>studio · label · BCP-47 lang · forced · channels"]
    S --> M
    M --> H["HTML5 / HLS / DASH / customSubs<br/>enabled · mode · voiceover.onSelect"]
    M --> W["LG webOS Hardware Pipeline<br/>WebOSManager setter · luna://com.webos.media"]
    V["Playback Lifecycle<br/>reset_continue · playing · timeupdate · rewind"] --> W
    M --> N["PlayerVideo.setParams<br/>+ XSS-safe Lampa.Noty toast"]
```

1. **Session & identity resolution.** On `Player.start`, the plugin extracts `card.id`, `torrent_hash`, and a normalized `clean_title`
   (stripping `SxxExx`, localized episode/season markers, and release tags like `2160p`, `WEB-DL`, `HDR`, `HEVC`, `EAC3` while preserving
   Latin, Cyrillic/Ukrainian, diacritics, and CJK characters). If the new playback belongs to a different show, `active_session` is reset;
   if `card.id` matches (for example Season 2 on a new torrent), the session continues seamlessly.
2. **Capturing user choices.** A guarded hook on `Lampa.Select.show` (active only for player audio, voiceover, and subtitle menus while the
   player is running and the corresponding setting is enabled) enforces a single active checkmark and persists manual user selections to
   `active_session` and `Lampa.Storage` (`track_remember_history`), stamped with `updated` timestamps.
3. **Preference lookup.** When tracks or subtitles arrive, `findSavedPreferences()` checks the active 30-minute session first, then picks the
   most recently updated record among `card_<id>`, `torr_<hash>`, and `title_<clean>` (with controlled prefix matching for multi-word titles
   of length ≥ 6).
4. **Scoring & metadata fusion.** Candidate tracks are scored against the saved preference by combining intrinsic track fields with parallel
   translation arrays from `data.translate` (`ffprobe`), `PlayerVideo` `translate` events, and `PlayerPanel.setTranslate` / `updateTranslate`
   (accounting for the leading `{ index: -1 }` "Off" entry in subtitle lists). If richer translation metadata arrives later and yields a
   strictly higher score, the plugin upgrades the active track in place.
5. **Platform-specific switching.**
   - **Programmatic streams & custom subtitles** (`blob:`, `.m3u8`, `.mpd`, `voiceovers`, `video.customSubs`, non-webOS HTML5): toggles
     `track.enabled`, `sub.mode`, or invokes `voiceover.onSelect` (guarded by an episode+voiceover signature to prevent reload loops).
   - **LG webOS native container streams:** ignores preliminary HTML5 track stubs, waits for `webos_tracks` / `webos_subs`, invokes
     `luna://com.webos.media` (`selectTrack` with in-flight deduplication) and `WebOSManager`'s `mode` setter (keeping internal
     `subtitle_visible` in sync across seeks), and re-confirms hardware state once `timeupdate > 0.1s` or `playing` fires.
6. **Core parameter sync.** Synchronizes the chosen track and subtitle index (`-1` when disabled) into `PlayerVideo.setParams` and
   `PlayerVideo.saveParams` so Lampa's own `loadSubs` / `subtitles_start` logic never re-enables disabled subtitles or shows two checkmarks.

**Track handling by platform & stream type**

| Stream / Subtitle Type | Audio Switching Path | Subtitle Switching Path |
|---|---|---|
| LG webOS + TorrServer native container (MKV/MP4) | `webos_tracks` → `luna://com.webos.media/selectTrack` + playback confirmation | `webos_subs` → `WebOSManager` `mode` setter / `setSubtitleEnable` + `selectTrack` + `rewind` guard |
| LG webOS + external TorrServer `/subs` (ASS/SRT) | `webos_tracks` → `luna://com.webos.media/selectTrack` | `subs` (`video.customSubs`) → programmatic `sub.mode` (`showing` / `disabled`) |
| LG webOS / Android TV / Tizen / Browser + HLS/DASH (`blob:`, `.m3u8`, `.mpd`) | `tracks` → `track.enabled = true` (`track.id` / `track.index`) | `subs` → `sub.mode` (`showing` / `disabled`) |
| Online balancers with separate streams per dub (`data.voiceovers`) | `Player.start` / *Voiceover* menu → `voiceover.onSelect` (loop-guarded) | `subs` → `sub.mode` (`showing` / `disabled`) |

---

<a id="tested-devices"></a>
## 📺 Tested Devices

| Device / Environment | System and Lampa client | Result |
|---|---|---|
| LG OLED65M59LA | webOS 24/25, Lampa web app (served by Lampac) | **1.0.0:** verified manually over webOS developer tools on multi-audio TorrServer MKV episodes — studio matching across reordered tracks, "Subtitles Off" persistence against `subtitles_start`, single menu checkmark, Settings registration. **1.1.0:** deployed to Lampac; physical TV re-check of new 1.1.0 paths pending next viewing session |
| Automated Simulator (`node:vm`) | Node.js 24, simulated Lampa + LG webOS Luna IPC + HLS/TorrServer events | **1.1.0:** 31/31 unit and integration tests passing (`WebOSManager.rewound` seek persistence, `data.translate` ffprobe & `voiceovers` loop guard, external ASS `customSubs` on webOS, `hls.js` tracks without `.index`, `reset_continue` timer cancellation, cross-season `card_id` continuity, cross-show isolation, Ukrainian/CJK/BCP-47 matching, XSS escaping, `ru`/`en` localization, BSD/GNU `deploy.sh`) |

Reports from other devices — Android TV boxes, Samsung Tizen, and older LG webOS versions — are very welcome: see
[docs/tv-checklist.md](docs/tv-checklist.md).

---

<a id="installation"></a>
## 🚀 Installation

### Prerequisites

- **Lampa** with plugin support (**Settings → Extensions**), using Lampa's built-in player.
- Optional: **TorrServer** with `/ffp` (ffprobe) enabled — provides studio/track names (`data.translate`) on platforms where the hardware
  player only exposes language codes.

### Step by step (GitHub Pages or jsDelivr)

1. In Lampa open **Settings → Extensions**.
2. Select **Add Plugin** and enter the plugin URL:

   ```text
   https://emoorpheus.github.io/lampa-track-remember/track_remember.js
   ```

   This address always serves the latest **stable** release. To pin an exact version, use jsDelivr:

   ```text
   https://cdn.jsdelivr.net/gh/emoorpheus/lampa-track-remember@v1.1.0/track_remember.js
   ```

3. Restart Lampa completely (close the app and open it again).
4. Confirm that **Settings** now includes the **Track Remember** (*«Запоминание дорожек»*) section.
5. Play Episode 1 of any multi-audio series, choose your preferred audio track and subtitle state, then switch to Episode 2 — a toast
   notification (`🔊 … • 💬 …`) confirms automatic restoration.

### Self-hosting (Lampac or any web server)

Serve `track_remember.js` from your own server and register it in Lampac `init.conf` (`customPlugins`) or by LAN IP — see the full guide in
[docs/self-hosting.md](docs/self-hosting.md).

Because Lampa appends its cache-busting `reset` parameter only to URLs **without** an IPv4 address, always include `?v=<version>` on LAN URLs
and update it on every release:

```json
{
  "name": "Track & Subtitles Remember",
  "url": "{localhost}/plugins/track_remember.js?v=1.1.0",
  "status": 1
}
```

> Do not use `raw.githubusercontent.com` links: GitHub serves them as `text/plain` with `X-Content-Type-Options: nosniff`, and TV browsers
> refuse to execute them as scripts.

---

<a id="settings"></a>
## 🎛️ Settings

Open **Settings → Track Remember** (in Russian interface: **Настройки → Запоминание дорожек**):

| Setting (`Lampa.Storage` key) | Default | What it does |
|---|---|---|
| **Remember audio track** (`track_remember_enabled`) | `true` (on) | Enables or disables recording manual audio/voiceover selections and restoring them on subsequent episodes |
| **Remember subtitles** (`track_remember_subs`) | `true` (on) | Enables or disables recording subtitle selections (including the **Off** state) and restoring them across episodes |
| **Default audio language** (`track_remember_default_lang`) | `ru` (Russian) | `Russian` (`ru`) / `English` (`en`) / `Original (do not override)` (`orig`). Used only when no conflicting language choice is saved for the title yet |
| **Auto-selection toast** (`track_remember_notify`) | `true` (on) | Shows a brief popup (`🔊 … • 💬 …`) when tracks or subtitles are restored or switched |
| **Debug journal** (`track_remember_debug`) | `false` (off) | When enabled, persists the rolling 50-entry diagnostic log to `Lampa.Storage` (`track_remember_journal`). When off, logs stay in RAM only |
| **Clear track history** (`track_remember_clear`) | — (button) | Immediately clears all saved series preferences (`track_remember_history`), the active session, and the diagnostic journal |

---

<a id="language"></a>
## 🌍 Language

The plugin registers its translation dictionary (`TR_I18N`, `ru` and `en`) through `Lampa.Lang.add` and follows Lampa's interface language
(**Settings → Interface → Interface language**): Russian when Lampa is set to Russian, English when set to English. After changing Lampa's
language and restarting the app, all settings titles, descriptions, select options, and fallback notification labels are rendered in the
chosen language.

To add another UI language, add its language code to every entry in `TR_I18N` inside `track_remember.js` — see
[CONTRIBUTING.md](CONTRIBUTING.md#translations). Diagnostic log messages (`TrackRemember …`) are always written in English.

---

<a id="privacy"></a>
## 🛡️ Privacy

The plugin has **no backend server, no analytics, and makes zero external network requests**:

- Saved track preferences (capped at 300 titles, `track_remember_history`), plugin settings (`track_remember_*`), and — only if explicitly
  switched on — the 50-line debug journal (`track_remember_journal`) live exclusively in `Lampa.Storage` (`localStorage`) on your device.
- On LG webOS, the plugin communicates only with the TV's local media pipeline (`luna://com.webos.media`).

**Loading the plugin file** (Lampa's built-in behavior, not the plugin's): when a plugin URL contains no IPv4 address (for example GitHub
Pages or jsDelivr), Lampa's `addPluginParams` function appends `logged`, `reset`, `origin` (Base64) and, if signed in to a CUB account,
`email` (Base64) to the script request URL. The static hosting provider receives those query parameters in HTTP access logs. To prevent this
completely, self-host `track_remember.js` on your own server via a LAN IP address ([docs/self-hosting.md](docs/self-hosting.md)).

---

<a id="known-issues"></a>
## ⚠️ Known Issues

- **Only Lampa's built-in player is supported.** External players launched outside Lampa (such as TorrServe/VLC/MX Player external intents on
  Android) manage their own tracks independently and do not expose track events back to Lampa plugins.
- **Samsung Tizen & various Android TV WebViews:** core HTML5/HLS logic is covered by 31 automated tests, while hardware-specific quirks on
  Samsung Tizen have not yet been reported on a physical TV ([docs/tv-checklist.md](docs/tv-checklist.md)).
- **Self-hosting via LAN IP:** TV WebViews aggressively cache scripts without `reset=` — always increment `?v=<version>` when updating
  ([docs/self-hosting.md](docs/self-hosting.md#updating-and-cache)).

---

<a id="troubleshooting"></a>
## 🔧 Troubleshooting

- **Tracks do not switch after updating the plugin on Lampac.** Check that `?v=1.1.0` was updated in `/opt/lampac/init.conf` (and
  `current.conf` if present), then completely close and reopen Lampa on the TV.
- **Checking the loaded version & diagnostic log.** In browser/TV DevTools console:
  - `window.track_remember_plugin.version` → returns `'1.1.0'`;
  - `window.track_remember_plugin.journal()` → returns the last 50 timestamped events in RAM (even when **Debug journal** is off).
  - On Android TV via ADB: `adb logcat | grep -F TrackRemember`.
- **Two studios have identical generic track metadata (both labeled only `ru` without studio names).** Enable TorrServer's `/ffp` (ffprobe)
  in Lampa's torrent settings so Lampa populates `data.translate` with full MKV track titles; without studio names the plugin falls back to
  channels, codec, and stream index.
- **Resetting corrupted or unwanted choices.** Open **Settings → Track Remember → Clear track history**.

---

<a id="for-plugin-developers"></a>
## 🧩 For Plugin Developers

- Global inspection & integration facade `window.track_remember_plugin`:
  - `version` (`'1.1.0'`), `active_session` (current series metadata and chosen tracks), `current_state` (per-episode application & webOS
    confirmation flags);
  - `journal()` (returns the in-memory array of `{ t, m }` log entries) and `flushJournal()`;
  - Pure matching & utility helpers: `cleanMediaTitle(str)`, `scoreAudioMatch(track, saved, index)`, `scoreSubsMatch(sub, saved, index)`,
    `isProgrammaticStream(video)`, `enforceSingleSelection(items, targetItem)`.
- Designed to coexist cleanly alongside [Adaptive Subtitles](https://github.com/emoorpheus/lampa-adaptive-subtitles) (which manages subtitle
  opacity/brightness in HDR via `setSubtitleCharacterOpacity` and CSS filters) and
  [Skip Intro](https://github.com/emoorpheus/lampa-skip-intro): `track_remember.js` only touches track selection (`selectTrack`,
  `setSubtitleEnable`, `mode`, `enabled`, `selected`) and never overwrites subtitle styling or keybindings.

---

<a id="development"></a>
## 🛠️ Development

**Requirements:** Node.js 18+ (zero npm dependencies).

```sh
npm test         # run all 31 unit & integration tests (deterministic virtual timers)
npm run check    # JS & Bash syntax check + unit tests + private data scan (tools/check-publish.js --strict)

# Deploy to your Lampac host (configure .env.deploy from .env.example first)
cp .env.example .env.deploy
./scripts/deploy.sh
```

Contribution guidelines, translation rules, and the release checklist: [CONTRIBUTING.md](CONTRIBUTING.md). Full release history:
[CHANGELOG.md](CHANGELOG.md). Security reporting policy: [SECURITY.md](SECURITY.md).

Instructions for AI coding assistants (architecture, strict ES5 & safety rules, pre-publish verification) live in [AGENTS.md](AGENTS.md);
[CLAUDE.md](CLAUDE.md) imports the same file for Claude Code.

---

## 📜 Credits

- [Lampa](https://github.com/yumata/lampa) by yumata — player event architecture and `WebOSManager` Luna media integration.
- Built to pair seamlessly with [Adaptive Subtitles for Lampa](https://github.com/emoorpheus/lampa-adaptive-subtitles) and
  [Skip Intro for Lampa](https://github.com/emoorpheus/lampa-skip-intro).

---

## ⚖️ Disclaimer

This is an independent, unofficial community project. It is not affiliated with or endorsed by the authors of Lampa, Lampac, TorrServer,
LG Electronics, Samsung, or Google.

**Installing third-party plugins, enabling developer mode or sideloading apps on a Smart TV or set-top box, and running self-hosted services
are done entirely at your own risk.** On LG webOS this plugin calls the TV's local media service (`luna://com.webos.media`) to select audio
and subtitle tracks on the active video pipeline. The software is provided "as is", without warranty of any kind (see [LICENSE](LICENSE)).
The authors are not liable for any damage or data loss resulting from its use.

---

## 📄 License

[MIT](LICENSE)
