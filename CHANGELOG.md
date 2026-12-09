# Changelog

All notable changes to this project are documented in this file.
The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

## [1.1.0] - 2026-12-09

Full architecture, reliability, and AppSec hardening release with online balancer `voiceovers` support, external TorrServer `customSubs`
support on LG webOS, `ffprobe` (`data.translate`) integration, Unicode/CJK/Ukrainian title & language matching, and bilingual (`ru` / `en`)
settings UI.

### Added

- **Online balancer `voiceovers` & Voiceover menu support:** automatically restores saved voiceovers passed via `Player.start`
  `data.voiceovers` (with single-switch signature protection to prevent recursive `Player.start` reload loops) and captures manual selections
  in Lampa's *Voiceover* (*«Перевод»* / *«Озвучка»*) `Select.show` menu.
- **TorrServer `ffprobe` & HLS translation events:** reads initial `data.translate` passed into `Player.start` and listens to `PlayerVideo`
  `translate` events (including `{ name }` items emitted by `HlsStream`), automatically upgrading an already-selected track if richer studio
  metadata arrives asynchronously.
- **External `customSubs` on LG webOS:** detects external ASS/SRT/VTT subtitle arrays (`video.customSubs` / URL-backed items) so external
  TorrServer or balancer subtitles activate on webOS even after non-matching embedded container subtitles were inspected.
- **Bilingual UI (`ru` / `en`):** all settings labels, descriptions, select options, and fallback notification strings are registered via
  `Lampa.Lang.add` and follow Lampa's interface language.
- **Optional persistent Debug Journal (`track_remember_debug`):** diagnostic logs are kept in RAM by default (`window.track_remember_plugin.journal()`,
  50 entries) to avoid unnecessary flash writes on Smart TVs, and flush to `Lampa.Storage` (`track_remember_journal`) only when enabled in
  Settings.
- **Unicode & BCP-47 matching:** ES5-compatible Unicode ranges preserve Ukrainian letters (`іїєґ`, `серія`), European diacritics, and CJK
  characters in `cleanMediaTitle`, while `normLang` normalizes BCP-47 tags (`ru-RU`, `jpn-JP`, `en-US`), ISO 639-2/B & T codes (`deu`,
  `fra`, `zho`), Cyrillic forms (`Українська`, `Русская`), and ignores undetermined (`und` / `mul`) tags.
- **Tooling, CI & documentation:** added `package.json`, `tools/check-publish.js` private-data scanner, GitHub Actions CI (Node 18/22/24)
  and GitHub Pages deployment, `AGENTS.md`, `CLAUDE.md`, `CONTRIBUTING.md`, `SECURITY.md`, `LICENSE`, and `docs/self-hosting*.md` +
  `docs/tv-checklist*.md`.

### Fixed

- **LG webOS subtitle persistence after seeking (`rewind`):** triggers Lampa's `WebOSManager` `mode` setter when available so Lampa's
  internal `subtitle_visible` state stays `true` across `WebOSManager.rewound()`, with a 1150 ms `rewind` fallback guard and a bounded
  hardware confirmation pass on `timeupdate` / `playing`.
- **Cross-season continuity & cross-show isolation:** switching torrents/seasons within the same `card.id` now preserves `active_session`
  and updates `torrent_hash`, while switching to an unrelated cardless torrent resets the session cleanly without poisoning previous
  `card_<id>` or `title_<clean>` history entries.
- **Foreign subtitle false positives:** `scoreSubsMatch` awards `forced` and container `index` bonuses only when language or label matches,
  preventing unrelated foreign subtitles from turning on when the preferred subtitle language is absent.
- **Subtitle `off-by-one` alignment:** external balancer subtitles lacking a numeric `.index` property now account for the leading
  `{ index: -1 }` ("Off") menu item when indexing into `current_translates.subs`.
- **Specific dubbing studio priority:** specific dubbing studios (*Пифагор*, *Red Head Sound*, *TVShows*, *Невафильм*, etc.) are matched
  ahead of generic markers (`Дубляж` / `Dub` / `Original`), and controlled prefix matching prevents short titles (e.g. *Dark*) from colliding
  with longer unrelated titles (*His Dark Materials*).
- **Default language fallback safety:** `track_remember_default_lang` no longer overrides an explicitly saved preference for a different
  language (e.g. Japanese anime audio) and no longer shows redundant toast notifications on new movies when the default track is already
  selected.
- **Strict settings & menu isolation:** disabling `track_remember_enabled` or `track_remember_subs` now completely disables recording and
  `PlayerVideo.saveParams` overrides; `Lampa.Select.show` ignores non-player menus (such as catalog filters containing `index: -1` or `mode`)
  and `Player.destroy` cancels pending toast notifications.
- **Cross-platform `scripts/deploy.sh`:** creates `.bak` backups before modifying `track_remember.js`, `init.conf`, and `current.conf`,
  tolerates missing `current.conf`, works identically on BSD `sed` (macOS) and GNU `sed` (Linux), preserves CLI environment overrides over
  `.env.deploy`, and shell-escapes remote SSH arguments.

### Security

- **DOM XSS mitigation:** track and subtitle names originating from untrusted container metadata or third-party balancers are HTML-escaped
  before rendering via `Lampa.Noty.show`.
- **Repository hygiene:** removed internal development plan notes containing LAN IP addresses and added `tools/check-publish.js --strict` to
  prevent accidental private data commits.

### Tested

- 31 automated unit and integration tests on Node.js 24 (`node:vm` Lampa + webOS Luna simulator with deterministic virtual timers) plus
  local Lampac deployment verification. Physical TV re-verification of 1.1.0 changes is pending next viewing session.

## [1.0.0] - 2026-12-08

Initial public release of **Track & Subtitles Remember for Lampa**.

### Added

- Automatic audio track and subtitle preference persistence per series (`card_<id>`, `torr_<hash>`, `title_<clean>`, LRU cap of 300 entries)
  and 30-minute active binge-watching session memory.
- LG webOS `luna://com.webos.media` (`selectTrack`, `setSubtitleEnable`) integration with `<video>` recreation handling (`reset_continue`),
  `PlayerVideo.setParams` synchronization (preventing `subtitles_start` overrides and duplicate menu checkmarks), and bounded playback
  confirmation retries (`MAX_CONFIRM_ATTEMPTS = 3`).
- Multi-audio HLS/DASH (`blob:`, `.m3u8`, `.mpd`) and HTML5 `<video>` track switching support.
- Lampa Settings section (*Track Remember* / *«Запоминание дорожек»*) with toggles for audio, subtitles, default language, notifications, and
  history reset.

### Tested

- Verified manually by the maintainer on an **LG OLED65M59LA** (webOS, Lampa served via Lampac) with TorrServer multi-audio MKV series and
  episode transitions, plus 9 automated unit tests on Node.js.
