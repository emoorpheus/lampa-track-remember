'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const vm = require('node:vm');

const PLUGIN_PATH = path.join(__dirname, '..', 'track_remember.js');
const PLUGIN_CODE = fs.readFileSync(PLUGIN_PATH, 'utf8');

function createEventBus() {
    const map = {};
    return {
        follow(name, fn) {
            if (!map[name]) map[name] = [];
            map[name].push(fn);
        },
        remove(name, fn) {
            if (!map[name]) return;
            map[name] = map[name].filter((f) => f !== fn);
        },
        send(name, data) {
            (map[name] || []).forEach((fn) => fn(data));
        }
    };
}

function loadPlugin(opts = {}) {
    const storage = Object.assign({}, opts.storage || {});
    const lunaCalls = [];
    const notyCalls = [];
    const settingsComponents = [];
    const settingsParams = [];
    const langDict = {
        player_tracks: { ru: 'Аудиодорожки', en: 'Audio tracks' },
        player_subs: { ru: 'Субтитры', en: 'Subtitles' },
        player_voice: { ru: 'Перевод', en: 'Voiceover' },
        torrent_parser_voice: { ru: 'Перевод', en: 'Voiceover' }
    };
    const currentLang = opts.lang || 'ru';
    const playerBus = createEventBus();
    const videoBus = createEventBus();
    let nowMs = 1700000000000;
    let nextTimerId = 1;
    const timerQueue = new Map();
    const domClasses = { '.player-video__subtitles': new Set(['hide']) };

    function sandboxSetTimeout(fn, ms) {
        const id = nextTimerId++;
        const delay = typeof ms === 'number' && ms > 0 ? ms : 0;
        timerQueue.set(id, { id, due: nowMs + delay, fn });
        return id;
    }

    function sandboxClearTimeout(id) {
        timerQueue.delete(id);
    }

    function advanceTimers(deltaMs) {
        const targetTime = nowMs + deltaMs;
        while (true) {
            let earliest = null;
            for (const item of timerQueue.values()) {
                if (item.due <= targetTime && (!earliest || item.due < earliest.due || (item.due === earliest.due && item.id < earliest.id))) {
                    earliest = item;
                }
            }
            if (!earliest) break;
            timerQueue.delete(earliest.id);
            nowMs = earliest.due;
            earliest.fn();
        }
        nowMs = targetTime;
    }

    const FakeDate = Object.assign(function (...args) {
        return args.length ? new Date(...args) : new Date(nowMs);
    }, {
        now() { return nowMs; },
        parse: Date.parse,
        UTC: Date.UTC
    });
    FakeDate.prototype = Date.prototype;

    function jQueryMock(selector) {
        if (!domClasses[selector]) domClasses[selector] = new Set();
        return {
            addClass(cls) { domClasses[selector].add(cls); },
            removeClass(cls) { domClasses[selector].delete(cls); },
            hasClass(cls) { return domClasses[selector].has(cls); }
        };
    }

    let currentVideo = opts.video || { src: 'http://192.0.2.10:8090/stream/ep1.mkv', mediaId: '_m1' };
    let currentPlaydata = opts.playdata || {};
    let savedParams = opts.savedParams ? Object.assign({}, opts.savedParams) : {};

    const sandbox = {
        console: { log() {}, error() {}, warn() {} },
        setTimeout: sandboxSetTimeout,
        clearTimeout: sandboxClearTimeout,
        $: jQueryMock,
        jQuery: jQueryMock,
        Date: FakeDate,
        JSON,
        Math,
        Object,
        Array,
        String,
        Number,
        Boolean,
        RegExp,
        appready: opts.appready !== undefined ? opts.appready : true,
        webOS: opts.isWebOS !== false ? {
            service: {
                request(uri, req) {
                    lunaCalls.push({ uri, method: req.method, parameters: req.parameters, req });
                    if (opts.lunaHandler) {
                        opts.lunaHandler(req);
                    } else if (req.onSuccess) {
                        req.onSuccess({ returnValue: true });
                    }
                }
            }
        } : undefined,
        Lampa: {
            Platform: {
                is(name) {
                    return name === 'webos' ? (opts.isWebOS !== false) : false;
                }
            },
            Lang: {
                add(items) {
                    Object.keys(items || {}).forEach((k) => {
                        langDict[k] = Object.assign({}, langDict[k] || {}, items[k]);
                    });
                },
                translate(k) {
                    const entry = langDict[k];
                    if (entry && typeof entry === 'object') {
                        return entry[currentLang] || entry.ru || k;
                    }
                    return k;
                }
            },
            Storage: {
                get(k, def) {
                    return Object.prototype.hasOwnProperty.call(storage, k) ? storage[k] : def;
                },
                set(k, v) {
                    storage[k] = v;
                }
            },
            Noty: {
                show(msg, conf) {
                    notyCalls.push({ msg, conf });
                }
            },
            Select: { show(obj) { return obj; } },
            SettingsApi: {
                addComponent(c) { settingsComponents.push(c); },
                addParam(p) { settingsParams.push(p); }
            },
            Activity: { active() { return {}; } },
            Player: {
                listener: playerBus,
                playdata() { return currentPlaydata; }
            },
            PlayerPanel: {
                setTranslate() {},
                updateTranslate() {},
                setTracks() {},
                setSubs() {}
            },
            PlayerVideo: {
                listener: videoBus,
                video() { return currentVideo; },
                saveParams() { return Object.assign({}, savedParams); },
                setParams(p) { savedParams = Object.assign({}, p); }
            }
        }
    };
    sandbox.window = sandbox;

    vm.createContext(sandbox);
    vm.runInContext(PLUGIN_CODE, sandbox, { filename: 'track_remember.js' });

    return {
        sandbox,
        plugin: sandbox.track_remember_plugin,
        Lampa: sandbox.Lampa,
        storage,
        lunaCalls,
        notyCalls,
        settingsComponents,
        settingsParams,
        domClasses,
        playerBus,
        videoBus,
        setVideo(v) { currentVideo = v; },
        setPlaydata(p) { currentPlaydata = p; },
        getSavedParams() { return savedParams; },
        advanceTimers,
        cleanupTimers() {
            timerQueue.clear();
        }
    };
}

