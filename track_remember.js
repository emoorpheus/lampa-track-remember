/*!
 * Track & Subtitles Remember for Lampa v1.0.0
 * Automatically remembers and restores audio tracks and subtitles across serial episodes.
 * Supports LG webOS Luna API (with pipeline readiness retry & double-check fix),
 * HTML5 video, and HLS/DASH multi-audio balancers.
 * ES5 compatible.
 */
(function () {
    'use strict';

    var VERSION = '1.0.0';
    if (window.track_remember_plugin && window.track_remember_plugin.version === VERSION) return;

    var STORAGE_KEY = 'track_remember_history';
    var JOURNAL_KEY = 'track_remember_journal';
    var MAX_HISTORY = 300;
    var MAX_JOURNAL = 50;
    var MAX_CONFIRM_ATTEMPTS = 3;
    var SESSION_TTL = 1800000; // 30 минут активности сессии сериала

    var DEFAULTS = {
        track_remember_enabled: 'true',
        track_remember_subs: 'true',
        track_remember_notify: 'true',
        track_remember_default_lang: 'ru'
    };

    // Журнал отладки (запись в Storage с debounce для снижения I/O на ТВ)
    var journal = [];
    var journal_flush_timer = null;
    function flushJournal() {
        try {
            if (window.Lampa && Lampa.Storage) {
                Lampa.Storage.set(JOURNAL_KEY, journal);
            }
        } catch (e) {}
    }

    function log(msg, data) {
        var entry = {
            t: Date.now(),
            m: msg + (data !== undefined ? ' ' + (typeof data === 'object' ? JSON.stringify(data) : String(data)) : '')
        };
        journal.push(entry);
        if (journal.length > MAX_JOURNAL) journal.shift();
        try {
            console.log('TrackRemember', entry.m);
        } catch (e) {}
        clearTimeout(journal_flush_timer);
        journal_flush_timer = setTimeout(flushJournal, 2000);
    }

    // Глобальная сессия текущего сериала: сохраняется между сериями одного сезона / плейлиста
    var active_session = {
        card_id: '',
        torrent_hash: '',
        title: '',
        clean_title: '',
        audio: null,
        subs: null,
        last_action: 0
    };

    // Флаги применения и подтверждения для текущей серии
    var current_state = {
        applied_audio_media_id: '',
        applied_subs_media_id: '',
        confirmed_audio_media_id: '',
        confirmed_subs_media_id: '',
        audio_confirm_inflight: false,
        subs_confirm_inflight: false,
        audio_confirm_attempts: 0,
        subs_confirm_attempts: 0,
        target_audio: null,
        target_subs: null,
        audio_done: false,
        subs_done: false
    };

    var notify_timer = null;
    var pending_notify = { audio: '', subs: '' };
    var current_translates = { tracks: null, subs: null };
    var current_tracks = null;
    var current_subs = null;

    function opt(name) {
        try {
            var v = Lampa.Storage.get(name, DEFAULTS[name]);
            return (v === undefined || v === null || v === '') ? DEFAULTS[name] : v;
        } catch (e) {
            return DEFAULTS[name];
        }
    }

    function isBoolTrue(val) {
        return val === true || val === 'true';
    }

    function isEnabled() {
        return isBoolTrue(opt('track_remember_enabled'));
    }

    function isSubsEnabled() {
        return isBoolTrue(opt('track_remember_subs'));
    }

    function isNotifyEnabled() {
        return isBoolTrue(opt('track_remember_notify'));
    }

    function isWebOS() {
        return (window.Lampa && Lampa.Platform && Lampa.Platform.is('webos')) ||
               (typeof webOS !== 'undefined' && Boolean(webOS.service));
    }

    // Определяет программный/адаптивный поток (HLS/DASH/MSE), который не использует Luna webos_tracks
    function isProgrammaticStream(v) {
        var src = (v && (v.currentSrc || v.src)) || '';
        var pUrl = '';
        try {
            var pd = window.Lampa && Lampa.Player && Lampa.Player.playdata && Lampa.Player.playdata();
            if (pd && typeof pd.url === 'string') pUrl = pd.url;
        } catch (e) {}
        if (src.indexOf('blob:') === 0) return true;
        if (/\.m3u8(\?|$|#)/i.test(src) || /\.m3u8(\?|$|#)/i.test(pUrl)) return true;
        if (/\.mpd(\?|$|#)/i.test(src) || /\.mpd(\?|$|#)/i.test(pUrl)) return true;
        return false;
    }

    // ---------- Хранилище предпочтений ----------

    function getHistory() {
        try {
            var raw = Lampa.Storage.get(STORAGE_KEY, '{}');
            return typeof raw === 'string' ? JSON.parse(raw) : (raw || {});
        } catch (e) {
            return {};
        }
    }

    function saveHistory(data) {
        try {
            var keys = Object.keys(data);
            if (keys.length > MAX_HISTORY) {
                var sorted = keys.sort(function (a, b) {
                    var ta = data[a] && data[a].updated ? data[a].updated : 0;
                    var tb = data[b] && data[b].updated ? data[b].updated : 0;
                    return ta - tb;
                });
                while (sorted.length > MAX_HISTORY) {
                    delete data[sorted.shift()];
                }
            }
            Lampa.Storage.set(STORAGE_KEY, data);
        } catch (e) {
            console.error('TrackRemember', 'saveHistory error:', e);
        }
    }

    function cleanString(str) {
        if (!str) return '';
        return String(str).toLowerCase()
            .replace(/[^\w\sа-яё]/gi, ' ')
            .replace(/\s+/g, ' ')
            .trim();
    }

    function cleanMediaTitle(str) {
        if (!str) return '';
        var s = String(str).toLowerCase()
            .replace(/<[^>]*>/g, ' ')
            .replace(/(?:^|[^a-zа-яё0-9])s\d{1,2}\s*e\d{1,3}(?=[^a-zа-яё0-9]|$)/gi, ' ')
            .replace(/(?:^|[^a-zа-яё0-9])(?:s\d{1,2}|e\d{1,3})(?=[^a-zа-яё0-9]|$)/gi, ' ')
            .replace(/(?:^|[^a-zа-яё0-9])\d{1,3}\s*(?:сезон|серия|эпизод|season|episode|ep)(?=[^a-zа-яё0-9]|$)/gi, ' ')
            .replace(/(?:^|[^a-zа-яё0-9])(?:сезон|серия|эпизод|season|episode|ep)\s*\d{0,3}(?=[^a-zа-яё0-9]|$)/gi, ' ')
            .replace(/[^a-zа-яё0-9]+/gi, '_')
            .replace(/^_|_$/g, '');
        return s.slice(0, 60);
    }

    function extractMediaInfo(data) {
        var cardId = '';
        var torrentHash = '';
        var rawTitle = '';

        try {
            var pdata = (Lampa.Player && Lampa.Player.playdata && Lampa.Player.playdata()) || {};
            var act = (Lampa.Activity && Lampa.Activity.active && Lampa.Activity.active()) || {};
            var card = (data && data.card) || pdata.card || act.card || (act.component && act.component.card) || {};

            if (card && card.id) {
                cardId = String(card.id);
            }
            torrentHash = (data && data.torrent_hash) || pdata.torrent_hash || '';
            rawTitle = (card && (card.title || card.name)) || (data && (data.fname || data.title)) || pdata.title || '';
        } catch (e) {}

        var clean = cleanMediaTitle(rawTitle);
        return {
            card_id: cardId,
            torrent_hash: torrentHash,
            title: rawTitle,
            clean_title: clean
        };
    }

    function persistPreferences(audio, subs) {
        var info = extractMediaInfo();
        var cardId = info.card_id || active_session.card_id;
        var hash = info.torrent_hash || active_session.torrent_hash;
        var clean = info.clean_title || active_session.clean_title;

        var history = getHistory();
        var now = Date.now();

        var entry = {};
        if (audio !== undefined) entry.audio = audio;
        if (subs !== undefined) entry.subs = subs;
        entry.updated = now;

        if (cardId) {
            var kCard = 'card_' + cardId;
            var prevC = history[kCard] || {};
            for (var ca in entry) prevC[ca] = entry[ca];
            history[kCard] = prevC;
        }

        if (hash) {
            var kHash = 'torr_' + hash;
            var prevH = history[kHash] || {};
            for (var ha in entry) prevH[ha] = entry[ha];
            history[kHash] = prevH;
        }

        if (clean) {
            var kTitle = 'title_' + clean;
            var prevT = history[kTitle] || {};
            for (var ta in entry) prevT[ta] = entry[ta];
            history[kTitle] = prevT;
        }

        saveHistory(history);

        if (audio !== undefined) active_session.audio = audio;
        if (subs !== undefined) active_session.subs = subs;
        if (cardId) active_session.card_id = cardId;
        if (hash) active_session.torrent_hash = hash;
        if (clean) active_session.clean_title = clean;
        active_session.last_action = now;

        log('Saved preferences. Card:' + cardId + ' Hash:' + hash + ' Title:' + clean, { audio: audio, subs: subs });
    }

    function findSavedPreferences() {
        var info = extractMediaInfo();
        var cardId = info.card_id || active_session.card_id;
        var hash = info.torrent_hash || active_session.torrent_hash;
        var clean = info.clean_title || active_session.clean_title;

        // 1. Проверяем сессионную память (продолжение просмотра сериала)
        if (active_session && (active_session.audio || active_session.subs)) {
            var sessionAge = Date.now() - active_session.last_action;
            if (sessionAge < SESSION_TTL) {
                var matches = false;
                if (cardId && active_session.card_id && cardId === active_session.card_id) matches = true;
                else if (hash && active_session.torrent_hash && hash === active_session.torrent_hash) matches = true;
                else if (clean && active_session.clean_title && (clean.indexOf(active_session.clean_title) !== -1 || active_session.clean_title.indexOf(clean) !== -1)) matches = true;
                else if (!cardId && !hash && !clean) matches = true;

                if (matches) {
                    return {
                        audio: active_session.audio,
                        subs: active_session.subs,
                        source: 'session'
                    };
                }
            }
        }

        // 2. Ищем в постоянном хранилище
        var h = getHistory();
        if (cardId && h['card_' + cardId]) return h['card_' + cardId];
        if (hash && h['torr_' + hash]) return h['torr_' + hash];
        if (clean && h['title_' + clean]) return h['title_' + clean];

        // 3. Нечёткий поиск по названию в истории
        if (clean) {
            var keys = Object.keys(h);
            for (var i = 0; i < keys.length; i++) {
                if (keys[i].indexOf('title_') === 0) {
                    var kt = keys[i].slice(6);
                    if (kt && (clean.indexOf(kt) !== -1 || kt.indexOf(clean) !== -1)) {
                        return h[keys[i]];
                    }
                }
            }
        }

        return null;
    }

    // ---------- Сопоставление дорожек ----------

    var LANG_MAP = {
        'ru': 'ru', 'rus': 'ru', 'russian': 'ru', 'рус': 'ru', 'русский': 'ru',
        'en': 'en', 'eng': 'en', 'english': 'en', 'анг': 'en', 'английский': 'en',
        'uk': 'uk', 'ukr': 'uk', 'ukrainian': 'uk', 'укр': 'uk', 'украинский': 'uk',
        'ja': 'ja', 'jpn': 'ja', 'japanese': 'ja', 'яп': 'ja', 'японский': 'ja',
        'ko': 'ko', 'kor': 'ko', 'korean': 'ko', 'кор': 'ko', 'корейский': 'ko',
        'zh': 'zh', 'chi': 'zh', 'chinese': 'zh', 'кит': 'zh', 'китайский': 'zh',
        'de': 'de', 'ger': 'de', 'german': 'de', 'нем': 'de', 'немецкий': 'de',
        'fr': 'fr', 'fre': 'fr', 'french': 'fr', 'фран': 'fr', 'французский': 'fr',
        'es': 'es', 'spa': 'es', 'spanish': 'es', 'исп': 'es', 'испанский': 'es',
        'it': 'it', 'ita': 'it', 'italian': 'it', 'ит': 'it', 'итальянский': 'it'
    };

    function normLang(lang) {
        if (!lang) return '';
        var c = cleanString(lang);
        return LANG_MAP[c] || c.slice(0, 2);
    }

    var KNOWN_STUDIOS = [
        'lostfilm', 'лостфильм', 'дубляж', 'dub', 'кубик в кубе', 'kubik', 'red head sound', 'rhs',
        'newstudio', 'ньюстудио', 'hdrezka', 'резка', 'alexfilm', 'алексфильм', 'tvshows',
        'пифагор', 'невафильм', 'jaskier', 'яскьер', 'flarrow films', 'фэрроу', 'vsi moscow',
        'anilibria', 'анилибрия', 'shiza project', 'студийная банда', 'animevost', 'animedia',
        'original', 'оригинал'
    ];

    function extractStudio(label) {
        if (!label) return '';
        var cl = cleanString(label);
        for (var i = 0; i < KNOWN_STUDIOS.length; i++) {
            var st = KNOWN_STUDIOS[i];
            if (cl.indexOf(st) !== -1) return st;
        }
        return '';
    }

    function getTrackLabel(track, index, isSub) {
        if (!track) return '';
        var label = track.label || track.title || track.name || '';
        if (isSub) {
            if (current_translates.subs && current_translates.subs[index]) {
                var trSub = current_translates.subs[index];
                if (trSub.label) label = trSub.label;
            }
        } else {
            if (current_translates.tracks && current_translates.tracks[index]) {
                var trTrack = current_translates.tracks[index];
                if (trTrack.label) label = trTrack.label;
            }
        }
        if (!label && track.extra && track.extra.label) label = track.extra.label;
        return label;
    }

    function getTrackLang(track, index, isSub) {
        if (!track) return '';
        var lang = track.language || track.lang || '';
        if (isSub) {
            if (current_translates.subs && current_translates.subs[index]) {
                var trSub = current_translates.subs[index];
                if (trSub.language) lang = trSub.language;
            }
        } else {
            if (current_translates.tracks && current_translates.tracks[index]) {
                var trTrack = current_translates.tracks[index];
                if (trTrack.language) lang = trTrack.language;
            }
        }
        if (!lang && track.extra && track.extra.language) lang = track.extra.language;
        return lang;
    }

    function scoreAudioMatch(track, saved, index) {
        if (!track || !saved) return 0;
        var score = 0;
        var tLabel = getTrackLabel(track, index, false);
        var tLang = normLang(getTrackLang(track, index, false));
        var sLabel = saved.label || '';
        var sLang = normLang(saved.lang);

        var tStudio = extractStudio(tLabel);
        var sStudio = saved.studio || extractStudio(sLabel);

        // 1. Совпадение студии озвучки (наивысший приоритет)
        if (sStudio && tStudio && sStudio === tStudio) {
            score += 100;
        }

        // 2. Название
        var cT = cleanString(tLabel);
        var cS = cleanString(sLabel);
        if (cS && cT) {
            if (cT === cS) score += 80;
            else if (cT.indexOf(cS) !== -1 || cS.indexOf(cT) !== -1) score += 50;
        }

        // 3. Язык
        if (sLang && tLang && sLang === tLang) {
            score += 40;
        }

        // 4. Каналы (5.1 / 2.0)
        var sChannels = saved.channels || (saved.extra && saved.extra.channels);
        var tChannels = track.channels || (track.extra && track.extra.channels);
        if (sChannels && tChannels && String(sChannels) === String(tChannels)) {
            score += 15;
        }

        // 5. Кодек
        var sCodec = saved.codec || (saved.extra && (saved.extra.fourCC || saved.extra.codec));
        var tCodec = track.codec || (track.extra && (track.extra.fourCC || track.extra.codec));
        if (sCodec && tCodec && String(sCodec).toLowerCase() === String(tCodec).toLowerCase()) {
            score += 10;
        }

        // 6. Индекс дорожки в контейнере
        if (typeof saved.index === 'number' && track.index === saved.index) {
            score += 10;
        }

        return score;
    }

    function scoreSubsMatch(sub, saved, index) {
        if (!sub || !saved) return 0;
        var score = 0;
        var subLabel = getTrackLabel(sub, index, true);
        var subLang = normLang(getTrackLang(sub, index, true));
        var sLabel = saved.label || '';
        var sLang = normLang(saved.lang);

        var cSub = cleanString(subLabel);
        var cS = cleanString(sLabel);

        var isForcedSub = cSub.indexOf('forced') !== -1 || cSub.indexOf('форс') !== -1;
        var isForcedSaved = saved.forced || cS.indexOf('forced') !== -1 || cS.indexOf('форс') !== -1;

        if (isForcedSub === isForcedSaved) {
            score += 30;
        } else {
            score -= 20;
        }

        if (cS && cSub) {
            if (cSub === cS) score += 70;
            else if (cSub.indexOf(cS) !== -1 || cS.indexOf(cSub) !== -1) score += 40;
        }

        if (sLang && subLang && sLang === subLang) {
            score += 50;
        }

        if (typeof saved.index === 'number' && sub.index === saved.index) {
            score += 15;
        }

        return score;
    }

    // ---------- Уведомления пользователя ----------

    function scheduleNotification() {
        if (!isNotifyEnabled()) return;
        clearTimeout(notify_timer);
        notify_timer = setTimeout(function () {
            var parts = [];
            if (pending_notify.audio) parts.push('🔊 ' + pending_notify.audio);
            if (pending_notify.subs) parts.push('💬 ' + pending_notify.subs);
            if (parts.length && window.Lampa && Lampa.Noty) {
                Lampa.Noty.show(parts.join('   •   '), { time: 3500 });
            }
            pending_notify.audio = '';
            pending_notify.subs = '';
        }, 500);
    }

    // ---------- Прямой вызов Luna API для webOS ----------

    function sendLuna(method, params, call, fail) {
        if (!isWebOS() || typeof webOS === 'undefined' || !webOS.service) return;
        webOS.service.request("luna://com.webos.media", {
            method: method,
            parameters: params,
            onSuccess: function (res) {
                if (call) call(res);
            },
            onFailure: function (err) {
                log('Luna ' + method + ' failed:', err);
                if (fail) fail(err);
            }
        });
    }

    // ---------- Ручной выбор дорожки пользователем ----------

    function onUserSelectedAudio(track) {
        if (!track) return;

        var tIdx = typeof track.index === 'number' ? track.index : 0;
        var tLabel = getTrackLabel(track, tIdx, false);
        var tLang = getTrackLang(track, tIdx, false);
        var tChannels = track.channels || (track.extra && track.extra.channels) || '';
        var tCodec = track.codec || (track.extra && (track.extra.fourCC || track.extra.codec)) || '';
        var tStudio = extractStudio(tLabel) || extractStudio(track.title);

        var audioData = {
            index: track.index,
            label: tLabel,
            lang: tLang,
            channels: tChannels,
            codec: tCodec,
            studio: tStudio,
            title: track.title || tLabel || tLang
        };

        current_state.target_audio = track;
        var v = window.Lampa && Lampa.PlayerVideo && Lampa.PlayerVideo.video && Lampa.PlayerVideo.video();
        if (v && v.mediaId) {
            current_state.confirmed_audio_media_id = v.mediaId;
            current_state.applied_audio_media_id = v.mediaId;
        }
        persistPreferences(audioData, undefined);
    }

    function onUserSelectedSubs(sub) {
        if (!sub) return;

        var rawTitle = cleanString(sub.title || sub.label || '');
        var isOff = sub.index === -1 || rawTitle === 'отключено' || rawTitle === 'disabled' || rawTitle === 'выкл';
        var sIdx = typeof sub.index === 'number' ? sub.index : 0;
        var sLabel = isOff ? '' : getTrackLabel(sub, sIdx, true);
        var sTitle = isOff ? 'Выкл' : (sub.title || sLabel);
        var isForced = cleanString(sTitle).indexOf('forced') !== -1 || cleanString(sTitle).indexOf('форс') !== -1;

        var subsData = {
            off: isOff,
            index: isOff ? -1 : sub.index,
            label: sLabel,
            lang: isOff ? '' : getTrackLang(sub, sIdx, true),
            forced: isForced,
            title: sTitle
        };

        current_state.target_subs = sub;
        var v = window.Lampa && Lampa.PlayerVideo && Lampa.PlayerVideo.video && Lampa.PlayerVideo.video();
        if (v && v.mediaId) {
            current_state.confirmed_subs_media_id = v.mediaId;
            current_state.applied_subs_media_id = v.mediaId;
        }
        persistPreferences(undefined, subsData);
    }

    // ---------- Автоматическое применение аудиодорожки ----------

    function autoApplyAudio(tracks, isWebOSTracks) {
        if (!isEnabled()) return;
        if (!tracks || !tracks.length) return;

        var v = Lampa.PlayerVideo && Lampa.PlayerVideo.video && Lampa.PlayerVideo.video();
        var currentMediaId = (v && v.mediaId) || '';

        // На webOS игнорируем предварительные HTML5 треки для нативных потоков (ждём Luna webos_tracks),
        // но пропускаем HLS/DASH/MSE потоки (онлайн-балансеры)
        if (!isWebOSTracks && isWebOS() && !isProgrammaticStream(v)) {
            log('Skipping generic HTML5 tracks on webOS in favor of Luna tracks');
            return;
        }

        // Защита от повторного применения: по mediaId на webOS или по флагу audio_done на HTML5/HLS
        if (currentMediaId) {
            if (current_state.applied_audio_media_id === currentMediaId) return;
        } else if (current_state.audio_done) {
            return;
        }

        var prefs = findSavedPreferences();
        var savedAudio = prefs && prefs.audio;

        var targetTrack = null;
        var bestScore = 0;

        if (savedAudio) {
            for (var i = 0; i < tracks.length; i++) {
                var trIdx = typeof tracks[i].index === 'number' ? tracks[i].index : i;
                var s = scoreAudioMatch(tracks[i], savedAudio, trIdx);
                if (s > bestScore) {
                    bestScore = s;
                    targetTrack = tracks[i];
                }
            }
        }

        // Фоллбек на язык по умолчанию
        if (!targetTrack || bestScore < 25) {
            var defLang = normLang(opt('track_remember_default_lang'));
            if (defLang && defLang !== 'orig') {
                for (var j = 0; j < tracks.length; j++) {
                    var defIdx = typeof tracks[j].index === 'number' ? tracks[j].index : j;
                    if (normLang(getTrackLang(tracks[j], defIdx, false)) === defLang) {
                        targetTrack = tracks[j];
                        break;
                    }
                }
            }
        }

        if (targetTrack) {
            current_state.target_audio = targetTrack;
            current_state.applied_audio_media_id = currentMediaId;
            current_state.audio_done = true;

            log('Auto-applying audio track (score ' + bestScore + ') index ' + targetTrack.index, {
                title: targetTrack.title || targetTrack.label,
                isWebOS: isWebOSTracks,
                mediaId: currentMediaId
            });

            try {
                var useDirectLuna = isWebOS() && isWebOSTracks && Boolean(currentMediaId);

                // 1. Очищаем selected строго на ВСЕХ треках; на webOS не дёргаем сеттер enabled,
                // чтобы не дублировать вызов Luna selectTrack
                tracks.forEach(function (t) {
                    if (!useDirectLuna) t.enabled = false;
                    t.selected = false;
                });
                if (!useDirectLuna) targetTrack.enabled = true;
                targetTrack.selected = true;

                // Синхронизируем параметры PlayerVideo для ядра Lampa
                if (window.Lampa && Lampa.PlayerVideo && Lampa.PlayerVideo.setParams) {
                    try {
                        var pCurrent = (Lampa.PlayerVideo.saveParams && Lampa.PlayerVideo.saveParams()) || {};
                        pCurrent.track = targetTrack.index;
                        Lampa.PlayerVideo.setParams(pCurrent);
                    } catch (pe) {}
                }

                // 2. Для webOS: единичный прямой вызов Luna selectTrack
                if (useDirectLuna) {
                    sendLuna("selectTrack", {
                        type: "audio",
                        mediaId: currentMediaId,
                        index: targetTrack.index
                    }, function () {
                        log('Luna selectTrack audio OK for mediaId ' + currentMediaId);
                        current_state.confirmed_audio_media_id = currentMediaId;
                    });
                    if (v) v.webos_tracks = tracks;
                }

                // 3. Уведомление
                var targetIdx = typeof targetTrack.index === 'number' ? targetTrack.index : 0;
                var trackName = targetTrack.title || getTrackLabel(targetTrack, targetIdx, false) || targetTrack.language || ('Дорожка ' + (targetIdx + 1));
                pending_notify.audio = trackName;
                scheduleNotification();
            } catch (e) {
                console.error('TrackRemember', 'Error applying audio track:', e);
            }
        }
    }

    // ---------- Автоматическое применение субтитров ----------

    function autoApplySubs(subs, isWebOSSubs) {
        if (!isSubsEnabled()) return;
        if (!subs || !subs.length) return;

        var v = Lampa.PlayerVideo && Lampa.PlayerVideo.video && Lampa.PlayerVideo.video();
        var currentMediaId = (v && v.mediaId) || '';

        if (!isWebOSSubs && isWebOS() && !isProgrammaticStream(v)) {
            return;
        }

        if (currentMediaId) {
            if (current_state.applied_subs_media_id === currentMediaId) return;
        } else if (current_state.subs_done) {
            return;
        }

        var prefs = findSavedPreferences();
        var savedSubs = prefs && prefs.subs;
        if (!savedSubs) return;

        current_state.applied_subs_media_id = currentMediaId;
        current_state.subs_done = true;

        var useDirectLuna = isWebOS() && isWebOSSubs && Boolean(currentMediaId);

        try {
            if (savedSubs.off) {
                log('Auto-disabling subtitles per preference');
                subs.forEach(function (s) {
                    if (!useDirectLuna) s.mode = 'disabled';
                    s.selected = false;
                });

                // Единственная галочка — на пункте «Отключено» (index === -1)
                var offItem = subs.filter(function (s) { return s.index === -1; })[0] || subs[0];
                if (offItem) {
                    if (!useDirectLuna) offItem.mode = 'showing';
                    offItem.selected = true;
                    current_state.target_subs = offItem;
                }

                // Синхронизируем параметры PlayerVideo: sub = -1 блокирует запуск subtitles_start в loadSubs
                if (window.Lampa && Lampa.PlayerVideo && Lampa.PlayerVideo.setParams) {
                    try {
                        var pCurrentSubOff = (Lampa.PlayerVideo.saveParams && Lampa.PlayerVideo.saveParams()) || {};
                        pCurrentSubOff.sub = -1;
                        Lampa.PlayerVideo.setParams(pCurrentSubOff);
                    } catch (pe) {}
                }

                if (useDirectLuna) {
                    sendLuna("setSubtitleEnable", { mediaId: currentMediaId, enable: false }, function () {
                        log('Luna setSubtitleEnable false OK for mediaId ' + currentMediaId);
                        current_state.confirmed_subs_media_id = currentMediaId;
                    });
                    if (v) v.webos_subs = subs;
                }

                if (window.jQuery || window.$) {
                    $('.player-video__subtitles').addClass('hide');
                }
            } else {
                var targetSub = null;
                var bestScore = 0;
                for (var i = 0; i < subs.length; i++) {
                    if (subs[i].index === -1) continue;
                    var subIdx = typeof subs[i].index === 'number' ? subs[i].index : i;
                    var sc = scoreSubsMatch(subs[i], savedSubs, subIdx);
                    if (sc > bestScore) {
                        bestScore = sc;
                        targetSub = subs[i];
                    }
                }

                if (targetSub && bestScore >= 25) {
                    current_state.target_subs = targetSub;
                    log('Auto-applying subtitles (score ' + bestScore + ') index ' + targetSub.index, {
                        title: targetSub.title || targetSub.label,
                        mediaId: currentMediaId
                    });

                    // Снимаем selected со всех, исключая появление двух галочек;
                    // на webOS не дёргаем сеттер mode, чтобы не запускать дублирующий таймер Luna
                    subs.forEach(function (s) {
                        if (!useDirectLuna) s.mode = 'disabled';
                        s.selected = false;
                    });
                    if (!useDirectLuna) targetSub.mode = 'showing';
                    targetSub.selected = true;

                    // Синхронизируем параметры PlayerVideo: задаем точный index сабов, предотвращая запуск subtitles_start
                    if (window.Lampa && Lampa.PlayerVideo && Lampa.PlayerVideo.setParams) {
                        try {
                            var pCurrentSub = (Lampa.PlayerVideo.saveParams && Lampa.PlayerVideo.saveParams()) || {};
                            pCurrentSub.sub = targetSub.index;
                            Lampa.PlayerVideo.setParams(pCurrentSub);
                        } catch (pe) {}
                    }

                    if (useDirectLuna) {
                        sendLuna("setSubtitleEnable", { mediaId: currentMediaId, enable: true });
                        setTimeout(function () {
                            sendLuna("selectTrack", {
                                type: "text",
                                mediaId: currentMediaId,
                                index: targetSub.index
                            }, function () {
                                log('Luna selectTrack text OK for mediaId ' + currentMediaId);
                                current_state.confirmed_subs_media_id = currentMediaId;
                            });
                        }, 550);
                        if (v) v.webos_subs = subs;
                    }

                    if (window.jQuery || window.$) {
                        $('.player-video__subtitles').removeClass('hide');
                    }

                    var tSubIdx = typeof targetSub.index === 'number' ? targetSub.index : 0;
                    var subName = targetSub.title || getTrackLabel(targetSub, tSubIdx, true) || targetSub.language || 'Субтитры';
                    pending_notify.subs = subName;
                    scheduleNotification();
                }
            }
        } catch (e) {
            console.error('TrackRemember', 'Error applying subtitles:', e);
        }
    }

    // ---------- Подтверждение аппаратного переключения на timeupdate / playing ----------

    // Когда видео реально начало воспроизводиться (timeupdate > 0.1s или playing),
    // аппаратный пайплайн starfish-media-pipeline 100% готов к переключению треков.
    function confirmHardwarePlayback() {
        if (!isWebOS()) return;
        var v = Lampa.PlayerVideo && Lampa.PlayerVideo.video && Lampa.PlayerVideo.video();
        var currentMediaId = (v && v.mediaId) || '';
        if (!currentMediaId) return;

        // 1. Подтверждаем аудиодорожку (с защитой inflight и лимитом попыток)
        if (current_state.target_audio &&
            current_state.confirmed_audio_media_id !== currentMediaId &&
            !current_state.audio_confirm_inflight &&
            current_state.audio_confirm_attempts < MAX_CONFIRM_ATTEMPTS) {
            current_state.audio_confirm_inflight = true;
            current_state.audio_confirm_attempts++;
            log('Confirming hardware audio selectTrack at playback (attempt ' + current_state.audio_confirm_attempts + ') for mediaId ' + currentMediaId, current_state.target_audio.index);
            sendLuna("selectTrack", {
                type: "audio",
                mediaId: currentMediaId,
                index: current_state.target_audio.index
            }, function () {
                current_state.audio_confirm_inflight = false;
                current_state.confirmed_audio_media_id = currentMediaId;
                log('Confirmed audio hardware switch OK for mediaId ' + currentMediaId);
            }, function () {
                current_state.audio_confirm_inflight = false;
            });
            if (v && v.webos_tracks) {
                v.webos_tracks.forEach(function (t) {
                    t.selected = (t.index === current_state.target_audio.index);
                });
            }
        }

        // 2. Подтверждаем субтитры (с защитой inflight и лимитом попыток)
        if (current_state.target_subs &&
            current_state.confirmed_subs_media_id !== currentMediaId &&
            !current_state.subs_confirm_inflight &&
            current_state.subs_confirm_attempts < MAX_CONFIRM_ATTEMPTS) {
            var prefs = findSavedPreferences();
            var savedSubs = prefs && prefs.subs;
            if (savedSubs && savedSubs.off) {
                current_state.subs_confirm_inflight = true;
                current_state.subs_confirm_attempts++;
                log('Confirming hardware subtitles disabled (attempt ' + current_state.subs_confirm_attempts + ') for mediaId ' + currentMediaId);
                sendLuna("setSubtitleEnable", { mediaId: currentMediaId, enable: false }, function () {
                    current_state.subs_confirm_inflight = false;
                    current_state.confirmed_subs_media_id = currentMediaId;
                }, function () {
                    current_state.subs_confirm_inflight = false;
                });
                if (window.jQuery || window.$) $('.player-video__subtitles').addClass('hide');
            } else if (current_state.target_subs.index !== -1) {
                current_state.subs_confirm_inflight = true;
                current_state.subs_confirm_attempts++;
                log('Confirming hardware subtitles selectTrack (attempt ' + current_state.subs_confirm_attempts + ') for mediaId ' + currentMediaId, current_state.target_subs.index);
                sendLuna("setSubtitleEnable", { mediaId: currentMediaId, enable: true });
                sendLuna("selectTrack", {
                    type: "text",
                    mediaId: currentMediaId,
                    index: current_state.target_subs.index
                }, function () {
                    current_state.subs_confirm_inflight = false;
                    current_state.confirmed_subs_media_id = currentMediaId;
                    log('Confirmed subs hardware switch OK for mediaId ' + currentMediaId);
                }, function () {
                    current_state.subs_confirm_inflight = false;
                });
                if (window.jQuery || window.$) $('.player-video__subtitles').removeClass('hide');
            }
            if (v && v.webos_subs) {
                var targetSubIdx = (savedSubs && savedSubs.off) ? -1 : current_state.target_subs.index;
                v.webos_subs.forEach(function (s) {
                    s.selected = (s.index === targetSubIdx);
                });
            }
        }
    }

    // ---------- Гарантия ОДНОЙ галочки в меню выбора (Select.show) ----------

    function isAudioTracksSelect(object) {
        if (!object || !object.items) return false;
        if (current_tracks && object.items === current_tracks) return true;
        var title = object.title || '';
        var exp = (window.Lampa && Lampa.Lang && Lampa.Lang.translate('player_tracks')) || '';
        if (title && (title === exp || title === 'Аудиодорожки' || title === 'Audio tracks')) return true;
        if (object.items.length && object.items[0]) {
            var it = object.items[0];
            if (it.extra && (it.extra.channels || it.extra.fourCC)) return true;
            if (typeof it.enabled === 'boolean' && (typeof it.language === 'string' || typeof it.index === 'number')) return true;
        }
        return false;
    }

    function isSubsSelect(object) {
        if (!object || !object.items) return false;
        if (current_subs && object.items === current_subs) return true;
        var title = object.title || '';
        var exp = (window.Lampa && Lampa.Lang && Lampa.Lang.translate('player_subs')) || '';
        if (title && (title === exp || title === 'Субтитры' || title === 'Subtitles')) return true;
        if (object.items.length && object.items[0]) {
            var it = object.items[0];
            if (it.index === -1 || typeof it.mode !== 'undefined' || it.vtt || it.ass) return true;
        }
        return false;
    }

    // Санитизация галочек: гарантирует ровно один выбранный элемент в меню
    function enforceSingleSelection(items, targetItem) {
        if (!items || !items.length) return;
        var chosen = null;
        if (targetItem) {
            for (var i = 0; i < items.length; i++) {
                if (items[i] === targetItem || (typeof targetItem.index !== 'undefined' && items[i].index === targetItem.index)) {
                    chosen = items[i];
                    break;
                }
            }
        }
        if (!chosen) {
            // Если целевой не передан или не найден по индексу, берем последний с selected: true
            for (var k = items.length - 1; k >= 0; k--) {
                if (items[k].selected) {
                    chosen = items[k];
                    break;
                }
            }
        }
        if (!chosen) chosen = items[0];

        // Оставляем selected ТОЛЬКО у одного элемента
        for (var j = 0; j < items.length; j++) {
            items[j].selected = (items[j] === chosen);
        }
    }

    function attachSelectHook() {
        if (!window.Lampa || !Lampa.Select || !Lampa.Select.show) return;
        if (Lampa.Select.__tr_show_hooked) return;

        var origShow = Lampa.Select.show;
        Lampa.Select.show = function (object) {
            if (object && object.items && object.items.length) {
                if (isAudioTracksSelect(object)) {
                    enforceSingleSelection(object.items, current_state.target_audio);
                    if (object.onSelect && !object.__tr_wrapped) {
                        object.__tr_wrapped = true;
                        var origAudioSelect = object.onSelect;
                        object.onSelect = function (a) {
                            var res = origAudioSelect.apply(this, arguments);
                            try { onUserSelectedAudio(a); } catch (e) {}
                            return res;
                        };
                    }
                } else if (isSubsSelect(object)) {
                    enforceSingleSelection(object.items, current_state.target_subs);
                    if (object.onSelect && !object.__tr_wrapped) {
                        object.__tr_wrapped = true;
                        var origSubsSelect = object.onSelect;
                        object.onSelect = function (a) {
                            var res = origSubsSelect.apply(this, arguments);
                            try { onUserSelectedSubs(a); } catch (e) {}
                            return res;
                        };
                    }
                }
            }
            return origShow.apply(this, arguments);
        };
        Lampa.Select.__tr_show_hooked = true;
    }

    // ---------- Перехват методов интерфейса плеера ----------

    function resetConfirmationState() {
        current_state.applied_audio_media_id = '';
        current_state.applied_subs_media_id = '';
        current_state.confirmed_audio_media_id = '';
        current_state.confirmed_subs_media_id = '';
        current_state.audio_confirm_inflight = false;
        current_state.subs_confirm_inflight = false;
        current_state.audio_confirm_attempts = 0;
        current_state.subs_confirm_attempts = 0;
    }

    function attachPlayerHooks() {
        attachSelectHook();

        if (!window.Lampa || !Lampa.PlayerPanel) return;

        // 1. Хук PlayerPanel.setTranslate и PlayerPanel.updateTranslate
        if (Lampa.PlayerPanel.setTranslate && !Lampa.PlayerPanel.__tr_translate_hooked) {
            var origSetTranslate = Lampa.PlayerPanel.setTranslate;
            Lampa.PlayerPanel.setTranslate = function (data) {
                if (data && typeof data === 'object') {
                    if (data.tracks) current_translates.tracks = data.tracks;
                    if (data.subs) current_translates.subs = data.subs;
                }
                return origSetTranslate.apply(this, arguments);
            };
            Lampa.PlayerPanel.__tr_translate_hooked = true;
        }

        if (Lampa.PlayerPanel.updateTranslate && !Lampa.PlayerPanel.__tr_update_translate_hooked) {
            var origUpdateTranslate = Lampa.PlayerPanel.updateTranslate;
            Lampa.PlayerPanel.updateTranslate = function (where, data) {
                if (where === 'tracks' && data) current_translates.tracks = data;
                if (where === 'subs' && data) current_translates.subs = data;
                return origUpdateTranslate.apply(this, arguments);
            };
            Lampa.PlayerPanel.__tr_update_translate_hooked = true;
        }

        // 2. Хук PlayerPanel.setTracks
        if (Lampa.PlayerPanel.setTracks && !Lampa.PlayerPanel.__tr_tracks_hooked) {
            var origSetTracks = Lampa.PlayerPanel.setTracks;
            Lampa.PlayerPanel.setTracks = function (tr) {
                current_tracks = tr;
                var res = origSetTracks.apply(this, arguments);
                try { autoApplyAudio(tr, false); } catch (e) {}
                return res;
            };
            Lampa.PlayerPanel.__tr_tracks_hooked = true;
        }

        // 3. Хук PlayerPanel.setSubs
        if (Lampa.PlayerPanel.setSubs && !Lampa.PlayerPanel.__tr_subs_hooked) {
            var origSetSubs = Lampa.PlayerPanel.setSubs;
            Lampa.PlayerPanel.setSubs = function (su) {
                current_subs = su;
                var res = origSetSubs.apply(this, arguments);
                try { autoApplySubs(su, false); } catch (e) {}
                return res;
            };
            Lampa.PlayerPanel.__tr_subs_hooked = true;
        }

        // 4. Слушатели событий PlayerVideo
        if (Lampa.PlayerVideo && Lampa.PlayerVideo.listener && !Lampa.PlayerVideo.__tr_listener_hooked) {
            // WebOS Luna аппаратные дорожки
            Lampa.PlayerVideo.listener.follow('webos_tracks', function (e) {
                if (e && e.tracks) {
                    current_tracks = e.tracks;
                    autoApplyAudio(e.tracks, true);
                }
            });

            Lampa.PlayerVideo.listener.follow('webos_subs', function (e) {
                if (e && e.subs) {
                    current_subs = e.subs;
                    autoApplySubs(e.subs, true);
                }
            });

            // Стандартные события плеера (HLS, DASH, HTML5 video)
            Lampa.PlayerVideo.listener.follow('tracks', function (e) {
                if (e && e.tracks) {
                    current_tracks = e.tracks;
                    autoApplyAudio(e.tracks, false);
                }
            });

            Lampa.PlayerVideo.listener.follow('subs', function (e) {
                if (e && e.subs) {
                    current_subs = e.subs;
                    autoApplySubs(e.subs, false);
                }
            });

            // На webOS Lampa пересоздает <video> после зондирования:
            // ловим reset_continue и timeupdate для подтверждения аппаратного переключения
            Lampa.PlayerVideo.listener.follow('reset_continue', function () {
                log('WebOS reset_continue detected — video element recreated');
                resetConfirmationState();
            });

            Lampa.PlayerVideo.listener.follow('timeupdate', function (e) {
                if (e && typeof e.current === 'number' && e.current > 0.1) {
                    confirmHardwarePlayback();
                }
            });

            Lampa.PlayerVideo.listener.follow('playing', function () {
                setTimeout(confirmHardwarePlayback, 200);
            });

            Lampa.PlayerVideo.__tr_listener_hooked = true;
        }

        // 5. Мост для PlayerVideo.saveParams
        if (Lampa.PlayerVideo && Lampa.PlayerVideo.saveParams && !Lampa.PlayerVideo.__tr_params_hooked) {
            var origSaveParams = Lampa.PlayerVideo.saveParams;
            Lampa.PlayerVideo.saveParams = function () {
                var p = {};
                try { p = origSaveParams.apply(this, arguments) || {}; } catch (e) {}
                if (current_state.target_audio && typeof current_state.target_audio.index === 'number') {
                    p.track = current_state.target_audio.index;
                } else if (active_session.audio && typeof active_session.audio.index === 'number') {
                    p.track = active_session.audio.index;
                }
                if (current_state.target_subs && typeof current_state.target_subs.index === 'number') {
                    p.sub = current_state.target_subs.index;
                } else if (active_session.subs) {
                    p.sub = active_session.subs.off ? -1 : active_session.subs.index;
                }
                return p;
            };
            Lampa.PlayerVideo.__tr_params_hooked = true;
        }

        // 6. Управление жизненным циклом (start / destroy)
        if (Lampa.Player && Lampa.Player.listener) {
            if (Lampa.Player.__tr_start_fn) {
                try { Lampa.Player.listener.remove('start', Lampa.Player.__tr_start_fn); } catch (e) {}
            }
            if (Lampa.Player.__tr_destroy_fn) {
                try { Lampa.Player.listener.remove('destroy', Lampa.Player.__tr_destroy_fn); } catch (e) {}
            }

            Lampa.Player.__tr_start_fn = function (data) {
                resetConfirmationState();
                current_state.target_audio = null;
                current_state.target_subs = null;
                current_state.audio_done = false;
                current_state.subs_done = false;
                current_translates.tracks = null;
                current_translates.subs = null;

                var info = extractMediaInfo(data);

                // Проверяем смену сериала (включая переход между торрентом и балансером)
                var isDifferentShow = false;
                if (info.card_id && active_session.card_id && info.card_id !== active_session.card_id) {
                    isDifferentShow = true;
                } else if (info.torrent_hash && active_session.torrent_hash && info.torrent_hash !== active_session.torrent_hash) {
                    isDifferentShow = true;
                } else if (info.clean_title && active_session.clean_title &&
                           info.clean_title.indexOf(active_session.clean_title) === -1 &&
                           active_session.clean_title.indexOf(info.clean_title) === -1 &&
                           !(info.card_id && active_session.card_id && info.card_id === active_session.card_id) &&
                           !(info.torrent_hash && active_session.torrent_hash && info.torrent_hash === active_session.torrent_hash)) {
                    isDifferentShow = true;
                }

                if (isDifferentShow) {
                    log('Switched to different media, resetting active session', info);
                    active_session.audio = null;
                    active_session.subs = null;
                    active_session.card_id = info.card_id;
                    active_session.torrent_hash = info.torrent_hash;
                    active_session.clean_title = info.clean_title;
                } else {
                    if (info.card_id) active_session.card_id = info.card_id;
                    if (info.torrent_hash) active_session.torrent_hash = info.torrent_hash;
                    if (info.clean_title && !active_session.clean_title) active_session.clean_title = info.clean_title;
                }

                active_session.last_action = Date.now();
                log('Player start. Serial: ' + (active_session.clean_title || active_session.card_id || active_session.torrent_hash) +
                    ' | Has session audio: ' + Boolean(active_session.audio) + ' | Has session subs: ' + Boolean(active_session.subs));
            };

            Lampa.Player.__tr_destroy_fn = function () {
                resetConfirmationState();
                current_state.audio_done = false;
                current_state.subs_done = false;
                current_translates.tracks = null;
                current_translates.subs = null;
                current_tracks = null;
                current_subs = null;
                active_session.last_action = Date.now();
                log('Player destroy. Active session preserved.');
            };

            Lampa.Player.listener.follow('start', Lampa.Player.__tr_start_fn);
            Lampa.Player.listener.follow('destroy', Lampa.Player.__tr_destroy_fn);
        }
    }

    // ---------- Настройки плагина ----------

    function initSettings() {
        if (!window.Lampa || !Lampa.SettingsApi) return;

        Lampa.SettingsApi.addComponent({
            component: 'track_remember',
            name: 'Запоминание дорожек',
            icon: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M9 18V5l12-2v13"></path><circle cx="6" cy="18" r="3"></circle><circle cx="18" cy="16" r="3"></circle></svg>'
        });

        Lampa.SettingsApi.addParam({
            component: 'track_remember',
            param: {
                name: 'track_remember_enabled',
                type: 'trigger',
                default: true
            },
            field: {
                name: 'Запоминать аудиодорожку',
                description: 'Автоматически включать выбранную озвучку в следующих сериях'
            }
        });

        Lampa.SettingsApi.addParam({
            component: 'track_remember',
            param: {
                name: 'track_remember_subs',
                type: 'trigger',
                default: true
            },
            field: {
                name: 'Запоминать субтитры',
                description: 'Сохранять выбор субтитров (включая состояние «Выключены»)'
            }
        });

        Lampa.SettingsApi.addParam({
            component: 'track_remember',
            param: {
                name: 'track_remember_default_lang',
                type: 'select',
                values: {
                    'ru': 'Русский',
                    'en': 'Английский',
                    'orig': 'Оригинальный (без вмешательства)'
                },
                default: 'ru'
            },
            field: {
                name: 'Язык аудио по умолчанию',
                description: 'Какую дорожку предпочитать, если для сериала ещё нет сохранённого выбора'
            }
        });

        Lampa.SettingsApi.addParam({
            component: 'track_remember',
            param: {
                name: 'track_remember_notify',
                type: 'trigger',
                default: true
            },
            field: {
                name: 'Уведомление при автовыборе',
                description: 'Показывать всплывающее сообщение при автоматическом включении дорожки'
            }
        });

        Lampa.SettingsApi.addParam({
            component: 'track_remember',
            param: {
                name: 'track_remember_clear',
                type: 'button'
            },
            field: {
                name: 'Очистить историю дорожек',
                description: 'Сбросить все сохранённые предпочтения для сериалов'
            },
            onRender: function (item) {
                item.on('hover:enter', function () {
                    Lampa.Storage.set(STORAGE_KEY, {});
                    active_session.audio = null;
                    active_session.subs = null;
                    Lampa.Noty.show('История выбора дорожек очищена');
                });
            }
        });
    }

    // ---------- Запуск плагина ----------

    function startPlugin() {
        attachPlayerHooks();
        initSettings();
        log('Plugin v' + VERSION + ' initialized successfully');
    }

    function checkReady() {
        if (window.Lampa && Lampa.Player && Lampa.PlayerPanel && Lampa.SettingsApi && Lampa.Storage && Lampa.Select) {
            startPlugin();
        } else {
            setTimeout(checkReady, 300);
        }
    }

    window.track_remember_plugin = {
        version: VERSION,
        active_session: active_session,
        current_state: current_state,
        cleanMediaTitle: cleanMediaTitle,
        isProgrammaticStream: isProgrammaticStream,
        scoreAudioMatch: scoreAudioMatch,
        scoreSubsMatch: scoreSubsMatch,
        extractMediaInfo: extractMediaInfo,
        findSavedPreferences: findSavedPreferences,
        persistPreferences: persistPreferences,
        autoApplyAudio: autoApplyAudio,
        autoApplySubs: autoApplySubs,
        confirmHardwarePlayback: confirmHardwarePlayback,
        enforceSingleSelection: enforceSingleSelection,
        onUserSelectedAudio: onUserSelectedAudio,
        onUserSelectedSubs: onUserSelectedSubs,
        isAudioTracksSelect: isAudioTracksSelect,
        isSubsSelect: isSubsSelect,
        journal: function () { return journal; }
    };

    if (window.appready) {
        checkReady();
    } else if (window.Lampa && Lampa.Listener) {
        Lampa.Listener.follow('app', function (e) {
            if (e && e.type === 'ready') checkReady();
        });
    } else {
        setTimeout(checkReady, 500);
    }
})();
