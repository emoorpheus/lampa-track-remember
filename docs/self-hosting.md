# Self-hosting the plugin (Lampac, home server, any web server)

[Russian version](self-hosting.ru.md)

Use this guide if you want Lampa to load `track_remember.js` from your own local server (for example Lampac) instead of GitHub Pages or jsDelivr.

| Placeholder | Meaning |
|---|---|
| `<YOUR_SERVER_IP>` | LAN address of your server (for example from `ip -4 addr` on Linux) |
| `<PORT>` | port of the web server that serves the file (for example your Lampac port) |
| `<PLUGINS_DIR>` | directory published as `/plugins/` (for Lampac: `/opt/lampac/wwwroot/plugins`) |

## 1. Download and verify

```sh
VERSION=v1.1.0
curl -fsSLO "https://cdn.jsdelivr.net/gh/emoorpheus/lampa-track-remember@$VERSION/track_remember.js"
head -n 8 track_remember.js     # "Track & Subtitles Remember for Lampa v1.1.0 …"
```

If you cloned the repository locally, you can also deploy directly via `scripts/deploy.sh`:

```sh
cp .env.example .env.deploy
# Fill in HOMELAB_HOST, HOMELAB_PORT, HOMELAB_USER, and SSH_KEY in .env.deploy
./scripts/deploy.sh
```

`scripts/deploy.sh` runs syntax checks and unit tests first, creates `.bak` backups of the existing plugin file and Lampac configs
(`init.conf` / `current.conf`), atomically replaces `track_remember.js`, updates the `?v=` query parameter, and optionally verifies HTTP
reachability via `LAMPAC_HEALTHCHECK_URL`.

## 2. Manual installation (keep a backup when updating)

```sh
cd <PLUGINS_DIR>
[ -f track_remember.js ] && sudo cp -a track_remember.js "track_remember.js.bak-$(date +%F)"
sudo install -m 644 /path/to/downloaded/track_remember.js track_remember.js
```

Verify from another device on the same LAN:

```sh
curl -s "http://<YOUR_SERVER_IP>:<PORT>/plugins/track_remember.js" | head -n 8
```

## 3. Add to Lampa or Lampac

- **Via Lampa UI (**Settings → Extensions → Add Plugin**):**
  `http://<YOUR_SERVER_IP>:<PORT>/plugins/track_remember.js?v=1.1.0`, then restart Lampa.
- **Via Lampac `init.conf` (`customPlugins`):**

  ```json
  {
    "name": "Track & Subtitles Remember",
    "url": "{localhost}/plugins/track_remember.js?v=1.1.0",
    "status": 1
  }
  ```

If Lampa itself is opened over `https://`, the plugin URL must use `https://` as well — browsers block `http://` scripts on `https://` pages
([mixed content](https://developer.mozilla.org/en-US/docs/Web/Security/Mixed_content)).

## Updating and cache

Lampa appends cache-busting and account parameters (`reset=…`, `logged`, `origin`, and `email` if signed in to CUB) **only when the plugin URL
contains no IPv4 address** (`addPluginParams` in the [Lampa web build](https://github.com/yumata/lampa)). With a LAN IP URL such as
`http://<YOUR_SERVER_IP>:<PORT>/…` none of those parameters are added: your CUB account e-mail never leaves the device, **but** the TV's
WebView cache may keep serving an older copy after an update.

To guarantee the TV loads the new file:
1. Bump `?v=<new version>` in the plugin URL (or run `scripts/deploy.sh`, which updates `?v=` automatically in `init.conf` and `current.conf`).
2. Close Lampa completely on the TV and launch it again.
3. If developer tools are available, confirm `window.track_remember_plugin.version` or console line `TrackRemember Plugin v1.1.0 initialized successfully`.

## Rollback

```sh
cd <PLUGINS_DIR>
sudo cp -a track_remember.js.bak track_remember.js
```