test('cleanMediaTitle normalizes Cyrillic, Latin episode markers, and release quality tags (AUD-08)', () => {
    const { plugin } = loadPlugin();
    assert.equal(plugin.cleanMediaTitle('Южный Парк - 1 серия'), 'южный_парк');
    assert.equal(plugin.cleanMediaTitle('Южный Парк - 2 серия'), 'южный_парк');
    assert.equal(plugin.cleanMediaTitle('Южный Парк 29 сезон 4 эпизод'), 'южный_парк');
    assert.equal(plugin.cleanMediaTitle('South.Park.S29E01.2160p.WEB-DL.HDR'), 'south_park');
    assert.equal(plugin.cleanMediaTitle('South.Park.S29E02.1080p.WEB-DL'), 'south_park');
});

test('onUserSelectedSubs does not mark disabled HTML5 subtitle as off when clicked', () => {
    const { plugin, Lampa, storage } = loadPlugin({ isWebOS: false });
    const subs = [
        { index: -1, title: 'Отключено', mode: 'disabled', selected: true },
        { index: 0, title: 'Русские', language: 'ru', mode: 'disabled', selected: false },
        { index: 1, title: 'English', language: 'en', mode: 'disabled', selected: false }
    ];

    const menu = Lampa.Select.show({
        title: 'Субтитры',
        items: subs,
        onSelect(a) {
            subs.forEach((s) => { s.mode = 'disabled'; s.selected = false; });
            a.mode = 'showing';
            a.selected = true;
        }
    });

    menu.onSelect(subs[2]);
    assert.equal(plugin.active_session.subs.off, false);
    assert.equal(plugin.active_session.subs.index, 1);
    assert.equal(plugin.active_session.subs.lang, 'en');

    // Now disable subtitles
    menu.onSelect(subs[0]);
    assert.equal(plugin.active_session.subs.off, true);
    assert.equal(plugin.active_session.subs.index, -1);
    assert.ok(storage.track_remember_history !== undefined);
});

test('HLS/blob streams on webOS are NOT skipped by autoApplyAudio/autoApplySubs', () => {
    const env = loadPlugin({
        isWebOS: true,
        video: { src: 'blob:http://192.0.2.10:9118/abc-123', mediaId: '_mse1' },
        playdata: { url: 'https://balancer.example/master.m3u8', card: { id: 777, name: 'Severance' } }
    });

    env.plugin.persistPreferences(
        { index: 1, lang: 'en', label: 'English', studio: 'original' },
        { off: false, index: 0, lang: 'ru', label: 'Russian' }
    );

    const tracks = [
        { index: 0, language: 'ru', label: 'Русский', enabled: true, selected: true },
        { index: 1, language: 'en', label: 'Original English', enabled: false, selected: false }
    ];
    const subs = [
        { index: -1, title: 'Отключено', mode: 'disabled', selected: true },
        { index: 0, language: 'ru', label: 'Russian', mode: 'disabled', selected: false }
    ];

    env.videoBus.send('tracks', { tracks });
    env.videoBus.send('subs', { subs });

    assert.equal(tracks[1].enabled, true);
    assert.equal(tracks[1].selected, true);
    assert.equal(tracks[0].selected, false);
    assert.equal(subs[1].mode, 'showing');
    assert.equal(subs[1].selected, true);
});

test('autoApplySubs aligns current_translates.subs by sub.index (no off-by-one)', () => {
    const env = loadPlugin({
        isWebOS: true,
        video: { src: 'http://192.0.2.10:8090/stream/ep2.mkv', mediaId: '_m2' },
        playdata: { torrent_hash: 'hash123', title: 'Test Show' }
    });

    env.Lampa.PlayerPanel.updateTranslate('subs', [
        { language: 'ru', label: 'Rus Forced' },
        { language: 'en', label: 'English Full' }
    ]);

    env.plugin.persistPreferences(undefined, {
        off: false,
        index: 1,
        lang: 'en',
        label: 'English Full',
        forced: false
    });

    const subs = [
        { index: -1, title: 'Отключено', selected: true },
        { index: 0, selected: false },
        { index: 1, selected: false }
    ];

    env.videoBus.send('webos_subs', { subs });
    assert.equal(subs[2].selected, true);
    assert.equal(subs[1].selected, false);
    assert.equal(subs[0].selected, false);
});

test('webOS direct Luna avoids double selectTrack via track.enabled setter', () => {
    const env = loadPlugin({
        isWebOS: true,
        video: { src: 'http://192.0.2.10:8090/stream/ep2.mkv', mediaId: '_m2' },
        playdata: { torrent_hash: 'hash_webos', title: 'Show' }
    });

    env.plugin.persistPreferences({ index: 2, lang: 'en', label: 'English' }, undefined);

    let setterCalls = 0;
    const makeTrack = (index, language) => {
        const t = { index, language, selected: false };
        Object.defineProperty(t, 'enabled', {
            set(v) { if (v) setterCalls++; },
            get() { return false; }
        });
        return t;
    };

    const tracks = [makeTrack(0, 'ru'), makeTrack(1, 'ru'), makeTrack(2, 'en')];
    env.videoBus.send('webos_tracks', { tracks });

    assert.equal(setterCalls, 0, 'webOS setter must not be triggered when sendLuna is used directly');
    const audioCalls = env.lunaCalls.filter((c) => c.method === 'selectTrack' && c.parameters.type === 'audio');
    assert.equal(audioCalls.length, 1);
    assert.equal(audioCalls[0].parameters.index, 2);
});

test('confirmHardwarePlayback caps retries on Luna failure and prevents timeupdate spam', () => {
    const env = loadPlugin({
        isWebOS: true,
        video: { src: 'http://192.0.2.10:8090/stream/ep2.mkv', mediaId: '_mFail' },
        lunaHandler(req) {
            if (req.onFailure) req.onFailure({ errorCode: -1, returnValue: false });
        }
    });

    env.plugin.current_state.target_audio = { index: 3 };
    for (let i = 0; i < 10; i++) {
        env.videoBus.send('timeupdate', { current: 1.0 + i });
    }

    const audioCalls = env.lunaCalls.filter((c) => c.method === 'selectTrack' && c.parameters.type === 'audio');
    assert.equal(audioCalls.length, 3, 'Should stop retrying after MAX_CONFIRM_ATTEMPTS (3)');
});

