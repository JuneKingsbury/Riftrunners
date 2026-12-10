// Main loop. Real time drives the sim (×speed); offline time becomes Time Shards.
var RR = globalThis.RR || (globalThis.RR = {});

RR.main = (function () {
    const S = RR.state, M = RR.sim, U = RR.util, UI = RR.ui, D = RR.data;
    const SPEEDS = [1, 2, 3, 5, 10];
    const STEP = 0.1;                 // sim step in game seconds
    const OFFLINE_THRESHOLD = 60;     // gaps longer than this (s) become Time Shards
    const dev = /[?&]dev\b/.test(location.search);

    function shardCost(speed) { return speed <= 1 ? 0 : (speed - 1); } // shards per real second
    function offlineRate(s) { return (1 + 0.2 * S.up(s, 'c_timesiphon') + 0.25 * S.up(s, 'b_chronicler')) * (S.ks(s, 'k_borrowed_time') ? 1.5 : 1); }

    let last = performance.now();
    let acc = 0;
    let lastSave = 0;
    let lastUi = 0, lastAuto = 0, lastMusic = 0, musicPick = null, musicSince = 0;
    // Realm track of the featured company (debounced so scrolling doesn't thrash),
    // a season theme when nobody is out, cycling every 20 game minutes.
    function updateMusic(s) {
        if (!RR.sound) return;
        // Default: Rifthold's summer theme all the time (long, fits most moments).
        // Options: 'seasons' rotates the four season themes; 'realms' follows the featured company.
        const mode = s.settings.musicMode || 'summer';
        const seasons = ['season_spring', 'season_summer', 'season_autumn', 'season_winter'];
        let want;
        if (mode === 'realms') { const p = UI.featuredParty(); want = p ? ['expedition_' + (p.run?.realm || p.realm), 'expedition', 'season_summer'] : ['season_summer']; }
        else if (mode === 'seasons') want = [seasons[Math.floor(s.time / 1800) % 4], 'season_summer'];
        else want = ['season_summer', 'menu_theme'];
        const key = want[0];
        if (key !== musicPick) { musicPick = key; musicSince = performance.now(); }
        if (performance.now() - musicSince >= (RR.sound.currentMusic ? 3500 : 0)) RR.sound.playMusic(want);
    }

    function grantOffline(s, seconds, announce) {
        if (seconds < OFFLINE_THRESHOLD) return 0;
        const before = s.persist.timeShards;
        s.persist.timeShards = Math.min(S.shardCap(s), before + seconds * offlineRate(s));
        const got = s.persist.timeShards - before;
        if (announce && got > 0) {
            const summary = takeSummary(s);
            UI.modal(`<h2>Welcome back!</h2><p>You were away for <b>${U.fmtTime(seconds)}</b>.</p>
                <p>The rift stored that time as <b class="blue">${U.fmt(got)} Time Shards</b>${got < seconds * offlineRate(s) - 1 ? ' (your shard bank is full!)' : ''}.</p>
                <p class="dim">Spend them on the speed buttons in the sidebar. 2× costs 1 shard per real second, 3× costs 2, and so on.</p>${summary}
                <div style="text-align:right"><button class="primary" data-act="closeModal">Into the rift</button></div>`);
        }
        return got;
    }

    // ── "While you were away" summary ────────────────────────────────────────
    // A hidden browser tab keeps playing (throttled), so when the player comes back after a while,
    // list what changed. Closed-game time only becomes Time Shards, so there's nothing to list then.
    const SUMMARY_AFTER = 180;   // real seconds hidden before a summary is worth showing
    function snapshot(s) {
        return {
            time: s.time, gold: s.stats.lifetime.gold || 0, runs: s.stats.runs, wipes: s.stats.wipes, kills: s.stats.kills, bosses: s.stats.bossKills,
            levels: s.roster.reduce((a, c) => a + S.level(c), 0), realms: Object.keys(s.unlockedRealms).length, items: s.nextItemId, relics: s.relics.length,
            delve: s.persist.delve?.best || 0, achievements: Object.keys(s.persist.achievements || {}).length, collapses: s.persist.collapses,
        };
    }
    let hiddenSnap = null, hiddenAt = 0, pendingSummary = '';
    function summaryHtml(a, b) {
        if (!a || b.collapses !== a.collapses || b.time - a.time < 30) return '';
        const lines = [];
        const add = (n, one, many) => { if (n > 0) lines.push(n === 1 ? one : many.replace('#', U.fmt(n))); };
        add(b.runs - a.runs, '1 run finished', '# runs finished'); add(b.wipes - a.wipes, '1 company defeated', '# defeats');
        add(Math.floor(b.gold - a.gold), '1 gold earned', '# gold earned'); add(b.kills - a.kills, '1 enemy defeated', '# enemies defeated');
        add(b.bosses - a.bosses, '1 boss slain', '# bosses slain'); add(b.levels - a.levels, '1 level gained', '# levels gained across the roster');
        add(b.realms - a.realms, '1 new realm discovered', '# new realms discovered'); add(b.items - a.items, '1 item found', '# items found');
        add(b.relics - a.relics, '1 relic found', '# relics found'); add(b.delve - a.delve, 'Deep Delve: 1 floor deeper', 'Deep Delve: # floors deeper');
        add(b.achievements - a.achievements, '1 achievement', '# achievements');
        if (!lines.length) return '';
        return `<h3 style="margin-top:12px">While you were away (${U.fmtTime(b.time - a.time)} of game time)</h3><ul class="summary">${lines.map(l => `<li>${l}</li>`).join('')}</ul><p class="dim">The full story is in the event log (L).</p>`;
    }
    function takeSummary(s) { const h = pendingSummary || summaryHtml(hiddenSnap, snapshot(s)); pendingSummary = ''; hiddenSnap = null; return h; }
    function onVisibility() {
        const s = S.current;
        if (document.hidden) { hiddenSnap = snapshot(s); hiddenAt = Date.now(); return; }
        if (!hiddenSnap || Date.now() - hiddenAt < SUMMARY_AFTER * 1000) { hiddenSnap = null; return; }
        pendingSummary = summaryHtml(hiddenSnap, snapshot(s)); hiddenSnap = null;
        // If a long gap also turned into Time Shards, the Welcome back window shows this too.
        setTimeout(() => { if (!pendingSummary) return; const h = pendingSummary; pendingSummary = '';
            if (document.querySelector('#modal').classList.contains('hidden')) UI.modal(`<h2>Welcome back!</h2>${h}<div style="text-align:right"><button class="primary" data-act="closeModal">Into the rift</button></div>`); }, 1200);
    }

    // True when the game may keep running above 1×. With the slowdown setting off, any waiting
    // prompt is resolved the same way an ignored one would be (the safe choice, or the best one
    // with Scrying Pool / Seasoned Instinct).
    let promptHold = false;
    function autoResolvePrompts(s) {
        if (!s.opportunities.length) return true;
        if (s.settings.promptSlowdown !== false) return false;
        for (const o of s.opportunities.slice()) M.act.resolveOpportunity(s, o.id, null, true);
        return true;
    }

    function setSpeed(v) {
        const s = S.current;
        if (v > 1 && s.persist.timeShards <= 0 && !dev) return;
        s.settings.speed = v;
    }

    function tick() {
        const s = S.current;
        const now = performance.now();
        let real = (now - last) / 1000;
        last = now;
        if (real > OFFLINE_THRESHOLD) { grantOffline(s, real, true); real = 0; }
        real = Math.min(real, OFFLINE_THRESHOLD);
        let speed = s.settings.speed || 1;
        // Prompts at high speed: either hold at 1× until answered (default), or auto-resolve them.
        if (speed > 1 && !autoResolvePrompts(s)) speed = 1;
        promptHold = (s.settings.speed || 1) > 1 && speed === 1;
        // time shard burn
        if (speed > 1 && !dev) {
            const cost = shardCost(speed) * real;
            if (s.persist.timeShards >= cost) s.persist.timeShards -= cost;
            else { s.persist.timeShards = 0; s.settings.speed = speed = 1; UI.toast('Out of Time Shards: back to 1×.', 'bad'); }
        }
        if (s.needsClass) { acc = 0; if (now - lastUi > 150) { lastUi = now; UI.refresh(); } return; }
        acc += real * speed;
        let steps = 0;
        const realPerStep = speed > 0 ? STEP / speed : STEP;
        while (acc >= STEP && steps < 6000) { M.step(s, STEP, realPerStep); acc -= STEP; steps++; }
        if (steps >= 6000) acc = 0;
        if (speed > 1) autoResolvePrompts(s); // catch prompts that opened during this tick's steps
        // Self-Collapsing Rift (echo upgrade).
        if (now - lastAuto > 1000) { lastAuto = now; if (M.autoCollapseDue(s)) { const gain = M.collapseGain(s); replaceState(M.collapse(s, M.autoKeepIds(s))); UI.toast(`The rift collapses on its own: +${gain} Rift Shards.`, 'gold'); return; } }
        if (now - lastUi > 150) { lastUi = now; UI.refresh(); }
        if (now - lastSave > (s.settings.autosave || 10) * 1000) { lastSave = now; S.save(s); }
        if (now - lastMusic > 1000) { lastMusic = now; updateMusic(s); }
    }

    function frame() {
        UI.frame();
        requestAnimationFrame(frame);
    }

    function replaceState(ns) {
        S.current = ns;
        U.setNotation(ns.settings?.notation);
        S.save(ns);
    }

    function devAction(k) {
        const s = S.current;
        if (k === 'shards') s.persist.timeShards += 10000;
        if (k === 'gold') M.addRes(s, 'gold', 10000);
        if (k === 'mats') for (const r of D.RESOURCE_ORDER) if (r !== 'gold' && r !== 'map_fragment') M.addRes(s, r, 500);
        if (k === 'glint') s.nextGlintAt = s.time;
        if (k === 'levels') for (const c of s.roster) c.xp = U.xpForLevel(S.level(c) + 10);
        if (k === 'unlock') for (const r of D.REALM_ORDER) s.unlockedRealms[r] = true;
        if (k === 'rift') s.persist.riftShards += 20;
        // Collapse tree testing
        if (k === 'collapseUnlock') { s.projects.p_collapse_theory = 'done'; s.persist.collapses = Math.max(1, s.persist.collapses); }
        if (k === 'rift100') { s.persist.riftShards += 100; s.persist.lifetimeShards += 100; }
        if (k === 'rift1000') { s.persist.riftShards += 1000; s.persist.lifetimeShards += 1000; }
        if (k === 'bosses') for (const r of D.REALM_ORDER) {
            if (D.REALMS[r].boss) s.persist.bestiary['boss_' + r] = Math.max(1, s.persist.bestiary['boss_' + r] || 0);
            else if (D.REALMS[r].chain === 'scouting') { const m = M.mastery(s, r); m.level = Math.max(m.level, 10); }   // the Frontier gates on mastery
        }
        if (k === 'treeMax') for (const key in D.COLLAPSE_UPGRADES) if (D.COLLAPSE_UPGRADES[key].kind !== 'deep') s.persist.upgrades[key] = D.COLLAPSE_UPGRADES[key].max;
        if (k === 'treeRefund') {
            let back = 0;
            for (const key in s.persist.upgrades) { const u = D.COLLAPSE_UPGRADES[key]; if (u) for (let l = 0; l < s.persist.upgrades[key]; l++) back += u.cost(l); }
            s.persist.upgrades = {}; s.persist.keystone = null; s.persist.keystone2 = null; s.keystoneSwapped = false; s.keystoneSwaps = 0; s.persist.riftShards += back;
        }
        if (k === 'keySwap') { s.keystoneSwapped = false; s.keystoneSwaps = 0; }
        if (k === 'deep10') for (const key in D.COLLAPSE_UPGRADES) if (D.COLLAPSE_UPGRADES[key].kind === 'deep') s.persist.upgrades[key] = (s.persist.upgrades[key] || 0) + 10;
        if (k === 'collapses5') s.persist.collapses += 5;
        if (k === 'challengeDone' && s.challenge) M.completeChallenge(s);
        if (k === 'severUnlock') { devAction('bosses'); s.persist.anchorShards = Math.max(s.persist.anchorShards || 0, D.SEVER_MIN_SHARDS); }
        if (k === 'echoes5') { s.persist.echoes += 5; s.persist.lifetimeEchoes += 5; }
    }

    function start() {
        RR.splash?.run();
        let s = S.load();
        let away = 0;
        if (s) {
            away = (Date.now() - (s.savedAt || Date.now())) / 1000;
        } else s = S.newGame();
        S.current = s;
        U.setNotation(s.settings.notation);
        RR.gfx.preload();
        UI.init();
        UI.applyAudio();
        if (away > OFFLINE_THRESHOLD) grantOffline(s, away, true);
        else if (s._migrated) {
            delete s._migrated;
            UI.modal(`<h2>Riftrunners has changed!</h2><p>This version uses Riftbreakers' 30 classes, items, relics and enemies, so older saves can't carry over. Your Time Shards were kept.</p><div style="text-align:right"><button class="primary" data-act="closeModal">Start fresh</button></div>`);
            setTimeout(() => UI.startClassModal(), 50);
        } else if (s.needsClass || (!s.stats.runs && !s._welcomed)) {
            s._welcomed = true;
            UI.startClassModal();
        }
        setInterval(tick, 50);
        requestAnimationFrame(frame);
        window.addEventListener('beforeunload', () => S.save(S.current));
        document.addEventListener('visibilitychange', () => { if (document.hidden) S.save(S.current); onVisibility(); });
    }

    return { start, SPEEDS, shardCost, setSpeed, replaceState, devAction, dev, get promptHold() { return promptHold; } };
})();

// Scripts are added by a cache-busting loader, so the page may already be ready.
if (document.readyState === 'loading') window.addEventListener('DOMContentLoaded', () => RR.main.start()); else RR.main.start();
