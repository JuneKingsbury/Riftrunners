// Game state shape, global multipliers, characters & items, save/load.
var RR = globalThis.RR || (globalThis.RR = {});

RR.state = (function () {
    const D = RR.data, U = RR.util, K = RR.cls;
    const SAVE_KEY = 'riftrunners_save_v1';
    const VERSION = 2;               // 2: Riftbreakers classes/items/relics
    const BASE_SHARD_CAP = 12 * 3600;
    const STAMINA_MAX = 100;

    const RACES = {
        human:   { names: ['Cal', 'Finn', 'Hank', 'Otto', 'Hugh', 'Rex', 'Liam', 'Ada', 'Dee', 'Eve', 'Gail', 'Iris', 'Lena', 'Nora', 'Pia', 'Tara', 'Wren', 'Faye', 'Opal', 'Ruth', 'Kit', 'Quinn', 'Sage', 'Rowan', 'Ember', 'Jules', 'Ash'], bodies: 5, bonusText: '+5% combat XP' },
        nymph:   { names: ['Syvis', 'Sanev', 'Aimer', 'Venali', 'Bellas', 'Leena', 'Belanor', 'Nym', 'Ryul', 'Slyvar', 'Dilya', 'Amra'], bodies: 5, bonusText: '+15% max MP' },
        ferin:   { names: ['Puf', 'Pim', 'Rheh', 'Vrefa', 'Refe', 'Gemi', 'Kupi', 'Dhib', 'Stag', 'Kroh', 'Fif', 'Rhit', 'Gul'], bodies: 10, bonusText: '+5 CRIT' },
        kobalos: { names: ['Burm', 'Orm', 'Plio', 'Giox', 'Prigs', 'Gnert', 'Poshi', 'Tuil', 'Nols', 'Ong', 'Qunk', 'Greenie'], bodies: 5, bonusText: '+15% camp job speed' },
        bufos:   { names: ['Gilly', 'Sprout', 'Hopper', 'Clover', 'Lily', 'Moss', 'Pickle', 'Brook', 'Groda', 'Kaeru', 'Kikker', 'Pogo'], bodies: 5, bonusText: '+10% max HP' },
    };
    const SHIRT_COLORS = ['#c04040', '#4070c0', '#40a060', '#c0a040', '#9050c0', '#c07030', '#40a0a0', '#d0d0d0'];
    const SLOTS = ['weapon', 'armor', 'helmet', 'tool', 'boots', 'trinket'];

    function emptyResources() { const r = {}; for (const k of D.RESOURCE_ORDER) r[k] = 0; return r; }

    function newPersistent() {
        // Survives Rift Collapse.
        return { riftShards: 0, lifetimeShards: 0, collapses: 0, upgrades: {}, bestiary: {}, mastery: {}, timeShards: 0, totalPlaySeconds: 0, bestCollapseValue: 0, keystone: null, beasts: {}, achievements: {}, life: { runs: 0, bosses: 0, kills: 0, gold: 0, opps: 0 },
            // Rift Challenges completed (key → true). Kept through everything.
            challenges: {},
            // Sever the Anchor (second layer). anchorShards: shards earned since the last sever.
            echoes: 0, lifetimeEchoes: 0, severs: 0, anchorShards: 0, anchor: {}, keystone2: null,
            site: null, sites: {}, freefall: 0, chronicle: [], autoCollapse: { on: false, pct: 10 },
            // The Deep Delve: deepest floor ever, unspent Delve Marks, mark upgrades. relicLv: empowered relics.
            delve: { best: 0, marks: 0, lifetimeMarks: 0, dives: 0, upgrades: {} }, relicLv: {} };
    }

    function newRun(persist) {
        const up = persist.upgrades;
        const s = {
            version: VERSION,
            resources: emptyResources(),
            buildings: {}, projects: {},
            roster: [], nextCharId: 1, parties: [],
            items: {}, nextItemId: 1,          // uid -> { uid, key, ench, new }
            relics: [],                        // owned relic keys
            brewTargets: { health_potion: 10, mana_potion: 6, battle_tonic: 3, loot_elixir: 2 },
            sellLimits: {}, realmStats: {}, unlockedRealms: { wild_frontiers: true },
            pressureUnlocked: 0,
            buffs: [], glint: null, nextGlintAt: 45, opportunities: [], incomeLog: [], log: [], time: 0,
            stats: { runs: 0, wipes: 0, glints: 0, opportunities: 0, bossKills: 0, restSeconds: 0, kills: 0, lifetime: {} },
            persist,
            settings: (RR.state.current && RR.state.current.settings) || { speed: 1, compactLanes: false },
            seenBuildings: {},
        };
        const hs = up.c_headstart || 0;
        s.resources.gold = hs * 500; s.resources.wood = hs * 100; s.resources.stone = hs * 100;
        if (up.c_barracks) { s.projects.p_second_company = 'done'; s.projects.p_squad_4 = 'done'; }
        if (up.k_mercenary_crown && attunedIn(persist, 'k_mercenary_crown')) { s.projects.p_second_company = 'done'; s.projects.p_third_company = 'done'; }
        // Collapse milestones and echo upgrades that hand out a head start.
        if (D.milestone(persist, 'm_tavern')) s.projects.p_tavern_sign = 'done';
        if (D.milestone(persist, 'm_workshop')) { s.buildings.forge = 1; s.buildings.alchemy_lab = 1; }
        if ((persist.anchor || {}).a_innate_tactics) s.projects.p_battle_plans = 'done';
        return s;
    }

    function newGame(startClass = 'spellblade') {
        const persist = newPersistent();
        const s = newRun(persist);
        const hero = makeCharacter(s, startClass, 'human');
        s.roster.push(hero);
        s.parties.push(makeParty(s, 0));
        s.parties[0].members = [hero.id];
        s.parties[0].realm = 'wild_frontiers';
        s.needsClass = true;          // the game waits until the first class is chosen
        addLog(s, 'A rift tears open beside your campfire.', 'story');
        return s;
    }

    function makeParty(s, idx) {
        return {
            id: idx, name: ['First Company', 'Second Company', 'Third Company', 'Fourth Company'][idx] || `Company ${idx + 1}`,
            members: [], realm: null, tier: 1, autoAdvance: false, running: true, pressure: 0, relics: [],
            status: 'idle', run: null, history: [], streak: 0, seenTiers: {},
            stats: { runs: 0, wins: 0, wipes: 0, goldEarned: 0, since: s.time, lootLog: [] },
            log: [], fx: [], resumeAt: 0,
        };
    }

    // ── Items ────────────────────────────────────────────────────────────────
    // affixTier 0 = no affixes (starting kit); otherwise 1–4 (realm act or recipe tier).
    function makeItem(s, key, ench = 0, affixTier = 0) {
        const uid = s.nextItemId++;
        s.items[uid] = { uid, key, ench, new: true };
        if (affixTier) s.items[uid].affixes = rollGearAffixes(key, affixTier);
        return uid;
    }
    function rollAffixLine(tier, exclude = []) {
        const pool = Object.entries(D.GEAR_AFFIXES).filter(([k]) => !exclude.includes(k)).map(([k, a]) => ({ k, weight: a.weight }));
        const k = U.weighted(pool).k, a = D.GEAR_AFFIXES[k];
        const v = Math.max(a.min || 1, Math.round(a.base * tier * U.rand(0.6, 1.25) * 10) / 10);
        return { stat: k, v: a.min ? Math.round(v) : v, tier };
    }
    function rollGearAffixes(key, tier) {
        const rar = RR.content.items[key]?.rarity || 'common';
        const n = U.randInt(...D.AFFIX_COUNT[rar]);
        const out = [];
        for (let i = 0; i < n; i++) out.push(rollAffixLine(tier, out.map(a => a.stat)));
        return out;
    }
    function equippedSet(s) { const set = new Set(); for (const c of s.roster) for (const sl in c.gear) if (c.gear[sl] != null) set.add(c.gear[sl]); return set; }
    function stash(s) { const eq = equippedSet(s); return Object.values(s.items).filter(i => !eq.has(i.uid)); }
    function ownerOf(s, uid) { return s.roster.find(c => Object.values(c.gear).includes(uid)) || null; }

    function randomName(s, race, taken = []) {
        const r = RACES[race], used = new Set([...s.roster.map(c => c.name), ...taken]);
        let name = U.pick(r.names);
        for (let i = 0; i < 12 && used.has(name); i++) name = U.pick(r.names);
        return name;
    }
    function rollTrait() { return U.weighted(Object.entries(D.TRAITS).map(([k, t]) => ({ k, weight: t.weight }))).k; }
    // The Tavern's four applicants: random race, class (no repeats) and trait.
    const APPLICANT_COUNT = 4;
    function rollApplicant(s, takenJobs = [], takenNames = []) {
        const race = U.pick(Object.keys(RACES));
        const jobs = RR.cls.T1.filter(j => !takenJobs.includes(j));
        return { job: U.pick(jobs.length ? jobs : RR.cls.T1), race, name: randomName(s, race, takenNames), trait: rollTrait(), look: { body: U.randInt(1, RACES[race].bodies), hair: U.randInt(1, 26), shirt: U.randInt(1, 5), color: U.pick(SHIRT_COLORS) } };
    }
    function rollApplicants(s) {
        s.applicants = [];
        for (let i = 0; i < APPLICANT_COUNT; i++) s.applicants.push(rollApplicant(s, s.applicants.map(a => a.job), s.applicants.map(a => a.name)));
    }
    function makeCharacter(s, job, race) {
        race = race || U.pick(Object.keys(RACES));
        const r = RACES[race];
        const name = randomName(s, race);
        const c = {
            id: s.nextCharId++, name, race, job, origin: null,
            look: { body: U.randInt(1, r.bodies), hair: U.randInt(1, 26), shirt: U.randInt(1, 5), color: U.pick(SHIRT_COLORS) },
            xp: 0, learned: [], ranks: {}, loadout: {}, autoPromote: null, bonus: {},
            skills: { forage: 0, smith: 0, alchemy: 0, study: 0 }, work: 'rest', stamina: STAMINA_MAX,
            gear: { weapon: null, armor: null, helmet: null, tool: null, boots: null, trinket: null },
            row: K.FRONT.has(job) ? 'front' : 'back',
        };
        const sg = K.cls(job).startingGear || {};
        for (const sl of SLOTS) if (sg[sl] && RR.content.items[sg[sl]]) c.gear[sl] = makeItem(s, sg[sl]);
        for (const uid of Object.values(c.gear)) if (uid != null) s.items[uid].new = false;
        K.startingKit(c);
        return c;
    }

    // ── Multipliers from buildings / projects / collapse / buffs ─────────────
    function bld(s, key) { return s.buildings[key] || 0; }
    function up(s, key) { return s.persist.upgrades[key] || 0; }
    // ── Collapse tree helpers ──
    // A keystone only counts while it is the attuned one.
    function ks(s, key) { return attunedIn(s.persist, key) && up(s, key) > 0; }
    // Twin Keystone (an echo upgrade) opens a second keystone slot.
    function attunedIn(P, key) { return P.keystone === key || (P.keystone2 === key && !!(P.anchor || {}).a_twin_keystone); }
    // Echo upgrade level (Sever the Anchor).
    function an(s, key) { return (s.persist.anchor || {})[key] || 0; }
    // Highest tier a realm can reach: 15, or deeper with Rift Depths.
    function maxTier(s) { return D.MAX_TIER + 5 * an(s, 'a_rift_depths'); }
    // Has this chain's boss ever been slain? The bestiary keeps boss kills through collapses.
    // Chains without a boss (the Frontier) open by mastery instead: every realm in it at level 10.
    const GATE_MASTERY = 10;
    function chainHasBoss(chain) { return D.REALM_ORDER.some(r => D.REALMS[r].chain === chain && D.REALMS[r].boss); }
    function bossSlain(s, chain) {
        if (!chainHasBoss(chain)) return D.REALM_ORDER.filter(r => D.REALMS[r].chain === chain).every(r => (s.persist.mastery[r]?.level || 1) >= GATE_MASTERY);
        for (const k in s.persist.bestiary) if (k.startsWith('boss_') && D.REALMS[k.slice(5)]?.chain === chain) return true;
        return false;
    }
    // Player-facing wording for a chain's gate.
    function chainGateText(chain) {
        return chainHasBoss(chain) ? `Slay the ${D.CHAINS[chain].name} chain's boss` : `Reach ${D.CHAINS[chain].name} realm mastery ${GATE_MASTERY}`;
    }
    // Branches whose regular (non-keystone) nodes are all maxed.
    function resonance(s) {
        let n = 0;
        for (const ch of D.CHAIN_ORDER) {
            const nodes = Object.entries(D.COLLAPSE_UPGRADES).filter(([, u]) => u.branch === ch && !u.kind);
            if (nodes.length && nodes.every(([k, u]) => up(s, k) >= u.max)) n++;
        }
        return n;
    }
    // Multipliers from the newer tree nodes (the original upgrades stay inline in mods()).
    function treeMods(s) {
        const r = resonance(s), u = k => up(s, k);
        return {
            loot: (1 + 0.06 * u('c_dividend') + 0.05 * u('c_entropy') + 0.15 * u('b_runic_appraisal') + 0.1 * u('b_wild_paths') + D.RESONANCE.loot * r + 0.04 * u('d_crystal'))
                * (ks(s, 'k_prism_hoard') ? 1.6 : 1) * (ks(s, 'k_scholars_oath') ? 0.8 : 1) * (ks(s, 'k_rift_gambit') ? 1.5 : 1),
            gold: (1 + 0.05 * u('c_appraiser') + 0.06 * u('c_dividend') + 0.15 * u('b_mad_court') + 0.03 * u('d_kingdom'))
                * (ks(s, 'k_mercenary_crown') ? 0.8 : 1) * (ks(s, 'k_rift_gambit') ? 1.5 : 1),
            sell: (1 + 0.1 * u('c_appraiser') + 0.15 * u('b_mad_court')) * (ks(s, 'k_prism_hoard') ? 0.5 : 1),
            dmg: (1 + 0.05 * u('c_entropy') + 0.1 * u('b_grave_clock') + D.RESONANCE.dmg * r + 0.04 * u('d_shadow')) * (ks(s, 'k_glass_company') ? 1.6 : 1),
            mat: 1 + 0.05 * u('c_lucid') + 0.2 * u('b_spellblood'),
            mana: 1 + 0.2 * u('c_wellspring'),
            xp: (1 + 0.1 * u('c_lucid') + 0.05 * u('c_entropy') + 0.15 * u('b_runic_appraisal') + 0.04 * u('d_arcane'))
                * (ks(s, 'k_scholars_oath') ? 1.75 : 1) * (ks(s, 'k_overgrowth') ? 0.75 : 1),
            stamina: (1 + 0.3 * u('b_grave_clock')) * (ks(s, 'k_forced_march') ? 0.7 : 1) * (ks(s, 'k_rift_gambit') ? 0.6 : 1),
            walk: (1 - 0.1 * u('b_wild_paths')) * Math.pow(0.98, u('d_scouting')) * (ks(s, 'k_forced_march') ? 0.65 : 1) * (ks(s, 'k_rift_gambit') ? 1.2 : 1),
            jobs: (1 + 0.15 * u('c_greenthumb') + 0.04 * u('d_verdant')) * (ks(s, 'k_overgrowth') ? 1.75 : 1),
            gather: 1 + 0.25 * u('b_prospector'),     // foraging & smithing only
            carry: u('b_trail_rations') - (ks(s, 'k_glass_company') ? 2 : 0),
        };
    }
    // Multipliers from the layers above the Scar: Rift Challenges (the active one's restriction and every
    // completed one's reward), echo upgrades, Deep nodes that don't fit treeMods, and Anchor Sites.
    const META_KEYS = ['loot', 'gold', 'sell', 'dmg', 'mat', 'xp', 'stamina', 'walk', 'jobs', 'shardCap', 'glint', 'collapse', 'enemyHp', 'enemyAtk'];
    function metaMods(s) {
        const P = s.persist, m = { carry: 0, noCarry: false, noMarket: false, parties: 0 };
        for (const k of META_KEYS) m[k] = 1;
        const apply = o => { for (const k in o) { if (k === 'carry') m.carry += o[k]; else if (typeof o[k] === 'boolean') m[k] = m[k] || o[k]; else if (k === 'parties') m.parties = o[k]; else m[k] *= o[k]; } };
        for (const k in P.challenges || {}) if (D.CHALLENGES[k]) apply(D.CHALLENGES[k].reward);
        if (s.challenge && D.CHALLENGES[s.challenge]) apply(D.CHALLENGES[s.challenge].malus);
        const res = 0.1 * an(s, 'a_anchor_resonance') * (P.severs || 0);
        m.loot *= 1 + res; m.dmg *= 1 + res;
        if (P.site && D.ANCHOR_SITES[P.site]) apply(D.ANCHOR_SITES[P.site].boon);
        for (const ch in P.sites || {}) { const site = D.ANCHOR_SITES[ch]; if (site) for (const k in site.level) m[k] *= 1 + site.level[k] * P.sites[ch]; }
        // Deep nodes outside treeMods.
        m.shardCap *= 1 + 0.03 * up(s, 'd_void_pact');
        m.collapse *= 1 + 0.02 * up(s, 'd_chaos');
        return m;
    }
    function proj(s, key) { return s.projects[key] === 'done'; }
    function buffActive(s, key) { return s.buffs.some(b => b.key === key && b.until > s.time); }
    function bestiaryLootBonus(s) {
        let b = 0;
        for (const k in s.persist.bestiary) { const n = s.persist.bestiary[k]; if (n >= 10) b += 0.01; if (n >= 100) b += 0.02; if (n >= 1000) b += 0.03; }
        return b;
    }
    // Active Rift Weather, or {} ; chain-limited effects only count where they apply.
    function weather(s, chain) {
        const w = s.weather && D.WEATHER[s.weather.key];
        if (!w) return {};
        if (chain !== undefined && w.chains && !w.chains.includes(chain)) return {};
        return w;
    }
    function mods(s) {
        const w = weather(s);
        const g = w.chains ? {} : w;        // global parts only
        const t = treeMods(s), x = metaMods(s);
        return {
            loot: (1 + 0.01 * Object.keys(s.persist.achievements || {}).length) * (buffActive(s, 'scouts') ? 1.3 : 1) * (1 + 0.05 * bld(s, 'vault')) * (1 + 0.2 * up(s, 'c_loot')) * (1 + bestiaryLootBonus(s)) * (buffActive(s, 'frenzy') ? 3 : 1) * t.loot * x.loot,
            gold: (1 + 0.04 * bld(s, 'trading_post')) * (g.gold || 1) * t.gold * x.gold,
            sell: (1 + 0.05 * bld(s, 'trading_post')) * t.sell * x.sell,
            dmg: (1 + 0.15 * up(s, 'c_strength')) * (g.dmg || 1) * t.dmg * x.dmg,
            mat: (1 + 0.02 * bld(s, 'library') + 0.03 * bld(s, 'mana_well')) * t.mat * x.mat,
            manaRegen: (1 + 0.08 * bld(s, 'mana_well')) * (g.mana || 1) * t.mana,
            xp: (1 + 0.06 * bld(s, 'training_yard')) * (proj(s, 'p_veteran_drills') ? 1.3 : 1) * (buffActive(s, 'drill') ? 1.5 : 1) * (g.xp || 1) * t.xp * x.xp,
            stamina: (1 + 0.12 * bld(s, 'bunkhouse')) * (1 + 0.25 * up(s, 'c_stamina')) * t.stamina * x.stamina,
            walk: Math.pow(0.96, bld(s, 'gathering_circle')) * (1 - 0.1 * up(s, 'c_feet')) * (buffActive(s, 'haste') ? 0.5 : 1) * (buffActive(s, 'teamster') ? 0.7 : 1) * (g.walk || 1) * t.walk * x.walk,
            forage: (1 + 0.1 * bld(s, 'herb_garden')) * (w.forage || 1) * t.jobs * t.gather * x.jobs,
            smith: (1 + 0.1 * bld(s, 'forge')) * t.jobs * t.gather * x.jobs,
            brew: (1 + 0.1 * bld(s, 'alchemy_lab')) * t.jobs * x.jobs,
            study: (1 + 0.1 * bld(s, 'library')) * t.jobs * x.jobs,
            carry: x.noCarry ? 0 : Math.max(0, 3 + Math.floor(bld(s, 'alchemy_lab') / 3) + t.carry + x.carry),
        };
    }
    function rosterCap(s) { return 2 + bld(s, 'tavern'); }
    function partyCap(s) { return proj(s, 'p_squad_5') ? 5 : proj(s, 'p_squad_4') ? 4 : 3; }
    function maxParties(s) {
        if (s.challenge && D.CHALLENGES[s.challenge]?.malus.parties) return D.CHALLENGES[s.challenge].malus.parties;
        const third = proj(s, 'p_third_company');
        return 1 + (proj(s, 'p_second_company') ? 1 : 0) + (third ? 1 : 0) + (third && an(s, 'a_fourth_company') ? 1 : 0);
    }
    function relicSlots(s) { return 2 + (proj(s, 'p_relic_rack') ? 1 : 0); }
    function shardCap(s) { return BASE_SHARD_CAP * (1 + 0.5 * up(s, 'c_timesiphon')) * (ks(s, 'k_borrowed_time') ? 2 : 1) * metaMods(s).shardCap; }
    function recruitCost(s) { const n = s.roster.length; return { gold: Math.floor(25 * Math.pow(2.1, n - 1)) }; }

    function level(c) { return U.levelFromXp(c.xp); }
    function skillLevel(c, key) { return U.levelFromXp(c.skills[key] || 0); }
    // Stats for display/combat, including camp-wide MAT bonuses.
    function charStats(s, c, extra) {
        const mods2 = Object.assign({}, c.bonus || {});
        if (extra) for (const k in extra) mods2[k] = (mods2[k] || 0) + extra[k];
        const st = K.stats(c, s.items, mods2);
        st.mat *= mods(s).mat;
        st.lootFind = 0.005 * (skillLevel(c, 'forage') - 1) + (st.lootPct || 0) / 100;
        return st;
    }

    function addLog(s, text, type = 'info') { s.log.unshift({ t: s.time, text, type }); if (s.log.length > 300) s.log.length = 300; }

    // ── Save / load ──────────────────────────────────────────────────────────
    function serialize(s) {
        const copy = Object.assign({}, s);
        copy.parties = s.parties.map(p => Object.assign({}, p, { fx: [], run: p.run ? Object.assign({}, p.run, { battle: null }) : null }));
        copy.savedAt = Date.now();
        return JSON.stringify(copy);
    }
    function save(s) { try { localStorage.setItem(SAVE_KEY, serialize(s)); return true; } catch (e) { console.warn('save failed', e); return false; } }
    function load() {
        try {
            const raw = localStorage.getItem(SAVE_KEY);
            if (!raw) return null;
            return hydrate(JSON.parse(raw));
        } catch (e) { console.warn('load failed', e); return null; }
    }
    function hydrate(obj) {
        if ((obj.version || 1) < VERSION) {
            // Pre-Riftbreakers save: the roster/gear model changed completely. Start over but keep
            // Time Shards, settings and lifetime collapse progress.
            const s = newGame();
            s.persist.timeShards = obj.persist?.timeShards || 0;
            s.persist.totalPlaySeconds = obj.persist?.totalPlaySeconds || 0;
            s.settings = Object.assign(s.settings, obj.settings || {});
            s._migrated = true;
            return s;
        }
        const base = newRun(Object.assign(newPersistent(), obj.persist || {}));
        const s = Object.assign(base, obj);
        s.persist = Object.assign(newPersistent(), obj.persist || {});
        s.persist.life = Object.assign(newPersistent().life, s.persist.life || {});
        s.persist.delve = Object.assign(newPersistent().delve, s.persist.delve || {});
        // Saves from before Sever the Anchor: every shard so far counts toward the first sever.
        if (obj.persist && obj.persist.anchorShards === undefined) s.persist.anchorShards = s.persist.lifetimeShards || 0;
        if (s.keystoneSwapped && s.keystoneSwaps === undefined) s.keystoneSwaps = 1;
        s.resources = Object.assign(emptyResources(), obj.resources || {});
        s.stats = Object.assign(base.stats, obj.stats || {});
        for (const p of s.parties) {
            p.fx = []; p.log = p.log || []; p.relics = p.relics || []; p.pressure = p.pressure || 0;
            // A saved mid-run battle isn't restored: the party regroups and starts a fresh run.
            if (p.run) { p.run = null; p.status = 'resting'; }
        }
        s.opportunities = [];
        // Skill builds are no longer a choice: spend any banked SP along the default build.
        for (const c of s.roster) { delete c.autoSpend; delete c.builds; RR.cls.autoSpend(c); RR.cls.autoLoadout(c); }
        return s;
    }
    function exportSave(s) { return btoa(unescape(encodeURIComponent(serialize(s)))); }
    function importSave(str) { return hydrate(JSON.parse(decodeURIComponent(escape(atob(str.trim()))))); }
    function wipeSave() { localStorage.removeItem(SAVE_KEY); }

    return {
        SAVE_KEY, STAMINA_MAX, RACES, SLOTS, APPLICANT_COUNT, rollApplicant, rollApplicants, rollTrait, newGame, newRun, newPersistent, makeCharacter, makeParty, makeItem, rollGearAffixes, rollAffixLine, stash, ownerOf, equippedSet,
        mods, weather, rosterCap, partyCap, maxParties, relicSlots, shardCap, recruitCost, level, skillLevel, charStats, addLog,
        serialize, save, load, exportSave, importSave, wipeSave, bld, up, ks, an, attunedIn, maxTier, metaMods, treeMods, bossSlain, chainGateText, resonance, proj, buffActive, current: null,
    };
})();