test('session resets when switching to a different show without shared card/hash', () => {
    const env = loadPlugin({ isWebOS: false });

    env.setPlaydata({ title: 'Южный Парк - 1 серия', torrent_hash: 'hashA' });
    env.playerBus.send('start', { title: 'Южный Парк - 1 серия', torrent_hash: 'hashA' });
    env.plugin.persistPreferences({ index: 3, lang: 'ru', label: 'TVShows' }, undefined);
    assert.ok(env.plugin.active_session.audio);

    // Switch to a completely different show on a balancer (card_id instead of torrent_hash)
    env.setPlaydata({ title: 'Разделение - 1 серия', card: { id: 999, name: 'Разделение' } });
    env.playerBus.send('start', { title: 'Разделение - 1 серия', card: { id: 999, name: 'Разделение' } });

    assert.equal(env.plugin.active_session.audio, null);
    assert.equal(env.plugin.findSavedPreferences(), null);
});

test('enforceSingleSelection keeps strictly one selected item', () => {
    const { plugin } = loadPlugin();
    const items = [
        { index: -1, selected: true },
        { index: 0, selected: true },
        { index: 1, selected: true }
    ];
    plugin.enforceSingleSelection(items, { index: 1 });
    assert.deepEqual(items.map((x) => x.selected), [false, false, true]);
});

test('settings icon SVG has properly quoted attributes', () => {
    const { settingsComponents } = loadPlugin();
    assert.equal(settingsComponents.length, 1);
    const icon = settingsComponents[0].icon;
    assert.ok(icon.includes('viewBox="0 0 24 24"'), 'viewBox attribute must be quoted');
    assert.ok(icon.includes('d="M9 18V5l12-2v13"'), 'path d attribute must be quoted');
});

test('AUD-01: webOS subtitles stay enabled after WebOSManager.rewound() rewind', () => {
    const env = loadPlugin({
        isWebOS: true,
        video: { src: 'http://192.0.2.10:8090/stream/ep2.mkv', mediaId: '_mRewind' },
        playdata: { torrent_hash: 'hash_rew', title: 'Show' }
    });

    env.plugin.persistPreferences(undefined, {
        off: false,
        index: 0,
        lang: 'en',
        label: 'English'
    });

    // Emulate real Lampa WebOSManager private closure subtitle_visible + rewound()
    let subtitle_visible = false;
    function toggleSubtitles(status) {
        subtitle_visible = status;
        env.lunaCalls.push({
            uri: 'luna://com.webos.media',
            method: 'setSubtitleEnable',
            parameters: { mediaId: '_mRewind', enable: status }
        });
    }
    function makeWebOSSub(sub, index) {
        sub.index = index;
        Object.defineProperty(sub, 'mode', {
            set(v) {
                if (v === 'showing') {
                    toggleSubtitles(sub.index === -1 ? false : true);
                }
            },
            get() {}
        });
        return sub;
    }

    const subs = [
        makeWebOSSub({ title: 'Отключено', selected: true }, -1),
        makeWebOSSub({ language: 'en', label: 'English', selected: false }, 0)
    ];

    env.videoBus.send('webos_subs', { subs });
    // User rewinds -> Lampa PlayerVideo calls WebOSManager.rewound()
    toggleSubtitles(subtitle_visible);

    const enableCalls = env.lunaCalls.filter((c) => c.method === 'setSubtitleEnable');
    assert.ok(enableCalls.length >= 1);
    assert.equal(enableCalls[enableCalls.length - 1].parameters.enable, true, 'Subtitles must remain enabled after rewind');
});

test('AUD-02: Player.start data.translate (ffprobe), PlayerVideo translate event, and voiceovers are applied', () => {
    const env = loadPlugin({
        isWebOS: true,
        video: { src: 'http://192.0.2.10:8090/stream/ep2.mkv', mediaId: '_mFfp' }
    });

    const playdata = {
        torrent_hash: 'hash_ffp',
        title: 'South Park S29E02',
        translate: {
            tracks: [
                { language: 'ru', label: 'LostFilm' },
                { language: 'ru', label: 'TVShows' },
                { language: 'en', label: 'Original' }
            ]
        }
    };
    env.setPlaydata(playdata);
    env.plugin.persistPreferences({ index: 2, lang: 'ru', label: 'TVShows', studio: 'tvshows' }, undefined);

    // Core Lampa passes data.translate via Player.start without calling PlayerPanel.setTranslate
    env.playerBus.send('start', playdata);

    // webOS Luna audioTrackInfo has no studio title/label, and TVShows moved from index 2 to index 1
    const tracks = [
        { index: 0, language: 'ru', channels: 2, codec: 'EAC3', selected: true },
        { index: 1, language: 'ru', channels: 2, codec: 'EAC3', selected: false },
        { index: 2, language: 'ru', channels: 2, codec: 'EAC3', selected: false }
    ];
    env.videoBus.send('webos_tracks', { tracks });

    assert.equal(tracks[1].selected, true, 'Must match TVShows at index 1 using data.translate from Player.start');
    assert.equal(tracks[2].selected, false);

    // Also verify online balancer data.voiceovers switching
    let switchedVoice = null;
    const balancerData = {
        card: { id: 555, name: 'Balancer Show' },
        title: 'Balancer Show',
        voiceovers: [
            { name: 'HDRezka', selected: true, onSelect() { switchedVoice = 'HDRezka'; } },
            { name: 'Кубик в Кубе', selected: false, onSelect() { switchedVoice = 'Кубик в Кубе'; } }
        ]
    };
    env.setPlaydata(balancerData);
    env.plugin.persistPreferences({ label: 'Кубик в Кубе', studio: 'кубик в кубе', lang: 'ru' }, undefined);
    env.playerBus.send('start', balancerData);

    assert.equal(switchedVoice, 'Кубик в Кубе', 'Balancer voiceover item onSelect must fire on episode start');
});

test('AUD-03: scoreSubsMatch does NOT auto-enable foreign subtitles when saved language is absent', () => {
    const env = loadPlugin({ isWebOS: false });
    env.setPlaydata({ card: { id: 303, name: 'Anime' }, title: 'Anime' });

    env.plugin.persistPreferences(undefined, {
        off: false,
        index: 0,
        lang: 'en',
        label: 'English',
        forced: false
    });

    const subs = [
        { index: -1, title: 'Отключено', mode: 'disabled', selected: true },
        { index: 0, language: 'fr', label: 'Français', mode: 'disabled', selected: false },
        { index: 1, language: 'zh', label: 'Chinese', mode: 'disabled', selected: false }
    ];

    env.videoBus.send('subs', { subs });
    assert.equal(subs[1].selected, false, 'French subs must not be falsely selected');
    assert.equal(subs[2].selected, false, 'Chinese subs must not be falsely selected');
    assert.equal(subs[0].selected, true);
});

