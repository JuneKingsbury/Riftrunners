// Characters built on Riftbreakers' class system (js/content.js, generated):
// 10 Tier 1 classes that promote into two Tier 2 classes each, skill points spent on a
// learnable tree (ranks I–III), and a loadout of one reaction / support / movement skill.
// Items are Riftbreakers' 241 items as instances with enchant levels.
var RR = globalThis.RR || (globalThis.RR = {});

RR.cls = (function () {
    const C = RR.content, U = RR.util;
    const MAX_RANK = 3;
    const PROMOTION_LEVEL = 15;
    const T1 = Object.keys(C.classes).filter(k => C.classes[k].tier === 1);
    // Display order follows Riftbreakers' unlock order.
    const T1_ORDER = ['warden', 'evoker', 'runebow', 'spellblade', 'stoneshaper', 'seer', 'illusionist', 'gravecaller', 'alchemist', 'warlord'].filter(k => T1.includes(k));

    // Front-liners by default; everyone else starts in the back row.
    const FRONT = new Set(['warden', 'spellblade', 'stoneshaper', 'warlord', 'paladin', 'bastion', 'battlemage', 'marshal', 'tactician', 'earthshaker', 'beastcaller', 'gravewarden']);
    const RANGED_WEAPON = new Set(['bow', 'crossbow', 'magic']);

    function cls(key) { return C.classes[key]; }
    function className(key) { return C.classes[key]?.name || U.titleCase(key); }
    function ability(key) {
        const [base, r] = String(key).split('@');
        const a = C.abilities[base]; if (!a) return null;
        const rank = +r || 1;
        if (rank === 1) return a;
        // Riftbreakers rankedEntry: +20% power/rank, −15% MP/rank, +10% trigger chance, +1 status turn at III.
        const step = rank - 1;
        const o = Object.assign({}, a, { name: `${a.name} ${['', 'I', 'II', 'III'][rank]}`, rank });
        if (a.basePower) o.basePower = Math.round(a.basePower * (1 + 0.2 * step) * 100) / 100;
        if (a.mpCost) o.mpCost = Math.max(1, Math.round(a.mpCost * (1 - 0.15 * step)));
        if (a.chance != null) o.chance = Math.min(1, a.chance + 0.1 * step);
        if (a.applyStatus && a.statusDuration && rank === MAX_RANK && a.applyStatus !== 'doom') o.statusDuration = a.statusDuration + 1;
        if (a.buffs) o.buffs = a.buffs.map(b => Object.assign({}, b, { value: Math.round(b.value * (1 + 0.25 * step)) || b.value }));
        return o;
    }
    function slotOf(key) { const a = C.abilities[String(key).split('@')[0]]; return a?.slot || 'action'; }
    function upgradeable(key) { return ['action', 'reaction'].includes(slotOf(key)) && key !== 'attack'; }
    // Riftbreakers text written for a grid, rewritten for how Riftrunners actually plays it.
    const DESC = {
        displacement: 'You were never quite where they struck. When hit, you may slip away: the next physical attack against you misses.',
        phase_shift: 'When hit, you may slip through a rift: the next physical attack against you misses.',
        reposition: 'Swap rows with an ally, pulling them out of danger or into the fight.',
        mirror_image: 'Conjures a copy of yourself. Enemies would rather strike the copy, which breaks after a few hits.',
        hall_of_mirrors: 'Conjures two copies of yourself at once. Enemies would rather strike them than you.',
        earthen_footing: 'The earth answers you. You deal 15% more damage.',
        relic_high_ground: 'You deal 15% more damage.',
        first_aid: 'Bind a wound with field dressings. Heals an ally or yourself, and needs no MP.',
        consecrate: 'Hallows the ground in a burst of light that sears the target and every enemy beside them.',
        corpse_burst: 'Detonates a knocked-out enemy, damaging up to two enemies. The body is used up.',
        bone_ward: 'Builds a barricade of bone from a knocked-out enemy. Up to three allies gain Protect for {turns}. The body is used up.',
        lingering_spite: 'When you are knocked out, your spite bursts out and hurts up to three enemies.',
        starfall: 'A volley of conjured arrows arcs into the sky and falls like stars. Hits the target and every enemy beside them.',
        take_root: 'Stand your ground and draw strength from the soil: heal 6% of max HP at the end of each of your turns.',
        momentum: 'Every step builds power: your first action in each fight deals +30% damage.',
        pilgrim_step: 'Walking the path purifies the walker: at the start of each of your turns, a 30% chance to shed your harmful statuses.',
        omen_step: 'Your arrival is an ill omen. At the start of each fight, every enemy\'s speed gauge falls back, delaying their first turn.',
        quake_step: 'Stamp the earth as you arrive. At the start of each fight, two enemies are slowed for 2 turns.',
        restorative_step: 'Each step takes you where the blow will not land. Heal 8% of max HP at the start of each fight.',
        hallowed_step: 'Your path is blessed. At the start of each fight, allies in your row heal 8% of their max HP.',
        mana_stride: 'Draw ambient mana from the ground you cross. Restore 10% of your max MP at the start of each fight.',
        sentinel_step: 'Take up a guarding position. At the start of each fight, you and allies in your row gain DEF +4 for 2 turns.',
        mirage_step: 'You leave an afterimage behind. At the start of each fight, EVA +15 for 2 turns.',
        vanguard_step: 'Advance with your guard up. At the start of each fight, DEF +2 for 2 turns.',
    };
    const CLASS_DESC = {
        spellblade: 'A warrior who carves runes and hexes into their blade. The Spellblade fights in the front row, cursing enemies to sap their strength, speed and magic. Tougher and faster than a pure mage.',
        runebow: 'An archer who inscribes runes onto arrows to strike from afar. The Runebow mixes plain arrows with conjured magic shots, and sharp eyes help the company spot and disarm traps.',
        alchemist: 'Not a mage at all: an alchemist whose flasks splash friend and foe alike (a splash also catches one unit on the other side). Heals, acid, smoke and quicksilver need no MP.',
    };
    const RELIC_DESC = {
        lucky_coin: 'Forge and Tavern gold costs are 20% lower.',
        trophy_belt: 'Items drop 50% more often for this company.',
        gamblers_crown: 'Items drop 50% more often and battles pay 25% more gold, but Forge and Tavern gold costs are 30% higher.',
        swift_boots: 'The company walks 5% faster between encounters.',
        hunters_perch: 'Every member deals 15% more damage.',
    };
    // Movement skills: there's no grid, so they either fire at the start of each fight or speed up travel.
    function travelPct(a) { if (!a || a.slot !== 'movement' || a.onMove || a.momentumPct || a.rootedHealPct) return 0; return 5 * Math.max(1, (a.moveBonus || 0) + (a.climbBonus || 0) / 2 + (a.ignoreTerrainCost ? 1 : 0) + (a.passThroughUnits ? 1 : 0) + (a.ignoreClimb ? 1 : 0)); }
    function sanitize(t) {
        return t.replace(/,? if (they are|the shooter is) in range/g, '').replace(/,? if they are within \d+ tiles/g, '').replace(/ up to \d+ tiles away/g, '')
            .replace(/ within \d+ tiles/g, '').replace(/an adjacent attacker/g, 'an attacker').replace(/an adjacent ally/g, 'an ally in your row').replace(/adjacent allies/g, 'allies in your row')
            .replace(/adjacent enemies/g, 'nearby enemies').replace(/\badjacent\b/g, 'nearby').replace(/, over any cover/g, '');
    }
    function baseText(a) {
        const key = a._key;
        if (key && DESC[key]) return DESC[key];
        if (a.slot === 'movement') {
            const pct = travelPct(a);
            const flavour = (a.desc || '').split('. ')[0];
            const keep = flavour && !/move|tile|elevation|climb|pass through|ledge|terrain/i.test(flavour) ? flavour.replace(/\.$/, '') + '. ' : '';
            return `${keep}The company walks ${pct}% faster between encounters (the best traveller counts).`;
        }
        return sanitize(a.desc || '');
    }
    function classDesc(key) { return CLASS_DESC[key] || C.classes[key]?.desc || ''; }
    function relicDesc(key) { return RELIC_DESC[key] || C.relics[key]?.desc || ''; }
    for (const k in C.abilities) C.abilities[k]._key = k;
    function fillDesc(a) {
        if (!a) return '';
        return baseText(a).replace(/\{duration\}/g, () => String(a.statusDuration ?? '?'))
            .replace(/\{turns\}/g, () => a.statusDuration == null ? '?' : `${a.statusDuration} turn${a.statusDuration === 1 ? '' : 's'}`)
            .replace(/\{buff:(\w+)\}/g, (_, st) => { const b = (a.buffs || []).find(x => x.stat === st); return b ? String(Math.abs(b.value)) : '?'; });
    }
    // Riftbreakers' movement skills have no grid here: their effect fires at the start of each fight.
    function idleNote() { return ''; }

    // ── Levels, skill points, promotion ──────────────────────────────────────
    function level(c) { return U.levelFromXp(c.xp); }
    function spEarned(c) { return Math.floor(level(c) / 2) + 1 + (c.tomeSp || 0); }
    function spSpent(c) {
        let n = 0;
        for (const k of c.learned) n += learnable(c)[k]?.sp ?? 1;
        for (const k in c.ranks) for (let r = 1; r < c.ranks[k]; r++) n += r;
        return n;
    }
    function spFree(c) { return spEarned(c) - spSpent(c); }
    function jobs(c) { return [c.origin, c.job].filter(Boolean); }
    function learnable(c) { const out = {}; for (const j of jobs(c)) Object.assign(out, cls(j).learnable || {}); return out; }
    function rank(c, key) { return c.learned.includes(key) ? (c.ranks[key] || 1) : 0; }
    function learnBlocker(c, key) {
        const def = learnable(c)[key];
        if (!def) return 'not in this kit';
        if (c.learned.includes(key)) return 'learned';
        if (def.requires && !c.learned.includes(def.requires)) return `needs ${ability(def.requires)?.name || def.requires}`;
        if (spFree(c) < def.sp) return `${def.sp} SP`;
        return null;
    }
    function learn(c, key) {
        if (learnBlocker(c, key)) return false;
        c.learned.push(key);
        autoLoadout(c);
        return true;
    }
    function canUpgrade(c, key) { return c.learned.includes(key) && upgradeable(key) && rank(c, key) < MAX_RANK && spFree(c) >= rank(c, key); }
    function upgrade(c, key) { if (!canUpgrade(c, key)) return false; c.ranks[key] = rank(c, key) + 1; return true; }
    function canPromote(c) { return !c.origin && cls(c.job).promotions && level(c) >= PROMOTION_LEVEL; }
    function promote(c, to) {
        if (!canPromote(c) || !cls(c.job).promotions.includes(to)) return false;
        c.origin = c.job; c.job = to;
        return true;
    }
    // Each class has named builds (ordered skill plans). c.build[job] holds the player's pick for that
    // class; without one, the first build is used.
    function builds(job) { return cls(job).builds || []; }
    function buildOf(c, job) { const b = builds(job); return b.find(x => x.key === c.build?.[job]) || b[0] || null; }
    // Refund every skill point and spend them again along the chosen builds. Keeps the first skill of
    // the base class, the same one a new recruit starts with.
    function respec(c) {
        c.learned = []; c.ranks = {};
        const base = c.origin || c.job, b = buildOf(c, base);
        const first = b ? b.steps.find(st => !st.endsWith('+')) : Object.keys(cls(base).learnable || {})[0];
        if (first) c.learned.push(first);
        autoSpend(c);
        autoLoadout(c);
    }
    // Skill points are always spent automatically along each class's chosen build
    // ('ward' = learn, 'ward+' = rank up). Returns what it bought.
    function autoSpend(c) {
        const bought = [];
        for (let guard = 0; guard < 40; guard++) {
            if (spFree(c) <= 0) break;
            let did = false;
            for (const j of jobs(c)) {
                const b = buildOf(c, j);
                const steps = b ? b.steps : Object.keys(cls(j).learnable || {});
                for (const st of steps) {
                    const up = st.endsWith('+'), key = st.replace('+', '');
                    if (!up && !c.learned.includes(key)) { if (learn(c, key)) { bought.push(key); did = true; } break; }
                    if (up && canUpgrade(c, key)) { upgrade(c, key); bought.push(key + '+'); did = true; break; }
                    if (up && rank(c, key) >= MAX_RANK) continue;
                    if (up) break; // can't afford the next step yet
                }
                if (did) break;
            }
            if (!did) {
                // build finished: learn anything left, then rank up what we have
                const left = Object.keys(learnable(c)).find(k => !learnBlocker(c, k));
                if (left) { learn(c, left); bought.push(left); continue; }
                const up = c.learned.find(k => canUpgrade(c, k));
                if (up) { upgrade(c, up); bought.push(up + '+'); continue; }
                break;
            }
        }
        return bought;
    }
    // Each passive slot uses the newest skill learned for it, so a promotion's skills
    // take over from the Tier 1 ones as soon as they're learned.
    function autoLoadout(c) {
        c.loadout = c.loadout || {};
        for (const slot of ['reaction', 'support', 'movement']) c.loadout[slot] = c.learned.findLast(k => slotOf(k) === slot) || null;
    }
    function actions(c) { return c.learned.filter(k => slotOf(k) === 'action').map(k => rank(c, k) > 1 ? `${k}@${rank(c, k)}` : k); }

    // ── Stats ────────────────────────────────────────────────────────────────
    // Riftbreakers barely grows stats with level (gear does the work). An idle game runs to
    // Lv 99, so base stats grow by these fractions per level.
    const GROWTH = { maxHp: 0.07, maxMp: 0.03, atk: 0.06, mat: 0.06, def: 0.05, mdf: 0.05 };
    const RACE_BONUS = { human: { xpMult: 1.05 }, nymph: { maxMpMult: 1.15 }, ferin: { crit: 5 }, kobalos: { jobMult: 1.15 }, bufos: { maxHpMult: 1.1 } };
    function growth(L) { return k => 1 + (GROWTH[k] || 0) * (L - 1); }

    // ── Items ────────────────────────────────────────────────────────────────
    const ITEM_STATS = ['maxHp', 'maxMp', 'atk', 'def', 'mat', 'mdf', 'spd', 'eva', 'crit', 'mpRegen', 'move'];
    function itemDef(key) { return C.items[key]; }
    function enchantMult(ench) { return 1 + 0.15 * (ench || 0); }
    function itemStats(inst) {
        const d = itemDef(inst.key); const m = enchantMult(inst.ench); const o = {};
        for (const k of ITEM_STATS) if (d[k]) o[k] = k === 'move' ? d[k] : d[k] > 0 ? Math.round(d[k] * m * 10) / 10 : d[k];
        // rolled affixes scale with enchanting too
        for (const a of inst.affixes || []) o[a.stat] = Math.round(((o[a.stat] || 0) + a.v * m) * 10) / 10;
        return o;
    }
    function canEquip(c, key) {
        const d = itemDef(key); if (!d) return false;
        if (d.slot === 'boots' || d.slot === 'trinket') return true;
        if (d.slot === 'tool' && d.type === 'implement') return true;
        const eq = cls(c.job).equip || cls(c.origin || c.job).equip || {};
        const allowed = eq[d.slot];
        return !!allowed && allowed.includes(d.type);
    }
    function ranged(c) {
        const w = c.gear.weapon ? itemDef(c.gearItems?.weapon?.key || '') : null;
        return w ? RANGED_WEAPON.has(w.type) : !FRONT.has(c.job);
    }

    // Final character stats. `inv` maps item uid → instance.
    function stats(c, inv, extraMods) {
        const L = level(c), g = growth(L), base = cls(c.job).stats;
        const s = {};
        for (const k of ['maxHp', 'maxMp', 'atk', 'def', 'mat', 'mdf']) s[k] = base[k] * g(k);
        s.spd = base.spd + Math.floor((L - 1) / 20); s.eva = base.eva; s.crit = 0; s.mpRegen = 3;
        for (const slot in c.gear) {
            const inst = inv && c.gear[slot] != null ? inv[c.gear[slot]] : null; if (!inst) continue;
            const st = itemStats(inst);
            for (const k in st) s[k] = (s[k] || 0) + st[k];
        }
        const tr = c.trait && RR.data.TRAITS[c.trait];
        if (tr) { for (const k in tr.stat || {}) s[k] *= 1 + tr.stat[k]; for (const k in tr.flat || {}) s[k] = (s[k] || 0) + tr.flat[k]; }
        const rb = RACE_BONUS[c.race] || {};
        if (rb.maxHpMult) s.maxHp *= rb.maxHpMult;
        if (rb.maxMpMult) s.maxMp *= rb.maxMpMult;
        if (rb.crit) s.crit += rb.crit;
        if (extraMods) for (const k in extraMods) s[k] = (s[k] || 0) + extraMods[k] * (GROWTH[k] ? g(k) : 1);
        s.maxHp = Math.max(1, Math.round(s.maxHp)); s.maxMp = Math.max(0, Math.round(s.maxMp));
        for (const k of ['atk', 'def', 'mat', 'mdf']) s[k] = Math.max(0, Math.round(s[k] * 10) / 10);
        return s;
    }
    // Abilities granted by equipped items (actions join the kit; passives are always on).
    function itemGrants(c, inv) {
        const acts = [], pass = [];
        for (const slot in c.gear) {
            const inst = inv && c.gear[slot] != null ? inv[c.gear[slot]] : null; if (!inst) continue;
            const d = itemDef(inst.key);
            for (const k of d.grants || []) if (C.abilities[k]) acts.push(k);
            for (const k of d.grantsPassive || []) if (C.abilities[k]) pass.push(k);
        }
        return { acts, pass };
    }
    function itemSprite(key) { return key; }
    function rarityOf(key) { return itemDef(key)?.rarity || 'common'; }
    const RARITY = {
        common: { color: '#d8d0c0', weight: 70, mult: 1 },
        uncommon: { color: '#6fd36a', weight: 24, mult: 1.3 },
        rare: { color: '#6aa8ff', weight: 5, mult: 1.8 },
        legendary: { color: '#ffb040', weight: 1, mult: 2.6 },
    };
    // A rough power number for sorting / upgrade arrows, from the item's stats for this class.
    function itemScore(c, inst) {
        if (!inst) return 0;
        const st = itemStats(inst);
        const cl = cls(c.job), magic = cl.stats.mat > cl.stats.atk;
        let v = (st.maxHp || 0) * 0.25 + (st.maxMp || 0) * (magic ? 0.3 : 0.05) + (st.atk || 0) * (magic ? 0.3 : 2) + (st.mat || 0) * (magic ? 2 : 0.3)
            + (st.def || 0) * 1.4 + (st.mdf || 0) * 1.2 + (st.spd || 0) * 4 + (st.eva || 0) * 0.8 + (st.crit || 0) * 0.8 + (st.mpRegen || 0) * (magic ? 3 : 0.5)
            + (st.lootPct || 0) * 1.5 + (st.xpPct || 0) * 0.8;
        const d = itemDef(inst.key);
        v += ((d.grants || []).length + (d.grantsPassive || []).length) * 4;
        return v;
    }

    // ── Relics ───────────────────────────────────────────────────────────────
    function relic(key) { return C.relics[key]; }

    // ── Character creation ───────────────────────────────────────────────────
    function startingKit(c) {
        const b = buildOf(c, c.job);
        const first = b ? b.steps.find(st => !st.endsWith('+')) : Object.keys(cls(c.job).learnable)[0];
        if (first && !c.learned.includes(first)) c.learned.push(first);
        autoLoadout(c);
    }

    return {
        MAX_RANK, PROMOTION_LEVEL, T1: T1_ORDER, FRONT, cls, className, ability, slotOf, upgradeable, fillDesc, idleNote,
        level, spEarned, spSpent, spFree, jobs, learnable, rank, learnBlocker, learn, canUpgrade, upgrade, canPromote, promote,
        autoSpend, autoLoadout, actions, builds, buildOf, respec, stats, itemGrants, itemDef, itemStats, enchantMult, canEquip, ranged, itemScore, RARITY, rarityOf,
        relic, startingKit, RACE_BONUS, ITEM_STATS, travelPct, classDesc, relicDesc,
    };
})();
