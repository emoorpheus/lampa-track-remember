# Security Policy

## Supported Versions

| Version | Supported |
|---|---|
| 1.1.x | yes |
| 1.0.x | no — update to 1.1.x |

Only the latest stable release series receives security and bug fixes.

## Reporting a Vulnerability

Please **do not open a public issue** for security vulnerabilities (such as DOM XSS via crafted media track metadata or shell escaping flaws
in deployment scripts). Use GitHub's private vulnerability reporting: click **Report a vulnerability** under the repository's
**Security → Advisories** tab.

Include:
- the plugin version (`window.track_remember_plugin.version` or console line `TrackRemember Plugin v… initialized`);
- Lampa version and target platform (LG webOS, Android TV, Tizen, browser);
- minimal steps or sample track metadata payload to reproduce.

Do **not** include your private IP addresses, Lampac/TorrServer URLs, SSH credentials, or Lampa/CUB account tokens.

## Scope

- `track_remember.js` — executes inside Lampa on the client device. It makes **zero** external network requests: it reads/writes
  `Lampa.Storage` (`localStorage`), interacts with Lampa's player APIs, escapes untrusted track titles before showing toast notifications,
  and on LG webOS calls the local `luna://com.webos.media` service (`selectTrack`, `setSubtitleEnable`) for the active `<video>` pipeline.
- `scripts/deploy.sh`, `tests/`, and `tools/check-publish.js` — maintainer/development utilities that run locally and are never shipped to
  end-user TVs.