test('AUD-04 & AUD-05: external TorrServer customSubs work on webOS even after non-matching embedded subs', () => {
    const video = { src: 'http://192.0.2.10:8090/stream/ep2.mkv?link=h1&index=2&play', mediaId: '_mExt' };
    const env = loadPlugin({
        isWebOS: true,
        video,
        playdata: { torrent_hash: 'h1', title: 'Show' }
    });

    env.plugin.persistPreferences(undefined, {
        off: false,
        index: 0,
        lang: 'ru',
        label: 'RU · Full · ASS',
        forced: false
    });

    // 1. First, embedded webos_subs arrive with only French subs (no match)
    const embeddedSubs = [
        { index: -1, title: 'Отключено', selected: true },
        { index: 0, language: 'fr', label: 'French', selected: false }
    ];
    env.videoBus.send('webos_subs', { subs: embeddedSubs });
    assert.equal(embeddedSubs[1].selected, false);

    // 2. Next, TorrServer /subs/{hash}/{id} finishes loading external ASS customSubs
    let shownCustom = false;
    const customSub = {
        index: 0,
        lang: 'ru',
        label: 'RU · Full · ASS',
        ass: true,
        url: 'http://192.0.2.10:8090/sub/1?format=original',
        selected: false
    };
    Object.defineProperty(customSub, 'mode', {
        set(v) { if (v === 'showing') shownCustom = true; },
        get() { return shownCustom ? 'showing' : 'disabled'; }
    });
    video.customSubs = [customSub];

    env.videoBus.send('subs', { subs: video.customSubs });
    assert.equal(shownCustom, true, 'External ASS customSubs must be activated on webOS');
    assert.equal(customSub.selected, true);
});

test('AUD-06: HLS tracks without .index use track.id/array position and translate.name without Luna MSE spam', () => {
    const env = loadPlugin({
        isWebOS: true,
        video: { src: 'blob:http://192.0.2.10:9118/hls-uuid', mediaId: '_mseVideo' },
        playdata: { url: 'https://balancer.example/stream.m3u8', card: { id: 606, name: 'HLS Series' } }
    });

    // HlsStream emits PlayerVideo 'translate' with { name } (no .label)
    env.videoBus.send('translate', {
        where: 'tracks',
        translate: [
            { name: 'LostFilm' },
            { name: 'Red Head Sound' }
        ]
    });

    // hls.js tracks have .id, NOT .index
    const hlsTracks = [
        { id: 0, lang: 'ru', enabled: true, selected: true },
        { id: 1, lang: 'ru', enabled: false, selected: false }
    ];
    env.videoBus.send('tracks', { tracks: hlsTracks });

    // User opens Audio select menu and clicks track #2 (id: 1, Red Head Sound)
    const menu = env.Lampa.Select.show({
        title: 'Аудиодорожки',
        items: hlsTracks,
        onSelect(a) {
            hlsTracks.forEach((t) => { t.enabled = false; t.selected = false; });
            a.enabled = true;
            a.selected = true;
        }
    });
    menu.onSelect(hlsTracks[1]);

    assert.equal(env.plugin.active_session.audio.label, 'Red Head Sound');
    assert.equal(env.plugin.active_session.audio.studio, 'red head sound');

    // Playback progresses on webOS MSE video: confirmHardwarePlayback must NOT send Luna selectTrack for MSE
    env.videoBus.send('timeupdate', { current: 5.0 });
    assert.equal(env.lunaCalls.length, 0, 'Must never call Luna selectTrack on programmatic MSE/HLS stream');
});

test('AUD-07: reset_continue and manual Off cancel pending subtitle selectTrack timer', async () => {
    const env = loadPlugin({
        isWebOS: true,
        video: { src: 'http://192.0.2.10:8090/stream/ep1.mkv', mediaId: '_mOld' },
        playdata: { torrent_hash: 'hash_race', title: 'Race Show' }
    });

    env.plugin.persistPreferences(undefined, {
        off: false,
        index: 1,
        lang: 'en',
        label: 'English'
    });

    const subs = [
        { index: -1, title: 'Отключено', selected: true },
        { index: 0, language: 'ru', label: 'Rus', selected: false },
        { index: 1, language: 'en', label: 'English', selected: false }
    ];

    // Trigger plain-object webos_subs (schedules delayed selectTrack)
    env.videoBus.send('webos_subs', { subs });
    // Immediately recreate video (reset_continue) before 550ms timer fires
    env.setVideo({ src: 'http://192.0.2.10:8090/stream/ep1.mkv', mediaId: '_mNew' });
    env.videoBus.send('reset_continue', {});

    env.advanceTimers(620);

    const staleTextCalls = env.lunaCalls.filter(
        (c) => c.method === 'selectTrack' && c.parameters.type === 'text' && c.parameters.mediaId === '_mOld'
    );
    assert.equal(staleTextCalls.length, 0, 'Cancelled timer must not send selectTrack to dead mediaId _mOld');
});

test('AUD-08: specific dub studios do not collide on generic "Дубляж", short titles do not collide, and newest history wins', () => {
    const env = loadPlugin({ isWebOS: false });

    // 1. "Дубляж [Пифагор]" vs "Дубляж [TVShows]" must NOT get +100 studio match
    const savedPifagor = { label: 'Дубляж [Пифагор]', lang: 'ru', studio: '' };
    const trackTvShows = { index: 0, label: 'Дубляж [TVShows]', language: 'ru' };
    const trackPifagor = { index: 1, label: 'Дубляж [Пифагор]', language: 'ru' };

    const scoreWrong = env.plugin.scoreAudioMatch(trackTvShows, savedPifagor, 0);
    const scoreRight = env.plugin.scoreAudioMatch(trackPifagor, savedPifagor, 1);
    assert.ok(scoreRight > scoreWrong + 80, `Expected Pifagor (${scoreRight}) >> TVShows (${scoreWrong})`);

    // 2. Short title "Dark" must NOT match "His Dark Materials"
    env.setPlaydata({ title: 'Dark S01E01' });
    env.playerBus.send('start', { title: 'Dark S01E01' });
    env.plugin.persistPreferences({ index: 1, lang: 'de', label: 'German' }, undefined);

    env.setPlaydata({ title: 'His Dark Materials S01E01' });
    env.playerBus.send('start', { title: 'His Dark Materials S01E01' });
    assert.equal(env.plugin.active_session.audio, null);
    assert.equal(env.plugin.findSavedPreferences(), null, '"Dark" preferences must not leak into "His Dark Materials"');

    // 3. Newest timestamp wins between card_<id> and torr_<hash>
    env.storage.track_remember_history = JSON.stringify({
        card_42: { audio: { label: 'OldVoice', lang: 'ru' }, updated: 1000 },
        torr_h42: { audio: { label: 'NewVoice', lang: 'en' }, updated: 5000 }
    });
    env.setPlaydata({ card: { id: 42, name: 'Test42' }, torrent_hash: 'h42', title: 'Test42' });
    env.playerBus.send('start', { card: { id: 42, name: 'Test42' }, torrent_hash: 'h42', title: 'Test42' });
    const resolved = env.plugin.findSavedPreferences();
    assert.equal(resolved.audio.label, 'NewVoice', 'Most recently updated preference must take precedence');
    env.cleanupTimers();
});

