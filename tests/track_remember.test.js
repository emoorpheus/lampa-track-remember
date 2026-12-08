'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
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
    const settingsComponents = [];
    const playerBus = createEventBus();
    const videoBus = createEventBus();

    let currentVideo = opts.video || { src: 'http://192.168.10.8:8090/stream/ep1.mkv', mediaId: '_m1' };
    let currentPlaydata = opts.playdata || {};
    let savedParams = {};

    const sandbox = {
        console: { log() {}, error() {}, warn() {} },
        setTimeout,
        clearTimeout,
        Date,
        JSON,
        Math,
        Object,
        Array,
        String,
        Number,
        Boolean,
        RegExp,
        appready: true,
        webOS: opts.isWebOS !== false ? {
            service: {
                request(uri, req) {
                    lunaCalls.push({ uri, method: req.method, parameters: req.parameters });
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
                translate(k) {
                    const dict = { player_tracks: 'Аудиодорожки', player_subs: 'Субтитры' };
                    return dict[k] || k;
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
            Noty: { show() {} },
            Select: { show(obj) { return obj; } },
            SettingsApi: {
                addComponent(c) { settingsComponents.push(c); },
                addParam() {}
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
        plugin: sandbox.track_remember_plugin,
        Lampa: sandbox.Lampa,
        storage,
        lunaCalls,
        settingsComponents,
        playerBus,
        videoBus,
        setVideo(v) { currentVideo = v; },
        setPlaydata(p) { currentPlaydata = p; },
        getSavedParams() { return savedParams; }
    };
}

test('cleanMediaTitle normalizes Cyrillic and Latin episode markers', () => {
    const { plugin } = loadPlugin();
    assert.equal(plugin.cleanMediaTitle('Южный Парк - 1 серия'), 'южный_парк');
    assert.equal(plugin.cleanMediaTitle('Южный Парк - 2 серия'), 'южный_парк');
    assert.equal(plugin.cleanMediaTitle('Южный Парк 29 сезон 4 эпизод'), 'южный_парк');
    assert.equal(plugin.cleanMediaTitle('South.Park.S29E01.2160p'), 'south_park_2160p');
    assert.equal(plugin.cleanMediaTitle('South.Park.S29E02.2160p'), 'south_park_2160p');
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
        video: { src: 'blob:http://192.168.10.8:9118/abc-123', mediaId: '' },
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
        video: { src: 'http://192.168.10.8:8090/stream/ep2.mkv', mediaId: '_m2' },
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
        video: { src: 'http://192.168.10.8:8090/stream/ep2.mkv', mediaId: '_m2' },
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
        video: { src: 'http://192.168.10.8:8090/stream/ep2.mkv', mediaId: '_mFail' },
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
