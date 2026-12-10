// Game simulation. Pure state mutation, no DOM: also runs headless in Node
// (scripts/balance.js) for pacing experiments. Combat itself lives in js/combat.js.
//
// Expedition flow per company:
//   idle/resting ─► run{walk ► node(combat|elite|chest|trap|opportunity|boss) ► … ► return} ─► bank loot
//                       └─ party wipe ─► keep half loot, status 'defeated' (paused)
var RR = globalThis.RR || (globalThis.RR = {});

RR.sim = (function () {
    const D = RR.data, U = RR.util, S = RR.state, K = RR.cls, CB = RR.combat, C = RR.content;

    const NODE_GAP = 72;          // lane pixels between encounters
    const BASE_WALK = 24;         // lane pixels / game second
    const ROUND = 0.75;           // game seconds per combat round
    const STAMINA_REGEN = 0.45;   // per second at camp
    const OPP_TIMER = 14;         // real seconds to answer an opportunity

    // Sound cues for moments worth hearing from any tab (no-op in Node).
    function cue(name, opts) { if (fxEnabled) globalThis.RR.sound?.play(name, opts); }
    let fxEnabled = true;
    function setFx(on) { fxEnabled = on; }
    function fx(p, e) { if (!fxEnabled) return; p.fx.push(e); if (p.fx.length > 400) p.fx.splice(0, 150); }
    function plog(p, text, type = 'info') { p.log.unshift({ text, type }); if (p.log.length > 30) p.log.length = 30; }

    // ── Helpers ──────────────────────────────────────────────────────────────
    function realmStats(s, key) { return s.realmStats[key] || (s.realmStats[key] = { clears: 0, attempts: 0, wipes: 0, maxTier: 0, unlockedTier: 1 }); }
    function mastery(s, key) { return s.persist.mastery[key] || (s.persist.mastery[key] = { xp: 0, level: 1 }); }
    function masteryNeed(level) { return Math.floor(4 * Math.pow(level, 1.55)); }
    // A realm mastery milestone perk (D.MASTERY_PERKS) is active once that realm's mastery reaches it.
    function masteryPerk(s, realmKey, key) { const m = D.MASTERY_PERKS.find(x => x.key === key); return !!m && (s.persist.mastery[realmKey]?.level || 1) >= m.at; }
    function nextMasteryPerk(s, realmKey) { const lv = s.persist.mastery[realmKey]?.level || 1; return D.MASTERY_PERKS.find(x => x.at > lv) || null; }
    function charById(s, id) { return s.roster.find(c => c.id === id); }
    function partyOf(s, charId) { return s.parties.find(p => p.members.includes(charId)); }
    function runOf(s, c) { return s.parties.find(p => p.status === 'run' && p.run && p.run.party.some(u => u.cid === c.id)) || null; }
    function isAway(s, c) { return !!runOf(s, c); }
    function invMap(s) { return s.items; }
    function runCost(realm, tier) { return Math.round(10 + realm.difficulty * 1.5 + tier * 1.5); }
    function addRes(s, key, amt) { if (!amt) return; s.resources[key] = (s.resources[key] || 0) + amt; if (amt > 0) { s.stats.lifetime[key] = (s.stats.lifetime[key] || 0) + amt; if (key === 'gold') life(s).gold += amt; } }
    function life(s) { return s.persist.life || (s.persist.life = { runs: 0, bosses: 0, kills: 0, gold: 0, opps: 0 }); }
    function canAfford(s, cost) { for (const k in cost) if ((s.resources[k] || 0) < cost[k]) return false; return true; }
    function pay(s, cost) { for (const k in cost) s.resources[k] -= cost[k]; }
    function pressureOf(p) { return D.PRESSURE[p.pressure || 0]; }
    function trait(c) { return (c && c.trait && D.TRAITS[c.trait]) || {}; }

    // ── Relics (per company) ─────────────────────────────────────────────────
    // Empowered relics (Delve Marks): bonuses grow by RELIC_EMPOWER.step per level; downsides don't.
    function relicLv(s, k) { return (s.persist.relicLv || {})[k] || 0; }
    function relicScale(s, k) { return 1 + D.RELIC_EMPOWER.step * relicLv(s, k); }
    function growBonus(v, m) { return v > 0 ? Math.round(v * m * 10) / 10 : v; }
    function growMult(x, m) { return x > 1 ? 1 + (x - 1) * m : x; }
    // Relic sets on a company: [{ key, n }] for every set with 2+ relics carried.
    function relicSets(p) {
        const n = {};
        for (const k of p.relics || []) { const set = D.RELIC_SET_OF[k]; if (set) n[set] = (n[set] || 0) + 1; }
        return Object.entries(n).filter(([, c]) => c >= 2).map(([key, c]) => ({ key, n: c }));
    }
    function relicInfo(s, p) {
        const out = { statMods: {}, battleStart: [], xpMult: 1, goldMult: 1, passives: [], triggers: [], extraItem: false, sets: relicSets(p) };
        const addStats = (mods, m = 1) => { for (const st in mods || {}) out.statMods[st] = (out.statMods[st] || 0) + growBonus(mods[st], m); };
        for (const k of p.relics || []) {
            const r = C.relics[k]; if (!r) continue;
            const m = relicScale(s, k), lv = relicLv(s, k);
            addStats(r.statMods, m);
            if (r.battleStart) out.battleStart.push(lv && !['slow'].includes(r.battleStart.status) ? Object.assign({}, r.battleStart, { duration: r.battleStart.duration + lv }) : r.battleStart);
            if (r.xpMult) out.xpMult *= growMult(r.xpMult, m);
            if (r.goldMult) out.goldMult *= growMult(r.goldMult, m);
            if (r.passives) out.passives.push(...r.passives.filter(x => C.abilities[x]));
            if (r.triggers) out.triggers.push(...r.triggers);
            if (r.extraItemChoice) out.extraItem = true;
        }
        for (const { key, n } of out.sets) for (const tier of [2, 3]) {
            if (n < tier) continue;
            const b = D.RELIC_SETS[key].bonus[tier];
            addStats(b.statMods);
            if (b.xpMult) out.xpMult *= b.xpMult;
            if (b.goldMult) out.goldMult *= b.goldMult;
        }
        return out;
    }
    // Shop discount (Lucky Coin, Gambler's Crown…) applies to Forge & Tavern gold costs.
    function discount(s) {
        let d = 0;
        for (const p of s.parties) for (const k of p.relics || []) d += (C.relics[k]?.shopDiscount || 0) * (C.relics[k]?.shopDiscount > 0 ? relicScale(s, k) : 1);
        return U.clamp(d, -0.5, 0.5);
    }
    function discounted(s, cost) { const d = discount(s); if (!d || !cost.gold) return cost; return Object.assign({}, cost, { gold: Math.round(cost.gold * (1 - d)) }); }

    function lootMultFor(s, p, run) {
        const m = S.mods(s);
        const tm = D.tierMods(run.tier);
        const ms = mastery(s, run.realm).level;
        let find = 0;
        for (const u of run.party) { const c = charById(s, u.cid); if (c) find += 0.005 * (S.skillLevel(c, 'forage') - 1); }
        find += run.gearLoot || 0;
        let resonance = 1;
        if (S.proj(s, 'p_resonance')) {
            const chains = new Set(s.parties.filter(q => q.status === 'run' && q.run).map(q => D.REALMS[q.run.realm].chain));
            resonance = 1 + 0.15 * chains.size;
        }
        const wl = S.weather(s, D.REALMS[run.realm].chain).loot || 1;
        const lantern = run.delve ? 1 + 0.15 * dvUp(s, 'dv_lantern') : 1;
        return lantern * wl * tm.lootMult * m.loot * (1 + 0.01 * (ms - 1)) * (masteryPerk(s, run.realm, 'master') ? 1.25 : 1) * (1 + find) * (run.elixir ? 1.5 : 1) * resonance * (1 + run.pressure.bonus) * anchoredBonus(s, run.realm);
    }
    // The chain the anchor sits in (Sever the Anchor) gives its realms extra loot and mastery XP.
    function anchoredBonus(s, realm) { return s.persist.site && D.REALMS[realm]?.chain === s.persist.site ? 1 + D.ANCHORED_REALM_BONUS : 1; }

    // ── Items & relic drops ──────────────────────────────────────────────────
    const ITEMS_BY_RARITY = {};
    for (const [k, it] of Object.entries(C.items)) (ITEMS_BY_RARITY[it.rarity || 'common'] = ITEMS_BY_RARITY[it.rarity || 'common'] || []).push(k);
    function rollItem(s, p, act, forceRarity = null, source = 'chest') {
        const w = D.RARITY_BY_ACT[act] || D.RARITY_BY_ACT[1];
        let rar = forceRarity;
        if (!rar) {
            const adj = Object.assign({}, w);
            if (source === 'boss') { adj.common = 0; adj.rare *= 2; adj.legendary *= 2; }
            if (source === 'elite') { adj.common *= 0.5; adj.rare *= 1.5; }
            rar = U.weighted(Object.entries(adj).map(([k, v]) => ({ k, weight: v }))).k;
        }
        const key = U.pick(ITEMS_BY_RARITY[rar] || ITEMS_BY_RARITY.common);
        const uid = S.makeItem(s, key, 0, act);
        const it = C.items[key];
        plog(p, `${rar === 'common' ? '' : '★ '}Found ${it.name} (${rar}).`, rar === 'common' ? 'info' : 'rare');
        if (rar === 'rare' || rar === 'legendary') { S.addLog(s, `★ ${p.name} found ${it.name} (${rar})!`, 'rare'); cue('rare_find'); }
        fx(p, { type: 'unique', item: it.name, rarity: rar, small: rar === 'common' || rar === 'uncommon' });
        return uid;
    }
    function rollRelic(s, p, source, forceRarity = null) {
        const w = D.RELIC_BY_SOURCE[source] || D.RELIC_BY_SOURCE.chest;
        const rar = forceRarity || U.weighted(Object.entries(w).map(([k, v]) => ({ k, weight: v }))).k;
        const pool = Object.keys(C.relics).filter(k => (C.relics[k].rarity || 'common') === rar && !s.relics.includes(k));
        if (!pool.length) { const g = Math.round(150 * (1 + D.REALMS[p.run?.realm || 'wild_frontiers'].difficulty)); addRes(s, 'gold', g); plog(p, `A duplicate relic is sold for ${g} gold.`); return null; }
        const key = U.pick(pool);
        s.relics.push(key);
        // auto-slot into a free relic slot of the finder's company
        if ((p.relics || []).length < S.relicSlots(s)) p.relics.push(key);
        plog(p, `✦ Relic found: ${C.relics[key].name}!`, 'rare');
        S.addLog(s, `✦ ${p.name} found the relic ${C.relics[key].name} (${rar}).`, 'rare'); cue('promote');
        fx(p, { type: 'unique', item: C.relics[key].name, rarity: 'relic' });
        return key;
    }

    // ── Beasts ───────────────────────────────────────────────────────────────
    function beastsUnlocked(s) { return (s.persist.collapses || 0) >= 1; }
    function beastOf(s, p, kind) { const k = p.beasts?.[kind]; return k && s.persist.beasts?.[k] ? { key: k, def: D.BEASTS[k], level: s.persist.beasts[k].level } : null; }
    function packBonus(s, p) {
        const b = beastsUnlocked(s) && beastOf(s, p, 'pack');
        if (!b) return { carry: 0, loot: 0, walk: 0 };
        return { carry: b.def.carry + (b.level >= 5 ? 1 : 0) + (b.level >= 10 ? 1 : 0), loot: b.def.loot + 0.01 * (b.level - 1), walk: b.def.walk || 0 };
    }
    function warBeastUnit(s, p, members) {
        const b = beastsUnlocked(s) && beastOf(s, p, 'war'); if (!b) return null;
        const job = C.enemyJobs[b.def.job]; if (!job) return null;
        const avgL = members.reduce((a, c) => a + K.level(c), 0) / Math.max(1, members.length);
        const grow = b.def.mult * (1 + 0.12 * (b.level - 1)) * (1 + 0.07 * (avgL - 1));
        const st = Object.assign({ maxMp: 0, crit: 0, mpRegen: 3 }, job.stats);
        for (const k of ['maxHp', 'atk', 'def', 'mdf']) st[k] = st[k] * grow;
        st.maxHp = Math.round(st.maxHp);
        return {
            uid: 800000 + p.id * 100 + Math.floor(Math.random() * 99), side: 'p', owner: null, isSummon: true, isBeast: true, name: b.def.name, job: b.def.job,
            life: null, lifeMax: null, sprite: b.def.sprite, base: st, hp: st.maxHp, mp: 0, gauge: 0.2, st: {}, buffs: [],
            acts: job.abilities.filter(k => k !== 'attack' && C.abilities[k]), reaction: null, passives: [], P: CB.aggregate([]), cds: {}, flags: {},
            row: 'front', ranged: false, scale: 1 + 0.06 * (avgL - 1), lure: 0.5, dmgDealt: 0, healDone: 0, dmgMult: S.mods(s).dmg,
        };
    }

    // ── Run setup ────────────────────────────────────────────────────────────
    // perks: realm mastery perks for this run, { chest, elite, opp } (see D.MASTERY_PERKS).
    function buildNodes(realm, tier, perks = {}) {
        const tm = D.tierMods(tier);
        const total = realm.nodes + tm.extraNodes;
        const combats = Math.min(total, U.roll(realm.combat) + Math.floor(tm.extraNodes * 0.6));
        const nodes = [];
        const maxOpp = perks.opp ? 2 : 1;
        let opps = 0;
        for (let i = 0; i < total - combats; i++) {
            const r = Math.random();
            if (opps < maxOpp && r < 0.35) { nodes.push({ type: 'opportunity' }); opps++; }
            else if (r < 0.78) nodes.push({ type: 'chest' });
            else nodes.push({ type: 'trap' });
        }
        if (perks.chest) nodes.push({ type: 'chest' });
        for (let i = 0; i < combats; i++) nodes.push({ type: Math.random() < tm.eliteChance ? 'elite' : 'combat' });
        if (perks.elite && combats && !nodes.some(n => n.type === 'elite')) nodes[nodes.findIndex(n => n.type === 'combat')].type = 'elite';
        for (let i = nodes.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [nodes[i], nodes[j]] = [nodes[j], nodes[i]]; }
        const lastCombat = nodes.map(n => n.type === 'combat' || n.type === 'elite').lastIndexOf(true);
        if (lastCombat >= 0 && lastCombat !== nodes.length - 1) { const [c] = nodes.splice(lastCombat, 1); nodes.push(c); }
        if (realm.boss) nodes.push({ type: 'boss' });
        layoutNodes(nodes);
        return nodes;
    }
    function layoutNodes(nodes) { nodes.forEach((n, i) => { n.x = (i + 1) * NODE_GAP; }); }

    // ── Bonds ────────────────────────────────────────────────────────────────
    function bondKey(a, b) { return a < b ? `${a}-${b}` : `${b}-${a}`; }
    function bondTier(s, a, b) { const n = (s.bonds || {})[bondKey(a, b)] || 0; let t = null; for (const x of D.BONDS) if (n >= x.at) t = x; return t; }
    // Bonded partners of one adventurer among the given ids: [{ id, tier, runs }].
    function bondsOf(s, cid, ids) {
        return ids.filter(id => id !== cid).map(id => ({ id, runs: (s.bonds || {})[bondKey(cid, id)] || 0, tier: bondTier(s, cid, id) })).filter(b => b.runs > 0);
    }
    function bondBonus(s, cid, ids) { return Math.min(D.BOND_CAP, bondsOf(s, cid, ids).reduce((a, b) => a + (b.tier?.bonus || 0), 0)); }
    function growBonds(s, ids) {
        s.bonds = s.bonds || {};
        for (let i = 0; i < ids.length; i++) for (let j = i + 1; j < ids.length; j++) {
            const k = bondKey(ids[i], ids[j]), before = bondTier(s, ids[i], ids[j]);
            s.bonds[k] = (s.bonds[k] || 0) + 1;
            const after = bondTier(s, ids[i], ids[j]);
            if (after && after !== before) {
                const a = charById(s, ids[i]), b = charById(s, ids[j]);
                if (a && b) S.addLog(s, `♥ ${a.name} and ${b.name} are now ${after.name}: +${Math.round(after.bonus * 100)}% damage and max HP when they march together.`, 'story');
            }
        }
    }
    function makeParty(s, p) {
        const rel = relicInfo(s, p);
        const m = S.mods(s);
        return p.members.map(id => charById(s, id)).filter(Boolean).map(c => {
            const extra = Object.assign({}, c.bonus || {}); for (const k in rel.statMods) extra[k] = (extra[k] || 0) + rel.statMods[k];
            const u = CB.partyUnit(s, c, extra, rel.passives);
            u.base.mat *= m.mat;
            const bond = bondBonus(s, c.id, p.members);
            u.dmgMult = m.dmg * (1 + (trait(c).dmg || 0)) * (1 + bond);
            if (bond) { u.base.maxHp = Math.round(u.base.maxHp * (1 + bond)); u.hp = u.base.maxHp; }
            if (S.buffActive(s, 'medics')) { u.base.maxHp = Math.round(u.base.maxHp * 1.15); u.hp = u.base.maxHp; }
            return u;
        });
    }

    // Company walking speed: the best traveller's movement skill (+5% per Move) plus +5% per
    // point of Move on their gear, plus relic Move (Swift Boots).
    function travelBonus(s, p, members) {
        let best = 0;
        for (const c of members) {
            let pct = K.travelPct(C.abilities[c.loadout?.movement]);
            for (const sl in c.gear) { const it = c.gear[sl] != null ? s.items[c.gear[sl]] : null; if (it && C.items[it.key].move) pct += 5 * C.items[it.key].move; }
            best = Math.max(best, pct);
        }
        return best / 100 + 0.05 * (relicInfo(s, p).statMods.move || 0);
    }

    function canStart(s, p) {
        const delving = p.mode === 'delve' && delveUnlocked(s);
        if (!p.running || (!p.realm && !delving) || !p.members.length) return { ok: false, reason: 'idle' };
        if (!delving && !s.unlockedRealms[p.realm]) return { ok: false, reason: 'locked' };
        const cost = delving ? D.DELVE.stamina : Math.round(runCost(D.REALMS[p.realm], p.tier) * (masteryPerk(s, p.realm, 'stamina') ? 0.75 : 1));
        const tired = p.members.map(id => charById(s, id)).filter(c => c && c.stamina < cost * (trait(c).staminaCost || 1));
        if (tired.length) return { ok: false, reason: 'tired', tired, cost };
        // A member who switched companies mid-run is still out with the old one.
        const busy = p.members.map(id => charById(s, id)).filter(c => c && runOf(s, c) && runOf(s, c) !== p);
        if (busy.length) return { ok: false, reason: 'busy', busy, cost };
        return { ok: true, cost };
    }
    function lineOf(c) { return c.origin || c.job; }
    function quartermaster(s, p, tired, cost) {
        if (!S.proj(s, 'p_quartermaster')) return false;
        let swapped = false;
        for (const t of tired) {
            const bench = s.roster.filter(c => lineOf(c) === lineOf(t) && !partyOf(s, c.id) && c.stamina >= cost).sort((a, b) => b.xp - a.xp)[0];
            if (bench) { p.members[p.members.indexOf(t.id)] = bench.id; plog(p, `${bench.name} rotates in for ${t.name}.`); swapped = true; }
        }
        return swapped;
    }

    // over: { realm, tier, nodes, delve } replaces the company's own realm loop (used by the Delve).
    function startRun(s, p, cost, over = null) {
        const realmKey = over?.realm || p.realm, tier = over?.tier ?? p.tier;
        const realm = D.REALMS[realmKey];
        const members = p.members.map(id => charById(s, id)).filter(Boolean);
        for (const c of members) c.stamina = Math.max(0, c.stamina - cost * (trait(c).staminaCost || 1));
        const party = makeParty(s, p);
        const run = {
            realm: realmKey, tier, pressure: over ? D.PRESSURE[0] : pressureOf(p), pressureLevel: over ? 0 : p.pressure || 0, delve: over?.delve || null,
            nodes: over?.nodes || buildNodes(realm, tier, { chest: masteryPerk(s, realmKey, 'chest'), elite: masteryPerk(s, realmKey, 'elite'), opp: masteryPerk(s, realmKey, 'opp') }), nodeIdx: 0, pos: 0, phase: 'walk', phaseT: 0, loot: {}, gold: 0,
            party, battle: null, lastBattle: null, potions: {}, elixir: false,
            nextChestMult: 1, enemyHp: 1, xpBonus: 0, startTime: s.time, travel: travelBonus(s, p, members),
        };
        // gear affixes: % loot (whole company) and % XP (per adventurer), fixed for the run
        run.gearLoot = 0; run.gearXp = {};
        run.traitGold = 1;
        // Party mutators (fixed for the run): enemy damage, drop chances, gold, potions.
        run.enemyAtk = 1; run.dropMult = 1;
        if (s.pressureUnlocked >= D.MUTATOR_UNLOCK) for (const k in p.mutators || {}) {
            const m = D.MUTATORS[k]; if (!p.mutators[k] || !m) continue;
            run.enemyAtk *= m.enemyAtk || 1; run.dropMult *= m.drops || 1; run.traitGold *= m.gold || 1; if (m.noPotions) run.noPotions = true;
        }
        for (const c of members) {
            const st = K.stats(c, s.items), t = trait(c);
            run.gearLoot += (st.lootPct || 0) / 100 + (t.loot || 0);
            run.gearXp[c.id] = (st.xpPct || 0) / 100 + (t.xp || 0);
            run.traitGold += t.gold || 0;
        }
        if (!run.noPotions && (s.resources.loot_elixir || 0) > 0 && S.proj(s, 'p_tonic_recipes')) { s.resources.loot_elixir--; run.elixir = true; run.potions.loot_elixir = 1; }
        const pb = packBonus(s, p);
        run.gearLoot += pb.loot; run.travel += pb.walk; run.packCarry = pb.carry;
        const wb = warBeastUnit(s, p, members); if (wb) run.summons = [wb];
        p.run = run; p.status = 'run';
        fx(p, { type: 'runStart' });
        if (run.delve) { plog(p, `Descending into the Deep Delve: floor ${run.delve.floor} (${realm.name}).`); return; }
        realmStats(s, p.realm).attempts++;
        plog(p, `Entering ${realm.name} (Tier ${p.tier}${run.pressureLevel ? ', Pressure ' + D.PRESSURE[run.pressureLevel].name.split(':')[0] : ''}).`);
    }

    // ── The Deep Delve ───────────────────────────────────────────────────────
    function delveUnlocked(s) { return (s.persist.collapses || 0) >= D.DELVE.unlockCollapses; }
    function dvUp(s, k) { return (s.persist.delve?.upgrades || {})[k] || 0; }
    // Realms the delve can draw from: those cleared this run (Wild Frontiers until then).
    function delvePool(s) { const c = D.REALM_ORDER.filter(k => (s.realmStats[k]?.clears || 0) > 0); return c.length ? c : ['wild_frontiers']; }
    // Every 5 floors the delve moves to the next cleared realm; every 10th floor is a boss realm's lair.
    function delveFloorRealm(s, f) {
        const pool = delvePool(s);
        if (f % D.DELVE.bossEvery === 0) { const b = pool.filter(k => D.REALMS[k].boss); if (b.length) return b[(f / D.DELVE.bossEvery - 1) % b.length]; }
        return pool[Math.floor((f - 1) / D.DELVE.band) % pool.length];
    }
    // The tier (fractional) that gives enemy HP startPower × hpGrowth^(f−1) in this realm, never below 1.
    function delveTier(realmKey, f) {
        const want = D.DELVE.startPower * Math.pow(D.DELVE.hpGrowth, f - 1);
        return Math.max(1, 1 + Math.log(want / D.REALMS[realmKey].power) / Math.log(D.tierMods(2).hpMult));
    }
    function delveNodes(f, realmKey) {
        const nodes = [{ type: 'combat' }, { type: Math.random() < D.DELVE.oppChance ? 'opportunity' : 'chest' }, { type: f % D.DELVE.eliteEvery === 0 ? 'elite' : 'combat' }];
        if (f % D.DELVE.bossEvery === 0 && D.REALMS[realmKey].boss) nodes.push({ type: 'boss' });
        layoutNodes(nodes);
        return nodes;
    }
    function delveStartFloor(s) { return Math.max(1, Math.min(1 + 5 * dvUp(s, 'dv_pitons'), (s.persist.delve.best || 0) - 4)); }
    function delveFloorPlan(s, f) { const realm = delveFloorRealm(s, f); return { realm, tier: delveTier(realm, f), nodes: delveNodes(f, realm) }; }
    function startDelve(s, p, cost) {
        const f = delveStartFloor(s);
        startRun(s, p, cost, Object.assign(delveFloorPlan(s, f), { delve: { floor: f, start: f } }));
        reachFloor(s, p, f);
    }
    // Record a floor: the first time any company reaches it pays Delve Marks.
    function reachFloor(s, p, f) {
        const P = s.persist.delve;
        while (P.best < f) {
            P.best++;
            const m = D.DELVE.marks(P.best); P.marks += m; P.lifetimeMarks = (P.lifetimeMarks || 0) + m;
            if (P.best % 5 === 0 || P.best === 1) S.addLog(s, `Deep Delve: new deepest floor ${P.best}. Delve Marks: ${P.marks}.`, 'rare');
        }
    }
    function nextFloor(s, p) {
        const run = p.run, f = run.delve.floor + 1;
        bank(s, p, 1); run.loot = {}; run.gold = 0;   // bank every floor, so a reload never loses a long dive
        const heal = D.DELVE.floorHeal + 0.1 * dvUp(s, 'dv_bedroll');
        for (const u of run.party) { u.hp = Math.min(u.base.maxHp, Math.max(0, u.hp) + u.base.maxHp * heal); if (u.base.maxMp) u.mp = Math.min(u.base.maxMp, u.mp + u.base.maxMp * 0.2); }
        Object.assign(run, delveFloorPlan(s, f), { nodeIdx: 0, pos: 0, startTime: s.time, phase: 'walk' });
        run.delve.floor = f;
        reachFloor(s, p, f);
        if (f % 2 === 0) growBonds(s, run.party.map(u => u.cid));   // two delve floors ≈ one run
        bountyProgress(s, b => b.kind === 'delve', f, true);
        plog(p, `Floor ${f}: ${D.REALMS[run.realm].name}${f % D.DELVE.bossEvery === 0 && D.REALMS[run.realm].boss ? ' (a boss lair)' : ''}.`, f % D.DELVE.bossEvery === 0 ? 'warn' : 'info');
        fx(p, { type: 'runStart' });
    }
    // A delve ends when the company falls or retreats. Nothing is lost: the loot is banked in full.
    function endDelve(s, p, how) {
        const run = p.run, f = run.delve.floor;
        const o = s.opportunities.find(x => x.party === p.id); if (o) s.opportunities.splice(s.opportunities.indexOf(o), 1);
        const res = bank(s, p, 1);
        s.persist.delve.dives = (s.persist.delve.dives || 0) + 1;
        plog(p, `${how === 'fell' ? 'The company is driven back' : 'The company climbs out'} from floor ${f} (deepest ever: ${s.persist.delve.best}). +${U.fmt(res.gold)} gold.`, how === 'fell' ? 'warn' : 'success');
        S.addLog(s, `${p.name} ${how === 'fell' ? 'was driven back' : 'climbed out'} on Delve floor ${f}.`, 'info');
        fx(p, { type: how === 'fell' ? 'wipe' : 'exit' });
        p.run = null; p.status = 'resting'; p.streak = 0;
    }

    // ── Enemies ──────────────────────────────────────────────────────────────
    const SPRITES = new Set(C.sprites);
    function slug(n) { return String(n).normalize('NFKD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/'/g, '').replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, ''); }
    function spriteFor(entry, job) {
        const own = 'enemy_' + slug(entry.name || entry.job);
        if (SPRITES.has(own)) return own;
        if (entry.sprite && SPRITES.has(entry.sprite)) return entry.sprite;
        if (job?.sprite && SPRITES.has(job.sprite)) return job.sprite;
        return 'shadow_imp';
    }
    function enemyCtx(s, run, extra = {}) {
        const realm = D.REALMS[run.realm];
        const tm = D.tierMods(run.tier);
        const pl = run.pressureLevel;
        const actMods = Object.assign({}, D.ACT_MODS[realm.act]);
        const ord = realm.chainOrder - 1;
        actMods.maxHp = (actMods.maxHp || 0) + 6 * ord; actMods.atk = (actMods.atk || 0) + ord; actMods.mat = (actMods.mat || 0) + ord;
        const pHp = (pl >= 4 ? 1.15 : 1) * (pl >= 5 ? 1.15 : 1), pAtk = (pl >= 4 ? 1.08 : 1) * (pl >= 5 ? 1.08 : 1), pDef = pl >= 4 ? 1.08 : 1;
        const hard = extra.leader && pl >= 1 ? { hp: 1.3, atk: 1.15 } : { hp: 1, atk: 1 };
        const w = S.weather(s, realm.chain), x = S.metaMods(s); hard.hp *= (w.enemyHp || 1) * x.enemyHp; hard.atk *= (w.enemyAtk || 1) * x.enemyAtk * (run.enemyAtk || 1);
        return {
            actMods,
            mult: { maxHp: realm.power * tm.hpMult * run.enemyHp * pHp * hard.hp, atk: realm.power * tm.dmgMult * pAtk * hard.atk, mat: realm.power * tm.dmgMult * pAtk * hard.atk, def: tm.defMult * pDef, mdf: tm.defMult * pDef },
            sprite: spriteFor,
        };
    }
    function rollAffixes(n) {
        const keys = Object.keys(C.affixes); const out = [];
        while (out.length < n && out.length < keys.length) { const k = U.pick(keys); if (!out.includes(k)) out.push(k); }
        return out;
    }
    function withAffixes(entry, affixes) {
        const e = Object.assign({}, entry, { statMods: Object.assign({}, entry.statMods || {}), passives: [...(entry.passives || [])], battleStart: [], affixes, leader: true });
        const names = [];
        for (const a of affixes) {
            const af = C.affixes[a]; names.push(af.name);
            for (const k in af.statMods || {}) e.statMods[k] = (e.statMods[k] || 0) + af.statMods[k];
            if (af.maxHpPct) e.maxHpPct = (e.maxHpPct || 0) + af.maxHpPct;
            if (af.battleStart) e.battleStart.push(...af.battleStart);
            if (af.passives) e.passives.push(...af.passives);
            if (af.extraAbilities) e.extraAbilities = (e.extraAbilities || []).concat(af.extraAbilities);
        }
        e.name = names.join(' ') + ' ' + (entry.name || U.titleCase(entry.job));
        e.baseName = entry.name;
        return e;
    }

    function spawnEncounter(s, p, node) {
        const run = p.run, realm = D.REALMS[run.realm], tm = D.tierMods(run.tier), pl = run.pressureLevel;
        const units = [];
        const fights = realm.fights || { normal: [], elite: [], boss: [] };
        if (node.type === 'boss') {
            units.push(makeBoss(s, run));
            const adds = (fights.boss[0]?.roster || []).slice(1, 3 + (pl >= 4 ? 1 : 0));
            for (const a of adds) units.push(CB.enemyUnit(a, enemyCtx(s, run)));
            plog(p, `${realm.boss.name} awakens!`, 'danger');
        } else if (node.type === 'elite' && fights.elite.length) {
            const f = U.pick(fights.elite);
            const n = Math.min(f.roster.length, Math.max(2, realm.enemyCount[1]) + (pl >= 5 ? 1 : 0));
            const nAff = (realm.act >= 3 ? 2 : 1) + (pl >= 6 ? 1 : 0);
            f.roster.slice(0, n).forEach((e, i) => {
                const entry = i === 0 ? withAffixes(e, rollAffixes(nAff)) : e;
                units.push(CB.enemyUnit(entry, enemyCtx(s, run, { leader: i === 0 })));
            });
            plog(p, `Elite: ${units[0].name} leads ${f.name}!`, 'warn');
        } else {
            const f = U.pick(fights.normal.length ? fights.normal : fights.elite);
            let n = Math.round(U.roll(realm.enemyCount) * tm.countMult * (node.countMult || 1));
            n = U.clamp(n, 1, 6);
            for (let i = 0; i < n; i++) units.push(CB.enemyUnit(f.roster[i % f.roster.length], enemyCtx(s, run)));
        }
        return units;
    }

    function makeBoss(s, run) {
        const realm = D.REALMS[run.realm], tm = D.tierMods(run.tier), pl = run.pressureLevel;
        const w = S.weather(s, realm.chain), x = S.metaMods(s);
        const hard = (pl >= 1 ? 1.3 : 1) * (w.enemyHp || 1) * x.enemyHp, hardAtk = (pl >= 1 ? 1.15 : 1) * (w.enemyAtk || 1) * x.enemyAtk * (run.enemyAtk || 1);
        const phases = realm.boss.phases.map(ph => ({
            maxHp: Math.round(ph.hp * 1.6 * tm.hpMult * run.enemyHp * hard), atk: (ph.damage / 2 + 5) * tm.dmgMult * hardAtk, mat: (ph.damage / 2 + 4) * tm.dmgMult * hardAtk,
            dr: ph.dr || 0, sprite: ph.sprite, abilities: ph.abilities || [],
        }));
        const act = realm.act, am = D.ACT_MODS[act];
        const p0 = phases[0];
        const base = { maxHp: p0.maxHp, maxMp: 60, atk: p0.atk, mat: p0.mat, def: (6 + realm.difficulty + (am.def || 0)) * tm.defMult, mdf: (6 + realm.difficulty + (am.mdf || 0)) * tm.defMult, spd: 8, eva: 5, crit: 0, mpRegen: 3 };
        return {
            uid: 900000 + Math.floor(Math.random() * 99999), side: 'e', name: realm.boss.name, job: 'boss', key: 'boss_' + run.realm, boss: true, phases, phase: 0,
            sprite: p0.sprite, base, hp: base.maxHp, mp: 60, gauge: 0, st: {}, buffs: [], acts: [], reaction: null, passives: [], P: CB.aggregate([]),
            cds: {}, flags: {}, row: 'front', ranged: false, scale: tm.dmgMult, lure: 0, dr: p0.dr, battleStart: [], affixes: [],
        };
    }

    // ── Combat (bridging RR.combat to the run) ───────────────────────────────
    function battleHooks(s, p) {
        const run = p.run, rel = relicInfo(s, p);
        const realm = D.REALMS[run.realm];
        return {
            xp: (u, amt) => grantXp(s, run, u.cid, amt * rel.xpMult),
            down: (B, t, src) => {
                if (t.side === 'e' && !t.isSummon) onEnemyDeath(s, p, t);
                if (t.side === 'e') for (const tr of rel.triggers) {
                    if (tr.on === 'enemyDown' && tr.mp) for (const u of B.units) if (u.side === 'p' && CB.alive(u)) u.mp = Math.min(u.base.maxMp, u.mp + tr.mp);
                    if (tr.on === 'kill' && src && src.side === 'p' && tr.healPct) CB.heal(B, src, src, src.base.maxHp * tr.healPct);
                }
                if (t.side === 'p' && !t.isSummon) {
                    plog(p, `${t.name} is knocked out!`, 'danger');
                    for (const tr of rel.triggers) if (tr.on === 'allyDown' && tr.status) for (const u of B.units) if (u.side === 'p' && CB.alive(u)) CB.addStatus(B, u, u, tr.status.status, tr.status.duration);
                }
            },
            hpBelow: (B, u) => {
                for (const tr of rel.triggers) if (tr.on === 'hpBelow' && u.hp < u.base.maxHp * tr.pct && !u.flags['tr' + tr.pct]) {
                    u.flags['tr' + tr.pct] = true;
                    if (tr.status) CB.addStatus(B, u, u, tr.status.status, tr.status.duration);
                    for (const b of tr.buffs || []) CB.addBuff(B, u, b);
                }
            },
            nextPhase: (B, t) => {
                t.phase++;
                const ph = t.phases[t.phase];
                t.base.maxHp = ph.maxHp; t.hp = ph.maxHp; t.base.atk = ph.atk; t.base.mat = ph.mat; t.dr = ph.dr; t.sprite = ph.sprite;
                t.st = {}; t.buffs = [];
                fx(p, { type: 'phase', target: t.uid });
                plog(p, `${t.name} shifts into phase ${t.phase + 1}!`, 'danger');
            },
            bossTurn: (B, u) => {
                const ph = u.phases[u.phase];
                for (const ab of ph.abilities || []) {
                    if (Math.random() > (ab.chance || 0.2)) continue;
                    if (ab.type === 'aoe') {
                        fx(p, { type: 'enemyAoe', src: u.uid });
                        for (const t of B.units.filter(x => x.side === 'p' && CB.alive(x))) {
                            const raw = U.rand(ab.damage[0], ab.damage[1]) * D.tierMods(run.tier).dmgMult * 1.4;
                            const red = Math.max(0.3, 1 - CB.stat(t, 'mdf') / (raw + 40));
                            CB.applyDamage(B, u, t, Math.max(1, Math.round(raw * red * (CB.has(t, 'shell') ? 0.75 : 1))), { kind: 'aoe' });
                        }
                        return true;
                    }
                    if (ab.type === 'heal') { CB.heal(B, u, u, u.base.maxHp * 0.12); return true; }
                    if (ab.type === 'summon_adds') {
                        const f = realm.fights?.normal?.[0];
                        if (f && B.units.filter(x => x.side === 'e' && CB.alive(x)).length < 5) { for (const e of f.roster.slice(0, 2)) B.units.push(CB.enemyUnit(e, enemyCtx(s, run))); fx(p, { type: 'spawn' }); return true; }
                    }
                }
                return false;
            },
        };
    }

    function startCombat(s, p, node) {
        const run = p.run;
        const enemies = spawnEncounter(s, p, node);
        const live = run.party.filter(u => u.hp > 0);
        // members knocked out earlier in the run stay down (hp 0) until the run ends;
        // summons with rounds left over from the last fight join in
        const B = CB.newBattle([...run.party, ...(run.summons || [])], enemies, { fx: e => fx(p, e), log: (t, ty) => plog(p, t, ty), hooks: battleHooks(s, p), relic: relicInfo(s, p) });
        B.manaMult = u => u.side === 'p' ? S.mods(s).manaRegen : 1;
        B.kind = node.type;
        run.battle = B; run.lastBattle = B;
        run.combatX = node.x;
        run.phase = 'combat';
        fx(p, { type: 'combatStart' });
        if (node.type === 'boss') { const R = D.REALMS[run.realm]; fx(p, { type: 'bossIntro', name: R.boss.name, sub: `${R.name} · ${run.delve ? 'Delve floor ' + run.delve.floor : 'Tier ' + run.tier} · ${R.boss.phases.length} phases`, sprite: R.boss.phases[0].sprite, color: D.CHAINS[R.chain].color }); }
        // Battle Tonic: Haste + Protect against bosses and elites
        if ((node.type === 'boss' || node.type === 'elite') && S.proj(s, 'p_tonic_recipes')) {
            for (const u of live) if (usePotion(s, p, 'battle_tonic')) { CB.addStatus(B, u, u, 'haste', 3); CB.addStatus(B, u, u, 'protect', 3); fx(p, { type: 'potion', who: u.uid, potion: 'battle_tonic' }); }
        }
    }

    function usePotion(s, p, key) {
        const run = p.run;
        if (run.noPotions || (s.resources[key] || 0) <= 0) return false;
        const carry = Math.max(0, S.mods(s).carry + (run.packCarry || 0) + (run.delve ? dvUp(s, 'dv_satchel') : 0) - (run.pressureLevel >= 2 ? 1 : 0));
        if ((run.potions[key] || 0) >= carry) return false;
        s.resources[key]--; run.potions[key] = (run.potions[key] || 0) + 1;
        return true;
    }
    // Company supply settings: potion thresholds (share of max HP/MP) and the auto-retreat line (0 = never).
    const SUPPLY_DEFAULTS = { hp: 0.35, mp: 0.2, retreat: 0 };
    function supplies(p) { return Object.assign({}, SUPPLY_DEFAULTS, p.supplies || {}); }
    function bestPotency(s) { let b = 1; for (const c of s.roster) b = Math.max(b, 1 + 0.01 * (S.skillLevel(c, 'alchemy') - 1)); return b; }

    function updateCombat(s, p, dt) {
        const run = p.run, B = run.battle;
        B.timer -= dt;
        while (B.timer <= 0) {
            B.timer += ROUND;
            const res = CB.round(B);
            // potions between turns
            for (const u of B.units) {
                if (u.side !== 'p' || u.isSummon || !CB.alive(u)) continue;
                if (u.hp < u.base.maxHp * supplies(p).hp && usePotion(s, p, 'health_potion')) { CB.heal(B, null, u, u.base.maxHp * 0.5 * bestPotency(s)); fx(p, { type: 'potion', who: u.uid, potion: 'health_potion' }); }
                if (u.base.maxMp && u.mp < u.base.maxMp * supplies(p).mp && usePotion(s, p, 'mana_potion')) { u.mp = Math.min(u.base.maxMp, u.mp + u.base.maxMp * 0.5 * bestPotency(s)); fx(p, { type: 'potion', who: u.uid, potion: 'mana_potion' }); }
            }
            if (res === 'lose') { wipe(s, p); return; }
            if (res === 'win') { endCombat(s, p); return; }
        }
    }

    function endCombat(s, p) {
        const run = p.run, B = run.battle;
        if (!run.party.some(u => u.hp > 0)) { wipe(s, p); return; }
        if (B.kind === 'boss') bossLoot(s, p);
        if (B.kind === 'elite') {
            const rel = relicInfo(s, p);
            if (Math.random() < (run.dropMult || 1) * D.DROPS.eliteItem * (rel.extraItem ? 1.5 : 1)) rollItem(s, p, D.REALMS[run.realm].act, null, 'elite');
            if (Math.random() < (run.dropMult || 1) * D.DROPS.eliteRelic) rollRelic(s, p, 'elite');
        }
        // clean up: surviving summons follow the company to the next fight; statuses fade
        run.summons = B.units.filter(u => u.side === 'p' && u.isSummon && u.hp > 0);
        for (const u of run.summons) { u.st = {}; u.buffs = []; u.charge = null; }
        for (const u of run.party) { u.st = {}; u.buffs = []; u.charge = null; if (u.hp > 0 && u.base.maxMp) u.mp = Math.min(u.base.maxMp, u.mp + u.base.maxMp * 0.15); }
        run.battle = null;
        run.phase = 'pause'; run.phaseT = 0.6; run.nodeIdx++;
        fx(p, { type: 'combatEnd' });
        // Auto-retreat: leave with everything carried once the company is too hurt to risk the rest.
        const line = supplies(p).retreat;
        if (line && !run.delve && run.nodeIdx < run.nodes.length) {
            const hp = run.party.reduce((a, u) => a + Math.max(0, u.hp), 0), max = run.party.reduce((a, u) => a + u.base.maxHp, 0);
            if (hp < max * line) {
                const res = bank(s, p, 1);
                p.run = null; p.status = 'resting'; p.streak = 0; s.stats.retreats = (s.stats.retreats || 0) + 1;
                plog(p, `Retreating at ${Math.round(100 * hp / max)}% HP with all the loot (+${U.fmt(res.gold)} gold).`, 'warn');
                fx(p, { type: 'exit' });
            }
        }
    }

    function onEnemyDeath(s, p, en) {
        const run = p.run;
        s.stats.kills++; life(s).kills++;
        const bk = en.boss ? 'boss_' + run.realm : (en.baseName || en.key || en.name);
        s.persist.bestiary[bk] = (s.persist.bestiary[bk] || 0) + 1;
        if (!run.delve) bountyProgress(s, b => b.kind === 'hunt' && b.realm === run.realm && run.tier >= b.tier);
        const lm = lootMultFor(s, p, run);
        const rel = relicInfo(s, p);
        const gm = (run.pressureLevel >= 3 ? 0.7 : 1) * rel.goldMult * (run.traitGold || 1);
        const g = Math.max(1, Math.round(en.base.maxHp * 0.1 * (en.elite ? 2 : 1) * lm * S.mods(s).gold * gm));
        run.gold += g;
        if (U.chance(0.3 * (en.elite ? 2 : 1))) {
            const drop = U.weighted(D.REALMS[run.realm].loot);
            const amt = drop.resource === 'map_fragment' ? 1 : Math.max(1, Math.round(U.roll(drop.amount) * 0.5 * lm));
            run.loot[drop.resource] = (run.loot[drop.resource] || 0) + amt;
            fx(p, { type: 'loot', at: en.uid, res: drop.resource, amount: amt });
        }
        for (const u of run.party) if (u.hp > 0) grantXp(s, run, u.cid, en.base.maxHp * 0.2 * rel.xpMult);
    }

    function grantXp(s, run, cid, amt) {
        const c = charById(s, cid); if (!c) return;
        const before = K.level(c);
        c.xp += amt * S.mods(s).xp * (c.race === 'human' ? 1.05 : 1) * (1 + run.xpBonus) * (1 + run.pressure.bonus * 0.5) * (1 + (run.gearXp?.[cid] || 0));
        if (K.level(c) > before) onLevelUp(s, c, before);
    }
    function onLevelUp(s, c, before) {
        const L = K.level(c);
        const bought = K.autoSpend(c);
        cue('level_up');
        if (K.canPromote(c)) {
            if (c.autoPromote) { K.promote(c, c.autoPromote); S.addLog(s, `${c.name} promotes to ${K.className(c.job)}!`, 'story'); K.autoSpend(c); }
            else if (!c._promoteNotified) { c._promoteNotified = true; S.addLog(s, `⬆ ${c.name} (Lv ${L}) can promote! Choose a class in the Roster.`, 'project'); cue('promote'); }
        }
        if (bought.length && L % 5 === 0) S.addLog(s, `${c.name} reached Lv ${L}.`, 'info');
    }

    function bossLoot(s, p) {
        const run = p.run;
        const realm = D.REALMS[run.realm];
        const lm = lootMultFor(s, p, run);
        for (const k in realm.boss.bonus) { if (!D.RESOURCES[k]) continue; run.loot[k] = (run.loot[k] || 0) + Math.round(realm.boss.bonus[k] * lm); }
        fx(p, { type: 'chest', big: true, loot: Object.assign({}, realm.boss.bonus) });
        s.stats.bossKills++; life(s).bosses++;
        const rel = relicInfo(s, p);
        if (Math.random() < (run.dropMult || 1) * D.DROPS.bossItem * (rel.extraItem ? 1.3 : 1)) rollItem(s, p, realm.act, null, 'boss');
        if (Math.random() < (run.dropMult || 1) * D.DROPS.bossRelic) rollRelic(s, p, 'boss');
        plog(p, `${realm.boss.name} defeated!`, 'success'); cue('level_up', { semitones: -3 });
        run.bossDown = true;
        if (s.challenge && D.CHALLENGES[s.challenge]?.goal === realm.chain) completeChallenge(s);
    }
    // ── Rift Challenges ──
    function challengeLock(s, key) {
        const c = D.CHALLENGES[key]; if (!c) return 'No such challenge.';
        if (c.unlock.collapses && s.persist.collapses < c.unlock.collapses) return `Collapse the rift ${c.unlock.collapses} time${c.unlock.collapses > 1 ? 's' : ''} first.`;
        if (c.unlock.boss && !S.bossSlain(s, c.unlock.boss)) return `${S.chainGateText(c.unlock.boss)} first.`;
        return null;
    }
    function completeChallenge(s) {
        const key = s.challenge, c = D.CHALLENGES[key];
        const first = !s.persist.challenges[key];
        s.persist.challenges[key] = true;
        s.challenge = null;
        S.addLog(s, `⚑ Rift Challenge complete: ${c.name}! ${first ? `Permanent reward: ${c.rewardDesc}.` : 'Already earned, but well done.'} The restriction lifts.`, 'story');
        cue('project');
        while (s.parties.length < S.maxParties(s)) s.parties.push(S.makeParty(s, s.parties.length));
    }

    // ── Non-combat nodes ─────────────────────────────────────────────────────
    function rollChest(s, p, mult = 1) {
        const run = p.run, realm = D.REALMS[run.realm];
        const lm = lootMultFor(s, p, run) * mult * run.nextChestMult * (S.weather(s).chest || 1);
        run.nextChestMult = 1;
        let rolls = U.chance(0.4) ? 2 : 1;
        if (run.pressureLevel >= 3) rolls = Math.max(1, rolls - 1);
        const got = {};
        for (let i = 0; i < rolls; i++) {
            const d = U.weighted(realm.loot);
            const amt = d.resource === 'map_fragment' ? 1 : Math.max(1, Math.round(U.roll(d.amount) * lm));
            got[d.resource] = (got[d.resource] || 0) + amt;
        }
        for (const r of realm.rare || []) if (U.chance(r.chance)) { got[r.resource] = (got[r.resource] || 0) + Math.round(U.roll(r.amount) * lm); plog(p, `Rare find: ${U.titleCase(r.resource)}!`, 'rare'); }
        const g = Math.round(U.rand(4, 10) * realm.difficulty * lm * S.mods(s).gold * (run.pressureLevel >= 3 ? 0.7 : 1) * relicInfo(s, p).goldMult * (run.traitGold || 1));
        run.gold += g;
        for (const k in got) run.loot[k] = (run.loot[k] || 0) + got[k];
        fx(p, { type: 'chest', loot: got, gold: g });
        const rel = relicInfo(s, p);
        if (Math.random() < (run.dropMult || 1) * D.DROPS.chestItem * (rel.extraItem ? 1.5 : 1)) rollItem(s, p, realm.act, null, 'chest');
        if (Math.random() < (run.dropMult || 1) * D.DROPS.chestRelic) rollRelic(s, p, 'chest');
    }

    function triggerTrap(s, p, mult = 1) {
        const run = p.run;
        const alive = run.party.filter(u => u.hp > 0);
        const scouts = alive.filter(u => ['runebow', 'skyhunter', 'beastcaller', 'seer', 'tactician'].includes(u.job)).length;
        if (U.chance(0.2 + 0.25 * scouts)) { fx(p, { type: 'trap', disarmed: true }); plog(p, 'A trap is spotted and disarmed.'); return; }
        const t = U.pick(alive); if (!t) return;
        const realm = D.REALMS[run.realm];
        const dmg = Math.round(t.base.maxHp * U.rand(0.08, 0.16) * Math.sqrt(realm.power * D.tierMods(run.tier).dmgMult) * mult);
        t.hp -= dmg;
        fx(p, { type: 'trap', target: t.uid });
        fx(p, { type: 'dmg', target: t.uid, side: 'p', amount: dmg, kind: 'trap' });
        if (t.hp <= 0) { t.hp = 0; fx(p, { type: 'death', target: t.uid, side: 'p' }); plog(p, `${t.name} is knocked out by a trap!`, 'danger'); }
        if (!run.party.some(u => u.hp > 0)) wipe(s, p);
    }

    const RANDOM_OPPS = Object.keys(D.OPPORTUNITIES).filter(k => !D.OPPORTUNITIES[k].chain);
    function startOpportunity(s, p, node = {}) {
        const run = p.run;
        const evs = Object.keys(D.REALM_EVENTS).filter(k => D.REALM_EVENTS[k].realms.has(run.realm));
        const key = node.key || (evs.length && Math.random() < 0.5 ? 'rb:' + U.pick(evs) : U.pick(RANDOM_OPPS));
        const id = 'o' + Math.floor(s.time * 1000) + p.id;
        s.opportunities.push({ id, party: p.id, key, remaining: OPP_TIMER, total: OPP_TIMER, member: U.pick(run.party.filter(u => u.hp > 0))?.cid });
        run.phase = 'opportunity'; run.oppId = id;
        // A standing answer (set from the prompt) resolves it at once, without stopping the game.
        const always = s.settings.oppAlways?.[key];
        if (always !== undefined && oppDef(key)?.choices[always]) { resolveOpportunity(s, id, always, true, true); return; }
        cue('event');
        fx(p, { type: 'opportunity' });
    }
    function oppDef(key) { return key.startsWith('rb:') ? D.REALM_EVENTS[key.slice(3)] : D.OPPORTUNITIES[key]; }

    // standing: answered by a standing answer (counts as the player's own choice, but is logged as such).
    function resolveOpportunity(s, oppId, choiceIdx, auto = false, standing = false) {
        const i = s.opportunities.findIndex(o => o.id === oppId);
        if (i < 0) return;
        const o = s.opportunities[i];
        s.opportunities.splice(i, 1);
        const p = s.parties.find(q => q.id === o.party);
        if (!p || !p.run || p.run.oppId !== oppId) return;
        const def = oppDef(o.key);
        if (choiceIdx === undefined || choiceIdx === null) choiceIdx = (S.proj(s, 'p_scrying_pool') || S.up(s, 'c_instinct')) ? def.best : def.safe;
        const ch = def.choices[choiceIdx];
        if (!auto) { s.stats.opportunities++; life(s).opps++; }
        const who = charById(s, o.member);
        plog(p, `${def.title}: ${ch.label}${standing ? ' (standing answer)' : auto ? ' (auto)' : ''}.`, auto ? 'info' : 'success');
        const found = applyOppEffect(s, p, ch.effect, who) || {};
        if (ch.result) plog(p, ch.result.replace(/\{name\}/g, who?.name || 'someone').replace(/\{item\}/g, found.item || 'an item').replace(/\{relic\}/g, found.relic || 'a relic')
            .replace(/\b\d+ XP\b/g, 'XP').replace(/\b\d+ gold\b/g, 'gold'), 'info');
        const run = p.run;
        if (run && run.phase === 'opportunity') { run.phase = 'pause'; run.phaseT = 0.4; run.nodeIdx++; run.oppId = null; }
    }

    function applyOppEffect(s, p, eff, who) {
        const run = p.run; if (!run) return;
        const realm = D.REALMS[run.realm];
        if (eff.gamble) return applyOppEffect(s, p, U.chance(eff.gamble.p) ? eff.gamble.win : eff.gamble.lose, who);
        if (eff.check) {
            const ok = U.chance(checkChance(s, run, eff.check.tag));
            plog(p, ok ? 'Success!' : 'It goes wrong…', ok ? 'success' : 'warn');
            return applyOppEffect(s, p, ok ? eff.check.win : eff.check.lose, who);
        }
        if (eff.res) for (const k in eff.res) addRes(s, k, eff.res[k]);
        if (eff.extraCombat) insertNode(run, { type: 'combat', countMult: eff.extraCombat });
        if (eff.eliteFight || eff.battle) insertNode(run, { type: realm.fights?.elite?.length ? 'elite' : 'combat' });
        if (eff.nextChestMult) run.nextChestMult = eff.nextChestMult;
        if (eff.follow) {
            // Plant the follow-up a node or two ahead, before any boss.
            const end = run.nodes.length - (run.nodes[run.nodes.length - 1]?.type === 'boss' ? 1 : 0);
            const at = Math.min(end, run.nodeIdx + 2 + U.randInt(0, 1));
            run.nodes.splice(at, 0, { type: 'opportunity', key: eff.follow }); layoutNodes(run.nodes);
        }
        if (eff.chestMult) rollChest(s, p, eff.chestMult);
        if (eff.trap) triggerTrap(s, p, eff.trap);
        if (eff.healPct) for (const u of run.party) if (u.hp > 0) {
            const amt = Math.round(u.base.maxHp * eff.healPct);
            u.hp = U.clamp(u.hp + amt, 1, u.base.maxHp);
            fx(p, amt >= 0 ? { type: 'heal', target: u.uid, side: 'p', amount: amt } : { type: 'dmg', target: u.uid, side: 'p', amount: -amt, kind: 'trap' });
        }
        if (eff.gold) { const g = Math.round(eff.gold * (1 + 0.3 * (realm.difficulty - 1)) * D.tierMods(run.tier).lootMult); if (g > 0) { run.gold += g; fx(p, { type: 'chest', loot: {}, gold: g }); } else addRes(s, 'gold', Math.max(-s.resources.gold, g)); }
        if (eff.xp) for (const u of run.party) { const c = charById(s, u.cid); if (c) grantXp(s, run, c.id, eff.xp * 3 * (1 + 0.1 * (K.level(c) - 1))); }
        const found = {};
        if (eff.item) { const uid = rollItem(s, p, realm.act, eff.item, 'event'); found.item = C.items[s.items[uid].key].name; }
        if (eff.relic) { const rk = rollRelic(s, p, 'event', eff.relic); found.relic = rk ? C.relics[rk].name : 'a relic (sold, already owned)'; }
        if (eff.memberStatMods && who) { who.bonus = who.bonus || {}; for (const k in eff.memberStatMods) who.bonus[k] = (who.bonus[k] || 0) + eff.memberStatMods[k]; }
        if (eff.loseItem) { const st = S.stash(s); if (st.length) { const it = U.pick(st); delete s.items[it.uid]; plog(p, `Lost ${C.items[it.key].name}.`, 'warn'); } }
        return found;
    }
    // Party skill checks for puzzle/trap Opportunities.
    function checkChance(s, run, tag) {
        let n = 0;
        for (const u of run.party) {
            if (u.hp <= 0 || u.isSummon) continue;
            const c = charById(s, u.cid); if (!c) continue;
            const st = S.charStats(s, c);
            if (tag === 'mind' && st.mat > st.atk) n++;
            if (tag === 'nimble' && (st.eva >= 10 || K.ranged(c))) n++;
            if (tag === 'stout' && c.row === 'front') n++;
        }
        return Math.min(0.9, 0.4 + 0.15 * n);
    }
    function insertNode(run, node) { run.nodes.splice(run.nodeIdx + 1, 0, node); layoutNodes(run.nodes); }

    // ── Run update ───────────────────────────────────────────────────────────
    function walkSpeed(s, run) {
        const ms = mastery(s, run.realm).level;
        const early = D.REALMS[run.realm].act === 1 ? D.TRAIL.earlyWalk : 1;
        return BASE_WALK / S.mods(s).walk * early * (1 + 0.005 * (ms - 1)) * (1 + (run.travel || 0));
    }
    // A small find while walking: realm loot, a coin pouch, a potion, or a lure that draws a Rift Glint.
    function trailFind(s, p) {
        const run = p.run, realm = D.REALMS[run.realm];
        const kind = U.weighted(Object.entries(D.TRAIL_FINDS).map(([k, v]) => ({ k, weight: v.weight }))).k;
        const lm = lootMultFor(s, p, run), loot = {};
        let gold = 0;
        if (kind === 'forage') { const d = U.weighted(realm.loot); const n = Math.max(1, Math.round(U.roll(d.amount) * 0.5 * lm)); run.loot[d.resource] = (run.loot[d.resource] || 0) + n; loot[d.resource] = n; }
        else if (kind === 'coins') { gold = Math.max(1, Math.round(4 * realm.difficulty * lm * S.mods(s).gold)); run.gold += gold; }
        else if (kind === 'potion') { run.loot.health_potion = (run.loot.health_potion || 0) + 1; loot.health_potion = 1; }
        else if (!s.glint && s.nextGlintAt > s.time + 5) s.nextGlintAt = s.time + 1;
        else return;   // a lure with a glint already out finds nothing
        s.stats.trailFinds = (s.stats.trailFinds || 0) + 1;
        plog(p, D.TRAIL_FINDS[kind].text + (gold ? ` (+${U.fmt(gold)} gold)` : Object.keys(loot).length ? ` (${Object.entries(loot).map(([k, v]) => `${v} ${D.RESOURCES[k].name || U.titleCase(k)}`).join(', ')})` : '') + '.');
        if (gold || Object.keys(loot).length) fx(p, { type: 'chest', loot, gold });
    }
    function updateRun(s, p, dt) {
        const run = p.run;
        switch (run.phase) {
            case 'walk': {
                const node = run.nodes[run.nodeIdx];
                const target = node ? node.x - 20 : (run.nodes.length + 1) * NODE_GAP;
                run.pos = Math.min(target, run.pos + walkSpeed(s, run) * dt);
                if (Math.random() < D.TRAIL.rate * dt) trailFind(s, p);
                for (const u of run.party) if (u.hp > 0 && u.base.maxMp) u.mp = Math.min(u.base.maxMp, u.mp + u.base.maxMp * 0.03 * dt);
                if (run.pos >= target) {
                    if (!node) { if (run.delve) { nextFloor(s, p); break; } run.phase = 'return'; run.phaseT = 1.2; fx(p, { type: 'exit' }); break; }
                    enterNode(s, p, node);
                }
                break;
            }
            case 'combat': updateCombat(s, p, dt); break;
            case 'event': run.phaseT -= dt; if (run.phaseT <= 0) resolveEvent(s, p); break;
            case 'pause': run.phaseT -= dt; if (run.phaseT <= 0) { if (!run.party.some(u => u.hp > 0)) { wipe(s, p); return; } run.phase = 'walk'; } break;
            case 'opportunity': break;
            case 'return': run.phaseT -= dt; if (run.phaseT <= 0) completeRun(s, p); break;
        }
    }
    function enterNode(s, p, node) {
        const run = p.run;
        if (node.type === 'combat' || node.type === 'boss' || node.type === 'elite') startCombat(s, p, node);
        else if (node.type === 'opportunity') startOpportunity(s, p, node);
        else { run.phase = 'event'; run.phaseT = node.type === 'chest' ? 1.0 : 0.7; run.event = node.type; fx(p, { type: node.type === 'chest' ? 'chestOpen' : 'trapSpring' }); }
    }
    function resolveEvent(s, p) {
        const run = p.run;
        if (run.event === 'chest') rollChest(s, p);
        else if (run.event === 'trap') triggerTrap(s, p);
        if (p.status !== 'run') return;
        run.event = null; run.phase = 'pause'; run.phaseT = 0.3; run.nodeIdx++;
    }

    function bank(s, p, frac) {
        const run = p.run;
        const got = {};
        for (const k in run.loot) { const v = Math.floor(run.loot[k] * frac); if (v > 0) { addRes(s, k, v); got[k] = v; } }
        const g = Math.floor(run.gold * frac);
        addRes(s, 'gold', g);
        s.incomeLog.push({ t: s.time, g });
        p.stats.goldEarned += g;
        p.stats.lootLog.push({ t: s.time, g, loot: got });
        if (p.stats.lootLog.length > 40) p.stats.lootLog.shift();
        return { got, gold: g };
    }

    function completeRun(s, p) {
        const run = p.run;
        const realm = D.REALMS[run.realm];
        const res = bank(s, p, 1);
        const rs = realmStats(s, run.realm);
        rs.clears++;
        rs.maxTier = Math.max(rs.maxTier, run.tier);
        rs.maxPressure = Math.max(rs.maxPressure || 0, run.pressureLevel || 0);
        rs.unlockedTier = Math.min(S.maxTier(s), Math.max(rs.unlockedTier, run.tier + 1));
        const ms = mastery(s, run.realm);
        ms.xp += realm.difficulty * Math.sqrt(run.tier) * (S.proj(s, 'p_mastery_insight') ? 2 : 1) * (1 + run.pressure.bonus) * anchoredBonus(s, run.realm);
        while (ms.level < 99 && ms.xp >= masteryNeed(ms.level)) {
            ms.xp -= masteryNeed(ms.level); ms.level++; plog(p, `${realm.name} mastery ${ms.level}!`, 'success');
            const perk = D.MASTERY_PERKS.find(x => x.at === ms.level);
            if (perk) { S.addLog(s, `★ ${realm.name} mastery ${ms.level}: ${perk.name}. ${perk.desc}`, 'story'); cue('promote'); }
        }
        // Rift Pressure: beating a boss at your highest pressure opens the next one.
        if (run.bossDown && run.pressureLevel >= s.pressureUnlocked && s.pressureUnlocked < D.PRESSURE.length - 1) {
            s.pressureUnlocked = run.pressureLevel + 1;
            S.addLog(s, `Rift Pressure ${D.PRESSURE[s.pressureUnlocked].name} is now available. Higher pressure, richer rewards.`, 'project');
        }
        s.stats.runs++; p.stats.runs++; p.stats.wins++; life(s).runs++;
        growBonds(s, run.party.map(u => u.cid));
        const drank = Object.entries(run.potions).some(([k, v]) => k !== 'loot_elixir' && v > 0);
        bountyProgress(s, b => b.realm === run.realm && run.tier >= b.tier && (b.kind === 'clear' || (b.kind === 'boss' && run.bossDown) || (b.kind === 'careful' && !drank)));
        p.history.push(1); if (p.history.length > 20) p.history.shift();
        p.streak++;
        plog(p, `Run complete: +${U.fmt(res.gold)} gold${Object.keys(res.got).length ? ', ' + Object.entries(res.got).map(([k, v]) => `${U.fmt(v)} ${U.titleCase(k)}`).join(', ') : ''}.`, 'success');
        fx(p, { type: 'bank', gold: res.gold, loot: res.got });
        if (p.autoAdvance && S.proj(s, 'p_forward_march') && p.streak >= 5 && p.tier < rs.unlockedTier) { p.tier++; p.streak = 0; p.seenTiers[p.realm] = p.tier; plog(p, `Forward March! Advancing to Tier ${p.tier}.`, 'warn'); }
        p.run = null; p.status = 'resting';
        checkRealmUnlocks(s);
    }

    function wipe(s, p) {
        if (p.run?.delve) { endDelve(s, p, 'fell'); return; }
        const run = p.run;
        const res = bank(s, p, 0.5);
        realmStats(s, run.realm).wipes++;
        s.stats.wipes++; s.stats.runs++; p.stats.runs++; p.stats.wipes++;
        p.history.push(0); if (p.history.length > 20) p.history.shift();
        p.streak = 0;
        plog(p, `Party defeated! Salvaged half the loot (+${U.fmt(res.gold)} gold).`, 'danger');
        S.addLog(s, `${p.name} was defeated in ${D.REALMS[run.realm].name} (T${run.tier}).`, 'danger'); cue('party_down');
        fx(p, { type: 'wipe' });
        p.run = null; p.status = 'defeated';
        p.resumeAt = S.proj(s, 'p_field_medic') ? s.time + 30 : Infinity;
        if (p.autoAdvance && p.tier > 1 && S.proj(s, 'p_forward_march')) { p.tier--; plog(p, `Falling back to Tier ${p.tier}.`, 'warn'); }
    }
    function resumeParty(s, p, lowerTier = false) { if (p.status !== 'defeated') return; if (lowerTier && p.tier > 1) p.tier--; p.status = 'resting'; }

    function checkRealmUnlocks(s) {
        for (const key of D.REALM_ORDER) {
            if (s.unlockedRealms[key]) continue;
            const r = D.REALMS[key].requires;
            if (!r) continue;
            let ok = true;
            if (r.realm && realmStats(s, r.realm).clears < (r.clears || 1)) ok = false;
            if (r.project && !S.proj(s, r.project)) ok = false;
            if (ok) { s.unlockedRealms[key] = true; S.addLog(s, `★ New realm discovered: ${D.REALMS[key].name}.`, 'story'); cue('rift_travel'); }
        }
    }

    // ── Bounty Board ─────────────────────────────────────────────────────────
    function bountyText(b) {
        const R = b.realm && D.REALMS[b.realm]?.name, T = `Tier ${b.tier}+`;
        return { hunt: `Defeat ${b.need} foes in ${R} at ${T}`, clear: `Clear ${R} ${b.need} times at ${T}`, boss: `Slay the boss of ${R} at ${T}`,
            careful: `Clear ${R} at ${T} without drinking a potion`, delve: `Reach floor ${b.need} of the Deep Delve in one dive` }[b.kind];
    }
    function makeBounty(s, taken) {
        const realms = D.REALM_ORDER.filter(k => s.unlockedRealms[k] && (s.realmStats[k]?.clears || 0) > 0);
        if (!realms.length) return null;
        const kinds = Object.entries(D.BOUNTY_KINDS).filter(([k]) => k !== 'delve' || (delveUnlocked(s) && s.persist.delve.best >= 5)).map(([k, v]) => ({ k, weight: v.weight }));
        for (let tries = 0; tries < 12; tries++) {
            const kind = U.weighted(kinds).k, realm = U.pick(realms.slice(-6));
            if (kind === 'boss' && !D.REALMS[realm].boss) continue;
            const rs = realmStats(s, realm), top = Math.max(1, rs.maxTier || 1);
            const stretch = kind === 'clear' && rs.unlockedTier > top && U.chance(0.4);
            const b = { id: 'b' + Math.floor(s.time) + '_' + tries + '_' + U.randInt(0, 999), kind, realm: kind === 'delve' ? null : realm, tier: stretch ? top + 1 : top, have: 0, done: false };
            b.need = { hunt: 15 + 5 * top, clear: 3, boss: 1, careful: 1, delve: Math.max(5, s.persist.delve.best - 2) }[kind];
            const key = kind + ':' + b.realm;
            if (taken.has(key)) continue;
            taken.add(key);
            const K = D.BOUNTY_KINDS[kind], mins = K.gold + (stretch ? 3 : 0);
            b.reward = { gold: Math.max(D.BOUNTY.minGold, Math.round(incomeRate(s) * 60 * mins)), seals: K.seals + (stretch ? 1 : 0) };
            return b;
        }
        return null;
    }
    function rollBounties(s) {
        const taken = new Set(), list = [];
        for (let i = 0; i < D.BOUNTY.slots; i++) { const b = makeBounty(s, taken); if (b) list.push(b); }
        s.bounties = { list, refreshAt: s.time + D.BOUNTY.refresh };
    }
    function updateBounties(s) {
        if (!S.proj(s, 'p_bounty_board')) return;
        if (!s.bounties || s.time >= s.bounties.refreshAt || (!s.bounties.list.length && s.time >= (s.bounties.retryAt || 0))) { rollBounties(s); s.bounties.retryAt = s.time + 60; }
    }
    function bountyProgress(s, test, amount = 1, set = false) {
        if (!s.bounties) return;
        for (const b of s.bounties.list) {
            if (b.done || !test(b)) continue;
            b.have = set ? Math.max(b.have, amount) : b.have + amount;
            if (b.have >= b.need) {
                b.have = b.need; b.done = true;
                addRes(s, 'gold', b.reward.gold); s.seals = (s.seals || 0) + b.reward.seals; s.stats.bounties = (s.stats.bounties || 0) + 1;
                S.addLog(s, `✔ Bounty complete: ${bountyText(b)}. +${U.fmt(b.reward.gold)} gold, +${b.reward.seals} Seal${b.reward.seals > 1 ? 's' : ''}.`, 'project'); cue('project');
            }
        }
    }
    function bountyRerollCost(s) { return { gold: Math.max(D.BOUNTY.rerollMin, Math.round(incomeRate(s) * 60 * D.BOUNTY.rerollIncomeMin)) }; }

    // ── Goals: the "Next steps" card and the Projects teasers ────────────────
    // A building shows in the Camp once its project is done and its reveal totals are met (or it was seen).
    function buildingRevealed(s, k) {
        const b = D.BUILDINGS[k];
        if (b.unlock && !S.proj(s, b.unlock)) return false;
        if (S.bld(s, k) || !b.reveal || s.seenBuildings[k]) return true;
        return Object.entries(b.reveal).every(([r, v]) => (s.stats.lifetime[r] || 0) >= v);
    }
    // How far the stockpile is toward a cost, 0–1, decided by the scarcest resource. Also returns that
    // resource's "have/need" text for display.
    function costProgress(s, cost) {
        let f = 1, txt = '';
        for (const k in cost) { const r = (s.resources[k] || 0) / cost[k]; if (r < f) { f = r; txt = `${U.fmt(Math.floor(s.resources[k] || 0))}/${U.fmt(cost[k])} ${D.RESOURCES[k]?.name || U.titleCase(k)}`; } }
        return { frac: U.clamp(f, 0, 1), txt };
    }
    // Projects that haven't appeared yet, in PROJECTS order (roughly the order you reach them).
    // Projects that share a trigger share a hint, so each hint is listed once: [{ key, hint, cur, need }].
    function projectTeasers(s) {
        const out = [], seen = new Set();
        for (const k in D.PROJECTS) {
            const P = D.PROJECTS[k];
            if (s.projects[k] || !P.need || seen.has(P.hint)) continue;
            seen.add(P.hint);
            const [cur, need] = P.need(s);
            out.push({ key: k, hint: P.hint, cur: Math.min(cur, need), need });
        }
        return out;
    }
    // Up to n next steps for a newer player. Things you can do right now come first, then the
    // goals closest to done. Each: { key, text, frac (0–1 or null), progress (text or ''), tab, ready }.
    function goals(s, n = 3) {
        const out = [];
        // A defeated company with no Field Medic waits forever, which is easy to miss.
        for (const p of s.parties) if (p.status === 'defeated' && !isFinite(p.resumeAt))
            out.push({ key: 'wipe:' + p.id, text: `${p.name} was defeated. Press Resume on its lane (or Resume −1 tier).`, frac: 1, progress: '', tab: 'expeditions', ready: true, urgent: true });
        for (const k in s.projects) if (s.projects[k] === 'available') {
            const P = D.PROJECTS[k], ok = canAfford(s, P.cost), c = costProgress(s, P.cost);
            out.push({ key: 'proj:' + k, text: ok ? `Begin the ${P.name} project.` : `Save up for the ${P.name} project.`, frac: ok ? 1 : c.frac, progress: ok ? '' : c.txt, tab: 'projects', ready: ok, saving: !ok });
        }
        for (const k in D.BUILDINGS) {
            if (S.bld(s, k) || !buildingRevealed(s, k) || !D.BUILDINGS[k].first) continue;
            const cost = act.buildingCost(s, k), ok = canAfford(s, cost), c = costProgress(s, cost);
            out.push({ key: 'bld:' + k, text: ok ? `Build a ${D.BUILDINGS[k].name} in the Camp.` : `Save up for a ${D.BUILDINGS[k].name}.`, frac: ok ? 1 : c.frac, progress: ok ? '' : c.txt, tab: 'camp', ready: ok, saving: !ok });
        }
        // The next realm to discover (one per chain at most, earliest first).
        const chainsSeen = new Set();
        for (const k of D.REALM_ORDER) {
            const R = D.REALMS[k], r = R.requires;
            if (s.unlockedRealms[k] || !r || !r.realm || !s.unlockedRealms[r.realm] || chainsSeen.has(R.chain)) continue;
            chainsSeen.add(R.chain);
            const need = r.clears || 1, cur = Math.min(need, realmStats(s, r.realm).clears);
            const what = R.chain !== D.REALMS[r.realm].chain ? `the ${D.CHAINS[R.chain].name} chain` : 'a new realm';
            out.push({ key: 'realm:' + k, text: `Clear ${D.REALMS[r.realm].name}${need > 1 ? ` ${need}×` : ''} to discover ${what}.`, frac: cur / need, progress: need > 1 ? `${cur}/${need}` : '', tab: 'expeditions' });
        }
        for (const k in D.BUILDINGS) {
            const b = D.BUILDINGS[k];
            if (!b.reveal || buildingRevealed(s, k) || (b.unlock && !S.proj(s, b.unlock))) continue;
            const [res, need] = Object.entries(b.reveal)[0], cur = Math.min(need, Math.floor(s.stats.lifetime[res] || 0));
            out.push({ key: 'reveal:' + k, text: `Collect ${U.fmt(need)} ${(D.RESOURCES[res].name || U.titleCase(res))} to discover a new building.`, frac: cur / need, progress: `${U.fmt(cur)}/${U.fmt(need)}`, tab: 'camp' });
        }
        for (const t of projectTeasers(s).slice(0, 2)) out.push({ key: 'tease:' + t.key, text: `${t.hint} A new project will appear.`, frac: t.cur / t.need, progress: t.need > 1 ? `${U.fmt(t.cur)}/${U.fmt(t.need)}` : '', tab: 'projects' });
        // Order: a stuck company, up to two things you can do now, the next realm (the main path forward),
        // things you're saving up for, then the remaining goals by progress.
        const ready = out.filter(g => g.ready).sort((a, b) => (b.urgent ? 1 : 0) - (a.urgent ? 1 : 0)).slice(0, 2);
        const realm = out.find(g => g.key.startsWith('realm:'));
        const left = out.filter(g => !ready.includes(g) && g !== realm && !g.ready);
        const rest = left.sort((a, b) => (b.saving ? 1 : 0) - (a.saving ? 1 : 0) || b.frac - a.frac);
        return [...ready, ...(realm ? [realm] : []), ...rest].slice(0, n);
    }

    // ── Parties ──────────────────────────────────────────────────────────────
    function updateParty(s, p, dt) {
        if (p.status === 'run') { updateRun(s, p, dt); return; }
        if (p.status === 'defeated') {
            if (s.time >= p.resumeAt) { if (p.tier > 1) p.tier--; p.status = 'resting'; plog(p, 'Field medics patch the party up.'); }
            return;
        }
        const chk = canStart(s, p);
        if (chk.ok) (p.mode === 'delve' && delveUnlocked(s) ? startDelve : startRun)(s, p, chk.cost);
        else if (chk.reason === 'tired') { if (quartermaster(s, p, chk.tired, chk.cost)) return; p.status = 'resting'; }
        else p.status = chk.reason === 'busy' ? 'resting' : 'idle';
    }

    // ── Camp jobs ────────────────────────────────────────────────────────────
    function jobUnlocked(s, job) {
        const u = D.JOBS[job].unlock;
        if (!u) return true;
        if (u.startsWith('p_')) return S.proj(s, u);
        return S.bld(s, u) > 0;
    }

    // Stamina recovered per second at camp doing `job` (defaults to the adventurer's current job).
    function staminaRegen(s, c, job = c.work) {
        if (!jobUnlocked(s, job)) job = 'rest';
        const ft = (s.campFloors || {})[job] || 0;
        return STAMINA_REGEN * S.mods(s).stamina * (job === 'rest' ? 2 * (1 + 0.08 * ft) : 1) * (trait(c).regen || 1);
    }
    function updateCamp(s, dt) {
        const m = S.mods(s);
        let resting = 0;
        for (const c of s.roster) {
            if (isAway(s, c)) continue;
            resting++;
            let job = c.work;
            if (!jobUnlocked(s, job)) job = 'rest';
            const ft = (s.campFloors || {})[job] || 0;
            c.stamina = Math.min(S.STAMINA_MAX, c.stamina + staminaRegen(s, c, job) * dt);
            if (job === 'rest') continue;
            const L = S.skillLevel(c, job);
            const speed = (K.RACE_BONUS[c.race]?.jobMult || 1) * (1 + 0.03 * (L - 1)) * (trait(c).job || 1) * (1 + 0.05 * ft);
            let xpGain = 1.6 * dt * (K.RACE_BONUS[c.race]?.jobMult || 1);
            if (job === 'forage') {
                const y = m.forage * speed * dt;
                addRes(s, 'berries', 0.28 * y); addRes(s, 'moonbloom', 0.07 * y); addRes(s, 'wood', 0.12 * y);
            } else if (job === 'smith') {
                c._work = (c._work || 0) + dt * speed * m.smith;
                if (c._work >= 4) {
                    const ore = s.resources.iron_ore >= 2, hide = s.resources.hides >= 2;
                    const preferIron = (s.resources.iron || 0) <= (s.resources.leather || 0);
                    if (ore && (preferIron || !hide)) { s.resources.iron_ore -= 2; addRes(s, 'iron', 1); c._work -= 4; }
                    else if (hide) { s.resources.hides -= 2; addRes(s, 'leather', 1); c._work -= 4; }
                    else { c._work = 4; xpGain *= 0.25; }
                }
            } else if (job === 'alchemy') {
                const rk = pickBrew(s, c);
                if (rk) {
                    const rec = D.POTIONS[rk];
                    c._work = (c._work || 0) + dt * speed * m.brew;
                    c._brewing = rk;
                    if (c._work >= rec.time) { pay(s, rec.cost); addRes(s, rk, 1); c._work = 0; }
                } else { xpGain *= 0.25; c._brewing = null; }
            } else if (job === 'study') {
                const L2 = S.level(c);
                c.xp += (1.5 + 0.25 * L2) * dt * speed * m.study * m.xp;
            }
            c.skills[job] = (c.skills[job] || 0) + xpGain;
        }
        if (resting) s.stats.restSeconds += dt;
    }

    function pickBrew(s, c) {
        const L = S.skillLevel(c, 'alchemy');
        for (const k of Object.keys(D.POTIONS)) {
            const r = D.POTIONS[k];
            if (r.unlock && !S.proj(s, r.unlock)) continue;
            if (L < r.level) continue;
            if ((s.resources[k] || 0) >= (s.brewTargets[k] || 0)) continue;
            if (!canAfford(s, r.cost)) continue;
            // don't let two alchemists finish the same last potion: fine for a demo
            return k;
        }
        return null;
    }

    // ── Projects, glints, buffs, merchant ────────────────────────────────────
    // ── Projects, glints, buffs, merchant ────────────────────────────────────
    function updateProjects(s) {
        for (const k in D.PROJECTS) {
            if (s.projects[k]) continue;
            if (D.PROJECTS[k].trigger(s)) {
                s.projects[k] = 'available';
                S.addLog(s, `New project: ${D.PROJECTS[k].name}.`, 'project'); cue('notify');
            }
        }
    }

    function glintInterval(s) {
        const mult = (S.proj(s, 'p_glint_lure') ? 1.4 : 1) * (1 + 0.25 * S.up(s, 'c_glint') + 0.15 * S.up(s, 'b_chronicler')) * (S.ks(s, 'k_borrowed_time') ? 0.5 : 1) * S.metaMods(s).glint;
        return U.rand(75, 160) / mult;
    }

    function updateGlints(s, dt, realDt) {
        if (s.glint) {
            s.glint.remaining -= realDt;
            if (s.glint.remaining <= 0) s.glint = null;
            return;
        }
        if (s.time >= s.nextGlintAt) {
            const active = s.parties.filter(p => p.status === 'run');
            s.nextGlintAt = s.time + glintInterval(s);
            if (!active.length) return;
            const late = (s.persist.collapses || 0) > 0;
            const key = U.weighted(Object.entries(D.GLINTS).filter(([, v]) => late || !v.late).map(([k, v]) => ({ k, weight: v.weight }))).k;
            const life = S.proj(s, 'p_glint_lure') ? 18 : 12;
            cue('glint');
            s.glint = { key, party: U.pick(active).id, x: U.rand(0.45, 0.9), y: U.rand(0.2, 0.6), remaining: life, total: life };
        }
    }

    function clickGlint(s) {
        const g = s.glint; if (!g) return null;
        s.glint = null;
        s.stats.glints++;
        const def = D.GLINTS[g.key];
        let msg = def.name;
        if (g.key === 'frenzy' || g.key === 'haste') s.buffs.push({ key: g.key, until: s.time + def.duration, name: def.name });
        else if (g.key === 'windfall') {
            const gold = Math.max(40, Math.round(incomeRate(s) * 90));
            addRes(s, 'gold', gold); msg = `Windfall: +${U.fmt(gold)} gold`;
        } else if (g.key === 'second_wind') for (const c of s.roster) c.stamina = S.STAMINA_MAX;
        else if (g.key === 'relic') { const p = s.parties.find(q => q.id === g.party) || s.parties[0]; const k = rollRelic(s, p, 'boss'); msg = k ? `Relic Glint: ${C.relics[k].name}` : 'Relic Glint (a duplicate, sold)'; }
        else if (g.key === 'echo') { s.echoGlints = (s.echoGlints || 0) + 1; msg = `Echo Glint: +${s.echoGlints}% collapse value this run`; }
        S.addLog(s, `✦ Rift Glint: ${msg}!`, 'glint');
        return msg;
    }

    function incomeRate(s) {
        const win = 600;
        s.incomeLog = s.incomeLog.filter(e => e.t > s.time - win);
        const span = Math.min(win, Math.max(60, s.time - (s.incomeLog[0]?.t ?? s.time)));
        return s.incomeLog.reduce((a, e) => a + e.g, 0) / span;
    }

    function marketClosed(s) { return !!(s.challenge && D.CHALLENGES[s.challenge]?.malus.noMarket); }
    function updateMerchant(s) {
        if (!S.proj(s, 'p_merchant') || marketClosed(s)) return;
        for (const k in s.sellLimits) {
            const lim = s.sellLimits[k];
            if (lim === null || lim === undefined || lim < 0) continue;
            const over = Math.floor((s.resources[k] || 0) - lim);
            if (over > 0) sell(s, k, over);
        }
    }

    function sell(s, key, amt) {
        if (marketClosed(s)) return 0;
        amt = Math.min(Math.floor(s.resources[key] || 0), amt);
        if (amt <= 0) return 0;
        const price = D.RESOURCES[key].sell * S.mods(s).sell;
        s.resources[key] -= amt;
        const g = Math.floor(amt * price);
        addRes(s, 'gold', g);
        return g;
    }


    // ── Rift Weather ─────────────────────────────────────────────────────────
    function rollWeather(s, not) {
        const pool = Object.entries(D.WEATHER).filter(([k]) => k !== not).map(([k, w]) => ({ k, weight: w.weight }));
        return U.weighted(pool).k;
    }
    function updateWeather(s) {
        if (!s.weather) { s.weather = { key: 'clear', until: s.time + U.rand(300, 600), next: rollWeather(s, 'clear') }; return; }
        if (s.time < s.weather.until) return;
        const key = s.weather.next;
        s.weather = { key, until: s.time + U.rand(600, 900), next: rollWeather(s, key) };
        const w = D.WEATHER[key];
        if (key !== 'clear') { S.addLog(s, `☁ Rift weather: ${w.name}. ${w.desc}`, 'glint'); cue('notify'); }
    }

    // Weather Vane actions (building). Shared cooldown, measured in game time.
    function vaneCost(s) { const v = D.VANE; return { gold: Math.round(Math.max(v.min, incomeRate(s) * 60 * v.incomeMin) * Math.pow(0.9, Math.max(0, S.bld(s, 'weather_vane') - 1))) }; }
    function vaneReady(s) { return S.bld(s, 'weather_vane') > 0 && s.time >= (s.vaneAt || 0); }
    function vaneLock(s) {
        if (!S.bld(s, 'weather_vane')) return 'Build a Weather Vane first.';
        if (!s.weather) return 'No weather yet.';
        if (!vaneReady(s)) return `The vane is still settling (${U.fmtTime(s.vaneAt - s.time)}).`;
        if (!canAfford(s, vaneCost(s))) return `Needs ${U.fmt(vaneCost(s).gold)} gold.`;
        return null;
    }
    function vaneUse(s, how) {
        const e = vaneLock(s); if (e) return e;
        pay(s, vaneCost(s)); s.vaneAt = s.time + D.VANE.cooldown;
        if (how === 'hold') {
            const secs = D.VANE.holdSeconds + 60 * Math.max(0, S.bld(s, 'weather_vane') - 1);
            s.weather.until += secs;
            S.addLog(s, `☁ The vane holds the ${D.WEATHER[s.weather.key].name} for ${U.fmtTime(secs)} more.`, 'glint');
        } else {
            const key = s.weather.next;
            s.weather = { key, until: s.time + U.rand(600, 900), next: rollWeather(s, key) };
            S.addLog(s, `☁ The vane turns the winds: ${D.WEATHER[key].name}. ${D.WEATHER[key].desc}`, 'glint');
        }
        return null;
    }
    function updateAchievements(s) {
        const A = s.persist.achievements || (s.persist.achievements = {}), L = life(s);
        for (const k in D.ACHIEVEMENTS) {
            if (A[k]) continue;
            let ok = false; try { ok = D.ACHIEVEMENTS[k].test(s, L); } catch (e) { ok = false; }
            if (ok) { A[k] = Date.now(); S.addLog(s, `🏆 Achievement: ${D.ACHIEVEMENTS[k].name}! (+1% loot forever)`, 'rare'); cue('promote'); s.newAchievement = (s.newAchievement || 0) + 1; }
        }
    }
    // gold/hour history for the Stats chart: one sample per game minute, last 4 hours
    function sampleIncome(s) {
        const h = s.stats.goldHist || (s.stats.goldHist = []);
        if (h.length && s.time - h[h.length - 1].t < 60) return;
        h.push({ t: s.time, g: Math.round(incomeRate(s) * 3600) });
        if (h.length > 240) h.shift();
    }

    // Quartermaster's Ledger (collapse milestone): buys affordable projects, cheapest first.
    function updateLedger(s) {
        if (!s.settings.ledger || !D.milestone(s, 'm_ledger')) return;
        const avail = Object.keys(s.projects).filter(k => s.projects[k] === 'available' && canAfford(s, D.PROJECTS[k].cost))
            .sort((a, b) => (D.PROJECTS[a].cost.gold || 0) - (D.PROJECTS[b].cost.gold || 0));
        if (avail.length) act.buyProject(s, avail[0]);
    }

    // ── Main step ────────────────────────────────────────────────────────────
    let slowAcc = 0;
    function step(s, dt, realDt = dt) {
        s.time += dt;
        s.persist.totalPlaySeconds += dt;
        s.buffs = s.buffs.filter(b => b.until > s.time);
        for (const p of s.parties) updateParty(s, p, dt);
        updateCamp(s, dt);
        for (const o of s.opportunities.slice()) { o.remaining -= realDt; if (o.remaining <= 0) resolveOpportunity(s, o.id, null, true); }
        updateGlints(s, dt, realDt);
        slowAcc += dt;
        if (slowAcc >= 1) { slowAcc = 0; updateWeather(s); updateAchievements(s); sampleIncome(s); updateProjects(s); updateLedger(s); updateMerchant(s); checkRealmUnlocks(s); updateBounties(s); }
    }

    // ── Gear helpers ─────────────────────────────────────────────────────────
    function bestSmith(s) { return Math.max(1, ...s.roster.map(c => S.skillLevel(c, 'smith'))); }
    function recipeBlocker(s, key) {
        const r = D.RECIPES[key]; if (!r) return 'Not craftable.';
        const req = D.TIER_REQ[r.tier];
        if (S.bld(s, 'forge') < req.forge) return `Needs Forge level ${req.forge}.`;
        if (bestSmith(s) < req.smith) return `Needs a Smithing level ${req.smith} adventurer.`;
        return null;
    }
    function craftCost(s, key) { return discounted(s, D.RECIPES[key].cost); }
    function enchantCostFor(s, uid) { const it = s.items[uid]; return discounted(s, D.enchantCost(C.items[it.key], it.ench)); }
    function salvageValue(s, uid) {
        const it = s.items[uid], d = C.items[it.key];
        const rec = D.RECIPES[it.key];
        const out = {};
        if (rec) for (const k in rec.cost) out[k] = Math.floor(rec.cost[k] * 0.3);
        else out.gold = Math.round(40 * Math.pow(D.itemPower(d), 1.5) * ({ rare: 1, legendary: 2.5 }[d.rarity] || 1));
        for (let e = 0; e < it.ench; e++) { const c = D.enchantCost(d, e); for (const k in c) out[k] = (out[k] || 0) + Math.floor(c[k] * 0.4); }
        return out;
    }

    function affixTierOf(it) { return Math.max(1, ...(it.affixes || []).map(a => a.tier || 1), D.RECIPES[it.key]?.tier || 1); }
    function rerollCostFor(s, uid) { const it = s.items[uid]; return discounted(s, D.rerollCost(C.items[it.key], it.rerolls)); }
    function buyPrice(s, key) { const R = D.RESOURCES[key]; if (!R || !R.sell || R.potion || key === 'tome') return 0; return Math.ceil(R.sell * D.BUY_MULT / Math.sqrt(S.mods(s).sell)); }
    function contractCost(s, key) { const c = D.CONTRACTS[key]; return { gold: Math.max(c.min, Math.round(incomeRate(s) * 60 * c.incomeMin)) }; }

    // ── Player actions ───────────────────────────────────────────────────────
    const act = {
        chooseStartClass(s, job) {
            s.needsClass = false;
            if (s.roster.length !== 1 || S.level(s.roster[0]) > 1) return;
            const old = s.roster[0];
            for (const uid of Object.values(old.gear)) if (uid != null) delete s.items[uid];
            const c = S.makeCharacter(s, job, 'human'); c.name = old.name; c.id = old.id; c.look = old.look;
            s.roster[0] = c;
            const p = s.parties[0]; if (p.run) { p.run = null; p.status = 'resting'; }
        },
        // Hire Tavern applicant #idx. They join the first company with an open slot.
        recruit(s, idx) {
            if (s.roster.length >= S.rosterCap(s)) return 'Roster full: build more Tavern levels.';
            if (!Array.isArray(s.applicants)) S.rollApplicants(s);
            const ap = s.applicants[idx]; if (!ap) return 'That applicant has left.';
            const cost = discounted(s, S.recruitCost(s));
            if (!canAfford(s, cost)) return 'Not enough gold.';
            pay(s, cost);
            const c = S.makeCharacter(s, ap.job, ap.race);
            c.name = ap.name; c.trait = ap.trait; c.look = ap.look;
            c.work = jobUnlocked(s, 'forage') ? 'forage' : 'rest';
            s.roster.push(c);
            const others = s.applicants.filter((_, i) => i !== idx);
            s.applicants[idx] = S.rollApplicant(s, others.map(a => a.job), others.map(a => a.name));   // a new face takes the empty seat
            const p = s.parties.find(q => q.members.length < S.partyCap(s));
            if (p) p.members.push(c.id);
            S.addLog(s, `${c.name} the ${c.trait ? D.TRAITS[c.trait].name + ' ' : ''}${U.titleCase(c.race)} ${K.className(ap.job)} joins the camp${p ? ` and ${p.name}` : ''}.`, 'story');
            return { char: c, party: p || null };
        },
        setTactic(s, cid, i, field, value) {
            const c = charById(s, cid); if (!c || !S.proj(s, 'p_battle_plans')) return;
            c.tactics = c.tactics || [];
            if (field === 'add') { if (c.tactics.length < 5) c.tactics.push({ when: 'boss', do: 'focus_boss' }); return; }
            if (field === 'remove') { c.tactics.splice(i, 1); return; }
            if (field === 'up' && i > 0) { [c.tactics[i - 1], c.tactics[i]] = [c.tactics[i], c.tactics[i - 1]]; return; }
            if (c.tactics[i] && (field === 'when' || field === 'do')) c.tactics[i][field] = value;
        },
        buildFloor(s, section) {
            const sec = D.CAMP_SECTIONS[section]; if (!sec) return;
            if (sec.needs && !S.bld(s, sec.needs)) return `Build the ${D.BUILDINGS[sec.needs].name} first.`;
            s.campFloors = s.campFloors || {};
            const t = s.campFloors[section] || 0; if (t >= D.CAMP_TIERS.length) return 'Fully built.';
            const cost = D.campTierCost(section, t);
            if (!canAfford(s, cost)) return 'Cannot afford.';
            pay(s, cost); s.campFloors[section] = t + 1;
            S.addLog(s, `🔨 ${sec.name}: ${D.CAMP_TIERS[t].name} laid.`, 'story'); cue('build');
            return null;
        },
        tameBeast(s, key) {
            const b = D.BEASTS[key]; if (!b || !beastsUnlocked(s)) return 'Locked.';
            if (s.persist.beasts[key]) return 'Already tamed.';
            if (!canAfford(s, b.cost)) return 'Cannot afford.';
            pay(s, b.cost); s.persist.beasts[key] = { level: 1 };
            S.addLog(s, `🐾 Tamed a ${b.name}! Assign it to a company from its lane.`, 'story'); cue('promote');
            return null;
        },
        trainBeast(s, key) {
            const st = s.persist.beasts[key]; if (!st) return;
            if (st.level >= D.BEAST_MAX_LEVEL) return 'Max level.';
            const cost = D.beastTrainCost(D.BEASTS[key], st.level);
            if (!canAfford(s, cost)) return 'Cannot afford.';
            pay(s, cost); st.level++;
            return null;
        },
        assignBeast(s, partyId, key) {
            const p = s.parties.find(q => q.id === partyId); if (!p) return;
            const b = D.BEASTS[key]; if (!b || !s.persist.beasts[key]) return;
            p.beasts = p.beasts || {};
            for (const q of s.parties) if (q.beasts?.[b.kind] === key) q.beasts[b.kind] = null;
            p.beasts[b.kind] = key;
            return null;
        },
        unassignBeast(s, partyId, kind) { const p = s.parties.find(q => q.id === partyId); if (p?.beasts) p.beasts[kind] = null; },
        rerollApplicants(s) {
            const cost = discounted(s, D.APPLICANT_REROLL(s.applicantRerolls || 0));
            if (!canAfford(s, cost)) return 'Not enough gold.';
            pay(s, cost); s.applicantRerolls = (s.applicantRerolls || 0) + 1;
            S.rollApplicants(s);
            return null;
        },
        buildingCost(s, key) {
            const b = D.BUILDINGS[key]; const lv = S.bld(s, key);
            const c = {};
            for (const k in b.cost) c[k] = Math.ceil(b.cost[k] * Math.pow(k === 'gold' ? b.growth : (1 + (b.growth - 1) * 0.8), lv));
            return c;
        },
        buyBuilding(s, key) {
            const cost = act.buildingCost(s, key);
            if (!canAfford(s, cost)) return 'Cannot afford.';
            pay(s, cost);
            s.buildings[key] = S.bld(s, key) + 1;
            if (s.buildings[key] === 1) S.addLog(s, `${D.BUILDINGS[key].name} built.`, 'story');
            return null;
        },
        buyProject(s, key) {
            const p = D.PROJECTS[key];
            if (s.projects[key] !== 'available') return 'Unavailable.';
            if (!canAfford(s, p.cost)) return 'Cannot afford.';
            pay(s, p.cost);
            s.projects[key] = 'done';
            S.addLog(s, `✔ ${p.name}: ${p.log}`, 'project');
            while (s.parties.length < S.maxParties(s)) s.parties.push(S.makeParty(s, s.parties.length));
            checkRealmUnlocks(s);
            return null;
        },
        craft(s, key) {
            const b = recipeBlocker(s, key); if (b) return b;
            const cost = craftCost(s, key);
            if (!canAfford(s, cost)) return 'Not enough materials.';
            pay(s, cost);
            return S.makeItem(s, key, 0, D.RECIPES[key].tier);
        },
        // ── Gold & tome sinks ──
        rerollAffixes(s, uid) {
            const it = s.items[uid]; if (!it) return 'No such item.';
            if (S.bld(s, 'forge') < 1) return 'Needs a Forge.';
            const cost = rerollCostFor(s, uid);
            if (!canAfford(s, cost)) return 'Not enough gold.';
            pay(s, cost);
            const tier = affixTierOf(it);
            const inscribed = (it.affixes || []).filter(a => a.inscribed);
            it.affixes = S.rollGearAffixes(it.key, tier);
            if (!it.affixes.length) it.affixes.push(S.rollAffixLine(tier));      // a paid reroll always gives at least one line
            for (const a of inscribed) it.affixes.push(Object.assign(S.rollAffixLine(tier, it.affixes.map(x => x.stat)), { inscribed: true }));
            it.rerolls = (it.rerolls || 0) + 1;
            return null;
        },
        inscribe(s, uid) {
            const it = s.items[uid]; if (!it) return 'No such item.';
            if ((it.affixes || []).some(a => a.inscribed)) return 'Already inscribed.';
            if (!canAfford(s, D.INSCRIBE_COST)) return `Needs ${D.INSCRIBE_COST.tome} Arcane Tomes.`;
            pay(s, D.INSCRIBE_COST);
            it.affixes = it.affixes || [];
            it.affixes.push(Object.assign(S.rollAffixLine(affixTierOf(it), it.affixes.map(a => a.stat)), { inscribed: true }));
            return null;
        },
        buy(s, key, amt) {
            if (marketClosed(s)) return 'The Market is closed to you (Rift Challenge).';
            const price = buyPrice(s, key); if (!price) return 'Not for sale.';
            amt = Math.min(amt, Math.floor((s.resources.gold || 0) / price));
            if (amt <= 0) return 'Not enough gold.';
            s.resources.gold -= amt * price; s.resources[key] = (s.resources[key] || 0) + amt;
            return null;
        },
        hireContract(s, key) {
            const c = D.CONTRACTS[key]; if (!c) return;
            if (c.unlock && !S.proj(s, c.unlock)) return 'Locked.';
            if (S.buffActive(s, key)) return 'Already active.';
            const cost = contractCost(s, key);
            if (!canAfford(s, cost)) return 'Not enough gold.';
            pay(s, cost);
            s.buffs.push({ key, until: s.time + c.duration, name: c.name });
            S.addLog(s, `Contract signed: ${c.name} (${c.desc}).`, 'project');
            return null;
        },
        tomeInsight(s, cid) {
            const c = charById(s, cid); if (!c) return;
            const n = D.TOME_INSIGHT_COST(c.tomeSp || 0);
            if ((s.resources.tome || 0) < n) return `Needs ${n} Arcane Tomes.`;
            s.resources.tome -= n; c.tomeSp = (c.tomeSp || 0) + 1; K.autoSpend(c);
            return `${c.name} gains a skill point from the tomes.`;
        },
        tomeLore(s, realmKey) {
            if (!s.unlockedRealms[realmKey]) return 'Unknown realm.';
            if ((s.resources.tome || 0) < D.TOME_LORE_COST) return `Needs ${D.TOME_LORE_COST} Arcane Tomes.`;
            const ms = mastery(s, realmKey); if (ms.level >= 99) return 'Mastery maxed.';
            s.resources.tome -= D.TOME_LORE_COST; ms.level++;
            const perk = D.MASTERY_PERKS.find(x => x.at === ms.level);
            if (perk) S.addLog(s, `★ ${D.REALMS[realmKey].name} mastery ${ms.level}: ${perk.name}. ${perk.desc}`, 'story');
            return `${D.REALMS[realmKey].name} mastery ${ms.level}.${perk ? ` New perk: ${perk.name}.` : ''}`;
        },
        enchant(s, uid) {
            const it = s.items[uid]; if (!it) return 'No such item.';
            if (it.ench >= D.MAX_ENCHANT) return 'Already at +' + D.MAX_ENCHANT + '.';
            if (S.bld(s, 'forge') < 1) return 'Needs a Forge.';
            const cost = enchantCostFor(s, uid);
            if (!canAfford(s, cost)) return 'Not enough materials.';
            pay(s, cost); it.ench++;
            return null;
        },
        salvage(s, uid) {
            if (S.ownerOf(s, uid)) return 'Unequip it first.';
            const v = salvageValue(s, uid);
            for (const k in v) addRes(s, k, v[k]);
            delete s.items[uid];
            return null;
        },
        equip(s, cid, uid) {
            const c = charById(s, cid), it = s.items[uid]; if (!c || !it) return;
            if (!K.canEquip(c, it.key)) return 'This class can\'t use that.';
            // Gear can change any time: a run in progress keeps the stats it started with,
            // and the new gear applies from the next run.
            const owner = S.ownerOf(s, uid);
            if (owner) for (const sl in owner.gear) if (owner.gear[sl] === uid) owner.gear[sl] = null;
            c.gear[C.items[it.key].slot] = uid; it.new = false;
            return null;
        },
        unequip(s, cid, slot) { const c = charById(s, cid); if (c) c.gear[slot] = null; },
        // Returns the item names it equipped.
        equipBest(s, cid) {
            const c = charById(s, cid); if (!c) return [];
            const done = [];
            for (const slot of S.SLOTS) {
                const cur = c.gear[slot] != null ? s.items[c.gear[slot]] : null;
                let best = null, bestScore = K.itemScore(c, cur);
                for (const it of S.stash(s)) {
                    if (C.items[it.key].slot !== slot || !K.canEquip(c, it.key)) continue;
                    const sc = K.itemScore(c, it);
                    if (sc > bestScore + 0.01) { best = it; bestScore = sc; }
                }
                if (best && !act.equip(s, cid, best.uid)) done.push(C.items[best.key].name);
            }
            return done;
        },
        equipAll(s) { const out = []; for (const c of s.roster) for (const n of act.equipBest(s, c.id)) out.push(`${c.name}: ${n}`); return out; },
        readTome(s, cid) {
            const c = charById(s, cid); if (!c) return;
            if ((s.resources.tome || 0) < 1) return 'No tomes.';
            s.resources.tome--;
            const gain = 600 + 120 * K.level(c) * (1 + 0.02 * S.skillLevel(c, 'study'));
            const before = K.level(c);
            c.xp += gain;
            if (K.level(c) > before) onLevelUp(s, c, before);
            return `${c.name} studies the tome (+${U.fmt(gain)} XP).`;
        },
        // Switch a company between looping its realm and diving the Deep Delve.
        rerollBounties(s) {
            if (!S.proj(s, 'p_bounty_board')) return 'Build the Bounty Board first.';
            const c = bountyRerollCost(s); if (!canAfford(s, c)) return `Needs ${U.fmt(c.gold)} gold.`;
            pay(s, c); rollBounties(s); return null;
        },
        buySeal(s, key, slot) {
            const item = D.SEAL_SHOP[key]; if (!item) return 'Unknown.';
            if ((s.seals || 0) < item.cost) return `Needs ${item.cost} Bounty Seals.`;
            if (key === 'slot_cache') {
                if (!S.SLOTS.includes(slot)) return 'Pick a slot.';
                const act = Math.max(1, ...D.REALM_ORDER.filter(k => s.unlockedRealms[k]).map(k => D.REALMS[k].act));
                const w = D.RARITY_BY_ACT[act], rar = U.weighted(['uncommon', 'rare', 'legendary'].map(k => ({ k, weight: w[k] || 0 })).filter(x => x.weight)).k;
                const pool = Object.keys(C.items).filter(k => C.items[k].slot === slot && (C.items[k].rarity || 'common') === rar);
                if (!pool.length) return 'Nothing fits that slot right now.';
                s.seals -= item.cost;
                const uid = S.makeItem(s, U.pick(pool), 0, act), it = C.items[s.items[uid].key];
                S.addLog(s, `The Quartermaster's Crate holds ${it.name} (${rar}).`, rar === 'uncommon' ? 'info' : 'rare');
                return { item: `${it.name} (${rar})` };
            }
            s.seals -= item.cost;
            if (key === 'tomes') addRes(s, 'tome', 2);
            if (item.res) for (const k in item.res) addRes(s, k, item.res[k]);
            return { item: item.name };
        },
        setMutator(s, partyId, key, on) {
            const p = s.parties.find(q => q.id === partyId); if (!p || !D.MUTATORS[key]) return;
            if (s.pressureUnlocked < D.MUTATOR_UNLOCK) return `Mutators open with Rift Pressure ${D.PRESSURE[D.MUTATOR_UNLOCK].name.split(':')[0]}.`;
            p.mutators = Object.assign({}, p.mutators, { [key]: !!on });
            return null;
        },
        setMode(s, partyId, mode) {
            const p = s.parties.find(q => q.id === partyId); if (!p) return;
            if (mode === 'delve' && !delveUnlocked(s)) return 'The Deep Delve opens after your first collapse.';
            if (mode === 'delve' && s.parties.some(q => q !== p && q.mode === 'delve')) return 'Only one company can delve at a time.';
            p.mode = mode === 'delve' ? 'delve' : null;
            return null;
        },
        buyDelveUpgrade(s, key) {
            const u = D.DELVE_UPGRADES[key], P = s.persist.delve; if (!u) return 'Unknown upgrade.';
            const lv = P.upgrades[key] || 0; if (lv >= u.max) return 'Maxed.';
            const c = u.cost(lv); if (P.marks < c) return `Needs ${c} Delve Marks.`;
            P.marks -= c; P.upgrades[key] = lv + 1; return null;
        },
        buyCache(s, key) {
            const c = D.DELVE_CACHES[key], P = s.persist.delve; if (!c) return 'Unknown cache.';
            if (P.marks < c.cost) return `Needs ${c.cost} Delve Marks.`;
            P.marks -= c.cost;
            const act = Math.max(1, ...D.REALM_ORDER.filter(k => s.unlockedRealms[k]).map(k => D.REALMS[k].act));
            const uid = rollItem(s, s.parties[0], act, c.rarity, 'cache');
            return { item: C.items[s.items[uid].key].name };
        },
        empowerRelic(s, key) {
            const r = C.relics[key]; if (!r) return 'Unknown relic.';
            if (!D.relicEmpowerable(r)) return `${r.name} can't be empowered.`;
            const P = s.persist; P.relicLv = P.relicLv || {};
            const lv = P.relicLv[key] || 0; if (lv >= D.RELIC_EMPOWER.max) return 'Fully empowered.';
            const c = D.RELIC_EMPOWER.cost(lv); if (P.delve.marks < c) return `Needs ${c} Delve Marks.`;
            P.delve.marks -= c; P.relicLv[key] = lv + 1;
            S.addLog(s, `✦ ${r.name} is empowered to level ${lv + 1}.`, 'rare');
            return null;
        },
        // Pick a build for one of an adventurer's classes. Respecs at once (applies from the next run if away).
        setBuild(s, cid, job, key) {
            const c = charById(s, cid); if (!c) return 'No such adventurer.';
            if (!K.jobs(c).includes(job) || !K.builds(job).some(b => b.key === key)) return 'That build is not available.';
            if (K.buildOf(c, job)?.key === key) return null;
            const cost = D.respecCost(S.level(c));
            if (!canAfford(s, cost)) return `Changing build costs ${U.fmt(cost.gold)} gold.`;
            pay(s, cost);
            c.build = Object.assign({}, c.build, { [job]: key });
            K.respec(c);
            S.addLog(s, `${c.name} retrains as a ${K.className(job)}: ${K.buildOf(c, job).name}.`, 'info');
            return null;
        },
        promote(s, cid, to) { const c = charById(s, cid); if (!c) return; if (!K.promote(c, to)) return 'Cannot promote yet.'; S.addLog(s, `${c.name} promotes to ${K.className(to)}!`, 'story'); K.autoSpend(c); return null; },
        setAutoPromote(s, cid, to) { const c = charById(s, cid); if (c) { c.autoPromote = to || null; if (to && K.canPromote(c)) act.promote(s, cid, to); } },
        assign(s, charId, partyId) {
            const c = charById(s, charId); if (!c) return;
            const cur = partyOf(s, charId);
            // Roster changes can happen any time; they apply from each company's next run.
            const p = s.parties.find(q => q.id === partyId);
            if (cur) cur.members = cur.members.filter(id => id !== charId);
            if (p) { if (p.members.length >= S.partyCap(s)) { if (cur) cur.members.push(charId); return 'Party is full.'; } p.members.push(charId); }
            return null;
        },
        setRealm(s, partyId, realm) { const p = s.parties.find(q => q.id === partyId); if (p) { p.realm = realm; if (realm) p.tier = Math.min(p.tier, realmStats(s, realm).unlockedTier); p.streak = 0; } },
        setTier(s, partyId, tier) { const p = s.parties.find(q => q.id === partyId); if (!p || !p.realm) return; p.tier = U.clamp(tier, 1, realmStats(s, p.realm).unlockedTier); p.streak = 0; },
        setPressure(s, partyId, lvl) { const p = s.parties.find(q => q.id === partyId); if (p) p.pressure = U.clamp(lvl, 0, s.pressureUnlocked); },
        toggleRow(s, charId) { const c = charById(s, charId); if (c) c.row = c.row === 'front' ? 'back' : 'front'; },
        setJob(s, charId, job) { const c = charById(s, charId); if (c && jobUnlocked(s, job)) c.work = job; },
        equipRelic(s, partyId, key) {
            const p = s.parties.find(q => q.id === partyId); if (!p || !s.relics.includes(key)) return;
            if (p.status === 'run') return 'Change relics between runs.';
            for (const q of s.parties) { if (q.status === 'run' && q.relics.includes(key)) return `${q.name} is carrying it on a run.`; q.relics = q.relics.filter(k => k !== key); }
            if (p.relics.length >= S.relicSlots(s)) return 'No free relic slot.';
            p.relics.push(key); return null;
        },
        unequipRelic(s, partyId, key) { const p = s.parties.find(q => q.id === partyId); if (!p) return; if (p.status === 'run') return 'Change relics between runs.'; p.relics = p.relics.filter(k => k !== key); },
        retreat(s, partyId) {
            const p = s.parties.find(q => q.id === partyId);
            if (!p || p.status !== 'run') return;
            if (p.run.delve) { endDelve(s, p, 'retreat'); p.running = false; return; }
            const o = s.opportunities.find(o => o.party === p.id); if (o) s.opportunities.splice(s.opportunities.indexOf(o), 1);
            bank(s, p, 0.5); p.run = null; p.status = 'resting'; p.running = false; p.streak = 0;
            plog(p, 'Retreated. Half the loot salvaged.', 'warn');
        },
        sell, clickGlint, resolveOpportunity, resumeParty, vaneUse,
    };

    // ── Forecast: silent simulated runs on a throwaway copy of the state ─────
    // Opportunities take their auto choice; stamina is ignored. Returns null if the party is empty.
    function forecast(s, partyId, realm, tier, n = 30, budgetMs = 350) {
        const src = s.parties.find(q => q.id === partyId);
        if (!src || !src.members.length || !realm) return null;
        const was = fxEnabled; fxEnabled = false;
        const out = { runs: 0, wins: 0, gold: 0, time: 0, bosses: 0 };
        try {
            const c = JSON.parse(S.serialize(s));
            c.parties = c.parties.map(q => Object.assign(q, { fx: [], run: null }));
            c.opportunities = []; c.glint = null; c.log = []; c.incomeLog = [];
            const p = c.parties.find(q => q.id === partyId);
            p.realm = realm; p.tier = tier; p.log = [];
            c.unlockedRealms[realm] = true;
            const t0 = Date.now();
            while (out.runs < n && Date.now() - t0 < budgetMs) {
                for (const id of p.members) { const ch = charById(c, id); if (ch) ch.stamina = S.STAMINA_MAX; }
                const goldBefore = c.resources.gold, tStart = c.time;
                p.status = 'resting'; p.run = null;
                startRun(c, p, 0);
                let guard = 0;
                while (p.status === 'run' && guard++ < 20000) {
                    c.time += 0.1;
                    if (p.run.phase === 'opportunity') { const o = c.opportunities.find(x => x.id === p.run.oppId); if (o) resolveOpportunity(c, o.id, null, true); else { p.run.phase = 'pause'; p.run.nodeIdx++; } }
                    else updateRun(c, p, 0.1);
                }
                c.opportunities = [];
                out.runs++;
                if (p.status === 'resting') out.wins++;
                if (p.run?.bossDown || p.history[p.history.length - 1] === 1 && D.REALMS[realm].boss) out.bosses++;
                out.gold += c.resources.gold - goldBefore; out.time += c.time - tStart;
            }
        } finally { fxEnabled = was; }
        return out.runs ? { runs: out.runs, winRate: out.wins / out.runs, goldPerRun: out.gold / out.runs, secPerRun: out.time / out.runs } : null;
    }

    // ── Rift Collapse ────────────────────────────────────────────────────────
    // Parts of the collapse value (unrounded), shared by collapseValue and the UI tooltip.
    // Rift Pressure counts: each realm's depth grows 15% per pressure level you've cleared it at.
    const PRESSURE_VALUE = 0.15;
    const MASTERY_VALUE = 0.25;   // collapse value per realm mastery level above 1, summed over every realm
    function collapseBreakdown(s) {
        let base = 0, pressure = 0;
        for (const k in s.realmStats) {
            const rs = s.realmStats[k], d = (rs.maxTier || 0) * D.REALMS[k].difficulty;
            base += d; pressure += d * PRESSURE_VALUE * (rs.maxPressure || 0);
        }
        const bosses = Object.keys(s.persist.bestiary).filter(k => k.startsWith('boss_')).length;
        const gold = Math.log10(Math.max(1, s.stats.lifetime.gold || 0));
        const mult = S.metaMods(s).collapse * (1 + 0.01 * (s.echoGlints || 0));
        // Mastery is kept through collapses and keeps growing, so collapse value never fully runs out.
        let masteryLevels = 0;
        for (const k in s.persist.mastery) masteryLevels += Math.max(0, (s.persist.mastery[k].level || 1) - 1);
        return { depth: base / 3, pressure: pressure / 3, bosses: bosses * 4, bossCount: bosses, gold: gold * 1.5, lifetimeGold: s.stats.lifetime.gold || 0,
            mastery: masteryLevels * MASTERY_VALUE, masteryLevels, delve: (s.persist.delve?.best || 0) * D.DELVE.value, delveBest: s.persist.delve?.best || 0, mult };
    }
    function collapseValue(s) { const b = collapseBreakdown(s); return Math.floor((b.depth + b.pressure + b.bosses + b.gold + b.mastery + b.delve) * b.mult); }
    // Shard payout multiplier: Shard Echo, and Freefall (double shards for a few collapses after a sever).
    function shardMult(s) { return (1 + 0.25 * S.an(s, 'a_shard_echo')) * (s.persist.freefall > 0 ? 2 : 1); }
    // Cookie Clicker style: you only gain shards for beating your best-ever collapse value.
    function collapseGain(s) { return Math.floor(Math.max(0, collapseValue(s) - (s.persist.bestCollapseValue || 0)) * shardMult(s)); }
    // Adventurers that may survive a collapse or sever.
    function keepCap(P) { return S.rosterCap(S.newRun(P)) + ((P.anchor || {}).a_echo_veterans ? 1 : 0); }

    // Build the next run from the old one. Shared by collapse and sever (persist is already updated).
    // opts: { challenge, relic }
    function rebuildRun(s, keepIds, opts = {}) {
        const P = s.persist;
        const keep = S.up(s, 'c_memory') * 0.1;
        const keepAuto = S.up(s, 'c_automation') > 0;
        const veterans = S.an(s, 'a_echo_veterans') > 0;
        const ns = S.newRun(P);
        ns.settings = s.settings;
        if (opts.challenge && !challengeLock(s, opts.challenge)) ns.challenge = opts.challenge;
        // The chosen adventurers stay. They go back to their Tier 1 class unless Echo Veterans keeps their Tier 2 one.
        ns.nextCharId = s.nextCharId;
        const chosen = keepIds ? s.roster.filter(c => keepIds.includes(c.id)) : [];
        for (const old of (chosen.length ? chosen : s.roster).slice(0, keepCap(P))) {
            const c = S.makeCharacter(ns, old.origin || old.job, old.race);
            Object.assign(c, { id: old.id, name: old.name, look: old.look, xp: old.xp * keep, trait: old.trait });
            if (veterans && old.origin) { c.origin = old.origin; c.job = old.job; c.row = old.row; }
            if (old.build) c.build = Object.assign({}, old.build);   // keep their build picks
            K.respec(c);
            ns.roster.push(c);
        }
        const kept = new Set(ns.roster.map(c => c.id));
        for (const k in s.bonds || {}) { const [a, b] = k.split('-').map(Number); if (kept.has(a) && kept.has(b)) (ns.bonds = ns.bonds || {})[k] = s.bonds[k]; }
        if (keepAuto) for (const k of ['p_field_medic', 'p_forward_march', 'p_quartermaster']) if (s.projects[k] === 'done') ns.projects[k] = 'done';
        // Collapse milestones: a pocketed relic, and worn gravel paths.
        if (D.milestone(P, 'm_relic') && opts.relic && s.relics.includes(opts.relic)) ns.relics.push(opts.relic);
        if (D.milestone(P, 'm_gravel') && s.campFloors) { ns.campFloors = {}; for (const k in s.campFloors) if (s.campFloors[k] > 0) ns.campFloors[k] = 1; }
        ns.parties = [S.makeParty(ns, 0)];
        while (ns.parties.length < S.maxParties(ns)) ns.parties.push(S.makeParty(ns, ns.parties.length));
        ns.parties[0].members = ns.roster.slice(0, S.partyCap(ns)).map(c => c.id);
        ns.parties.forEach((q, i) => { if (s.parties[i]?.beasts) q.beasts = Object.assign({}, s.parties[i].beasts); });   // beasts stay with their banners
        ns.parties[0].realm = 'wild_frontiers';
        ns.stats.lifetime = {};
        return ns;
    }

    // keepIds: adventurers chosen to survive (up to keepCap). opts: { challenge, relic }.
    function collapse(s, keepIds = null, opts = {}) {
        const gain = collapseGain(s);
        const P = s.persist;
        P.riftShards += gain; P.lifetimeShards += gain; P.anchorShards = (P.anchorShards || 0) + gain; P.collapses++;
        P.bestCollapseValue = Math.max(P.bestCollapseValue || 0, collapseValue(s));
        if (P.freefall > 0) P.freefall--;
        const ns = rebuildRun(s, keepIds, opts);
        S.addLog(ns, `The rift collapses and re-forms. You gained ${gain} Rift Shards. (Collapse #${P.collapses})`, 'story');
        if (ns.challenge) S.addLog(ns, `⚑ Rift Challenge: ${D.CHALLENGES[ns.challenge].name}. ${D.CHALLENGES[ns.challenge].desc} Slay the ${D.CHAINS[D.CHALLENGES[ns.challenge].goal].name} chain's boss to complete it.`, 'warn');
        return ns;
    }
    // Self-Collapsing Rift (echo upgrade): collapse on its own once the value beats your best by the chosen %.
    function autoCollapseDue(s) {
        const P = s.persist, ac = P.autoCollapse;
        if (!S.an(s, 'a_auto_collapse') || !ac?.on || s.challenge || s.needsClass) return false;
        const best = P.bestCollapseValue || 0, v = collapseValue(s);
        return collapseGain(s) > 0 && v - best >= Math.max(1, best * (ac.pct || 0) / 100);
    }
    // Who an automatic collapse keeps: the highest-level adventurers.
    function autoKeepIds(s) { return s.roster.slice().sort((a, b) => b.xp - a.xp).slice(0, keepCap(s.persist)).map(c => c.id); }

    // Why a collapse-tree node can't be bought right now (null if it can). Ignores the shard cost.
    function nodeLock(s, key) {
        const u = D.COLLAPSE_UPGRADES[key];
        if (u.boss && !S.bossSlain(s, u.boss)) return `${S.chainGateText(u.boss)} first.`;
        const miss = (u.requires || []).filter(r => S.up(s, r) < 1);
        if (miss.length) return `Needs ${miss.map(r => D.COLLAPSE_UPGRADES[r].name).join(' and ')}.`;
        return null;
    }
    function buyCollapseUpgrade(s, key) {
        const u = D.COLLAPSE_UPGRADES[key];
        const lv = S.up(s, key);
        if (lv >= u.max) return 'Maxed.';
        const lock = nodeLock(s, key);
        if (lock) return lock;
        const cost = u.cost(lv);
        if (s.persist.riftShards < cost) return 'Not enough Rift Shards.';
        s.persist.riftShards -= cost;
        s.persist.upgrades[key] = lv + 1;
        // Start-of-run grants also pay out now, so buying mid-run isn't wasted until the next collapse.
        if (key === 'c_headstart') { s.resources.gold += 500; s.resources.wood += 100; s.resources.stone += 100; }
        if (key === 'c_barracks') { s.projects.p_second_company = 'done'; s.projects.p_squad_4 = 'done'; while (s.parties.length < S.maxParties(s)) s.parties.push(S.makeParty(s, s.parties.length)); }
        // Your first keystone attunes itself (and a second one fills the twin slot). Later ones wait for you to switch.
        if (u.kind === 'keystone' && !s.persist.keystone) attuneKeystone(s, key, true);
        else if (u.kind === 'keystone' && S.an(s, 'a_twin_keystone') && !s.persist.keystone2) attuneKeystone(s, key, true, 2);
        return null;
    }
    // Keystone switches allowed per run: once, or twice with the Fickle Attunement milestone.
    function swapsLeft(s) { return (D.milestone(s, 'm_swap') ? 2 : 1) - (s.keystoneSwaps || 0); }
    // Keystones are exclusive: one slot (two with Twin Keystone). Switching costs one of this run's swaps,
    // so you can't flip a keystone on for its upside and off before its downside bites.
    function attuneKeystone(s, key, free = false, slot = 1) {
        const P = s.persist, field = slot === 2 ? 'keystone2' : 'keystone';
        if (slot === 2 && !S.an(s, 'a_twin_keystone')) return 'Needs the Twin Keystone echo upgrade.';
        if (key && !(D.COLLAPSE_UPGRADES[key]?.kind === 'keystone' && S.up(s, key) > 0)) return 'You don\'t own that keystone.';
        if (P[field] === key) return null;
        const other = slot === 2 ? 'keystone' : 'keystone2';
        if (key && P[other] === key) return 'That keystone is already attuned in the other slot.';
        if (!free && P[field] && swapsLeft(s) <= 0) return 'No keystone switches left this run. Collapse to switch again.';
        if (!free && P[field]) s.keystoneSwaps = (s.keystoneSwaps || 0) + 1;
        P[field] = key;
        if (key === 'k_mercenary_crown') { s.projects.p_second_company = 'done'; s.projects.p_third_company = 'done'; while (s.parties.length < S.maxParties(s)) s.parties.push(S.makeParty(s, s.parties.length)); }
        return null;
    }

    // ── Sever the Anchor ─────────────────────────────────────────────────────
    function severGain(s) { return D.severGainFor(s.persist.anchorShards || 0); }
    // Shards needed for the next echo (for the UI).
    function nextEchoAt(s) { const g = severGain(s); return Math.ceil(100 * Math.pow((g + 1) / 3, 2)); }
    function severLock(s) {
        if (!S.bossSlain(s, 'chaos')) return 'Slay the Unraveling chain\'s boss first.';
        if ((s.persist.anchorShards || 0) < D.SEVER_MIN_SHARDS) return `Earn ${D.SEVER_MIN_SHARDS} Rift Shards since your last sever first (${s.persist.anchorShards || 0} so far).`;
        return null;
    }
    // Sites the next anchor may be dropped in: conquered chains, not the current one.
    function siteOptions(s) { return D.CHAIN_ORDER.filter(ch => D.ANCHOR_SITES[ch] && S.bossSlain(s, ch) && ch !== s.persist.site); }
    // Regular or bridge Scar nodes that can be carried through as a keepsake.
    function keepsakeOptions(s) { return Object.keys(s.persist.upgrades).filter(k => { const u = D.COLLAPSE_UPGRADES[k]; return u && S.up(s, k) > 0 && u.kind !== 'keystone' && u.kind !== 'deep'; }); }
    function scarSpent(s) {
        let n = 0;
        for (const k in s.persist.upgrades) { const u = D.COLLAPSE_UPGRADES[k]; if (u) for (let l = 0; l < s.persist.upgrades[k]; l++) n += u.cost(l); }
        return n;
    }
    // opts: { site, keepsake, keepIds }. Returns the new run state (or an error string).
    function sever(s, opts = {}) {
        const lock = severLock(s); if (lock) return lock;
        const sites = siteOptions(s);
        if (!sites.includes(opts.site)) return 'Choose where to drop the new anchor.';
        const P = s.persist, gain = severGain(s);
        const refund = Math.floor(scarSpent(s) * 0.15 * S.an(s, 'a_scar_memory'));
        const keepsake = keepsakeOptions(s).includes(opts.keepsake) ? opts.keepsake : null;
        const keptLv = keepsake ? S.up(s, keepsake) : 0;
        P.echoes += gain; P.lifetimeEchoes += gain; P.severs++;
        // The site you leave becomes an Old Anchorage.
        if (P.site) P.sites[P.site] = (P.sites[P.site] || 0) + 1;
        P.chronicle.unshift({ n: P.severs, site: opts.site, left: P.site, echoes: gain, shards: P.anchorShards, collapses: P.collapses, keepsake, at: Math.floor(P.totalPlaySeconds) });
        if (P.chronicle.length > 20) P.chronicle.length = 20;
        P.site = opts.site;
        P.riftShards = refund; P.anchorShards = 0; P.bestCollapseValue = 0;
        P.upgrades = keepsake ? { [keepsake]: keptLv } : {};
        P.keystone = null; P.keystone2 = null;
        P.freefall = D.FREEFALL_COLLAPSES;
        const ns = rebuildRun(s, opts.keepIds || null);
        S.addLog(ns, `⚓ You sever the anchor and drop it in the ${D.ANCHOR_SITES[opts.site].name}. +${gain} Anchor Echoes. The Scar fades${keepsake ? `, all but ${D.COLLAPSE_UPGRADES[keepsake].name}` : ''}.`, 'story');
        S.addLog(ns, `Freefall: your next ${D.FREEFALL_COLLAPSES} collapses pay double Rift Shards.`, 'project');
        return ns;
    }
    function buyAnchorUpgrade(s, key) {
        const u = D.ANCHOR_UPGRADES[key]; if (!u) return 'No such upgrade.';
        const lv = S.an(s, key);
        if (lv >= u.max) return 'Maxed.';
        const cost = u.cost(lv);
        if (s.persist.echoes < cost) return 'Not enough Anchor Echoes.';
        s.persist.echoes -= cost;
        s.persist.anchor[key] = lv + 1;
        // Grants that would otherwise wait for the next run.
        if (key === 'a_innate_tactics' && s.projects.p_battle_plans !== 'done') s.projects.p_battle_plans = 'done';
        if (key === 'a_fourth_company') while (s.parties.length < S.maxParties(s)) s.parties.push(S.makeParty(s, s.parties.length));
        return null;
    }

    return {
        NODE_GAP, ROUND, OPP_TIMER, step, act, setFx, canStart, runCost, realmStats, mastery, masteryNeed, charById, partyOf, isAway, invMap,
        jobUnlocked, canAfford, runOf, incomeRate, collapse, collapseGain, collapseValue, collapseBreakdown, buyCollapseUpgrade, nodeLock, attuneKeystone, swapsLeft, shardMult, keepCap,
        challengeLock, completeChallenge, marketClosed, autoCollapseDue, autoKeepIds, severGain, nextEchoAt, severLock, siteOptions, keepsakeOptions, scarSpent, sever, buyAnchorUpgrade, anchoredBonus, addRes, pickBrew, oppDef, relicInfo,
        bountyText, bountyRerollCost, bondsOf, bondBonus, vaneCost, vaneLock, supplies, goals, projectTeasers, buildingRevealed, masteryPerk, nextMasteryPerk, delveUnlocked, delveStartFloor, delveFloorRealm, delveTier, dvUp, relicLv, relicSets,
        forecast, staminaRegen, checkChance, beastsUnlocked, beastOf, packBonus, recipeBlocker, craftCost, enchantCostFor, salvageValue, rerollCostFor, buyPrice, contractCost, affixTierOf, bestSmith, discount, lootMultFor,
    };
})();