test('TR-02a: switching torrent hash within the same card_id (Season 1 -> Season 2) preserves active session', () => {
    const env = loadPlugin({ isWebOS: false });
    const s1 = { card: { id: 1399, name: 'Game of Thrones' }, torrent_hash: 'hash_s1', title: 'Game of Thrones S01E10' };
    env.setPlaydata(s1);
    env.playerBus.send('start', s1);
    env.plugin.persistPreferences({ index: 1, lang: 'ru', label: 'LostFilm', studio: 'lostfilm' }, { off: true, index: -1 });

    // Season 2 has a different torrent_hash, but exact same card.id
    const s2 = { card: { id: 1399, name: 'Game of Thrones' }, torrent_hash: 'hash_s2', title: 'Game of Thrones S02E01' };
    env.setPlaydata(s2);
    env.playerBus.send('start', s2);

    assert.ok(env.plugin.active_session.audio, 'Active session audio must NOT reset when card_id matches');
    assert.equal(env.plugin.active_session.audio.studio, 'lostfilm');
    assert.equal(env.plugin.active_session.torrent_hash, 'hash_s2');
    env.cleanupTimers();
});

test('TR-02b: switching to an unrelated cardless torrent with empty clean_title does NOT poison previous card history', () => {
    const env = loadPlugin({ isWebOS: false });
    const showA = { card: { id: 100, name: 'Severance' }, title: 'Severance S01E01' };
    env.setPlaydata(showA);
    env.playerBus.send('start', showA);
    env.plugin.persistPreferences({ index: 1, lang: 'ru', label: 'Кубик в Кубе', studio: 'кубик в кубе' }, undefined);

    // Unrelated raw magnet/torrent from TorrServer without card_id and without title yet
    const rawOther = { torrent_hash: 'hash_other_movie', title: '' };
    env.setPlaydata(rawOther);
    env.playerBus.send('start', rawOther);

    assert.equal(env.plugin.active_session.audio, null, 'Session must reset on unrelated torrent');
    assert.equal(env.plugin.active_session.card_id, '', 'Previous card_id must not leak into new torrent session');

    // Selecting audio in rawOther must NOT overwrite card_100 or title_severance
    env.plugin.persistPreferences({ index: 0, lang: 'en', label: 'Original', studio: 'original' }, undefined);
    const history = typeof env.storage.track_remember_history === 'string'
        ? JSON.parse(env.storage.track_remember_history)
        : env.storage.track_remember_history;

    assert.equal(history.card_100.audio.label, 'Кубик в Кубе', 'card_100 must remain untouched');
    assert.equal(history.title_severance.audio.label, 'Кубик в Кубе', 'title_severance must remain untouched');
    assert.equal(history.torr_hash_other_movie.audio.label, 'Original');
    env.cleanupTimers();
});

test('TR-03: online balancer voiceovers.onSelect re-triggering Player.start does NOT enter infinite recursion', () => {
    const env = loadPlugin({ isWebOS: false });
    env.setPlaydata({ card: { id: 808, name: 'Loop Show' }, title: 'Loop Show S01E01' });
    env.plugin.persistPreferences({ label: 'Кубик в Кубе', studio: 'кубик в кубе', lang: 'ru' }, undefined);

    let selectCount = 0;
    function sendBalancerStart() {
        const freshData = {
            card: { id: 808, name: 'Loop Show' },
            title: 'Loop Show S01E01',
            url: 'https://balancer.example/ep1.m3u8',
            voiceovers: [
                { name: 'HDRezka', selected: true, onSelect() {} },
                {
                    name: 'Кубик в Кубе',
                    selected: false, // Balancer recreates fresh voiceovers array without updating selected
                    onSelect() {
                        selectCount++;
                        if (selectCount < 10) {
                            sendBalancerStart();
                        }
                    }
                }
            ]
        };
        env.setPlaydata(freshData);
        env.playerBus.send('start', freshData);
    }

    sendBalancerStart();
    assert.equal(selectCount, 1, 'voiceover.onSelect must fire strictly once per episode start, preventing infinite loop');
    env.cleanupTimers();
});

test('TR-04: notification messages escape HTML payloads in track and subtitle names (XSS prevention)', async () => {
    const env = loadPlugin({ isWebOS: false });
    const playdata = { card: { id: 909, name: 'XSS Show' }, title: 'XSS Show' };
    env.setPlaydata(playdata);
    env.playerBus.send('start', playdata);
    env.plugin.persistPreferences(
        { index: 1, lang: 'ru', label: 'LostFilm', studio: 'lostfilm' },
        { off: false, index: 0, lang: 'ru', label: 'Forced' }
    );

    const xssAudioTitle = 'LostFilm <img src=x onerror="alert(1)">';
    const xssSubTitle = 'Forced <script>evil()</script>';
    env.videoBus.send('tracks', {
        tracks: [
            { index: 0, language: 'en', title: 'English', enabled: true, selected: true },
            { index: 1, language: 'ru', title: xssAudioTitle, enabled: false, selected: false }
        ]
    });
    env.videoBus.send('subs', {
        subs: [
            { index: -1, title: 'Отключено', mode: 'disabled', selected: true },
            { index: 0, language: 'ru', title: xssSubTitle, mode: 'disabled', selected: false }
        ]
    });

    env.advanceTimers(560);
    assert.equal(env.notyCalls.length, 1);
    const msg = env.notyCalls[0].msg;
    assert.ok(!msg.includes('<img'), `Raw <img tag leaked into Lampa.Noty.show: ${msg}`);
    assert.ok(!msg.includes('<script>'), `Raw <script> tag leaked into Lampa.Noty.show: ${msg}`);
    assert.ok(msg.includes('&lt;img'), 'HTML brackets must be escaped');
    env.cleanupTimers();
});

