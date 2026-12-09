# TV & Set-Top Box Verification Checklist

[Russian version](tv-checklist.ru.md)

Use this checklist when testing a release on a real Smart TV (LG webOS, Samsung Tizen) or Android TV box. Please attach your results to an
[issue](https://github.com/emoorpheus/lampa-track-remember/issues) without private IP addresses or account tokens.

## Device Info

- **Device model & OS version:** (e.g., LG OLED65C3 / webOS 24, Tanix TX9 / Android 11, Samsung QN90 / Tizen 7)
- **Lampa version & client type:** (e.g., Lampa 3.4.4 web build via Lampac / Android APK 1.12.x / MSX)
- **Plugin version:** (`window.track_remember_plugin.version`)

## 1. Settings & Localization

- [ ] **Settings → Track Remember** (*«Запоминание дорожек»*) appears with icon and all 6 items.
- [ ] Switching Lampa's interface language (**Settings → Interface → Interface language**) between **Russian** and **English** localizes the
  section title, item descriptions, and the **Clear track history** confirmation toast.

## 2. Torrents via TorrServer (Multi-Audio MKV)

- [ ] **Episode 1:** open a series episode with ≥2 audio tracks (e.g., *LostFilm* + *Кубик в Кубе* or *Russian* + *English*) and embedded
  subtitles. Select a non-default audio track and set subtitles to **Off**.
- [ ] **Episode 2:** play the next episode:
  - [ ] A toast (`🔊 …`) confirms the saved voiceover was restored automatically.
  - [ ] Audio output matches the selected voiceover even if track order changed between files.
  - [ ] Subtitles remain **Off** (even if Lampa's global `subtitles_start` is enabled).
  - [ ] Opening the Audio and Subtitles menus shows **strictly one** checkmark (`selected`) per menu.
- [ ] **Embedded subtitles + Rewind (LG webOS):** enable an embedded subtitle track in Episode 1, advance to Episode 2 (verify subtitle toast
  `💬 …` and visible cues), then seek forward/backward (`rewind`) and wait 2 seconds — subtitles remain visible after `WebOSManager.rewound()`.
- [ ] **External `customSubs` (ASS/SRT):** verify external TorrServer `/subs` tracks restore properly across episodes.

## 3. Online Balancers (HLS / DASH / Voiceovers)

- [ ] Open a series in an online balancer with multiple voiceovers or HLS multi-audio tracks.
- [ ] Switch voiceover in Lampa's **Voiceover** (*«Перевод»*) or **Audio tracks** menu.
- [ ] Play the next episode: the chosen voiceover restores automatically once (no infinite stream reload loop).

## 4. Isolation & Negative Cases

- [ ] Switch to **Season 2** (different torrent hash under the same TMDB card): preference from Season 1 carries over.
- [ ] Open a **completely different series**: previous show's voiceover/subtitles do **not** leak; if the saved subtitle language is absent in
  an episode, unrelated foreign subtitles (e.g., French/Chinese) are **not** turned on.
- [ ] Turn **Remember audio track** and **Remember subtitles** **Off** in Settings: manual switches in the player are no longer saved or
  auto-applied.
