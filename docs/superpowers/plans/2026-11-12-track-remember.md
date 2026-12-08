# Track & Subtitle Memory Plugin (Lampa / webOS / Online) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Build and deploy a Lampa plugin (`track_remember.js`) on homelab (`192.168.10.8`) and verify on LG TV (`192.168.10.5`), which automatically remembers and re-selects user-chosen audio tracks and subtitles across serial episodes in torrents (TorrServer / webOS internal tracks) and online balancers (HLS / external streams).

**Architecture:** A lightweight standalone JavaScript plugin hosted on homelab Lampac at `/opt/lampac/wwwroot/plugins/track_remember.js`. It hooks into `Lampa.PlayerPanel.setTracks`, `Lampa.PlayerPanel.setSubs`, and `Lampa.Player.listener`, persists track and subtitle preferences per serial/movie card in `Lampa.Storage`, and automatically matches and applies the desired audio track and subtitle state on subsequent episodes (handling asynchronous webOS Luna events and HLS stream changes). It registers cleanly into Lampac `init.conf` and `current.conf` and adds user controls in Lampa's Settings.

**Tech Stack:** JavaScript (ES5 / webOS compatible), Lampa API (`Lampa.Player`, `Lampa.PlayerPanel`, `Lampa.PlayerVideo`, `Lampa.SettingsApi`, `Lampa.Storage`, `Lampa.Noty`), webOS Luna Media API, Lampac C# / .NET backend.

**Spec:** The plugin must:
1. Hook into audio track and subtitle changes without interfering with standard Lampa playback or existing plugins (`subtitles.js` / `autoskip.js`).
2. Normalize and remember audio preferences (language, studio/label name, e.g. "LostFilm", "Кубик в Кубе", "Дубляж", "English") keyed by serial (`card.id` or `torrent_hash`).
3. Normalize and remember subtitle preferences (disabled state or preferred language/label).
4. Auto-match and activate the corresponding track upon next episode load, even when webOS Luna returns `sourceInfo` after `loadeddata` or when track indices vary between files.
5. Provide toggle settings in `Настройки` ➔ `Плеер` / `Расширения` (Вкл/Выкл запоминание дорожек, Вкл/Выкл запоминание субтитров, показывать ли уведомление).

## Global Constraints
- Target platform: LG OLED TV running webOS 24 (WebAppMgr) + browser/other devices supported by Lampac.
- Execution environment: all commands targeting the TV must be routed from homelab (`192.168.10.8`).
- Strict ES5 compatibility (no modern ES6+ syntax that older TV WebViews would choke on).
- Safe error handling: wrap Luna calls and track selectors in `try...catch` so player never freezes or throws uncaught exceptions.

## Review Focus
1. When user selects "Subtitles Off", next episode must NOT turn subtitles back on even if `subtitles_start: true` is set in global Lampa settings.
2. When series 2 has different audio track numbering than series 1 (e.g. track 1 is English, track 2 is LostFilm), matching must match by label/language score, not raw index.
3. On LG webOS, audio tracks arrive asynchronously from Luna bus (`webos_tracks`). Plugin must apply the selection when Luna tracks arrive without race conditions.
4. When watching via online balancers (HLS multi-audio), switching tracks must work both on HLS audio switch and HTML5 audioTracks.
5. If no match is found for the preferred voiceover (e.g. series 2 does not have "Кубик в Кубе"), fallback gracefully to default audio without breaking playback or looping.

---

### Task 1: Create `track_remember.js` Plugin Implementation

**Files:**
- Create: `/opt/lampac/wwwroot/plugins/track_remember.js` (on homelab `192.168.10.8`)

**Interfaces:**
- Consumes: `Lampa.Player`, `Lampa.PlayerPanel`, `Lampa.PlayerVideo`, `Lampa.Storage`, `Lampa.SettingsApi`, `Lampa.Noty`
- Produces: `window.track_remember_plugin` object, hooks for `PlayerPanel.setTracks`, `PlayerPanel.setSubs`, and `Player.listener`.

- [x] **Step 1: Write plugin code with fuzzy track matching, webOS Luna support, and settings**
  Implemented:
  - Settings registration in `Lampa.SettingsApi` (enabled, subs enabled, notify).
  - Storage serialization for preferred audio (`label`, `lang`, `extra`) and subs (`off` boolean, `label`, `lang`).
  - Interceptors for `PlayerPanel.setTracks` and `PlayerPanel.setSubs` to catch user selections.
  - Listeners for `webos_tracks`, `webos_subs`, `tracks`, and `subs` to trigger auto-matching on episode transitions.
  - Toast notification helper via `Lampa.Noty.show`.

- [x] **Step 2: Deploy plugin file to homelab `/opt/lampac/wwwroot/plugins/track_remember.js`**
  Copied file to homelab with permissions `chmod 644`.

- [x] **Step 3: Verify syntax and accessibility via HTTP**
  Tested: `curl -s -I http://127.0.0.1:9118/plugins/track_remember.js` on homelab.
  Result: HTTP 200 OK.

---

### Task 2: Register Plugin in Lampac Configuration

**Files:**
- Modify: `/opt/lampac/init.conf` (on homelab)
- Modify: `/opt/lampac/current.conf` (on homelab)

**Interfaces:**
- Consumes: `/plugins/track_remember.js` endpoint
- Produces: Lampac automatically serves the plugin in `lampainit.js` `customPlugins` list to all connected clients.

- [x] **Step 1: Backup config files**
  Created backups `init.conf.bak-1794486159` and `current.conf.bak-1794486159`.

- [x] **Step 2: Add `track_remember.js` to `customPlugins` in `init.conf` and `current.conf`**
  Added entry:
  ```json
  {
    "name": "Запоминание дорожек и субтитров",
    "url": "{localhost}/plugins/track_remember.js?v=1.0.1",
    "status": 1,
    "author": "Vyacheslav (homelab)"
  }
  ```

- [x] **Step 3: Verify `lampainit.js` serves the new plugin**
  Ran: `curl -s http://127.0.0.1:9118/lampainit.js | grep track_remember`
  Result: Plugin URL present in `plugins_add`.

---

### Task 3: Live Verification & Testing on LG TV

**Files:**
- Verification: LG OLED TV (`192.168.10.5:9998` remote DevTools)

**Interfaces:**
- Consumes: Running Lampa instance on TV (`com.lampac.tv`)
- Produces: Verified runtime execution logs and test results.

- [x] **Step 1: Inject or reload Lampa on TV to load the plugin**
  Loaded plugin in Lampa; verified `window.track_remember_plugin` and `Lampa.Plugins.get()`.

- [x] **Step 2: Verify Settings UI registration**
  Verified `Lampa.SettingsApi.allComponents().track_remember` and `allParams().track_remember` (triggers and selects).

- [x] **Step 3: Test Audio & Subtitle persistence logic**
  Simulated episode transitions on TV:
  - Audio track auto-selection matched "Кубик в Кубе" even when track order was changed in the next episode.
  - Subtitle auto-selection respected "Отключено" (disabled state).
  - Storage verified and cleaned up.
