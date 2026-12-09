# AGENTS.md

Instructions for AI coding assistants (Claude Code, Codex, Gemini CLI, Antigravity and others) working on this repository.
Humans: the same rules are in [CONTRIBUTING.md](CONTRIBUTING.md). Keep both files in sync.

## Project

**Track & Subtitles Remember for Lampa** — a standalone plugin for [Lampa](https://github.com/yumata/lampa) (a media center for Smart TVs,
Android TV and browsers). It automatically remembers the audio track (voiceover/dub studio) and subtitle track (including the "Off" state)
chosen by the user and restores them across episodes and seasons of a series across TorrServer native containers (MKV/MP4), external
TorrServer ASS/SRT `customSubs`, LG webOS Luna IPC (`luna://com.webos.media`), HTML5 `<video>`, and HLS/DASH/voiceover online balancers.
The deliverable is a single ES5 file, `track_remember.js`, that runs inside Lampa on legacy and modern TV WebView engines.

| Path | What it is |
|---|---|
| `track_remember.js` | Standalone ES5 plugin file (i18n table `TR_I18N`, session & history storage, track/subtitle scoring, LG webOS Luna IPC adapter, `Lampa.Select`/`PlayerPanel`/`PlayerVideo`/`Player` hooks, settings UI). |
| `tests/track_remember.test.js` | Unit and integration test suite (`node:test`, Node.js 18+, zero npm dependencies) with a deterministic virtual timer queue and fake Lampa + webOS Luna environment. |
| `scripts/deploy.sh` | Idempotent local/remote deployment script for Lampac with config backups (`.bak`) and optional HTTP healthcheck. |
| `tools/check-publish.js` | Pre-publish scanner for private IPv4/IPv6 addresses, e-mails, tokens, home paths, and unreplaced placeholders. |
| `docs/` | English documentation (`self-hosting.md`, `tv-checklist.md`); `*.ru.md` are the Russian counterparts. |

## Commands

```sh
npm test                        # run unit tests (node --test tests/track_remember.test.js)
npm run check                   # syntax checks (JS + Bash) + unit tests + private data scan (--strict)
node tools/check-publish.js --strict   # standalone private data & placeholder scan
```

Run `npm run check` after every change before committing or proposing a release.

## Rules

- **Strict ES5 only** in `track_remember.js` (no `let`/`const`, arrow functions, classes, template literals, `Object.assign`, `.includes`,
  regex `/u` flags, spread/rest, etc.). `tests/track_remember.test.js` enforces ES5 syntax compliance and verifies that the header banner
  version matches `var VERSION`.
- **No runtime dependencies and no external network services.** The plugin never makes external HTTP requests of its own: it operates only on
  Lampa's in-memory player state, `Lampa.Storage`, and, on LG webOS, the TV's local media bus (`luna://com.webos.media`).
- **Strings & localization:** every user-visible setting and fallback label goes through `tr()` and the `TR_I18N` table (`ru` and `en`)
  registered via `Lampa.Lang.add`. Escape any external track/subtitle title with `escapeHtml()` before passing it to `Lampa.Noty.show`.
  Diagnostic log messages (`TrackRemember …`) are in English.
- **Documentation sync:** `README.md`, `docs/*.md`, `CHANGELOG.md`, `CONTRIBUTING.md` and `SECURITY.md` are in English, with Russian
  counterparts in `README.ru.md` and `docs/*.ru.md` — update both languages together whenever behavior or settings change.
- **Keep the public interface compatible:**
  - `Lampa.Storage` keys: `track_remember_history`, `track_remember_journal`, `track_remember_enabled`, `track_remember_subs`,
    `track_remember_default_lang`, `track_remember_notify`, `track_remember_debug`.
  - Global object: `window.track_remember_plugin` (`version`, `active_session`, `current_state`, `journal()`, `flushJournal()`, matching helpers).
  - Coexist cleanly with [Adaptive Subtitles](https://github.com/emoorpheus/lampa-adaptive-subtitles) and
    [Skip Intro](https://github.com/emoorpheus/lampa-skip-intro) without overwriting their hooks or DOM elements.
- **Respect Smart TV flash storage:** keep diagnostic logs in RAM by default; flush `track_remember_journal` to `Lampa.Storage` only when
  `track_remember_debug` is explicitly enabled.
- **No private data** in committed files: LAN IP addresses (except `127.0.0.1` and RFC 5737 documentation ranges such as `192.0.2.x`),
  custom ports, e-mails, tokens, SSH key paths, home paths or local host names. Use placeholders such as `<YOUR_SERVER_IP>` and `<PORT>`.
  Personal host names go into `.publish-denylist` (git-ignored).

## Evidence

- State only verified facts. Back claims about Lampa's internal behavior with references to `app.min.js` or reproducible test cases in
  `tests/track_remember.test.js`.
- Back device claims with real verification logs or maintainer reports. If a change is verified only in `node:vm` automated tests, state
  explicitly: "not tested on a physical TV yet, verified in automated simulator tests".

## Release

See [CONTRIBUTING.md → Release](CONTRIBUTING.md#release-maintainers): update `VERSION` in `track_remember.js` (both header comment and
`var VERSION`) and `package.json`, update `CHANGELOG.md` and `README*.md`, run `npm run check`, commit and push to `main`, tag `vX.Y.Z`,
and publish a GitHub release with `track_remember.js` attached. Never push, force-push, tag or publish a release without the maintainer's
explicit confirmation.
