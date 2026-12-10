// Static game data. Realms, enemies, classes, items, relics and affixes come from the
// generated js/content.js (Riftbreakers + Rifthold); this file adds the idle layer:
// realm chains & unlocks, lane looks, buildings, projects, opportunities, collapse.
var RR = globalThis.RR || (globalThis.RR = {});

RR.data = (function () {
    const CT = RR.content, U = RR.util;

    // ── Resources ────────────────────────────────────────────────────────────
    const RESOURCES = {
        gold:         { icon: 'materials/gold.png', sell: 0 },
        wood:         { icon: 'materials/wood.png', sell: 1 },
        stone:        { icon: 'materials/stone.png', sell: 1 },
        hides:        { icon: 'materials/hides.png', sell: 3 },
        iron_ore:     { icon: 'materials/iron_ore.png', sell: 4 },
        berries:      { icon: 'materials/berries.png', sell: 1 },
        moonbloom:    { icon: 'materials/moonbloom.png', sell: 3 },
        leather:      { icon: 'materials/leather.png', sell: 9 },
        iron:         { icon: 'materials/iron.png', sell: 11 },
        runite:       { icon: 'materials/runite.png', sell: 25 },
        void_essence: { icon: 'materials/void_essence.png', sell: 40 },
        tome:         { icon: 'items/tome_of_magic_missile.png', sell: 60, name: 'Arcane Tome' },
        map_fragment: { icon: 'items/tome_of_foresight.png', sell: 0, name: 'Map Fragment' },
        health_potion:{ icon: 'items/health_potion.png', sell: 12, potion: true },
        mana_potion:  { icon: 'items/mana_potion.png', sell: 14, potion: true },
        battle_tonic: { icon: 'items/battle_tonic.png', sell: 45, potion: true },
        loot_elixir:  { icon: 'items/loot_elixir.png', sell: 70, potion: true },
    };
    const RESOURCE_ORDER = ['gold', 'wood', 'stone', 'hides', 'iron_ore', 'berries', 'moonbloom', 'leather', 'iron',
        'runite', 'void_essence', 'tome', 'map_fragment', 'health_potion', 'mana_potion', 'battle_tonic', 'loot_elixir'];
    // Rifthold loot resources that don't exist here.
    const LOOT_MAP = { meat: 'hides', wheat: 'berries', potatoes: 'berries', abyss_sliver: 'void_essence' };

    // ── Chains (Rifthold order) & acts (Riftbreakers' act scaling) ───────────
    const CHAINS = {
        scouting:  { name: 'Frontier',  color: '#9bb86a', act: 1, portrait: 'portraits/chain_scouting.png', unlock: null },
        verdant:   { name: 'Verdant',   color: '#44aa44', act: 1, portrait: 'portraits/chain_verdant.png', unlock: { realm: 'wild_frontiers', clears: 3 } },
        crystal:   { name: 'Crystal',   color: '#6688ff', act: 1, portrait: 'portraits/chain_crystal.png', unlock: { realm: 'fungal_hollows', clears: 3 } },
        arcane:    { name: 'Arcane',    color: '#aa88ff', act: 2, portrait: 'portraits/chain_arcane.png', unlock: { project: 'p_assemble_map' } },
        shadow:    { name: 'Abyss',     color: '#8855aa', act: 2, portrait: 'portraits/chain_shadow.png', unlock: { realm: 'abandoned_laboratory', clears: 1 } },
        void_pact: { name: 'Void Pact', color: '#7733aa', act: 3, portrait: 'portraits/chain_void_pact.png', unlock: { realm: 'oblivion_rift', clears: 1 } },
        kingdom:   { name: 'Kingdom',   color: '#ccaa44', act: 3, portrait: 'portraits/chain_kingdom.png', unlock: { realm: 'void_heart', clears: 1 } },
        chaos:     { name: 'Unraveling', color: '#ff66cc', act: 4, portrait: 'portraits/chain_chaos.png', unlock: { realm: 'palace_fortress', clears: 1 } },
    };
    const CHAIN_ORDER = Object.keys(CHAINS);
    // Riftbreakers ACT_STAT_MODS (js/run/data/encounters.js).
    const ACT_MODS = { 1: { maxHp: -4, atk: -1 }, 2: { maxHp: 17, atk: 4, def: 2, mat: 4, mdf: 2 }, 3: { maxHp: 36, atk: 8, def: 4, mat: 8, mdf: 4, spd: 1 }, 4: { maxHp: 55, atk: 12, def: 6, mat: 12, mdf: 6, spd: 1 } };

    // Lane dressing per chain (Rifthold decoration sprites + ambient particles).
    // deco stands on the floor rows. wall holds only things that can hang on or grow out of the
    // back wall (torches, banners, candles, crystal shards). A chain with no wall list leaves it bare.
    const CHAIN_VIS = {
        scouting:  { deco: ['resources/tree.png', 'buildings/bramble.png', 'buildings/tall_grass.png', 'buildings/wildflowers.png', 'buildings/fern.png'], particle: null },
        verdant:   { deco: ['buildings/fern.png', 'buildings/mushroom_cluster.png', 'buildings/tall_grass.png', 'buildings/bog_mushrooms.png', 'resources/tree_swamp.png'], particle: 'spore' },
        crystal:   { deco: ['buildings/glowstone.png', 'resources/runite_ore.png', 'buildings/mana_crystal.png', 'resources/iron_ore.png'], wall: ['buildings/glowstone.png', 'buildings/mana_crystal.png'], particle: 'sparkle' },
        arcane:    { deco: ['buildings/bookcase.png', 'buildings/candle.png', 'buildings/desk.png', 'buildings/scriptorium.png', 'buildings/podium.png'], wall: ['buildings/candle.png'], particle: 'mote' },
        shadow:    { deco: ['buildings/void_nexus.png', 'resources/runite_ore_red_rock.png', 'buildings/lichen_patch.png', 'buildings/candle.png'], wall: ['buildings/candle.png'], particle: 'void' },
        void_pact: { deco: ['buildings/void_nexus.png', 'buildings/void_turret.png', 'buildings/candle.png', 'buildings/arcane_core.png'], wall: ['buildings/candle.png'], particle: 'void' },
        kingdom:   { deco: ['buildings/statue.png', 'buildings/weapon_rack.png', 'buildings/crate.png'], wall: ['buildings/torch.png', 'buildings/town_hall_banner.png'], particle: null },
        chaos:     { deco: ['buildings/ritual_core.png', 'buildings/glowstone.png', 'buildings/void_nexus.png', 'buildings/mana_relay.png'], wall: ['buildings/glowstone.png'], particle: 'chaos' },
    };
    // Extra loot so every chain feeds the camp economy (Rifthold tables lack ore/herbs).
    const CHAIN_LOOT = {
        scouting: [{ resource: 'iron_ore', weight: 14, amount: [1, 3] }, { resource: 'berries', weight: 10, amount: [2, 5] }],
        verdant: [{ resource: 'moonbloom', weight: 18, amount: [1, 3] }, { resource: 'map_fragment', weight: 2, amount: [1, 1] }],
        crystal: [{ resource: 'iron_ore', weight: 30, amount: [3, 7] }, { resource: 'map_fragment', weight: 3, amount: [1, 1] }],
        arcane: [{ resource: 'moonbloom', weight: 18, amount: [3, 6] }, { resource: 'tome', weight: 6, amount: [1, 1] }],
        shadow: [{ resource: 'iron_ore', weight: 18, amount: [5, 10] }, { resource: 'runite', weight: 15, amount: [3, 7] }],
        void_pact: [{ resource: 'void_essence', weight: 25, amount: [4, 9] }, { resource: 'moonbloom', weight: 12, amount: [5, 9] }],
        kingdom: [{ resource: 'iron_ore', weight: 25, amount: [8, 16] }, { resource: 'leather', weight: 15, amount: [3, 7] }],
        chaos: [{ resource: 'runite', weight: 20, amount: [8, 15] }, { resource: 'void_essence', weight: 20, amount: [6, 12] }, { resource: 'tome', weight: 5, amount: [1, 2] }],
    };

    function mapLoot(list) {
        const out = [];
        for (const l of list || []) {
            let res = l.item === 'map_fragment' ? 'map_fragment' : l.resource;
            if (!res) continue;
            if (res.startsWith('tome_of')) res = 'tome';
            res = LOOT_MAP[res] || res;
            if (!RESOURCES[res]) continue;
            const amount = l.amount || [1, 1];
            out.push({ resource: res, weight: res === 'map_fragment' ? 5 : l.weight, amount: res === 'tome' ? [1, 1] : amount });
        }
        return out;
    }

    const BOSS_NAMES = { boss_crystal_colossus: 'Crystal Colossus', boss_ancient_treant: 'Ancient Treant', boss_arcane_construct: 'Arcane Construct', boss_void_sovereign: 'Void Sovereign', boss_void_arbiter: 'Void Arbiter', boss_high_king: 'The High King', boss_unraveler: 'The Unraveler' };

    const REALMS = {};
    const ordered = Object.entries(CT.realms).sort((a, b) => CHAIN_ORDER.indexOf(a[1].chain) - CHAIN_ORDER.indexOf(b[1].chain) || a[1].chainOrder - b[1].chainOrder);
    for (const [key, r] of ordered) {
        const ch = CHAINS[r.chain];
        const vis = CHAIN_VIS[r.chain];
        REALMS[key] = {
            name: U.titleCase(key), rbName: r.rbName, blurb: r.blurb, chain: r.chain, chainOrder: r.chainOrder, act: ch.act,
            difficulty: r.difficulty, nodes: Math.min(8, r.encounters), combat: r.combatEncounters, enemyCount: r.enemyCount || [1, 3],
            // Riftbreakers fights assume a party of 3–4; Riftrunners starts solo, so early realms are gentler.
            power: 0.5 * Math.pow(1.17, r.difficulty - 1),
            requires: r.chainOrder === 1 ? ch.unlock : { realm: r.requiresRealm, clears: 1 },
            loot: mapLoot(r.loot).concat(CHAIN_LOOT[r.chain] || []),
            rare: mapLoot(r.rare.map(x => Object.assign({ weight: 1 }, x.loot, { chance: x.chance }))).map((x, i) => Object.assign(x, { chance: r.rare[i]?.chance || 0.03 })),
            fights: r.fights,
            events: r.events || [],
            boss: r.boss ? {
                name: BOSS_NAMES[r.boss.phases[0].sprite] || 'Boss', bonus: Object.assign(Object.fromEntries(Object.entries(r.boss.bonusResources || {}).map(([k, v]) => [LOOT_MAP[k] || k, v])), ch.act === 1 ? { map_fragment: 1 } : {}),
                phases: r.boss.phases.map(p => ({ hp: p.hp, damage: p.damage, dr: p.damageReduction, sprite: p.sprite, abilities: p.abilities })),
            } : null,
            vis: {
                sky: r.look?.sky || '#151515', look: r.look?.blocks || null,
                wall: 'buildings/' + r.vis.wall + '.png', floor: 'floors/' + r.vis.floor + '.png',
                deco: vis.deco, wallDeco: vis.wall || [], particle: vis.particle,
            },
        };
    }
    const REALM_ORDER = Object.keys(REALMS);

    // Difficulty tiers (Rifthold 1–15 table as a formula so tiers can continue past 15 later).
    const MAX_TIER = 15;
    function tierMods(t) {
        return {
            hpMult: Math.pow(1.27, t - 1), dmgMult: Math.pow(1.15, t - 1), defMult: Math.pow(1.08, t - 1),
            countMult: Math.min(2.2, 1 + 0.08 * (t - 1)), lootMult: Math.pow(1.16, t - 1),
            extraNodes: Math.min(3, Math.floor((t - 1) / 4)), eliteChance: 0.06 + 0.02 * (t - 1),
        };
    }

    // Party mutators: per-company risk toggles, unlocked with Rift Pressure III. Applied per run.
    const MUTATORS = {
        blood_moon: { name: 'Blood Moon', desc: 'Enemies deal 50% more damage, but items and relics drop 50% more often.', enemyAtk: 1.5, drops: 1.5 },
        glass_road: { name: 'Glass Road', desc: 'The company carries no potions (or elixirs), but earns 40% more gold.', noPotions: true, gold: 1.4 },
    };
    const MUTATOR_UNLOCK = 3;   // Rift Pressure level that opens mutators
    // Riftbreakers' Rift Tiers (js/run/profile.js RIFT_TIERS), as per-company "Rift Pressure".
    const PRESSURE = [
        { name: 'None', desc: 'The rifts as you know them.', bonus: 0 },
        { name: 'I: Hardened', desc: 'Elite leaders and bosses are tougher: +30% HP, +15% ATK and MAT.', bonus: 0.25 },
        { name: 'II: Rift Tax', desc: 'Companies carry one fewer of each potion.', bonus: 0.5 },
        { name: 'III: Slim Pickings', desc: 'Chests roll one fewer loot (minimum one) and battles pay 30% less gold.', bonus: 0.75 },
        { name: 'IV: Gathering Storm', desc: 'Every enemy gains +15% HP and +8% ATK/DEF/MAT/MDF, and bosses bring one more ally.', bonus: 1.0 },
        { name: 'V: Riftstorm', desc: 'Every enemy gains another +15% HP and +8% ATK/MAT, and elites bring one more ally.', bonus: 1.5 },
        { name: 'VI: Unstable Rift', desc: 'Elite leaders gain one more affix.', bonus: 2.0 },
    ];

    // Item/relic drop chances (per source) and rarity weights by act.
    const DROPS = { chestItem: 0.05, eliteItem: 0.35, bossItem: 0.8, chestRelic: 0.003, eliteRelic: 0.05, bossRelic: 0.08 };
    const RARITY_BY_ACT = {
        1: { common: 60, uncommon: 35, rare: 5, legendary: 0 },
        2: { common: 35, uncommon: 45, rare: 18, legendary: 2 },
        3: { common: 15, uncommon: 45, rare: 34, legendary: 6 },
        4: { common: 5, uncommon: 35, rare: 48, legendary: 12 },
    };
    const RELIC_BY_SOURCE = { chest: { common: 80, uncommon: 20, rare: 0 }, elite: { common: 45, uncommon: 45, rare: 10 }, boss: { common: 15, uncommon: 45, rare: 40 } };

    // ── Forge recipes, generated from Riftbreakers' common/uncommon items ────
    const STAT_W = { maxHp: 0.25, maxMp: 0.25, spd: 3, mpRegen: 2, eva: 0.5, crit: 0.5 };
    function itemPower(it) { return ['maxHp', 'maxMp', 'atk', 'def', 'mat', 'mdf', 'spd', 'eva', 'crit', 'mpRegen'].reduce((a, k) => a + Math.abs(it[k] || 0) * (STAT_W[k] || 1), 0) + ((it.grants || []).length + (it.grantsPassive || []).length) * 2; }
    function itemTier(it) { const p = itemPower(it); return p <= 5 ? 1 : p <= 10 ? 2 : p <= 16 ? 3 : 4; }
    const TIER_REQ = [null, { forge: 1, smith: 1 }, { forge: 3, smith: 8 }, { forge: 6, smith: 18 }, { forge: 10, smith: 30 }];
    function recipeCost(it) {
        const p = Math.max(1, itemPower(it)), t = itemTier(it);
        const c = { gold: Math.round(12 * Math.pow(p, 1.6)) };
        const n = Math.max(1, Math.ceil(p / 3));
        const add = (k, v) => { c[k] = (c[k] || 0) + Math.max(1, Math.round(v)); };
        if (it.slot === 'weapon') {
            if (it.type === 'magic') { add('wood', n * 2); if (t >= 2) add('runite', n / 2); }
            else if (it.type === 'bow') { add('wood', n * 2); add('leather', n / 2); }
            else add('iron', n);
        } else if (it.slot === 'armor' || it.slot === 'helmet') {
            if (it.type === 'cloth') { add('leather', n / 2); add('moonbloom', n); }
            else if (it.type === 'light') add('leather', n);
            else add('iron', n);
        } else if (it.slot === 'tool') { if (it.type === 'shield') add('iron', n); else { add('leather', n / 2); add('runite', n / 3); } }
        else if (it.slot === 'boots') add('leather', n);
        else { add('runite', n / 2); add('iron', n / 3); }
        if (it.rarity === 'uncommon') add('runite', Math.ceil(p / 6));
        if (t >= 4) add('void_essence', Math.ceil(p / 8));
        return c;
    }
    const RECIPES = {};
    for (const [k, it] of Object.entries(CT.items)) {
        const r = it.rarity || 'common';
        if (r !== 'common' && r !== 'uncommon') continue;
        RECIPES[k] = { tier: itemTier(it), cost: recipeCost(it), power: itemPower(it) };
    }
    function enchantCost(it, ench) {
        const p = Math.max(2, itemPower(it));
        const c = { gold: Math.round(25 * p * Math.pow(1.55, ench)) };
        if (ench >= 2) c.runite = Math.ceil((ench - 1) * p / 6);
        if (ench >= 5) c.void_essence = Math.ceil((ench - 4) * p / 8);
        return c;
    }
    const MAX_ENCHANT = 10;

    // ── Gear affixes: random bonus lines rolled on dropped & crafted items ───
    // value = base × tier × roll(0.6–1.25); tier is the realm act (drops) or recipe tier (crafts).
    const GEAR_AFFIXES = {
        maxHp:   { name: 'of Vigor',      base: 6,   weight: 12 },
        maxMp:   { name: 'of the Well',   base: 4,   weight: 8 },
        atk:     { name: 'of Might',      base: 1.6, weight: 10 },
        mat:     { name: 'of Sorcery',    base: 1.6, weight: 10 },
        def:     { name: 'of Warding',    base: 1.4, weight: 10 },
        mdf:     { name: 'of the Ward',   base: 1.4, weight: 8 },
        spd:     { name: 'of Haste',      base: 0.4, weight: 4, min: 1 },
        eva:     { name: 'of Shadows',    base: 1.2, weight: 6 },
        crit:    { name: 'of Precision',  base: 1.2, weight: 6 },
        mpRegen: { name: 'of Flow',       base: 0.5, weight: 5, min: 1 },
        lootPct: { name: 'of Plunder',    base: 1.5, weight: 5, label: '% loot' },
        xpPct:   { name: 'of Learning',   base: 2.5, weight: 5, label: '% XP' },
    };
    const AFFIX_COUNT = { common: [0, 1], uncommon: [1, 1], rare: [1, 2], legendary: [2, 3] };
    function rerollCost(it, rerolls) {
        const r = { common: 1, uncommon: 2, rare: 5, legendary: 12 }[it.rarity || 'common'];
        return { gold: Math.round(150 * r * Math.pow(1.6, rerolls || 0) * Math.max(1, itemPower(it) / 6)) };
    }
    const INSCRIBE_COST = { tome: 2 };

    // ── Bounty Board (project): rotating goals for gold and Bounty Seals. Seals reset with a collapse. ──
    // gold: minutes of current income paid as the reward. Rerolling costs a few minutes of income.
    const BOUNTY = { slots: 3, refresh: 1800, rerollIncomeMin: 3, rerollMin: 300, minGold: 150 };
    const BOUNTY_KINDS = {
        hunt:    { weight: 40, gold: 6, seals: 1 },
        clear:   { weight: 30, gold: 6, seals: 1 },
        boss:    { weight: 15, gold: 8, seals: 2 },
        careful: { weight: 15, gold: 7, seals: 1 },
        delve:   { weight: 12, gold: 8, seals: 2 },
    };
    const SEAL_SHOP = {
        slot_cache: { name: "Quartermaster's Crate", cost: 2, desc: 'An uncommon or better item for the gear slot you pick, rolled at your current act.' },
        tomes:      { name: "Scholar's Bundle", cost: 2, desc: '2 Arcane Tomes.' },
        elixirs:    { name: "Alchemist's Case", cost: 3, desc: '2 Loot Elixirs and 2 Battle Tonics.', res: { loot_elixir: 2, battle_tonic: 2 } },
    };
    // Market buying: a gold sink for whatever the camp is short on (×4 the sell price).
    const BUY_MULT = 4;
    // Tavern Contracts: timed boons paid for with gold. Cost tracks your income, so they stay relevant.
    const CONTRACTS = {
        scouts:   { name: 'Scout Guild', desc: '+30% loot from every source', duration: 600, incomeMin: 8, min: 300 },
        drill:    { name: 'Drill Sergeant', desc: '+50% combat XP', duration: 600, incomeMin: 6, min: 250 },
        teamster: { name: 'Teamsters', desc: '−30% walking time', duration: 600, incomeMin: 5, min: 200 },
        medics:   { name: 'Hired Medics', desc: '+15% max HP on expeditions', duration: 600, incomeMin: 7, min: 300, unlock: 'p_field_medic' },
    };
    // Changing an adventurer's build refunds and re-spends every skill point. Free below Lv 10, then gold.
    const RESPEC_FREE_LEVEL = 10;
    const respecCost = level => level < RESPEC_FREE_LEVEL ? {} : { gold: Math.round(25 * Math.pow(level, 1.6)) };
    // Tome uses besides Read Tome.
    const TOME_INSIGHT_COST = n => 3 + 2 * n;     // tomes for the nth bonus skill point
    const TOME_LORE_COST = 2;                     // tomes for a realm mastery level

    // ── Recruit traits (Rifthold-style personalities, rolled per applicant) ──
    // stat: % multipliers on base stats; the rest are read by the sim.
    const TRAITS = {
        brave:       { name: 'Brave', desc: '+10% damage dealt.', dmg: 0.1, weight: 10 },
        sturdy:      { name: 'Sturdy', desc: '+12% max HP.', stat: { maxHp: 0.12 }, weight: 10 },
        quick:       { name: 'Quick', desc: '+1 SPD.', flat: { spd: 1 }, weight: 7 },
        lucky:       { name: 'Lucky', desc: '+5 CRIT and +3% company loot.', flat: { crit: 5 }, loot: 0.03, weight: 7 },
        studious:    { name: 'Studious', desc: '+15% combat XP.', xp: 0.15, weight: 9 },
        tireless:    { name: 'Tireless', desc: 'Runs cost 25% less stamina.', staminaCost: 0.75, weight: 8 },
        industrious: { name: 'Industrious', desc: '+20% camp job speed.', job: 1.2, weight: 9 },
        arcane:      { name: 'Arcane-Touched', desc: '+15% max MP, +6% MAT.', stat: { maxMp: 0.15, mat: 0.06 }, weight: 8 },
        cautious:    { name: 'Cautious', desc: '+10% DEF and MDF.', stat: { def: 0.1, mdf: 0.1 }, weight: 8 },
        greedy:      { name: 'Greedy', desc: '+8% company gold, but −5% combat XP.', gold: 0.08, xp: -0.05, weight: 6 },
        lazy:        { name: 'Lazy', desc: '−20% camp job speed, but +40% stamina recovery.', job: 0.8, regen: 1.4, weight: 5 },
        clumsy:      { name: 'Clumsy', desc: '−4 EVA, but +12% combat XP (learns from mistakes).', flat: { eva: -4 }, xp: 0.12, weight: 5 },
        reckless:    { name: 'Reckless', desc: '+15% damage dealt, −10% max HP.', dmg: 0.15, stat: { maxHp: -0.1 }, weight: 5 },
    };
    // Bonds: two adventurers who finish runs together grow closer. In the same run, each bonded partner
    // gives `bonus` damage and max HP (capped at BOND_CAP). Kept through a collapse only if both are kept.
    const BONDS = [
        { at: 25,  name: 'Comrades', bonus: 0.03 },
        { at: 80,  name: 'Sworn',    bonus: 0.06 },
        { at: 200, name: 'Kindred',  bonus: 0.10 },
    ];
    const BOND_CAP = 0.2;
    const APPLICANT_REROLL = n => ({ gold: Math.round(60 * Math.pow(1.5, n)) });

    // ── Camp jobs (Melvor-style skills trained by resting adventurers) ────────
    const JOBS = {
        rest:     { name: 'Rest', icon: 'buildings/bed.png', desc: 'Double stamina recovery.', unlock: null },
        forage:   { name: 'Foraging', icon: 'materials/berries.png', desc: 'Gathers berries, moonbloom and wood. Each level adds +0.5% expedition loot while this adventurer is out on runs.', unlock: 'p_idle_hands', station: 'herb_garden' },
        smith:    { name: 'Smithing', icon: 'buildings/anvil.png', desc: 'Smelts 2 iron ore → 1 iron and tans 2 hides → 1 leather. Your best smith\'s level unlocks better Forge recipes.', unlock: 'forge', station: 'forge' },
        alchemy:  { name: 'Alchemy', icon: 'buildings/cauldron.png', desc: 'Brews potions up to your stock targets. +1% potion potency per level of your best alchemist.', unlock: 'alchemy_lab', station: 'alchemy_lab' },
        study:    { name: 'Scholarship', icon: 'buildings/bookcase.png', desc: 'Earns combat XP while at camp. Higher levels study faster.', unlock: 'library', station: 'library' },
    };

    const POTIONS = {
        health_potion: { cost: { berries: 4, moonbloom: 1 }, time: 6, level: 1, desc: 'Heals 50% HP below 35% HP.' },
        mana_potion:   { cost: { moonbloom: 3 }, time: 7, level: 5, desc: 'Restores 50% MP below 20% MP.' },
        battle_tonic:  { cost: { moonbloom: 3, void_essence: 1 }, time: 12, level: 15, desc: 'Haste + Protect for 3 turns, used against bosses & elites.', unlock: 'p_tonic_recipes' },
        loot_elixir:   { cost: { berries: 10, void_essence: 2, runite: 1 }, time: 20, level: 25, desc: '+50% loot for a whole run. One per run.', unlock: 'p_tonic_recipes' },
    };

    // ── Camp buildings (Cookie Clicker cost scaling) ─────────────────────────
    const BUILDINGS = {
        bunkhouse:       { name: 'Bunkhouse', sprite: 'buildings/bed.png', cost: { gold: 30, wood: 20 }, growth: 1.15, first: 'Builds bunks so resting adventurers recover faster.', desc: '+12% stamina recovery.' },
        tavern:          { name: 'Tavern', sprite: 'buildings/table.png', cost: { gold: 60, wood: 25 }, growth: 1.45, first: 'Opens the Tavern: +1 roster capacity so you can recruit more adventurers.', desc: '+1 roster capacity.', unlock: 'p_tavern_sign' },
        herb_garden:     { name: 'Herb Garden', sprite: 'buildings/wildflowers.png', cost: { gold: 40, wood: 15, berries: 5 }, growth: 1.15, first: 'Plants a herb garden for your foragers.', desc: '+10% foraging yield.', unlock: 'p_idle_hands' },
        forge:           { name: 'Forge', sprite: 'buildings/anvil.png', cost: { gold: 100, stone: 40, wood: 20 }, growth: 1.17, first: 'Unlocks the Forge tab (craft, enchant and salvage equipment) and the Smithing camp job.', desc: '+10% smithing speed. Recipe tiers need Forge 1 / 3 / 6 / 10.', reveal: { gold: 50 } },
        alchemy_lab:     { name: 'Alchemy Lab', sprite: 'buildings/cauldron.png', cost: { gold: 120, stone: 25, berries: 20 }, growth: 1.16, first: 'Unlocks the Alchemy tab and the Alchemy camp job. Alchemists brew potions that companies use automatically.', desc: '+10% brewing speed. +1 potion carry every 3 levels.', reveal: { berries: 15 } },
        training_yard:   { name: 'Training Yard', sprite: 'buildings/weapon_rack.png', cost: { gold: 200, wood: 50, leather: 4 }, growth: 1.15, first: 'Sets up a training yard where adventurers drill between runs.', desc: '+6% combat XP.', reveal: { gold: 120 } },
        trading_post:    { name: 'Trading Post', sprite: 'buildings/trade_rift.png', cost: { gold: 150, wood: 60 }, growth: 1.15, first: 'Opens a trading post for better prices.', desc: '+5% sell prices, +4% gold from expeditions.', reveal: { gold: 100 } },
        library:         { name: 'Library', sprite: 'buildings/bookcase.png', cost: { gold: 300, wood: 80, stone: 60 }, growth: 1.17, first: 'Unlocks the Scholarship camp job: adventurers at camp earn combat XP by studying.', desc: '+10% scholarship speed, +2% MAT for everyone.', reveal: { gold: 200 } },
        gathering_circle:{ name: 'Gathering Circle', sprite: 'buildings/gathering_circle.png', cost: { gold: 400, stone: 100, runite: 2 }, growth: 1.18, first: 'Raises a gathering circle that speeds companies through every realm.', desc: '−4% walking time in every realm.', reveal: { runite: 1 } },
        vault:           { name: 'Treasure Vault', sprite: 'buildings/ancient_chest.png', cost: { gold: 800, stone: 150, iron: 10 }, growth: 1.2, first: 'Builds a treasure vault that boosts all loot.', desc: '+5% loot from every source.', reveal: { iron: 3 } },
        weather_vane:    { name: 'Weather Vane', sprite: 'buildings/beacon.png', cost: { gold: 2500, iron: 15, runite: 5 }, growth: 1.25, first: 'Raises a weather vane: shift the winds to the next weather, or hold the current one longer (Rift Weather in the sidebar).', desc: '−10% cost to shift or hold the weather, and +1 minute held.', reveal: { runite: 5 } },
        mana_well:       { name: 'Mana Well', sprite: 'buildings/mana_crystal.png', cost: { gold: 1500, runite: 10, void_essence: 3 }, growth: 1.2, first: 'Taps a mana well that empowers every spellcaster.', desc: '+8% MP regeneration, +3% MAT for everyone.', reveal: { void_essence: 1 } },
    };

    // ── Camp sections: lay paths, then floors, then raise walls (pure camp upgrades) ──
    // Each tier: +5% speed for that job (Rest: +8% stamina recovery). needs = building required.
    const CAMP_SECTIONS = {
        rest:    { name: 'Bunks', needs: null, floors: ['floors/gravel_path.png', 'floors/wood_floor.png', 'floors/wood_floor.png'], wall: 'buildings/wood_wall.png', props: ['buildings/rug.png', 'buildings/personal_chest.png'], mult: 1 },
        forage:  { name: 'Garden', needs: 'herb_garden', floors: ['floors/gravel_path.png', 'floors/brick_path.png', 'floors/verdant_floor.png'], wall: 'buildings/fence.png', props: ['buildings/crate.png'], mult: 1 },
        smith:   { name: 'Smithy', needs: 'forge', floors: ['floors/gravel_path.png', 'floors/stone_floor.png', 'floors/stone_floor.png'], wall: 'buildings/stone_wall.png', props: ['buildings/material_shelf.png', 'buildings/torch.png'], mult: 1.3 },
        alchemy: { name: 'Laboratory', needs: 'alchemy_lab', floors: ['floors/gravel_path.png', 'floors/brick_floor.png', 'floors/brick_floor.png'], wall: 'buildings/brick_wall.png', props: ['buildings/shelf.png'], mult: 1.3 },
        study:   { name: 'Study Hall', needs: 'library', floors: ['floors/gravel_path.png', 'floors/wood_floor.png', 'floors/university_floor.png'], wall: 'buildings/university_wall.png', props: ['buildings/rug.png', 'buildings/torch.png'], mult: 1.5 },
    };
    const CAMP_TIERS = [
        { name: 'Gravel paths', cost: { gold: 200, stone: 40 } },
        { name: 'Proper floors', cost: { gold: 1500, wood: 150, stone: 120 } },
        { name: 'Walls & roof beams', cost: { gold: 8000, wood: 400, stone: 400, iron: 25 } },
    ];
    function campTierCost(section, tier) { const m = CAMP_SECTIONS[section].mult; const c = {}; for (const k in CAMP_TIERS[tier].cost) c[k] = Math.round(CAMP_TIERS[tier].cost[k] * m); return c; }

    // ── Rift Projects (Paperclips-style: appear when triggered, one-time) ─────
    const PROJECTS = {
        p_field_journal:  { name: 'Field Journal', cost: { gold: 20 }, trigger: s => s.stats.runs >= 2, desc: 'Track win rate and gold per hour for every company.', log: 'You start jotting down what comes back through the rift.' },
        p_tavern_sign:    { name: 'Hang a Tavern Sign', cost: { gold: 40, wood: 15 }, trigger: s => s.stats.runs >= 3, desc: 'Unlocks the Tavern. Adventurers will come looking for work.', log: 'Word spreads of a rift camp paying in loot.' },
        p_idle_hands:     { name: 'Idle Hands', cost: { gold: 30 }, trigger: s => s.stats.restSeconds >= 20, desc: 'Adventurers at camp take up jobs. Unlocks Foraging and the Herb Garden.', log: 'Your tired runners would rather pick berries than sit still.' },
        p_second_company: { name: 'Second Company', cost: { gold: 400, wood: 60 }, trigger: s => s.roster.length >= 3, desc: 'Run a second company at the same time.', log: 'Two banners now fly over the rift.' },
        p_squad_4:        { name: 'Squad Drills', cost: { gold: 600, leather: 10 }, trigger: s => s.roster.length >= 3, desc: 'Companies may field 4 adventurers.', log: 'Three is a team. Four is a company.' },
        p_field_medic:    { name: 'Field Medic', cost: { gold: 300, berries: 60 }, trigger: s => s.stats.wipes >= 1, desc: 'Defeated companies automatically resume after 30s, one tier lower.', log: 'Someone has to carry them home. Might as well make it a job.' },
        p_tonic_recipes:  { name: 'Volatile Recipes', cost: { gold: 1200, void_essence: 4 }, trigger: s => (s.realmStats.crystal_caves?.clears || 0) >= 1, desc: 'Unlocks Battle Tonic and Loot Elixir brewing.', log: 'Void essence reacts violently with moonbloom. Useful.' },
        p_forward_march:  { name: 'Forward March', cost: { gold: 2000, iron: 20 }, trigger: s => maxTierCleared(s) >= 3, desc: 'Companies may auto-advance a tier after 5 straight wins (toggle per company).', log: 'Your captains are getting bold.' },
        p_glint_lure:     { name: 'Glint Lure', cost: { gold: 800, runite: 3 }, trigger: s => s.stats.glints >= 3, desc: 'Rift Glints appear 40% more often and last longer.', log: 'Shiny things are drawn to shiny things.' },
        p_relic_rack:     { name: 'Relic Rack', cost: { gold: 2500, iron: 25 }, trigger: s => (s.relics || []).length >= 3, desc: 'Each company can carry a third relic.', log: 'Shelves for trophies that hum at night.' },
        p_squad_5:        { name: 'Full Company', cost: { gold: 6000, iron: 40, runite: 15 }, trigger: s => s.roster.length >= 6, desc: 'Companies may field 5 adventurers.', log: 'Five blades, one purpose.' },
        p_quartermaster:  { name: 'Quartermaster', cost: { gold: 2500, leather: 30 }, trigger: s => s.parties.length >= 2 && s.roster.length >= 6, desc: 'Benched adventurers automatically swap in for exhausted members of the same class line.', log: 'A clipboard appears. Rotations begin.' },
        p_assemble_map:   { name: 'Assemble the Map', cost: { map_fragment: 5, gold: 500 }, trigger: s => (s.stats.lifetime.map_fragment || 0) >= 1, desc: 'Piece the fragments together. Reveals the Arcane chain.', log: 'The fragments show a library that should not exist.' },
        p_third_company:  { name: 'Third Company', cost: { gold: 12000, iron: 60, runite: 30 }, trigger: s => s.roster.length >= 8, desc: 'Run a third company at the same time.', log: 'A third banner. The rift seems to notice.' },
        p_merchant:       { name: 'Merchant Contracts', cost: { gold: 4000 }, trigger: s => s.stats.lifetime.gold >= 8000, desc: 'Automatically sell resources above a set stockpile limit.', log: 'A shadow merchant offers a standing arrangement.' },
        p_scrying_pool:   { name: 'Scrying Pool', cost: { gold: 3000, runite: 10, moonbloom: 40 }, trigger: s => s.stats.opportunities >= 6, desc: 'Ignored Opportunities resolve to the best expected choice instead of the safe one.', log: 'The pool shows you which path the gold lies down.' },
        p_resonance:      { name: 'Rift Resonance', cost: { gold: 8000, void_essence: 20 }, trigger: s => s.parties.length >= 3, desc: '+15% loot for each distinct realm chain your companies are running at once.', log: 'Run many rifts at once and they begin to hum together.' },
        p_veteran_drills: { name: 'Veteran Drills', cost: { gold: 5000, tome: 3 }, trigger: s => avgLevel(s) >= 15, desc: '+30% combat XP for all adventurers.', log: 'Old hands teach new tricks.' },
        p_mastery_insight:{ name: 'Mastery Insight', cost: { gold: 3000, tome: 2 }, trigger: s => maxMastery(s) >= 10, desc: 'Doubles realm mastery XP.', log: 'Every corridor is starting to look familiar.' },
        p_battle_plans:   { name: 'Battle Plans', cost: { gold: 2500, tome: 1 }, trigger: s => s.stats.bossKills >= 1 || s.persist.collapses > 0, desc: 'Unlocks Tactics: simple if-then rules for each adventurer ("if a boss is present, target the boss").', log: 'Chalk diagrams cover the mess tent wall.' },
        p_bounty_board:   { name: 'Bounty Board', cost: { gold: 1000, leather: 10 }, trigger: s => s.stats.runs >= 30, desc: 'Opens a Bounty Board in the Market: rotating goals that pay gold and Bounty Seals.', log: 'Someone nails a list of names and prices to the mess tent post.' },
        p_collapse_theory:{ name: 'Collapse Theory', cost: { void_essence: 10, gold: 5000 }, trigger: s => s.stats.bossKills >= 1, desc: 'Unlocks Rift Collapse: reset your camp for permanent Rift Shards.', log: 'The boss\'s death sends a crack through the rift itself. It could all come down.' },
    };
    // Hints for the goals card and the Projects teasers. need(s) returns [current, target] toward the
    // project's trigger. Keep each one in step with its trigger above (scripts/check-goals.js checks this).
    const PROJECT_HINTS = {
        p_field_journal:  ['Complete 2 runs.', s => [s.stats.runs, 2]],
        p_tavern_sign:    ['Complete 3 runs.', s => [s.stats.runs, 3]],
        p_idle_hands:     ['Let adventurers rest at camp for 20 seconds.', s => [Math.floor(s.stats.restSeconds), 20]],
        p_second_company: ['Have 3 adventurers on your roster.', s => [s.roster.length, 3]],
        p_squad_4:        ['Have 3 adventurers on your roster.', s => [s.roster.length, 3]],
        p_field_medic:    ['Have a company defeated once.', s => [s.stats.wipes, 1]],
        p_tonic_recipes:  ['Clear the first realm of the Crystal chain.', s => [s.realmStats.crystal_caves?.clears || 0, 1]],
        p_forward_march:  ['Clear Tier 3 in any realm.', s => [maxTierCleared(s), 3]],
        p_glint_lure:     ['Click 3 Rift Glints.', s => [s.stats.glints, 3]],
        p_relic_rack:     ['Own 3 relics.', s => [(s.relics || []).length, 3]],
        p_squad_5:        ['Have 6 adventurers on your roster.', s => [s.roster.length, 6]],
        p_quartermaster:  ['Run 2 companies and have 6 adventurers.', s => [Math.min(2, s.parties.length) + Math.min(6, s.roster.length), 8]],
        p_assemble_map:   ['Find a Map Fragment (Verdant and Crystal realms, and the first bosses).', s => [s.stats.lifetime.map_fragment || 0, 1]],
        p_third_company:  ['Have 8 adventurers on your roster.', s => [s.roster.length, 8]],
        p_merchant:       ['Earn 8,000 gold this run.', s => [Math.floor(s.stats.lifetime.gold || 0), 8000]],
        p_scrying_pool:   ['Resolve 6 Opportunities.', s => [s.stats.opportunities, 6]],
        p_resonance:      ['Run 3 companies at once.', s => [s.parties.length, 3]],
        p_veteran_drills: ['Reach an average of Lv 15 across your roster.', s => [Math.floor(avgLevel(s)), 15]],
        p_mastery_insight:['Reach mastery 10 in any realm.', s => [maxMastery(s), 10]],
        p_battle_plans:   ['Defeat a boss.', s => [s.persist.collapses > 0 ? 1 : s.stats.bossKills, 1]],
        p_bounty_board:   ['Complete 30 runs.', s => [s.stats.runs, 30]],
        p_collapse_theory:['Defeat a boss.', s => [s.stats.bossKills, 1]],
    };
    for (const k in PROJECT_HINTS) Object.assign(PROJECTS[k], { hint: PROJECT_HINTS[k][0], need: PROJECT_HINTS[k][1] });
    function maxTierCleared(s) { let m = 0; for (const k in s.realmStats) m = Math.max(m, s.realmStats[k].maxTier || 0); return m; }
    function maxMastery(s) { let m = 0; for (const k in s.persist.mastery) m = Math.max(m, s.persist.mastery[k].level || 0); return m; }
    function avgLevel(s) { if (!s.roster.length) return 0; return s.roster.reduce((a, c) => a + RR.util.levelFromXp(c.xp), 0) / s.roster.length; }

    // ── Opportunities: generic ones + every Riftbreakers realm event ────────
    const OPPORTUNITIES = {
        forked_path: {
            title: 'Forked Path', text: 'The trail splits. One way is quiet, the other echoes with movement and glints of treasure.', safe: 1, best: 0,
            choices: [{ label: 'Take the loud path', hint: 'Extra fight, ×2.5 next chest', effect: { extraCombat: 1.5, nextChestMult: 2.5 } }, { label: 'Take the quiet path', hint: 'Heal party 15%', effect: { healPct: 0.15 } }],
        },
        trapped_chest: {
            title: 'Trapped Chest', text: 'An ornate chest bristles with tripwires.', safe: 1, best: 0,
            choices: [{ label: 'Pry it open', hint: '70%: ×3 chest. 30%: trap', effect: { gamble: { p: 0.7, win: { chestMult: 3 }, lose: { trap: 2 } } } }, { label: 'Leave it', hint: 'Nothing happens', effect: {} }],
        },
        elite_lair: {
            title: 'Elite Lair', text: 'Bones and gold litter the entrance to a den. Something big is sleeping.', safe: 1, best: 0,
            choices: [{ label: 'Wake it', hint: 'An elite fight: items and relics drop more often', effect: { eliteFight: true } }, { label: 'Sneak past', hint: 'Nothing', effect: {} }],
        },
    };
    // Puzzles (party skill checks), NPC encounters and trap rooms. kind drives the lane icon/colour.
    // check: { tag, win, lose } succeeds with 40% + 15% per member who fits the tag (max 90%).
    //   tags: mind = casters (MAT > ATK), nimble = EVA 10+ or ranged, stout = front row.
    Object.assign(OPPORTUNITIES, {
        rune_lock: {
            kind: 'puzzle', title: 'Rune Lock', text: 'A vault door is sealed by shifting runes. Someone sharp could read the sequence.', safe: 1, best: 0,
            choices: [{ label: 'Decipher it', hint: 'Mind check: ×3 chest, or a magic backlash', effect: { check: { tag: 'mind', win: { chestMult: 3 }, lose: { healPct: -0.15 } } } }, { label: 'Move on', hint: 'Nothing', effect: {} }],
        },
        pressure_plates: {
            kind: 'puzzle', title: 'Pressure Plates', text: 'A tiled hall clicks underfoot. The safe path is there, if you are quick enough to find it.', safe: 1, best: 0,
            choices: [{ label: 'Dance across', hint: 'Nimble check: next chest ×2.5, or a trap', effect: { check: { tag: 'nimble', win: { nextChestMult: 2.5 }, lose: { trap: 1.5 } } } }, { label: 'Go around', hint: 'Lose a little time, nothing else', effect: {} }],
        },
        sealed_gate: {
            kind: 'puzzle', title: 'Rusted Gate', text: 'A portcullis blocks a side room glittering with coin. It might lift with enough muscle.', safe: 1, best: 0,
            choices: [{ label: 'Force it', hint: 'Stout check: big gold, or strained backs (−10% HP)', effect: { check: { tag: 'stout', win: { gold: 90 }, lose: { healPct: -0.1 } } } }, { label: 'Leave it', hint: 'Nothing', effect: {} }],
        },
        riddle_statue: {
            kind: 'puzzle', title: 'Riddling Statue', text: '"Answer true and learn; answer false and burn." The statue\'s eyes glow.', safe: 1, best: 0,
            choices: [{ label: 'Answer', hint: 'Mind check: XP for all, or a fight', effect: { check: { tag: 'mind', win: { xp: 60 }, lose: { battle: true } } } }, { label: 'Stay silent', hint: 'Nothing', effect: {} }],
        },
        wandering_merchant: {
            kind: 'npc', title: 'Wandering Merchant', text: 'A cloaked peddler with an overloaded pack waves you over. "Rare goods, fair prices!"', safe: 1, best: 0,
            choices: [{ label: 'Buy a mystery item', hint: 'Pay gold (scaled): an uncommon item', effect: { gold: -60, item: 'uncommon' } }, { label: 'Wave politely', hint: 'Nothing', effect: {} }],
        },
        lost_scout: {
            kind: 'npc', title: 'Lost Scout', text: 'A scout from another camp, half-starved and turned around. She knows these halls.', safe: 0, best: 0,
            choices: [{ label: 'Share rations', hint: 'She marks a cache: next chest ×2, heal 10%', effect: { nextChestMult: 2, healPct: 0.1 } }, { label: 'Rob her', hint: 'Some gold, and a tougher fight ahead', effect: { gold: 40, extraCombat: 1.3 } }],
        },
        wounded_knight: {
            kind: 'npc', title: 'Wounded Knight', text: 'A knight leans on a broken blade. "Help me finish the beast that did this, and my reward is yours."', safe: 1, best: 0,
            choices: [{ label: 'Join the hunt', hint: 'An elite fight, then a rare item', effect: { eliteFight: true, item: 'rare' } }, { label: 'Bandage and go', hint: 'Heal party 10%', effect: { healPct: 0.1 } }],
        },
        hermit_alchemist: {
            kind: 'npc', title: 'Hermit Alchemist', text: 'A hermit stirs a bubbling pot in an alcove. "Taste-testers wanted. Mostly safe."', safe: 1, best: 0,
            choices: [{ label: 'Drink up', hint: '75%: heal 30% and +1 Battle Tonic. 25%: lose 15% HP', effect: { gamble: { p: 0.75, win: { healPct: 0.3, res: { battle_tonic: 1 } }, lose: { healPct: -0.15 } } } }, { label: 'Buy potions', hint: 'Pay gold (scaled): 3 Health Potions', effect: { gold: -25, res: { health_potion: 3 } } }],
        },
        spike_corridor: {
            kind: 'trap', title: 'Spike Corridor', text: 'Holes line the walls of a narrow corridor. Bones line the floor.', safe: 1, best: 0,
            choices: [{ label: 'Sprint through', hint: 'Nimble check: a chest beyond, or a nasty trap', effect: { check: { tag: 'nimble', win: { chestMult: 2 }, lose: { trap: 2.5 } } } }, { label: 'Find a detour', hint: 'Small trap risk', effect: { gamble: { p: 0.7, win: {}, lose: { trap: 0.7 } } } }],
        },
        collapsing_bridge: {
            kind: 'trap', title: 'Collapsing Bridge', text: 'A rope bridge sways over a chasm. On the far side, an untouched shrine.', safe: 1, best: 0,
            choices: [{ label: 'Cross carefully', hint: 'Stout check: XP and gold, or a fall (−20% HP)', effect: { check: { tag: 'stout', win: { xp: 40, gold: 50 }, lose: { healPct: -0.2 } } } }, { label: 'Turn back', hint: 'Nothing', effect: {} }],
        },
        gas_vent: {
            kind: 'trap', title: 'Poison Vents', text: 'Green mist hisses from the floor around a gilded coffer.', safe: 1, best: 0,
            choices: [{ label: 'Hold your breath', hint: '60%: ×2.5 chest. 40%: everyone loses 12% HP', effect: { gamble: { p: 0.6, win: { chestMult: 2.5 }, lose: { healPct: -0.12 } } } }, { label: 'Back away', hint: 'Nothing', effect: {} }],
        },
    });
    // Event chains: a choice with `follow` plants the named follow-up later in the same run. Entries
    // marked `chain` only appear as follow-ups, never at random.
    Object.assign(OPPORTUNITIES, {
        strange_map: {
            kind: 'npc', title: 'A Strange Map', text: 'A scrap of hide, inked with a path through these very halls and an X near the end.', safe: 1, best: 0,
            choices: [{ label: 'Follow the map', hint: 'Its X lies further on this run', effect: { follow: 'x_marks' } }, { label: 'Sell it later', hint: 'Some gold (scaled)', effect: { gold: 30 } }],
        },
        x_marks: {
            chain: true, kind: 'npc', title: 'X Marks the Spot', text: 'The map was true. The stones here are loose, and something is buried beneath.', safe: 0, best: 0,
            choices: [{ label: 'Dig it up', hint: '80%: ×4 chest. 20%: a trap', effect: { gamble: { p: 0.8, win: { chestMult: 4 }, lose: { trap: 1.5 } } } }, { label: 'Leave it buried', hint: 'Nothing', effect: {} }],
        },
        injured_fox: {
            kind: 'npc', title: 'Injured Fox', text: 'A rift-fox with a thorn in its paw watches you, too tired to run.', safe: 0, best: 0,
            choices: [{ label: 'Tend its paw', hint: 'It might remember you later this run', effect: { follow: 'fox_returns' } }, { label: 'Leave it be', hint: 'Nothing', effect: {} }],
        },
        fox_returns: {
            chain: true, kind: 'npc', title: 'The Fox Returns', text: 'The fox you helped trots out of the dark and tugs at a sleeve, then waits.', safe: 0, best: 0,
            choices: [{ label: 'Follow the fox', hint: 'Next chest ×3, and some moonbloom', effect: { nextChestMult: 3, res: { moonbloom: 3 } } }, { label: 'Shoo it away', hint: 'Nothing', effect: {} }],
        },
        smugglers_crate: {
            kind: 'npc', title: "Smuggler's Offer", text: '"Carry this crate to the far end and I\'ll make it worth your while. Don\'t open it."', safe: 1, best: 0,
            choices: [{ label: 'Carry the crate', hint: 'A tougher fight ahead, then a drop-off', effect: { extraCombat: 1.3, follow: 'smugglers_drop' } }, { label: 'Refuse', hint: 'Nothing', effect: {} }],
        },
        smugglers_drop: {
            chain: true, kind: 'npc', title: 'The Drop-off', text: 'A hooded figure waits by a cold brazier, hand out for the crate.', safe: 0, best: 1,
            choices: [{ label: 'Hand it over', hint: 'Big gold (scaled)', effect: { gold: 140 } }, { label: 'Keep it and open it', hint: 'A rare item, and a fight', effect: { item: 'rare', battle: true } }],
        },
    });
    // Riftbreakers events: { title, text, realms?, choices: [{ label, effect: { gold, xp, healPct, item, relic, memberStatMods, loseItem, battle }, resultText }] }
    function eventHint(e) {
        const p = [];
        if (e.gold) p.push(`${e.gold > 0 ? '+' : ''}${e.gold} gold (scaled)`);
        if (e.xp) p.push(`+${e.xp} XP each (scaled)`);
        if (e.healPct) p.push(e.healPct > 0 ? `heal ${Math.round(e.healPct * 100)}%` : `lose ${Math.round(-e.healPct * 100)}% HP`);
        if (e.item) p.push(`a${e.item === 'uncommon' ? 'n' : ''} ${e.item} item`);
        if (e.relic) p.push(`${e.relic} relic`);
        if (e.memberStatMods) p.push('one member: ' + Object.entries(e.memberStatMods).map(([k, v]) => `${v > 0 ? '+' : ''}${v} ${k.toUpperCase().replace('MAXHP', 'HP').replace('MAXMP', 'MP')}`).join(', ') + ' (permanent)');
        if (e.loseItem) p.push('lose an item');
        if (e.battle) p.push('a fight');
        return p.join(', ') || 'Nothing';
    }
    function eventValue(e) {
        return (e.gold || 0) / 30 + (e.xp || 0) / 40 + (e.healPct || 0) * 4 + (e.item ? { common: 1, uncommon: 2, rare: 4, legendary: 7 }[e.item] || 1 : 0)
            + (e.relic ? { common: 2, uncommon: 3, rare: 5 }[e.relic] || 2 : 0) + (e.memberStatMods ? 2.5 : 0) - (e.loseItem ? 3 : 0) - (e.battle ? 0.5 : 0);
    }
    const REALM_EVENTS = {};
    for (const [rk, r] of Object.entries(REALMS)) for (const ev of r.events) {
        if (REALM_EVENTS[ev.id]) { REALM_EVENTS[ev.id].realms.add(rk); continue; }
        const choices = ev.choices.map(ch => ({ label: ch.label, hint: eventHint(ch.effect || {}), effect: Object.assign({}, ch.effect || {}), result: ch.resultText }));
        const vals = choices.map(c => eventValue(c.effect));
        const safeIdx = choices.findIndex(c => !(c.effect.healPct < 0) && !c.effect.loseItem && !c.effect.battle);
        REALM_EVENTS[ev.id] = { title: ev.title, text: ev.text, choices, best: vals.indexOf(Math.max(...vals)), safe: safeIdx < 0 ? 0 : safeIdx, realms: new Set([rk, ...(ev.realms || [])]) };
    }

    // ── Beasts (unlocked after the first Rift Collapse; kept through collapses) ──
    // Each company has one pack-animal slot and one war-beast slot.
    const BEASTS = {
        pack_ox:      { kind: 'pack', name: 'Pack Ox', sprite: 'cow', cost: { gold: 2500, leather: 30, berries: 80 }, carry: 1, loot: 0.05, desc: '+1 potion carry, +5% loot.' },
        pack_stag:    { kind: 'pack', name: 'Pack Stag', sprite: 'deer', cost: { gold: 7000, leather: 40, moonbloom: 60 }, carry: 1, loot: 0.08, walk: 0.06, desc: '+1 potion carry, +8% loot, +6% walking speed.' },
        woolly_packer:{ kind: 'pack', name: 'Woolly Packer', sprite: 'sheep', cost: { gold: 15000, leather: 80, runite: 20 }, carry: 2, loot: 0.06, desc: '+2 potion carry, +6% loot.' },
        war_hound:    { kind: 'war', name: 'War Hound', sprite: 'wolf', job: 'wolf', cost: { gold: 3000, leather: 25, iron: 15 }, mult: 1, desc: 'A fast biter that fights beside the company.' },
        dire_wolf:    { kind: 'war', name: 'Dire Wolf', sprite: 'enemy_dire_wolf', job: 'wolf', cost: { gold: 9000, leather: 50, iron: 40 }, mult: 1.45, desc: 'Bigger, hungrier, harder to put down.' },
        thornboar:    { kind: 'war', name: 'Thornboar', sprite: 'enemy_thornboar', job: 'boar', cost: { gold: 16000, leather: 60, runite: 25 }, mult: 1.6, desc: 'A charging tank with a thick hide.' },
    };
    const BEAST_MAX_LEVEL = 10;
    // Pack: +1% loot per level, +1 carry at Lv 5 and 10. War: +12% stats per level.
    function beastTrainCost(b, lv) { const g = b.cost.gold; return { gold: Math.round(g * 0.4 * Math.pow(1.45, lv - 1)), berries: 20 * lv, leather: 5 * lv }; }

    // ── Achievements (permanent; each one gives +1% loot forever) ───────────
    // L = lifetime counters in persist.life (kept through collapses).
    const ACHIEVEMENTS = {
        first_run:   { name: 'Through the Rift', desc: 'Complete a run.', test: (s, L) => L.runs >= 1 },
        runs_100:    { name: 'Regulars', desc: 'Complete 100 runs (lifetime).', test: (s, L) => L.runs >= 100 },
        runs_1000:   { name: 'Rift Commuters', desc: 'Complete 1,000 runs (lifetime).', test: (s, L) => L.runs >= 1000 },
        first_boss:  { name: 'Giant Slayer', desc: 'Defeat a boss.', test: (s, L) => L.bosses >= 1 },
        bosses_25:   { name: 'Trophy Wall', desc: 'Defeat 25 bosses (lifetime).', test: (s, L) => L.bosses >= 25 },
        bosses_100:  { name: 'Bane of Thrones', desc: 'Defeat 100 bosses (lifetime).', test: (s, L) => L.bosses >= 100 },
        kills_1k:    { name: 'Thinning the Herd', desc: 'Defeat 1,000 enemies (lifetime).', test: (s, L) => L.kills >= 1000 },
        kills_10k:   { name: 'Rift Reaper', desc: 'Defeat 10,000 enemies (lifetime).', test: (s, L) => L.kills >= 10000 },
        gold_10k:    { name: 'Coin Purse', desc: 'Earn 10,000 gold (lifetime).', test: (s, L) => L.gold >= 1e4 },
        gold_1m:     { name: 'Rift Tycoon', desc: 'Earn 1,000,000 gold (lifetime).', test: (s, L) => L.gold >= 1e6 },
        roster_6:    { name: 'Full Table', desc: 'Have 6 adventurers at once.', test: s => s.roster.length >= 6 },
        roster_10:   { name: 'Mess Hall', desc: 'Have 10 adventurers at once.', test: s => s.roster.length >= 10 },
        three_co:    { name: 'Three Banners', desc: 'Run three companies.', test: s => s.parties.length >= 3 },
        promoted:    { name: 'Moving Up', desc: 'Promote an adventurer.', test: s => s.roster.some(c => c.origin) },
        level_30:    { name: 'Veteran', desc: 'Reach Lv 30 with anyone.', test: s => s.roster.some(c => U.levelFromXp(c.xp) >= 30) },
        level_50:    { name: 'Legend of the Rift', desc: 'Reach Lv 50 with anyone.', test: s => s.roster.some(c => U.levelFromXp(c.xp) >= 50) },
        relics_5:    { name: 'Curio Cabinet', desc: 'Own 5 relics.', test: s => s.relics.length >= 5 },
        relics_15:   { name: 'Reliquary', desc: 'Own 15 relics.', test: s => s.relics.length >= 15 },
        legendary:   { name: 'Once in a Lifetime', desc: 'Own a legendary item.', test: s => Object.values(s.items).some(i => CT.items[i.key]?.rarity === 'legendary') },
        enchant_10:  { name: 'Overcharged', desc: 'Enchant an item to +10.', test: s => Object.values(s.items).some(i => i.ench >= 10) },
        tier_5:      { name: 'Deeper', desc: 'Clear Tier 5 anywhere.', test: s => maxTierCleared(s) >= 5 },
        tier_10:     { name: 'Deeper Still', desc: 'Clear Tier 10 anywhere.', test: s => maxTierCleared(s) >= 10 },
        tier_15:     { name: 'The Bottom', desc: 'Clear Tier 15 anywhere.', test: s => maxTierCleared(s) >= 15 },
        all_chains:  { name: 'Cartographer', desc: 'Discover a realm in every chain.', test: s => CHAIN_ORDER.every(ch => REALM_ORDER.some(k => REALMS[k].chain === ch && s.unlockedRealms[k])) },
        collapse_1:  { name: 'It All Comes Down', desc: 'Collapse the rift.', test: s => s.persist.collapses >= 1 },
        collapse_5:  { name: 'Serial Collapser', desc: 'Collapse the rift 5 times.', test: s => s.persist.collapses >= 5 },
        pressure_3:  { name: 'Under Pressure', desc: 'Unlock Rift Pressure III.', test: s => s.pressureUnlocked >= 3 },
        beast:       { name: 'Beast Friend', desc: 'Tame a beast.', test: s => Object.keys(s.persist.beasts || {}).length >= 1 },
        tactician:   { name: 'Battle Planner', desc: 'Give an adventurer a tactic.', test: s => s.roster.some(c => c.tactics?.length) },
        challenge_1: { name: 'Self-Imposed', desc: 'Complete a Rift Challenge.', test: s => Object.keys(s.persist.challenges || {}).length >= 1 },
        challenge_all: { name: 'No Excuses', desc: 'Complete every Rift Challenge.', test: s => Object.keys(CHALLENGES).every(k => s.persist.challenges?.[k]) },
        sever_1:     { name: 'Cut Loose', desc: 'Sever the Anchor.', test: s => (s.persist.severs || 0) >= 1 },
        sever_3:     { name: 'Driftwalker', desc: 'Drop the anchor in 3 different sites.', test: s => Object.keys(s.persist.sites || {}).length + (s.persist.site ? 1 : 0) >= 3 },
        delve_10:    { name: 'Into the Deep', desc: 'Reach floor 10 of the Deep Delve.', test: s => (s.persist.delve?.best || 0) >= 10 },
        delve_50:    { name: 'Abyssal Diver', desc: 'Reach floor 50 of the Deep Delve.', test: s => (s.persist.delve?.best || 0) >= 50 },
        empowered:   { name: 'Polished to a Shine', desc: 'Fully empower a relic.', test: s => Object.values(s.persist.relicLv || {}).some(v => v >= RELIC_EMPOWER.max) },
        relic_set:   { name: 'Matched Set', desc: 'Carry 3 relics of one set on a company.', test: s => s.parties.some(p => { const n = {}; for (const k of p.relics || []) { const x = RELIC_SET_OF[k]; if (x) n[x] = (n[x] || 0) + 1; } return Object.values(n).some(v => v >= 3); }) },
        opps_50:     { name: 'Decisive', desc: 'Answer 50 Opportunities yourself (lifetime).', test: (s, L) => L.opps >= 50 },
    };

    // ── Realm mastery milestones: each realm's own perks, read from persist.mastery (so kept forever) ──
    const MASTERY_PERKS = [
        { at: 10, key: 'chest',  name: 'Trailwise',        desc: 'One extra chest on every run here.' },
        { at: 25, key: 'elite',  name: 'Hunting Grounds',  desc: 'Every run here has at least one elite pack (better item and relic drops).' },
        { at: 50, key: 'opp',    name: 'Second Sight',     desc: 'Up to two Opportunities on every run here.' },
        { at: 75, key: 'stamina',name: 'Old Haunts',       desc: 'Runs here cost 25% less stamina.' },
        { at: 99, key: 'master', name: 'Realm Master',     desc: '+25% loot here.' },
    ];
    // ── Trail finds: small things picked up while walking between encounters ──
    // rate: chance per walking second (about one find per run). EARLY_WALK: walking-speed bonus in Act 1.
    const TRAIL = { rate: 0.09, earlyWalk: 1.15 };
    const TRAIL_FINDS = {
        forage: { weight: 55, text: 'Foraged along the trail' },
        coins:  { weight: 30, text: 'A dropped coin pouch' },
        potion: { weight: 10, text: 'A lost satchel with a Health Potion' },
        lure:   { weight: 5,  text: 'Something glints in the grass' },
    };
    // ── Rift Weather: a rotating world modifier (10–15 game minutes each) ───
    // chains: limited to those realm chains (omit = everywhere). fx drives the lane visuals.
    const WEATHER = {
        clear:         { name: 'Clear Skies', desc: 'Nothing unusual in the rift.', weight: 30, fx: null },
        gilded_winds:  { name: 'Gilded Winds', desc: '+25% gold from expeditions.', weight: 10, gold: 1.25, fx: { particle: 'gold', tint: 'rgba(255,210,90,0.06)' } },
        crystal_surge: { name: 'Crystal Surge', desc: 'Crystal & Arcane realms: +50% loot.', weight: 10, chains: ['crystal', 'arcane'], loot: 1.5, fx: { particle: 'sparkle', tint: 'rgba(110,170,255,0.08)' } },
        verdant_bloom: { name: 'Verdant Bloom', desc: 'Frontier & Verdant realms: +40% loot. Foraging +50%.', weight: 10, chains: ['scouting', 'verdant'], loot: 1.4, forage: 1.5, fx: { particle: 'petal', tint: 'rgba(120,220,120,0.05)' } },
        void_tide:     { name: 'Void Tide', desc: 'Abyss, Void Pact & Unraveling realms: enemies +15% HP, but +40% loot.', weight: 8, chains: ['shadow', 'void_pact', 'chaos'], loot: 1.4, enemyHp: 1.15, fx: { particle: 'void', tint: 'rgba(120,60,200,0.12)', fog: 'rgba(110,60,180,' } },
        arcane_storm:  { name: 'Arcane Storm', desc: '+25% combat XP and +25% MP regeneration.', weight: 8, xp: 1.25, mana: 1.25, fx: { particle: 'rain', tint: 'rgba(40,50,90,0.14)', lightning: true } },
        rift_fog:      { name: 'Rift Fog', desc: 'Walking is 15% slower, but chests hold 50% more.', weight: 8, walk: 1.15, chest: 1.5, fx: { tint: 'rgba(150,150,160,0.06)', fog: 'rgba(190,190,205,' } },
        ember_wind:    { name: 'Ember Wind', desc: 'Everyone hits 10% harder: your adventurers and their enemies.', weight: 8, dmg: 1.1, enemyAtk: 1.1, fx: { particle: 'ember', tint: 'rgba(255,120,40,0.06)' } },
    };
    const DAY_LENGTH = 480;
    // Weather Vane: shift to the next weather now, or hold this one longer. Cost tracks income, so it stays a choice.
    const VANE = { cooldown: 600, holdSeconds: 300, incomeMin: 4, min: 400 };   // game seconds per day/night cycle on the lanes

    // ── Rift Glints (golden cookies) & Collapse tree ─────────────────────────
    const GLINTS = {
        frenzy:     { weight: 40, name: 'Loot Frenzy', desc: '×3 loot for 30s', duration: 30 },
        windfall:   { weight: 30, name: 'Windfall', desc: 'Instant gold (≈90s of income)' },
        second_wind:{ weight: 20, name: 'Second Wind', desc: 'All adventurers restore full stamina' },
        haste:      { weight: 10, name: 'Rift Haste', desc: 'Parties move ×2 speed for 45s', duration: 45 },
        // After the first collapse:
        relic:      { weight: 6, late: true, name: 'Relic Glint', desc: 'A relic, as if from a boss' },
        echo:       { weight: 10, late: true, name: 'Echo Glint', desc: '+1% collapse value for the rest of this run (stacks)' },
    };
    // ── Collapse tree (the Rift Scar) ─────────────────────────────────────────
    // One branch per chain radiates from the Breach at the centre. `ring` is the distance
    // from the centre, `off` nudges a node sideways (degrees) when a ring holds two nodes.
    // `requires`: nodes that need at least 1 level first. `boss`: a chain whose boss must
    // have been slain (in any run, read from the bestiary) before the node can be bought.
    // Keystones change the rules with a downside, and only one can be attuned at a time.
    // Bridges sit between two neighbouring branches and need a node from each.
    const COLLAPSE_UPGRADES = {
        // Frontier: travel & stamina
        c_feet:       { branch: 'scouting', ring: 1, name: 'Swift Feet', max: 5, cost: l => 2 + l * 3, desc: l => `−10% walking time (${l * 10}%)` },
        c_stamina:    { branch: 'scouting', ring: 2, requires: ['c_feet'], name: 'Deep Reserves', max: 5, cost: l => 2 + l * 2, desc: l => `+25% stamina recovery (${l * 25}%)` },
        k_forced_march: { branch: 'scouting', ring: 3, kind: 'keystone', requires: ['c_stamina'], boss: 'scouting', name: 'Forced March', max: 1, cost: () => 15, desc: () => '−35% walking time, but −30% stamina recovery' },
        // Verdant: camp & economy
        c_headstart:  { branch: 'verdant', ring: 1, name: 'Headstart', max: 3, cost: l => 3 + l * 3, desc: l => `Start with ${l * 500} gold, ${l * 100} wood & stone` },
        c_greenthumb: { branch: 'verdant', ring: 2, requires: ['c_headstart'], name: 'Green Thumb', max: 5, cost: l => 3 + l * 3, desc: l => `+15% camp job speed: foraging, smithing, alchemy, study (${l * 15}%)` },
        k_overgrowth: { branch: 'verdant', ring: 3, kind: 'keystone', requires: ['c_greenthumb'], boss: 'verdant', name: 'Overgrowth', max: 1, cost: () => 15, desc: () => '+75% camp job speed, but −25% combat XP' },
        // Crystal: loot & trade
        c_loot:       { branch: 'crystal', ring: 1, name: 'Rift-Touched Loot', max: 10, cost: l => 1 + l * 2, desc: l => `+20% loot (${l * 20}%)` },
        c_appraiser:  { branch: 'crystal', ring: 2, requires: ['c_loot'], name: 'Rift Appraiser', max: 5, cost: l => 3 + l * 3, desc: l => `+10% sell price & +5% expedition gold (${l * 10}% / ${l * 5}%)` },
        k_prism_hoard:{ branch: 'crystal', ring: 3, kind: 'keystone', requires: ['c_appraiser'], boss: 'crystal', name: 'Prism Hoard', max: 1, cost: () => 18, desc: () => '+60% loot, but the Market pays half for anything you sell' },
        // Arcane: skills & study
        c_memory:     { branch: 'arcane', ring: 1, name: 'Veteran Memory', max: 5, cost: l => 4 + l * 4, desc: l => `Adventurers keep ${l * 10}% of their combat XP` },
        c_lucid:      { branch: 'arcane', ring: 2, requires: ['c_memory'], name: 'Lucid Study', max: 5, cost: l => 4 + l * 3, desc: l => `+10% combat XP & +5% magic power (${l * 10}% / ${l * 5}%)` },
        k_scholars_oath: { branch: 'arcane', ring: 3, kind: 'keystone', requires: ['c_lucid'], boss: 'arcane', name: "Scholar's Oath", max: 1, cost: () => 20, desc: () => '+75% combat XP, but −20% loot' },
        // Abyss: raw combat
        c_strength:   { branch: 'shadow', ring: 1, name: 'Echoing Strength', max: 10, cost: l => 1 + l * 2, desc: l => `+15% damage (${l * 15}%)` },
        c_wellspring: { branch: 'shadow', ring: 2, requires: ['c_strength'], name: 'Abyssal Wellspring', max: 5, cost: l => 3 + l * 3, desc: l => `+20% mana regeneration (${l * 20}%)` },
        k_glass_company: { branch: 'shadow', ring: 3, kind: 'keystone', requires: ['c_wellspring'], boss: 'shadow', name: 'Glass Company', max: 1, cost: () => 22, desc: () => '+60% damage, but companies carry 2 fewer potions' },
        // Void Pact: time & glints
        c_glint:      { branch: 'void_pact', ring: 1, name: 'Glint Magnet', max: 3, cost: l => 2 + l * 3, desc: l => `Glints appear +25% more often (${l * 25}%)` },
        c_timesiphon: { branch: 'void_pact', ring: 2, requires: ['c_glint'], name: 'Time Siphon', max: 3, cost: l => 3 + l * 3, desc: l => `+50% Time Shard cap & +20% offline rate (${l})` },
        k_borrowed_time: { branch: 'void_pact', ring: 3, kind: 'keystone', requires: ['c_timesiphon'], boss: 'void_pact', name: 'Borrowed Time', max: 1, cost: () => 25, desc: () => 'Time Shard cap ×2 and +50% offline rate, but glints appear half as often' },
        // Kingdom: command & automation
        c_instinct:   { branch: 'kingdom', ring: 1, name: 'Seasoned Instinct', max: 1, cost: () => 5, desc: () => 'Ignored Opportunities always resolve to the best choice' },
        c_automation: { branch: 'kingdom', ring: 2, off: -9, requires: ['c_instinct'], name: 'Standing Orders', max: 1, cost: () => 6, desc: () => 'Keep Field Medic, Forward March & Quartermaster after collapsing' },
        c_barracks:   { branch: 'kingdom', ring: 2, off: 9, requires: ['c_instinct'], name: 'Rift Barracks', max: 1, cost: () => 8, desc: () => 'Start each run with Second Company & Squad Drills' },
        k_mercenary_crown: { branch: 'kingdom', ring: 3, kind: 'keystone', requires: ['c_barracks'], boss: 'kingdom', name: 'Mercenary Crown', max: 1, cost: () => 28, desc: () => 'Start each run with Third Company, but −20% expedition gold' },
        // Unraveling: chaos & risk (the whole branch wakes once the Kingdom falls)
        c_dividend:   { branch: 'chaos', ring: 1, boss: 'kingdom', name: 'Chaos Dividend', max: 5, cost: l => 5 + l * 4, desc: l => `+6% loot & +6% expedition gold (${l * 6}%)` },
        c_entropy:    { branch: 'chaos', ring: 2, requires: ['c_dividend'], boss: 'kingdom', name: 'Entropy Engine', max: 5, cost: l => 6 + l * 4, desc: l => `+5% damage, loot and combat XP (${l * 5}%)` },
        k_rift_gambit:{ branch: 'chaos', ring: 3, kind: 'keystone', requires: ['c_entropy'], boss: 'chaos', name: 'Rift Gambit', max: 1, cost: () => 35, desc: () => '+50% loot & expedition gold, but −40% stamina recovery and +20% walking time' },
        // Bridges between neighbouring branches
        b_trail_rations: { kind: 'bridge', between: ['scouting', 'verdant'], requires: ['c_stamina', 'c_greenthumb'], name: 'Trail Rations', max: 1, cost: () => 10, desc: () => '+1 potion carry for every company' },
        b_prospector: { kind: 'bridge', between: ['verdant', 'crystal'], requires: ['c_greenthumb', 'c_appraiser'], name: "Prospector's Camp", max: 1, cost: () => 10, desc: () => '+25% foraging & smithing speed' },
        b_runic_appraisal: { kind: 'bridge', between: ['crystal', 'arcane'], requires: ['c_appraiser', 'c_lucid'], name: 'Runic Appraisal', max: 1, cost: () => 12, desc: () => '+15% loot & +15% combat XP' },
        b_spellblood: { kind: 'bridge', between: ['arcane', 'shadow'], requires: ['c_lucid', 'c_wellspring'], name: 'Spellblood', max: 1, cost: () => 12, desc: () => '+20% magic power' },
        b_grave_clock:{ kind: 'bridge', between: ['shadow', 'void_pact'], requires: ['c_wellspring', 'c_timesiphon'], name: 'Grave Clock', max: 1, cost: () => 12, desc: () => '+30% stamina recovery & +10% damage' },
        b_chronicler: { kind: 'bridge', between: ['void_pact', 'kingdom'], requires: ['c_timesiphon', 'c_automation'], name: 'Royal Chronicler', max: 1, cost: () => 12, desc: () => '+25% offline rate & glints appear +15% more often' },
        b_mad_court:  { kind: 'bridge', between: ['kingdom', 'chaos'], requires: ['c_barracks', 'c_entropy'], name: "Mad King's Court", max: 1, cost: () => 15, desc: () => '+15% expedition gold & +15% sell price' },
        b_wild_paths: { kind: 'bridge', between: ['chaos', 'scouting'], requires: ['c_entropy', 'c_stamina'], name: 'Wild Paths', max: 1, cost: () => 15, desc: () => '−10% walking time & +10% loot' },
    };
    // Deep nodes (ring 4): uncapped shard sinks past each keystone, so shards keep mattering once the
    // tree is maxed. They need the branch's keystone owned (not attuned). Resonance ignores them.
    const deepCost = l => Math.ceil(30 * Math.pow(1.25, l));
    const DEEP = {
        d_scouting:  { branch: 'scouting',  requires: ['k_forced_march'],    name: 'Endless Road',     desc: l => `Walking time ×0.98 per level (×${Math.pow(0.98, l).toFixed(2)})` },
        d_verdant:   { branch: 'verdant',   requires: ['k_overgrowth'],      name: 'Deep Roots',       desc: l => `+4% camp job speed per level (${l * 4}%)` },
        d_crystal:   { branch: 'crystal',   requires: ['k_prism_hoard'],     name: 'Facet Within',     desc: l => `+4% loot per level (${l * 4}%)` },
        d_arcane:    { branch: 'arcane',    requires: ['k_scholars_oath'],   name: 'Unwritten Page',   desc: l => `+4% combat XP per level (${l * 4}%)` },
        d_shadow:    { branch: 'shadow',    requires: ['k_glass_company'],   name: 'Bottomless Edge',  desc: l => `+4% damage per level (${l * 4}%)` },
        d_void_pact: { branch: 'void_pact', requires: ['k_borrowed_time'],   name: 'Hollow Hours',     desc: l => `+3% Time Shard cap per level (${l * 3}%)` },
        d_kingdom:   { branch: 'kingdom',   requires: ['k_mercenary_crown'], name: 'Tithe of Crowns',  desc: l => `+3% expedition gold per level (${l * 3}%)` },
        d_chaos:     { branch: 'chaos',     requires: ['k_rift_gambit'],     name: 'Widening Scar',    desc: l => `+2% collapse value per level (${l * 2}%)` },
    };
    for (const k in DEEP) COLLAPSE_UPGRADES[k] = Object.assign({ ring: 4, kind: 'deep', max: Infinity, cost: deepCost }, DEEP[k]);
    // Resonance: each branch with every regular node maxed gives this to everything.
    const RESONANCE = { loot: 0.03, dmg: 0.03 };

    // ── Collapse milestones: free perks for collapsing often (read from persist.collapses) ──
    const COLLAPSE_MILESTONES = [
        { at: 2,  key: 'm_tavern',  name: 'Familiar Faces',  desc: 'Start each run with the Tavern Sign hung.' },
        { at: 3,  key: 'm_relic',   name: 'Pocketed Relic',  desc: 'Keep one relic through a collapse (picked when you collapse).' },
        { at: 5,  key: 'm_gravel',  name: 'Worn Paths',      desc: 'Camp works keep their first step (gravel paths) through a collapse.' },
        { at: 8,  key: 'm_ledger',  name: "Quartermaster's Ledger", desc: 'A Ledger toggle in the Projects tab buys affordable projects for you.' },
        { at: 12, key: 'm_workshop', name: 'Standing Workshop', desc: 'Start each run with a Forge and an Alchemy Lab (level 1).' },
        { at: 20, key: 'm_swap',    name: 'Fickle Attunement', desc: 'Switch keystones twice per run instead of once.' },
    ];
    function milestone(s, key) { const m = COLLAPSE_MILESTONES.find(x => x.key === key); return !!m && (s.persist || s).collapses >= m.at; }

    // ── Rift Challenges: optional restricted runs, entered by collapsing. Slaying the goal chain's
    // boss completes the challenge, lifts the restriction and grants a permanent reward.
    // malus/reward are multipliers folded into mods() (carry and parties are flat).
    const CHALLENGES = {
        ch_lone_banner:   { name: 'Lone Banner',    unlock: { collapses: 1 },        goal: 'shadow',    desc: 'Only one company may march.',             malus: { parties: 1 },               reward: { dmg: 1.15 },  rewardDesc: '+15% damage' },
        ch_iron_rift:     { name: 'Iron Rift',      unlock: { collapses: 1 },        goal: 'crystal',   desc: 'Enemies have +60% HP and ATK.',           malus: { enemyHp: 1.6, enemyAtk: 1.6 }, reward: { loot: 1.2 }, rewardDesc: '+20% loot' },
        ch_amnesia:       { name: 'Amnesia',        unlock: { collapses: 2 },        goal: 'verdant',   desc: 'Combat XP is halved.',                    malus: { xp: 0.5 },                  reward: { xp: 1.2 },    rewardDesc: '+20% combat XP' },
        ch_still_camp:    { name: 'Still Camp',     unlock: { collapses: 2 },        goal: 'crystal',   desc: 'Camp jobs work at a quarter speed.',      malus: { jobs: 0.25 },               reward: { jobs: 1.25 }, rewardDesc: '+25% camp job speed' },
        ch_famine:        { name: 'Famine',         unlock: { collapses: 3 },        goal: 'shadow',    desc: 'Companies carry no potions.',             malus: { noCarry: true },            reward: { carry: 1 },   rewardDesc: '+1 potion carry' },
        ch_closed_market: { name: 'Closed Market',  unlock: { boss: 'arcane' },      goal: 'arcane',    desc: 'The Market will not trade with you.',     malus: { noMarket: true },           reward: { sell: 1.2 },  rewardDesc: '+20% sell price' },
        ch_long_road:     { name: 'The Long Road',  unlock: { boss: 'void_pact' },   goal: 'void_pact', desc: 'Walking takes twice as long.',            malus: { walk: 2 },                  reward: { walk: 0.9 },  rewardDesc: '−10% walking time' },
        ch_rift_tithe:    { name: 'Rift Tithe',     unlock: { boss: 'kingdom' },     goal: 'kingdom',   desc: 'Expeditions pay only 40% gold.',          malus: { gold: 0.4 },                reward: { gold: 1.2 },  rewardDesc: '+20% expedition gold' },
    };

    // ── The Deep Delve: an endless descent for one company at a time (after the first collapse) ──
    // Floor F uses a realm the company has cleared this run, at a tier picked so enemy HP grows ×hpGrowth
    // per floor whatever the realm. Floors never end; a delve ends when the company falls or retreats,
    // with all loot kept. Reaching a floor for the first time ever pays Delve Marks (persist.delve).
    const DELVE = {
        unlockCollapses: 1, stamina: 30, band: 5, eliteEvery: 5, bossEvery: 10,
        startPower: 0.5,          // floor 1 matches Wild Frontiers Tier 1
        hpGrowth: 1.12,           // enemy HP per floor (damage follows the tier curve, about ×1.07)
        floorHeal: 0.1,           // share of max HP restored between floors (knocked-out members get up)
        oppChance: 0.15,
        marks: f => 1 + Math.floor(f / 10),   // first time a floor is reached
        value: 2,                 // collapse value per floor of your deepest delve
    };
    // Delve Mark upgrades (persist.delve.upgrades). Kept through collapse and sever.
    const DELVE_UPGRADES = {
        dv_lantern: { name: "Delver's Lantern", max: 5, cost: l => 3 + l * 3, desc: l => `+15% loot and gold in the Delve per level (${l * 15}%)` },
        dv_bedroll: { name: 'Bedroll Camps', max: 3, cost: l => 4 + l * 4, desc: l => `Heal ${Math.round(100 * (0.1 + 0.1 * l))}% of max HP between floors (base 10%)` },
        dv_pitons:  { name: 'Rope & Pitons', max: 6, cost: l => 5 + l * 5, desc: l => `Start each delve up to ${l * 5} floors down (never past your best − 5)` },
        dv_satchel: { name: 'Deep Satchel', max: 2, cost: l => 6 + l * 6, desc: l => `+${l} potion carry in the Delve` },
    };
    // One-off purchases with Delve Marks.
    const DELVE_CACHES = {
        rare:      { name: 'Rare Cache', cost: 4, rarity: 'rare', desc: 'A random rare item, rolled at your current act.' },
        legendary: { name: 'Legendary Cache', cost: 14, rarity: 'legendary', desc: 'A random legendary item, rolled at your current act.' },
    };
    // Empowering a relic (persist.relicLv, kept forever): stat and gold/XP/discount bonuses grow +50% per
    // level, and helpful battle-start statuses last a turn longer. Downsides never grow. Relics that only
    // trigger effects or grant passives can't be empowered.
    const RELIC_EMPOWER = { max: 3, step: 0.5, cost: l => 4 * (l + 1) };
    const HARMFUL_STATUS = new Set(['slow', 'poison', 'burn', 'stun', 'sleep', 'doom']);
    function relicEmpowerable(r) {
        if (!r) return false;
        return Object.values(r.statMods || {}).some(v => v > 0) || (r.xpMult || 1) > 1 || (r.goldMult || 1) > 1 || (r.shopDiscount || 0) > 0
            || (r.battleStart && !HARMFUL_STATUS.has(r.battleStart.status));
    }
    // Relic sets: carrying 2 (or 3) relics of one set on a company adds the set bonus to every member.
    const RELIC_SETS = {
        warpath:   { name: 'Warpath', relics: ['whetstone', 'focus_crystal', 'glass_sigil', 'heavy_crown', 'hunting_horn', 'war_banner', 'riftheart_shard'],
            bonus: { 2: { statMods: { atk: 3, mat: 3 } }, 3: { statMods: { atk: 3, mat: 3, spd: 1 } } }, desc: { 2: '+3 ATK and MAT', 3: 'another +3 ATK and MAT, +1 SPD' } },
        bulwark:   { name: 'Bulwark', relics: ['iron_ration', 'stone_heart', 'titans_belt', 'bulwark_sigil', 'silver_veil', 'bramble_crown'],
            bonus: { 2: { statMods: { def: 3, mdf: 3, maxHp: 10 } }, 3: { statMods: { maxHp: 25 } } }, desc: { 2: '+3 DEF and MDF, +10 max HP', 3: 'another +25 max HP' } },
        fortune:   { name: 'Fortune', relics: ['merchants_seal', 'lucky_coin', 'gamblers_crown', 'trophy_belt', 'tome_of_ages', 'scholars_tome'],
            bonus: { 2: { goldMult: 1.15 }, 3: { xpMult: 1.15 } }, desc: { 2: '+15% battle gold', 3: '+15% battle XP' } },
        lifeblood: { name: 'Lifeblood', relics: ['verdant_charm', 'leech_fang', 'executioners_mark', 'phoenix_feather', 'last_stand_idol', 'oath_of_the_fallen', 'martyrs_locket', 'bloodied_banner'],
            bonus: { 2: { statMods: { maxHp: 12, def: 2 } }, 3: { statMods: { eva: 4 } } }, desc: { 2: '+12 max HP, +2 DEF', 3: '+4 EVA' } },
        arcana:    { name: 'Arcana', relics: ['soul_lantern', 'mana_font', 'crown_of_insight', 'swift_boots', 'featherweight', 'beast_whistle', 'hunters_perch'],
            bonus: { 2: { statMods: { maxMp: 10, mat: 2 } }, 3: { statMods: { mpRegen: 1 } } }, desc: { 2: '+10 max MP, +2 MAT', 3: '+1 MP per turn' } },
    };
    const RELIC_SET_OF = {};
    for (const k in RELIC_SETS) for (const r of RELIC_SETS[k].relics) RELIC_SET_OF[r] = k;

    // ── Sever the Anchor: the second reset layer. Echo upgrades survive every sever. ──
    // band groups the cards in the UI (1 cheap, 2 mid, 3 rule-breakers).
    const ANCHOR_UPGRADES = {
        a_shard_echo:      { band: 1, name: 'Shard Echo',      max: 4, cost: l => 1 + l * 2,  desc: l => `+25% Rift Shards from every collapse (${l * 25}%)` },
        a_innate_tactics:  { band: 1, name: 'Innate Tactics',  max: 1, cost: () => 2,         desc: () => 'Start every run with Battle Plans done' },
        a_scar_memory:     { band: 1, name: 'Scar Memory',     max: 3, cost: l => 2 + l * 2,  desc: l => `Get back ${l * 15}% of the shards you spent on the Scar when you sever` },
        a_rift_depths:     { band: 2, name: 'Rift Depths',     max: 3, cost: l => 4 + l * 4,  desc: l => `Realms go ${l * 5} tiers deeper (max Tier ${15 + l * 5})` },
        a_echo_veterans:   { band: 2, name: 'Echo Veterans',   max: 1, cost: () => 5,         desc: () => 'Keep one more adventurer through a collapse, and kept adventurers keep their Tier 2 class' },
        a_anchor_resonance:{ band: 2, name: 'Anchor Resonance', max: 5, cost: l => 3 + l * 3, desc: l => `+10% loot and damage per sever you have ever made, per level (${l * 10}% each)` },
        a_twin_keystone:   { band: 3, name: 'Twin Keystone',   max: 1, cost: () => 8,         desc: () => 'Attune two keystones at once' },
        a_fourth_company:  { band: 3, name: 'Fourth Company',  max: 1, cost: () => 8,         desc: () => 'A fourth company can march (after the Third Company project)' },
        a_auto_collapse:   { band: 3, name: 'Self-Collapsing Rift', max: 1, cost: () => 6,    desc: () => 'Auto-collapse when the shard gain reaches a chosen share of your best value' },
    };
    // Anchor Sites: each sever drops the new anchor in a conquered chain. While anchored there you get the
    // boon everywhere, and that chain's realms give +50% loot and mastery XP. Leaving a site turns it into
    // an Old Anchorage: each one you have left behind adds its `level` bonus for good, so rotating pays.
    // Multipliers: boon values multiply; level values are added per level (1 + v × levels).
    const ANCHOR_SITES = {
        scouting:  { name: 'Frontier Anchorage',   boon: { walk: 0.8, stamina: 1.25 }, boonDesc: '−20% walking time, +25% stamina recovery', level: { walk: -0.02 }, levelDesc: '−2% walking time' },
        verdant:   { name: 'Verdant Anchorage',    boon: { jobs: 1.4 },  boonDesc: '+40% camp job speed',     level: { jobs: 0.04 },     levelDesc: '+4% camp job speed' },
        crystal:   { name: 'Crystal Anchorage',    boon: { loot: 1.3 },  boonDesc: '+30% loot',               level: { loot: 0.04 },     levelDesc: '+4% loot' },
        arcane:    { name: 'Arcane Anchorage',     boon: { xp: 1.4, mat: 1.1 }, boonDesc: '+40% combat XP, +10% magic power', level: { xp: 0.04 }, levelDesc: '+4% combat XP' },
        shadow:    { name: 'Abyssal Anchorage',    boon: { dmg: 1.3 },   boonDesc: '+30% damage',             level: { dmg: 0.04 },      levelDesc: '+4% damage' },
        void_pact: { name: 'Void Anchorage',       boon: { shardCap: 1.5, glint: 1.3 }, boonDesc: '+50% Time Shard cap, glints +30% more often', level: { shardCap: 0.05 }, levelDesc: '+5% Time Shard cap' },
        kingdom:   { name: 'Royal Anchorage',      boon: { gold: 1.35, sell: 1.2 }, boonDesc: '+35% expedition gold, +20% sell price', level: { gold: 0.04 }, levelDesc: '+4% expedition gold' },
        chaos:     { name: 'Unraveled Anchorage',  boon: { collapse: 1.15 }, boonDesc: '+15% collapse value', level: { collapse: 0.02 }, levelDesc: '+2% collapse value' },
    };
    const ANCHORED_REALM_BONUS = 0.5;   // loot & mastery XP in the anchored chain's realms
    const FREEFALL_COLLAPSES = 3;       // collapses after a sever that pay double shards
    const SEVER_MIN_SHARDS = 600;
    const severGainFor = shards => Math.floor(3 * Math.sqrt(Math.max(0, shards) / 100));

    return {
        RESOURCES, RESOURCE_ORDER, CHAINS, CHAIN_ORDER, ACT_MODS, REALMS, REALM_ORDER, MAX_TIER, tierMods, PRESSURE, MUTATORS, MUTATOR_UNLOCK, DROPS, RARITY_BY_ACT, RELIC_BY_SOURCE,
        RESPEC_FREE_LEVEL, respecCost, RECIPES, TIER_REQ, itemPower, itemTier, enchantCost, MAX_ENCHANT, GEAR_AFFIXES, AFFIX_COUNT, rerollCost, INSCRIBE_COST, BUY_MULT, BOUNTY, BOUNTY_KINDS, SEAL_SHOP, CONTRACTS, TOME_INSIGHT_COST, TOME_LORE_COST, TRAITS, BONDS, BOND_CAP, APPLICANT_REROLL, JOBS, POTIONS, BUILDINGS, PROJECTS, OPPORTUNITIES, REALM_EVENTS,
        TRAIL, TRAIL_FINDS, MASTERY_PERKS, CAMP_SECTIONS, CAMP_TIERS, campTierCost, ACHIEVEMENTS, BEASTS, BEAST_MAX_LEVEL, beastTrainCost, WEATHER, DAY_LENGTH, VANE, GLINTS, COLLAPSE_UPGRADES, RESONANCE, COLLAPSE_MILESTONES, milestone, CHALLENGES, DELVE, DELVE_UPGRADES, DELVE_CACHES, RELIC_EMPOWER, relicEmpowerable, RELIC_SETS, RELIC_SET_OF, ANCHOR_UPGRADES, ANCHOR_SITES, ANCHORED_REALM_BONUS, FREEFALL_COLLAPSES, SEVER_MIN_SHARDS, severGainFor, maxTierCleared, maxMastery, avgLevel,
    };
})();