test('TR-05 & TR-06: disabled settings prevent saving/modifying params, and saveParams never leaks stale sub index when unmatched', () => {
    const env = loadPlugin({
        isWebOS: false,
        savedParams: { track: 0, sub: -1 },
        storage: {
            track_remember_enabled: 'false',
            track_remember_subs: 'false'
        }
    });

    const playdata = { card: { id: 321, name: 'Disabled Test' }, title: 'Disabled Test' };
    env.setPlaydata(playdata);
    env.playerBus.send('start', playdata);

    const tracks = [
        { index: 0, language: 'ru', title: 'Track 1', enabled: true, selected: true },
        { index: 1, language: 'en', title: 'Track 2', enabled: false, selected: false }
    ];
    const menu = env.Lampa.Select.show({
        title: 'Аудиодорожки',
        items: tracks,
        onSelect() {}
    });
    menu.onSelect(tracks[1]);

    assert.equal(env.plugin.active_session.audio, null, 'Must NOT record audio selection when track_remember_enabled is false');
    assert.equal(env.storage.track_remember_history, undefined, 'Must NOT write history when disabled');

    // Now enable plugin, save Russian subs (index: 1) in ep1, then move to ep2 where only Chinese subs exist
    env.storage.track_remember_enabled = 'true';
    env.storage.track_remember_subs = 'true';
    env.plugin.persistPreferences(undefined, { off: false, index: 1, lang: 'ru', label: 'Russian' });

    const ep2 = { card: { id: 321, name: 'Disabled Test' }, title: 'Disabled Test S01E02' };
    env.setPlaydata(ep2);
    env.Lampa.PlayerVideo.setParams({ track: 0, sub: -1 });
    env.playerBus.send('start', ep2);

    // Ep2 only has Chinese subs at index 1 -> autoApplySubs leaves target_subs === null
    env.videoBus.send('subs', {
        subs: [
            { index: -1, title: 'Отключено', mode: 'disabled', selected: true },
            { index: 1, language: 'zh', label: 'Chinese', mode: 'disabled', selected: false }
        ]
    });

    const paramsAfter = env.Lampa.PlayerVideo.saveParams();
    assert.notEqual(paramsAfter.sub, 1, 'saveParams must NOT leak previous episode raw sub index 1 onto unmatched Chinese subs');
    env.cleanupTimers();
});

test('TR-07: Select.show ignores unrelated filter menus with index -1/mode and captures balancer Voiceover menu', () => {
    const env = loadPlugin({ isWebOS: false });

    // 1. Unrelated catalog filter menu outside player (has index: -1 and mode property)
    const filterItems = [
        { index: -1, title: 'Все жанры', mode: 'all', selected: false },
        { index: 28, title: 'Боевик', mode: 'genre', selected: true }
    ];
    const filterMenu = env.Lampa.Select.show({
        title: 'Фильтр',
        items: filterItems,
        onSelect() {}
    });
    assert.equal(filterItems[1].selected, true, 'Unrelated filter menu selection must NOT be altered');
    filterMenu.onSelect(filterItems[0]);
    assert.equal(env.storage.track_remember_history, undefined, 'Clicking unrelated filter menu must NOT save subtitle history');

    // 2. Inside active player: balancer "Перевод" (Voiceover) menu with cloned items lacking .extra/.enabled
    const playdata = { card: { id: 700, name: 'Voice Menu Show' }, title: 'Voice Menu Show' };
    env.setPlaydata(playdata);
    env.playerBus.send('start', playdata);

    const voiceItems = [
        { title: 'HDRezka Studio', selected: true },
        { title: 'Кубик в Кубе', selected: false }
    ];
    const voiceMenu = env.Lampa.Select.show({
        title: 'Перевод',
        items: voiceItems,
        onSelect() {}
    });
    voiceMenu.onSelect(voiceItems[1]);

    assert.ok(env.plugin.active_session.audio, 'Selecting item in balancer "Перевод" menu must save audio preference');
    assert.equal(env.plugin.active_session.audio.studio, 'кубик в кубе');
    env.cleanupTimers();
});

test('TR-08: webOS autoApplyAudio prevents duplicate in-flight selectTrack and webOS subs confirm hardware switch on playback', () => {
    const pendingReqs = [];
    const env = loadPlugin({
        isWebOS: true,
        video: { src: 'http://192.0.2.10:8090/stream/ep2.mkv', mediaId: '_mAsync' },
        playdata: { torrent_hash: 'h_async', title: 'Async Show' },
        lunaHandler(req) {
            pendingReqs.push(req);
        }
    });

    env.plugin.persistPreferences(
        { index: 1, lang: 'en', label: 'English' },
        { off: false, index: 0, lang: 'en', label: 'English Sub' }
    );

    env.videoBus.send('webos_tracks', {
        tracks: [
            { index: 0, language: 'ru', selected: true },
            { index: 1, language: 'en', selected: false }
        ]
    });

    // While initial selectTrack from autoApplyAudio is still in-flight (no onSuccess yet), timeupdate fires
    env.videoBus.send('timeupdate', { current: 0.5 });

    const audioCalls = env.lunaCalls.filter((c) => c.method === 'selectTrack' && c.parameters.type === 'audio');
    assert.equal(audioCalls.length, 1, 'Must not send duplicate concurrent audio selectTrack while initial call is in-flight');

    // Now test webos_subs with WebOSManager mode setter: hardware confirmation must still verify at playback start
    let modeSetCount = 0;
    const makeSub = (obj, idx) => {
        obj.index = idx;
        Object.defineProperty(obj, 'mode', {
            set(v) { if (v === 'showing' && idx >= 0) modeSetCount++; },
            get() { return 'disabled'; }
        });
        return obj;
    };
    const subs = [
        makeSub({ title: 'Отключено', selected: true }, -1),
        makeSub({ language: 'en', label: 'English Sub', selected: false }, 0)
    ];
    env.videoBus.send('webos_subs', { subs });
    assert.equal(modeSetCount, 1);

    // At real playback start (timeupdate > 0.1), pipeline is ready -> confirmHardwarePlayback ensures hardware sub is active
    env.videoBus.send('timeupdate', { current: 1.2 });
    const subLunaOrSetterConfirmed = modeSetCount >= 2 || env.lunaCalls.some((c) => c.method === 'setSubtitleEnable' && c.parameters.enable === true);
    assert.ok(subLunaOrSetterConfirmed, 'Hardware subtitle selection must be re-confirmed once playback actually starts');
    env.cleanupTimers();
});

