# Contributing

Thank you for helping improve **Track & Subtitles Remember for Lampa**! The most valuable contribution right now is a **device report**
from platforms not yet covered in manual tests — Samsung Tizen, various Android TV boxes, and older LG webOS releases — across TorrServer
MKV files and multi-audio HLS/DASH online balancers. See [docs/tv-checklist.md](docs/tv-checklist.md) (in Russian:
[docs/tv-checklist.ru.md](docs/tv-checklist.ru.md)).

## Rules

- **Strict ES5:** `track_remember.js` must remain pure ES5 so legacy Smart TV WebKit/Chromium engines can execute it without transpilation.
  `npm test` checks that no ES6+ tokens (`const`/`let`, arrow functions, template literals, `Object.assign`) appear in the plugin code and
  that the banner version matches `var VERSION`.
- **Bilingual UI (`ru` / `en`):** all user-visible strings live in the `TR_I18N` dictionary inside `track_remember.js` and are resolved
  through `tr()`. Diagnostic log lines (`TrackRemember …`) stay in English.
- **Bilingual docs:** `README.md` and `docs/*.md` are in English; `README.ru.md` and `docs/*.ru.md` are the Russian versions — keep both
  updated together. `CHANGELOG.md` follows Keep a Changelog in English.
- **Zero dependencies & zero external calls:** do not add runtime npm dependencies or third-party network calls. All track matching and
  persistence runs locally on the device.
- **Public contract compatibility:** preserve `Lampa.Storage` keys (`track_remember_*`) and `window.track_remember_plugin` properties so
  users do not lose saved preferences across updates.
- **AI coding assistants** (Claude Code, Codex, Gemini CLI, …): follow [AGENTS.md](AGENTS.md) ([CLAUDE.md](CLAUDE.md) imports it). Keep
  `AGENTS.md` and this guide synchronized when project rules change.
- **No private data:** run `npm run check` before pushing to scan for private IPv4/IPv6 addresses, e-mails, tokens, and personal file paths.
  Add your own host names or server paths to `.publish-denylist` (git-ignored, one entry per line).

## Development

**Requirements:** Node.js 18+ (no `npm install` needed — tests use Node's built-in `node:test`, `node:assert`, and `node:vm`).

```sh
git clone https://github.com/emoorpheus/lampa-track-remember.git
cd lampa-track-remember
npm run check   # JS & Bash syntax + 31 unit/integration tests + private data scan
```

## Translations

The plugin registers its strings in `Lampa.Lang` via `TR_I18N` in `track_remember.js`:

```js
tr_component_name: { ru: 'Запоминание дорожек', en: 'Track Remember' },
tr_enabled_name:   { ru: 'Запоминать аудиодорожку', en: 'Remember audio track' },
```

- Every key must include both `ru` and `en` translations.
- External strings coming from container metadata or online balancers (track titles, studio labels) must be sanitized through `escapeHtml()`
  before rendering in `Lampa.Noty.show`.

## Release (maintainers)

1. Update the semantic version in three places:
   - header banner and `var VERSION` in `track_remember.js`;
   - `"version"` in `package.json`;
   - version badges and installation URLs in `README.md` and `README.ru.md`.
2. Document the changes in `CHANGELOG.md`.
3. Run the full verification gate:

   ```sh
   npm run check
   ```

4. Commit and push to `main` (the GitHub Pages workflow automatically publishes `track_remember.js` and `SHA256SUMS` for stable versions).
5. Tag and push the release:

   ```sh
   git tag -a vX.Y.Z -m "Release vX.Y.Z"
   git push origin vX.Y.Z
   ```

6. Publish the GitHub release with `track_remember.js` attached:

   ```sh
   gh release create vX.Y.Z track_remember.js --verify-tag -t "vX.Y.Z" --notes-file <release-notes.md>
   ```
