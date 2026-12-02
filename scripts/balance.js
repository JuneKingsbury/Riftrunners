// Headless pacing check: a greedy bot plays Riftrunners for N simulated minutes
// and prints a milestone timeline. Usage: node scripts/balance.js [minutes] [-v]
const path = require('path'), fs = require('fs'), vm = require('vm');
globalThis.localStorage = { getItem() { return null; }, setItem() {}, removeItem() {} };
for (const f of ['util', 'content', 'data', 'classes', 'state', 'combat', 'sim']) vm.runInThisContext(fs.readFileSync(path.join(__dirname, '..', 'js', f + '.js'), 'utf8'), { filename: f });
const { data: D, state: S, sim: M, util: U, cls: K, content: C } = RR;
M.setFx(false);
const MINUTES = +process.argv[2] || 120, VERBOSE = process.argv.includes('-v');
const START = (process.argv.find(a => a.startsWith('--class=')) || '--class=spellblade').split('=')[1];
const s = S.newGame(START); S.current = s;
const DT = 0.1, events = [];
const note = msg => events.push(`${U.fmtTime(s.time).padStart(8)}  ${msg}`);
const PLAN = ['warden', 'evoker', 'runebow', 'stoneshaper', 'seer', 'warlord', 'gravecaller', 'alchemist', 'illusionist', 'spellblade', 'evoker', 'warden'];
const seenRealm = new Set(['wild_frontiers']);
const statusTime = {};

function botTick() {
    for (const k in s.projects) if (s.projects[k] === 'available' && M.canAfford(s, D.PROJECTS[k].cost)) { M.act.buyProject(s, k); note(`project ${k}`); }
    if (s.roster.length < S.rosterCap(s) && S.proj(s, 'p_tavern_sign') && M.canAfford(s, S.recruitCost(s))) {
        const job = PLAN[s.roster.length - 1] || 'spellblade';
        if (!Array.isArray(s.applicants)) S.rollApplicants(s);
        const i = Math.max(0, s.applicants.findIndex(a => a.job === job));
        M.act.recruit(s, i); note(`recruit #${s.roster.length} ${s.roster[s.roster.length - 1].job}`);
    }
    if (s.roster.length >= S.rosterCap(s) && S.proj(s, 'p_tavern_sign') && M.canAfford(s, M.act.buildingCost(s, 'tavern'))) { M.act.buyBuilding(s, 'tavern'); }
    const saving = Object.keys(s.projects).some(k => s.projects[k] === 'available' && (D.PROJECTS[k].cost.gold || 0) < Math.max(200, M.incomeRate(s) * 240));
    const order = Object.keys(D.BUILDINGS).filter(k => !D.BUILDINGS[k].unlock || S.proj(s, D.BUILDINGS[k].unlock)).sort((a, b) => M.act.buildingCost(s, a).gold - M.act.buildingCost(s, b).gold);
    for (const k of (saving ? [] : order)) { if (M.canAfford(s, M.act.buildingCost(s, k))) { M.act.buyBuilding(s, k); if (S.bld(s, k) === 1 || S.bld(s, k) % 5 === 0) note(`build ${k} → ${S.bld(s, k)}`); break; } }
    // craft upgrades
    for (const c of s.roster) for (const slot of S.SLOTS) {
        const cur = c.gear[slot] != null ? s.items[c.gear[slot]] : null;
        const cands = Object.keys(D.RECIPES).filter(k => C.items[k].slot === slot && K.canEquip(c, k) && !M.recipeBlocker(s, k) && K.itemScore(c, { key: k, ench: 0 }) > K.itemScore(c, cur) * 1.15 + 1)
            .sort((a, b) => K.itemScore(c, { key: b, ench: 0 }) - K.itemScore(c, { key: a, ench: 0 }));
        for (const k of cands.slice(0, 3)) { if (M.canAfford(s, M.craftCost(s, k))) { M.act.craft(s, k); if (VERBOSE) note(`craft ${k} for ${c.name}`); break; } }
    }
    M.act.equipAll(s);
    // salvage junk
    for (const it of S.stash(s)) if (!s.roster.some(c => K.canEquip(c, it.key) && K.itemScore(c, it) > K.itemScore(c, c.gear[C.items[it.key].slot] != null ? s.items[c.gear[C.items[it.key].slot]] : null))) M.act.salvage(s, it.uid);
    // promotions
    for (const c of s.roster) if (K.canPromote(c)) { const to = K.cls(c.job).promotions[c.id % 2]; M.act.promote(s, c.id, to); note(`promote ${c.name} → ${to}`); }
    for (const c of s.roster) {
        if (M.isAway(s, c)) continue;
        let job = 'forage';
        if (M.jobUnlocked(s, 'smith') && (s.resources.iron_ore >= 4 || s.resources.hides >= 4) && c.id % 3 === 0) job = 'smith';
        else if (M.jobUnlocked(s, 'alchemy') && c.id % 3 === 1 && M.pickBrew(s, c)) job = 'alchemy';
        if (!M.partyOf(s, c.id) && M.jobUnlocked(s, 'study')) job = 'study';
        if (!M.jobUnlocked(s, job)) job = 'rest';
        c.work = job;
    }
    for (const p of s.parties) {
        if (p.status === 'run') continue;
        for (const c of s.roster) if (!M.partyOf(s, c.id) && p.members.length < S.partyCap(s)) M.act.assign(s, c.id, p.id);
        if (p.status === 'defeated') M.act.resumeParty(s, p, true);
        p.autoAdvance = true;
        const recent = p.history.slice(-6);
        const wr = recent.length ? recent.reduce((a, b) => a + b, 0) / recent.length : 1;
        if (!p.realm) p.realm = 'wild_frontiers';
        const unlocked = D.REALM_ORDER.filter(k => s.unlockedRealms[k]);
        if (wr >= 0.85 && recent.length >= 4) {
            const taken = new Set(s.parties.filter(q => q !== p).map(q => q.realm));
            const next = unlocked.filter(k => !taken.has(k)).pop();
            if (next && next !== p.realm && D.REALMS[next].difficulty >= D.REALMS[p.realm].difficulty) { M.act.setRealm(s, p.id, next); p.history = []; }
            else if (p.tier < M.realmStats(s, p.realm).unlockedTier) { p.tier++; p.history = []; }
        } else if (wr < 0.5 && recent.length >= 4) {
            if (p.tier > 1) p.tier--; else { const i = unlocked.indexOf(p.realm); if (i > 0) M.act.setRealm(s, p.id, unlocked[i - 1]); }
            p.history = [];
        }
    }
    for (const o of s.opportunities.slice()) M.act.resolveOpportunity(s, o.id, M.oppDef(o.key).best);
    if (s.glint) M.act.clickGlint(s);
    for (const k of ['wood', 'stone', 'berries']) if (s.resources[k] > 600) M.act.sell(s, k, s.resources[k] - 600);
    for (const k in s.unlockedRealms) if (!seenRealm.has(k)) { seenRealm.add(k); note(`★ realm unlocked ${k}`); }
}