test('TR-09: external balancer subtitles without .index do not suffer off-by-one shift against current_translates.subs', () => {
    const env = loadPlugin({ isWebOS: false });
    const playdata = { card: { id: 654, name: 'Balancer Subs' }, title: 'Balancer Subs' };
    env.setPlaydata(playdata);
    env.playerBus.send('start', playdata);

    env.Lampa.PlayerPanel.updateTranslate('subs', [
        { language: 'ru', label: 'Русские' },
        { language: 'en', label: 'English' }
    ]);

    env.plugin.persistPreferences(undefined, {
        off: false,
        lang: 'ru',
        label: 'Русские',
        forced: false
    });

    // External balancer subs: item 0 has index: -1, items 1 and 2 have NO .index property
    const subs = [
        { index: -1, title: 'Отключено', mode: 'disabled', selected: true },
        { label: 'Русские', url: 'https://balancer.example/ru.vtt', mode: 'disabled', selected: false },
        { label: 'English', url: 'https://balancer.example/en.vtt', mode: 'disabled', selected: false }
    ];

    env.videoBus.send('subs', { subs });
    assert.equal(subs[1].selected, true, 'Russian subtitle at subs[1] must be selected, not shifted by +1 to English');
    assert.equal(subs[2].selected, false);
    env.cleanupTimers();
});

test('TR-10: scripts/deploy.sh local deploy backs up init.conf, tolerates missing current.conf, and works on BSD/GNU sed', () => {
    const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'tr-deploy-test-'));
    try {
        const lampacDir = path.join(tmpRoot, 'lampac');
        const pluginsDir = path.join(lampacDir, 'wwwroot', 'plugins');
        fs.mkdirSync(pluginsDir, { recursive: true });
        const initConf = path.join(lampacDir, 'init.conf');
        fs.writeFileSync(initConf, '{"url": "{localhost}/plugins/track_remember.js?v=1.0.0"}\n', 'utf8');
        // Intentionally omit current.conf and skip recursive test run inside deploy.sh via SKIP_DEPLOY_TESTS=1

        const deployScript = path.join(__dirname, '..', 'scripts', 'deploy.sh');
        execFileSync('bash', [deployScript], {
            env: Object.assign({}, process.env, {
                DEPLOY_ENV_FILE: '',
                HOMELAB_HOST: '',
                LAMPAC_DIR: lampacDir,
                REMOTE_PLUGIN_DIR: pluginsDir,
                LAMPAC_HEALTHCHECK_URL: '',
                SKIP_DEPLOY_TESTS: '1'
            }),
            stdio: 'pipe'
        });

        assert.ok(fs.existsSync(path.join(pluginsDir, 'track_remember.js')), 'Deployed plugin file must exist');
        assert.ok(fs.existsSync(initConf + '.bak'), 'Backup init.conf.bak must be created before modification');
        const updatedInit = fs.readFileSync(initConf, 'utf8');
        assert.match(updatedInit, /track_remember\.js\?v=1\.1\.0/);
    } finally {
        fs.rmSync(tmpRoot, { recursive: true, force: true });
    }
});

test('TR-11: cleanMediaTitle preserves Ukrainian/diacritics/CJK and normLang handles BCP-47 & Cyrillic language tags', () => {
    const env = loadPlugin({ isWebOS: false });
    const { plugin } = env;

    // Ukrainian letters (і, ї, є, ґ) and episode marker "серія"
    assert.equal(plugin.cleanMediaTitle('Спіймати Кайдаша - 1 серія'), 'спіймати_кайдаша');
    assert.equal(plugin.cleanMediaTitle('Спіймати Кайдаша - 2 серія'), 'спіймати_кайдаша');

    // European diacritics
    assert.equal(plugin.cleanMediaTitle('Les Misérables S01E02 1080p WEB-DL'), 'les_misérables');

    // Distinct CJK anime titles must NOT collapse into identical release-group + episode key
    const cjkA = plugin.cleanMediaTitle('[SubsPlease] 進撃の巨人 - 01 [1080p].mkv');
    const cjkB = plugin.cleanMediaTitle('[SubsPlease] 呪術廻戦 - 01 [1080p].mkv');
    assert.notEqual(cjkA, cjkB, `Distinct CJK titles must not collide: ${cjkA} vs ${cjkB}`);
    assert.ok(cjkA.includes('進撃の巨人'));

    // Language normalization across BCP-47 and Cyrillic forms
    assert.ok(plugin.scoreAudioMatch({ index: 0, language: 'jpn-JP' }, { lang: 'ja' }, 0) >= 40, 'jpn-JP must match ja');
    assert.ok(plugin.scoreAudioMatch({ index: 0, language: 'Українська' }, { lang: 'ukr' }, 0) >= 40, 'Українська must match ukr');
    assert.ok(plugin.scoreAudioMatch({ index: 0, language: 'Русская' }, { lang: 'ru-RU' }, 0) >= 40, 'Русская must match ru-RU');
    env.cleanupTimers();
});

test('TR-12: default language fallback does NOT override explicit non-default saved language and avoids toast spam on already-selected default', async () => {
    const env = loadPlugin({ isWebOS: false });

    // 1. New movie with no saved prefs where Russian track 0 is ALREADY selected -> no toast spam
    const movie = { card: { id: 404, name: 'New Movie' }, title: 'New Movie 2026' };
    env.setPlaydata(movie);
    env.playerBus.send('start', movie);
    env.videoBus.send('tracks', {
        tracks: [
            { index: 0, language: 'ru', label: 'Дубляж', enabled: true, selected: true },
            { index: 1, language: 'en', label: 'Original', enabled: false, selected: false }
        ]
    });
    env.advanceTimers(550);
    assert.equal(env.notyCalls.length, 0, 'Must NOT show notification when default language track was already active on a new title');

    // 2. Saved Japanese audio must NOT be overridden by default_lang="ru" when ep2 has "und" tag on track 1
    const anime = { card: { id: 505, name: 'Frieren' }, title: 'Frieren S01E02' };
    env.setPlaydata(anime);
    env.playerBus.send('start', anime);
    env.plugin.persistPreferences({ index: 1, lang: 'ja', label: 'Japanese' }, undefined);
    env.playerBus.send('start', anime);

    const ep2Tracks = [
        { index: 0, language: 'ru', label: 'AniLibria', enabled: true, selected: true },
        { index: 1, language: 'und', label: 'Track 2', enabled: false, selected: false }
    ];
    env.videoBus.send('tracks', { tracks: ep2Tracks });
    assert.equal(ep2Tracks[1].selected, true, 'Saved index 1 must win over default_lang fallback when savedAudio exists for another language');
    assert.equal(ep2Tracks[0].selected, false, 'Default Russian track must NOT override explicitly saved Japanese preference');
    env.cleanupTimers();
});

