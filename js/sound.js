// Music and sound effects, ported from Riftbreakers' js/audio/sound.js (itself after
// Rifthold's js/core/sound.js), using the same audio files and naming.
//
// - Two buses, music and SFX, follow the Settings sliders (0–100). Music is trimmed by
//   MUSIC_TRIM_DB so it sits level with the effects.
// - Music loops and crossfades (CROSSFADE_MS). playMusic takes a candidate list and plays the
//   first whose file exists, so a missing realm track falls back to a general one.
// - Each effect gets a random pitch spread (manifest `pitch`, cents), a 200 ms per-name
//   cooldown and an 8-voice cap, so a busy idle screen never turns into noise.
// - Browsers only allow audio after a user gesture: unlock() runs on the first pointer/key.
var RR = globalThis.RR || (globalThis.RR = {});

RR.sound = (function () {
    const CROSSFADE_MS = 2000, MUSIC_TRIM = Math.pow(10, -10 / 20), SFX_COOLDOWN_MS = 200, MAX_CONCURRENT_SFX = 8, DEFAULT_PITCH = 300;
    const A = 'audio/sfx/';
    // name -> { file, gain?, pitch? }   (Riftbreakers' mix, plus a few idle-game cues)
    const SFX = {
        hit_party:   { file: A + 'combat/colonist_damaged.ogg', gain: 0.8 },
        hit_enemy:   { file: A + 'work/chop_hit.ogg', gain: 0.5 },
        hit_crit:    { file: A + 'combat/critical_hit.ogg', gain: 0.75 },
        miss:        { file: A + 'combat/shield_block.ogg', gain: 0.8 },
        block:       { file: A + 'combat/shield_block.ogg', gain: 0.8, pitch: 150 },
        party_down:  { file: A + 'combat/colonist_death.ogg' },
        enemy_down:  { file: A + 'combat/enemy_death.ogg', gain: 0.7 },
        arrow_fire:  { file: A + 'combat/arrow_fire.ogg', gain: 0.6 },
        bolt_fire:   { file: A + 'combat/bolt_fire.ogg', gain: 0.6 },
        battle_alert:{ file: A + 'ui/wave_alert.ogg', gain: 0.6, pitch: 0 },
        rift_travel: { file: A + 'spells/spell_teleport.ogg', gain: 0.8, pitch: 0 },
        spell_cast:  { file: A + 'spells/spell_cast.ogg', gain: 0.6 },
        spell_heal:  { file: A + 'spells/spell_heal.ogg', gain: 0.7 },
        spell_buff:  { file: A + 'spells/spell_buff.ogg', gain: 0.6 },
        spell_shield:{ file: A + 'spells/spell_shield.ogg', gain: 0.7 },
        spell_affliction: { file: A + 'ui/mental_break.ogg', gain: 0.5 },
        summon:      { file: A + 'spells/summon_arrival.ogg', gain: 0.7 },
        thunder:     { file: A + 'environment/thunder_crack.ogg', gain: 0.5 },
        level_up:    { file: A + 'spells/magic_levelup.ogg', gain: 0.8, pitch: 100 },
        skill_learned:{ file: A + 'spells/magic_levelup.ogg', gain: 0.6, pitch: 100 },
        promote:     { file: A + 'spells/spell_divination.ogg', pitch: 100 },
        rare_find:   { file: A + 'spells/spell_divination.ogg', gain: 0.9, pitch: 50 },
        loot:        { file: A + 'combat/loot_drop.ogg', gain: 0.8 },
        coins:       { file: A + 'combat/loot_drop.ogg', gain: 0.5, pitch: 200 },
        equip:       { file: A + 'work/craft_complete.ogg', gain: 0.7, pitch: 150 },
        craft:       { file: A + 'work/craft_complete.ogg', gain: 0.8 },
        enchant:     { file: A + 'work/enchant_complete.ogg', gain: 0.8, pitch: 100 },
        build:       { file: A + 'work/build_complete.ogg', gain: 0.8 },
        project:     { file: A + 'work/research_complete.ogg', gain: 0.8 },
        travel:      { file: A + 'environment/footstep.ogg', gain: 0.35 },
        event:       { file: A + 'ui/notification.ogg', gain: 0.6, pitch: 100 },
        glint:       { file: A + 'spells/spell_growth.ogg', gain: 0.7, pitch: 100 },
        click:       { file: A + 'ui/button_click.ogg', gain: 0.4, pitch: 100 },
        panel:       { file: A + 'ui/open_close_click.ogg', gain: 0.45, pitch: 100 },
        notify:      { file: A + 'ui/notification.ogg', gain: 0.5, pitch: 100 },
    };
    const M = 'audio/music/';
    const MUSIC = { menu_theme: M + 'menu_theme.ogg', combat: M + 'combat.ogg', credits: M + 'credits.ogg', expedition: M + 'expedition.ogg',
        season_spring: M + 'season_spring.ogg', season_summer: M + 'season_summer.ogg', season_autumn: M + 'season_autumn.ogg', season_winter: M + 'season_winter.ogg' };
    for (const k of RR.data.REALM_ORDER) MUSIC['expedition_' + k] = M + 'expedition_' + k + '.ogg';

    let ctx = null, musicBus = null, sfxBus = null;
    let musicVolume = 50, sfxVolume = 70, muted = false;
    const buffers = new Map(), pending = new Map(), unavailable = new Set(), lastPlay = new Map();
    let activeSfx = 0, music = null, wantedMusic = null, musicRequest = 0;
    // Over file:// the browser blocks fetch(), so Web Audio can't decode files. Fall back to
    // plain <audio> elements there: same names, cooldowns, pitch (via playbackRate) and fades.
    const ELEMENT_MODE = typeof location !== 'undefined' && location.protocol === 'file:';
    const elemPool = new Map();
    function elemPlay(name, spec, semitones, gain) {
        const base = elemPool.get(name) || (() => { const a = new Audio(spec.file); a.preload = 'auto'; elemPool.set(name, a); return a; })();
        const a = base.cloneNode();
        const cents = semitones * 100 + (Math.random() * 2 - 1) * (spec.pitch ?? DEFAULT_PITCH);
        a.preservesPitch = false; a.mozPreservesPitch = false; a.webkitPreservesPitch = false;
        a.playbackRate = Math.pow(2, cents / 1200);
        a.volume = Math.min(1, (spec.gain ?? 1) * gain * sfxVolume / 100);
        activeSfx++;
        const done = () => { activeSfx = Math.max(0, activeSfx - 1); };
        a.onended = done; a.onerror = () => { done(); unavailable.add('sfx:' + name); };
        a.play().catch(done);
    }
    function elemMusic(list) {
        const name = list.find(c => MUSIC[c] && !unavailable.has('music:' + c));
        if (!name) { stopMusic(); return; }
        if (music?.name === name) return;
        const a = new Audio(MUSIC[name]); a.loop = true; a.volume = 0;
        a.onerror = () => { unavailable.add('music:' + name); if (music?.el === a) { music = null; elemMusic(list); } };
        const old = music;
        music = { name, el: a };
        a.play().then(() => ramp(a, 0, 1, CROSSFADE_MS)).catch(() => { wantedMusic = list; music = old; });
        if (old?.el) ramp(old.el, old.el.volume / Math.max(0.0001, musicLevel()), 0, CROSSFADE_MS, () => old.el.pause());
    }
    function musicLevel() { return muted ? 0 : (musicVolume / 100) * MUSIC_TRIM; }
    function ramp(el, from, to, ms, done) {
        const t0 = performance.now();
        const step = () => { const k = Math.min(1, (performance.now() - t0) / ms); el._lvl = from + (to - from) * k; el.volume = Math.max(0, Math.min(1, el._lvl * musicLevel())); if (k < 1) requestAnimationFrame(step); else done && done(); };
        step();
    }

    function unlock() {
        if (ELEMENT_MODE) { ctx = ctx || { element: true }; if (wantedMusic) { const w = wantedMusic; wantedMusic = null; elemMusic(w); } return; }
        if (!ctx) {
            try { const C = globalThis.AudioContext || globalThis.webkitAudioContext; ctx = C ? new C() : null; } catch { ctx = null; }
            if (!ctx) return;
            musicBus = ctx.createGain(); sfxBus = ctx.createGain();
            musicBus.connect(ctx.destination); sfxBus.connect(ctx.destination);
            apply();
        }
        if (ctx.state === 'suspended') ctx.resume?.();
        if (wantedMusic) { const w = wantedMusic; wantedMusic = null; playMusic(w); }
    }
    function apply() {
        if (ELEMENT_MODE) { if (music?.el) music.el.volume = Math.max(0, Math.min(1, (music.el._lvl ?? 1) * musicLevel())); return; }
        if (musicBus) musicBus.gain.value = muted ? 0 : (musicVolume / 100) * MUSIC_TRIM;
        if (sfxBus) sfxBus.gain.value = muted ? 0 : sfxVolume / 100;
    }
    function setVolumes(m, s, mu) { musicVolume = clamp(m); sfxVolume = clamp(s); muted = !!mu; apply(); }
    function clamp(v) { v = Number(v); return Number.isFinite(v) ? Math.max(0, Math.min(100, v)) : 0; }

    async function buffer(key, file) {
        if (buffers.has(key)) return buffers.get(key);
        if (unavailable.has(key)) return null;
        if (pending.has(key)) return pending.get(key);
        const load = (async () => {
            try {
                const res = await fetch(file);
                if (!res.ok) throw new Error(res.status);
                const b = await ctx.decodeAudioData(await res.arrayBuffer());
                buffers.set(key, b); return b;
            } catch { unavailable.add(key); return null; } finally { pending.delete(key); }
        })();
        pending.set(key, load);
        return load;
    }

    async function play(name, { semitones = 0, gain = 1 } = {}) {
        try {
            const spec = SFX[name];
            if (!ctx || !spec || muted || sfxVolume <= 0 || unavailable.has('sfx:' + name)) return false;
            if (activeSfx >= MAX_CONCURRENT_SFX) return false;
            const now = performance.now();
            if (now - (lastPlay.get(name) ?? -Infinity) < SFX_COOLDOWN_MS) return false;
            lastPlay.set(name, now);
            if (ELEMENT_MODE) { elemPlay(name, spec, semitones, gain); return true; }
            const b = await buffer('sfx:' + name, spec.file);
            if (!b) return false;
            const src = ctx.createBufferSource(); src.buffer = b;
            src.detune.value = semitones * 100 + (Math.random() * 2 - 1) * (spec.pitch ?? DEFAULT_PITCH);
            const g = ctx.createGain(); g.gain.value = (spec.gain ?? 1) * gain;
            src.connect(g); g.connect(sfxBus);
            activeSfx++; src.onended = () => { activeSfx = Math.max(0, activeSfx - 1); };
            src.start(0);
            return true;
        } catch { return false; }
    }

    async function playMusic(candidates) {
        const list = (Array.isArray(candidates) ? candidates : [candidates]).filter(Boolean);
        if (!ctx) { wantedMusic = list; return; }
        if (ELEMENT_MODE) { elemMusic(list); return; }
        const req = ++musicRequest;
        if (music && list[0] === music.name) return;
        let name = null, b = null;
        for (const c of list) {
            if (!MUSIC[c]) continue;
            b = await buffer('music:' + c, MUSIC[c]);
            if (req !== musicRequest) return;
            if (b) { name = c; break; }
        }
        if (!name) { stopMusic(); return; }
        if (music?.name === name) return;
        try {
            const fade = CROSSFADE_MS / 1000, t = ctx.currentTime;
            fadeOut(music, fade);
            const g = ctx.createGain(); g.connect(musicBus);
            g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(1, t + fade);
            const src = ctx.createBufferSource(); src.buffer = b; src.loop = true; src.connect(g); src.start(0);
            music = { name, source: src, gain: g };
        } catch { /* stay quiet */ }
    }
    function stopMusic(fadeMs = 1000) {
        musicRequest++; wantedMusic = null; if (!music || !ctx) return;
        if (music.el) { const el = music.el; ramp(el, el._lvl ?? 1, 0, fadeMs, () => el.pause()); music = null; return; }
        fadeOut(music, fadeMs / 1000); music = null;
    }
    function fadeOut(track, seconds) {
        if (!track) return;
        try {
            const t = ctx.currentTime;
            track.gain.gain.setValueAtTime(track.gain.gain.value, t);
            track.gain.gain.linearRampToValueAtTime(0, t + seconds);
            setTimeout(() => { try { track.source.stop(); } catch { } }, seconds * 1000);
        } catch { }
    }

    // Start audio on the first gesture; pause it while the tab is hidden.
    if (typeof document !== 'undefined') {
        const go = () => unlock();
        document.addEventListener('pointerdown', go, { capture: true });
        document.addEventListener('keydown', go, { capture: true });
        document.addEventListener('visibilitychange', () => {
            if (!ctx) return;
            if (ctx.element) { if (music?.el) { if (document.hidden) music.el.pause(); else music.el.play().catch(() => {}); } return; }
            if (document.hidden) ctx.suspend?.(); else ctx.resume?.();
        });
    }
    return { play, playMusic, stopMusic, setVolumes, unlock, get currentMusic() { return music?.name ?? null; }, get ready() { return !!ctx; } };
})();