let nextReport = 600, botAcc = 0;
const total = MINUTES * 60;
const t0 = Date.now();
while (s.time < total) {
    M.step(s, DT, DT);
    for (const p of s.parties) { const k = p.status === 'run' ? 'run:' + p.run.phase : p.status; statusTime[k] = (statusTime[k] || 0) + DT; }
    botAcc += DT;
    if (botAcc >= 2) { botAcc = 0; botTick(); }
    if (s.time >= nextReport) {
        nextReport += 600;
        note(`— gold ${U.fmt(s.resources.gold)} (life ${U.fmt(s.stats.lifetime.gold || 0)}), runs ${s.stats.runs}, wipes ${s.stats.wipes}, [${s.roster.map(c => `${c.job.slice(0, 4)}${K.level(c)}`).join(' ')}], ${s.parties.map(p => `${p.realm}:T${p.tier}`).join(' | ')}, relics ${s.relics.length}, items ${Object.keys(s.items).length}, shards→${M.collapseGain(s)}`);
    }
    if (s.stats.bossKills && !s._bossNoted) { s._bossNoted = true; note('☠ first boss kill'); }
}
console.log(events.join('\n'));
console.log('\nRealm stats:');
for (const k in s.realmStats) { const r = s.realmStats[k]; console.log(`  ${k.padEnd(22)} clears ${String(r.clears).padStart(4)} wipes ${String(r.wipes).padStart(3)} maxTier ${r.maxTier} mastery ${s.persist.mastery[k]?.level}`); }
console.log('Party time split:', Object.entries(statusTime).map(([k, v]) => `${k} ${(100 * v / (total * s.parties.length)).toFixed(0)}%`).join(', '));
console.log('Avg run length (s):', (Object.entries(statusTime).filter(([k]) => k.startsWith('run')).reduce((a, [, v]) => a + v, 0) / Math.max(1, s.stats.runs)).toFixed(1), ' sim ms:', Date.now() - t0);