test('TR-13: journal stays in RAM by default (no Storage flash writes) unless track_remember_debug is enabled, and clear button wipes all', () => {
    const env = loadPlugin({ isWebOS: false });
    env.playerBus.send('start', { title: 'RAM Log Test' });

    env.advanceTimers(2500);
    env.plugin.flushJournal();
    assert.ok(env.plugin.journal().length > 0, 'RAM journal must record events');
    assert.equal(env.storage.track_remember_journal, undefined, 'Must NOT flush journal to Lampa.Storage when debug is off');

    // Enable debug mode -> journal flushes to Storage after 2s debounce
    env.storage.track_remember_debug = 'true';
    env.plugin.persistPreferences({ index: 0, lang: 'ru', label: 'Test' }, undefined);
    env.advanceTimers(2100);
    assert.ok(Array.isArray(env.storage.track_remember_journal), 'Journal must persist when track_remember_debug is enabled');

    // Trigger "track_remember_clear" settings button
    const clearParam = env.settingsParams.find((p) => p.param && p.param.name === 'track_remember_clear');
    assert.ok(clearParam && typeof clearParam.onRender === 'function');
    let clearHandler = null;
    clearParam.onRender({
        on(event, fn) {
            if (event === 'hover:enter') clearHandler = fn;
        }
    });
    assert.ok(clearHandler);
    clearHandler();

    assert.deepEqual(Object.keys(env.storage.track_remember_history), []);
    assert.equal(env.plugin.journal().length, 0, 'Clear button must also reset RAM journal');
    env.cleanupTimers();
});

test('TR-14: Player.destroy cancels pending notification timer and checkReady stops polling after max retries', () => {
    const env = loadPlugin({ isWebOS: false });
    const show = { card: { id: 616, name: 'Destroy Notify' }, title: 'Destroy Notify' };
    env.setPlaydata(show);
    env.playerBus.send('start', show);
    env.plugin.persistPreferences({ index: 1, lang: 'en', label: 'English' }, undefined);
    env.playerBus.send('start', show);

    env.videoBus.send('tracks', {
        tracks: [
            { index: 0, language: 'ru', enabled: true, selected: true },
            { index: 1, language: 'en', enabled: false, selected: false }
        ]
    });

    // Exit player immediately before 500ms notification timer fires
    env.playerBus.send('destroy', {});
    env.advanceTimers(560);
    assert.equal(env.notyCalls.length, 0, 'Notification must NOT pop up over main menu after Player.destroy');
    env.cleanupTimers();

    // Verify bounded checkReady polling when Lampa modules are missing
    let scheduledPolls = 0;
    const brokenSandbox = {
        console: { log() {}, error() {}, warn() {} },
        setTimeout(fn) {
            scheduledPolls++;
            if (scheduledPolls < 200) fn();
            return scheduledPolls;
        },
        clearTimeout() {},
        Date, JSON, Math, Object, Array, String, Number, Boolean, RegExp,
        appready: true,
        Lampa: {} // Missing Player, PlayerPanel, SettingsApi, Storage, Select
    };
    brokenSandbox.window = brokenSandbox;
    vm.createContext(brokenSandbox);
    vm.runInContext(PLUGIN_CODE, brokenSandbox, { filename: 'track_remember.js' });
    assert.ok(scheduledPolls <= 120, `checkReady must stop polling after bounded retries, got ${scheduledPolls}`);
});

test('TR-15 & TR-16: prototype pollution resistance and strict ES5 / VERSION header compliance', () => {
    const env = loadPlugin({ isWebOS: false });
    env.sandbox.Object.prototype.__polluted_prop = 'evil';
    try {
        env.setPlaydata({ card: { id: 717, name: 'Proto Test' }, title: 'Proto Test' });
        env.playerBus.send('start', { card: { id: 717, name: 'Proto Test' }, title: 'Proto Test' });
        env.plugin.persistPreferences({ index: 0, lang: 'ru', label: 'Rus' }, undefined);
        const saved = env.storage.track_remember_history;
        assert.equal(Object.prototype.hasOwnProperty.call(saved.card_717, '__polluted_prop'), false);
    } finally {
        delete env.sandbox.Object.prototype.__polluted_prop;
        env.cleanupTimers();
    }

    // Strict ES5 & header version check on fresh track_remember.js source
    const src = fs.readFileSync(PLUGIN_PATH, 'utf8');
    const headerVer = (src.match(/Track & Subtitles Remember for Lampa v([0-9]+\.[0-9]+\.[0-9]+)/) || [])[1];
    const codeVer = (src.match(/var VERSION = '([0-9]+\.[0-9]+\.[0-9]+)'/) || [])[1];
    assert.ok(codeVer, 'VERSION constant must exist');
    assert.equal(headerVer, codeVer, 'Header banner version must match VERSION constant');

    // Strip comments before checking ES6+ tokens
    const codeNoComments = src.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
    assert.equal(/\b(const|let)\s+/.test(codeNoComments), false, 'const/let forbidden in ES5');
    assert.equal(/=>/.test(codeNoComments), false, 'Arrow functions forbidden in ES5');
    assert.equal(/`/.test(codeNoComments), false, 'Template literals forbidden in ES5');
    assert.equal(/Object\.assign/.test(codeNoComments), false, 'Object.assign forbidden in ES5');
});

test('TR-17: registers ru/en translations via Lampa.Lang and localizes Settings UI and fallback labels', () => {
    const envEn = loadPlugin({ isWebOS: false, lang: 'en' });
    assert.equal(envEn.settingsComponents[0].name, 'Track Remember');

    const clearEn = envEn.settingsParams.find((p) => p.param && p.param.name === 'track_remember_clear');
    assert.equal(clearEn.field.name, 'Clear track history');
    let clearFn = null;
    clearEn.onRender({ on(ev, fn) { if (ev === 'hover:enter') clearFn = fn; } });
    clearFn();
    assert.equal(envEn.notyCalls[envEn.notyCalls.length - 1].msg, 'Track selection history cleared');
    envEn.cleanupTimers();

    const envRu = loadPlugin({ isWebOS: false, lang: 'ru' });
    assert.equal(envRu.settingsComponents[0].name, 'Запоминание дорожек');
    envRu.cleanupTimers();
});
