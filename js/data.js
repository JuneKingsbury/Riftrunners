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
    const CHAIN_VIS = {
        scouting:  { deco: ['resources/tree.png', 'buildings/bramble.png', 'buildings/tall_grass.png', 'buildings/wildflowers.png', 'buildings/fern.png'], particle: null },
        verdant:   { deco: ['buildings/fern.png', 'buildings/mushroom_cluster.png', 'buildings/tall_grass.png', 'buildings/bog_mushrooms.png', 'resources/tree_swamp.png'], particle: 'spore' },
        crystal:   { deco: ['buildings/glowstone.png', 'resources/runite_ore.png', 'buildings/mana_crystal.png', 'resources/iron_ore.png'], particle: 'sparkle' },
        arcane:    { deco: ['buildings/bookcase.png', 'buildings/candle.png', 'buildings/desk.png', 'buildings/scriptorium.png', 'buildings/podium.png'], particle: 'mote' },
        shadow:    { deco: ['buildings/void_nexus.png', 'resources/runite_ore_red_rock.png', 'buildings/lichen_patch.png', 'buildings/candle.png'], particle: 'void' },
        void_pact: { deco: ['buildings/void_nexus.png', 'buildings/void_turret.png', 'buildings/candle.png', 'buildings/arcane_core.png'], particle: 'void' },
        kingdom:   { deco: ['buildings/statue.png', 'buildings/torch.png', 'buildings/weapon_rack.png', 'buildings/town_hall_banner.png', 'buildings/crate.png'], particle: null },
        chaos:     { deco: ['buildings/ritual_core.png', 'buildings/glowstone.png', 'buildings/void_nexus.png', 'buildings/mana_relay.png'], particle: 'chaos' },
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
                deco: vis.deco, particle: vis.particle,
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
        mana_well:       { name: 'Mana Well', sprite: 'buildings/mana_crystal.png', cost: { gold: 1500, runite: 10, void_essence: 3 }, growth: 1.2, first: 'Taps a mana well that empowers every spellcaster.', desc: '+8% MP regeneration, +3% MAT for everyone.', reveal: { void_essence: 1 } },
    };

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
        p_collapse_theory:{ name: 'Collapse Theory', cost: { void_essence: 10, gold: 5000 }, trigger: s => s.stats.bossKills >= 1, desc: 'Unlocks Rift Collapse: reset your camp for permanent Rift Shards.', log: 'The boss\'s death sends a crack through the rift itself. It could all come down.' },
    };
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

    // ── Rift Glints (golden cookies) & Collapse tree ─────────────────────────
    const GLINTS = {
        frenzy:     { weight: 40, name: 'Loot Frenzy', desc: '×3 loot for 30s', duration: 30 },
        windfall:   { weight: 30, name: 'Windfall', desc: 'Instant gold (≈90s of income)' },
        second_wind:{ weight: 20, name: 'Second Wind', desc: 'All adventurers restore full stamina' },
        haste:      { weight: 10, name: 'Rift Haste', desc: 'Parties move ×2 speed for 45s', duration: 45 },
    };
    const COLLAPSE_UPGRADES = {
        c_strength:   { name: 'Echoing Strength', max: 10, cost: l => 1 + l * 2, desc: l => `+15% damage (${l * 15}%)` },
        c_loot:       { name: 'Rift-Touched Loot', max: 10, cost: l => 1 + l * 2, desc: l => `+20% loot (${l * 20}%)` },
        c_stamina:    { name: 'Deep Reserves', max: 5, cost: l => 2 + l * 2, desc: l => `+25% stamina recovery (${l * 25}%)` },
        c_feet:       { name: 'Swift Feet', max: 5, cost: l => 2 + l * 3, desc: l => `−10% walking time (${l * 10}%)` },
        c_headstart:  { name: 'Headstart', max: 3, cost: l => 3 + l * 3, desc: l => `Start with ${l * 500} gold, ${l * 100} wood & stone` },
        c_memory:     { name: 'Veteran Memory', max: 5, cost: l => 4 + l * 4, desc: l => `Adventurers keep ${l * 10}% of their combat XP` },
        c_automation: { name: 'Standing Orders', max: 1, cost: () => 6, desc: () => 'Keep Field Medic, Forward March & Quartermaster after collapsing' },
        c_instinct:   { name: 'Seasoned Instinct', max: 1, cost: () => 5, desc: () => 'Ignored Opportunities always resolve to the best choice' },
        c_timesiphon: { name: 'Time Siphon', max: 3, cost: l => 3 + l * 3, desc: l => `+50% Time Shard cap & +20% offline rate (${l})` },
        c_glint:      { name: 'Glint Magnet', max: 3, cost: l => 2 + l * 3, desc: l => `Glints appear +25% more often (${l * 25}%)` },
        c_barracks:   { name: 'Rift Barracks', max: 1, cost: () => 8, desc: () => 'Start each run with Second Company & Squad Drills' },
    };

    return {
        RESOURCES, RESOURCE_ORDER, CHAINS, CHAIN_ORDER, ACT_MODS, REALMS, REALM_ORDER, MAX_TIER, tierMods, PRESSURE, DROPS, RARITY_BY_ACT, RELIC_BY_SOURCE,
        RECIPES, TIER_REQ, itemPower, itemTier, enchantCost, MAX_ENCHANT, JOBS, POTIONS, BUILDINGS, PROJECTS, OPPORTUNITIES, REALM_EVENTS,
        GLINTS, COLLAPSE_UPGRADES, maxTierCleared, maxMastery, avgLevel,
    };
})();
