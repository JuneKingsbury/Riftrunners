// DOM layer. Tabs re-render on an interval (cheap innerHTML); Rift Lanes keep
// persistent canvases and patch their headers in place.
var RR = globalThis.RR || (globalThis.RR = {});

RR.ui = (function () {
    const D = RR.data, S = RR.state, M = RR.sim, U = RR.util, G = RR.gfx, K = RR.cls, C = RR.content;
    let tab = 'expeditions';
    let lanes = {};           // partyId -> { root, lane, sig }
    let laneSig = '';
    let lastFull = 0;
    const $ = sel => document.querySelector(sel);
    const st = () => S.current;

    // Rewriting a button between mousedown and mouseup swallows the click, so
    // skip DOM rewrites while a pointer is held and when the markup is unchanged.
    let pointerHeld = false;
    function setHTML(el, html) {
        if (!el || pointerHeld || el._html === html) return false;
        el._html = html;
        el.innerHTML = html;
        return true;
    }

    // ── Small render helpers ─────────────────────────────────────────────────
    function icon(res, size = 16) { return `<img class="px" src="assets/${D.RESOURCES[res].icon}" width="${size}" height="${size}" alt="">`; }
    // Time Shards are a meta currency, not a resource, so they have no D.RESOURCES entry.
    function shardIcon(size = 16) { return `<img class="px" src="assets/items/chaos_shard.png" width="${size}" height="${size}" alt="⧗">`; }
    const SHARD_DESC = 'Earned while the game is closed (1 per offline second). Spend them to run the game faster.';
    // Rift Shards: the permanent currency from Rift Collapse.
    function riftIcon(size = 16) { return `<img class="px" src="assets/materials/abyss_sliver.png" width="${size}" height="${size}" alt="✧">`; }
    const RIFT_DESC = 'Earned by collapsing the rift. They survive every collapse. Spend them on permanent upgrades in the Collapse tab.';
    function collapseShown(s) { return S.proj(s, 'p_collapse_theory') || s.persist.collapses > 0 || s.persist.riftShards > 0; }
    function resName(k) { return D.RESOURCES[k]?.name || U.titleCase(k); }
    function costHtml(cost) {
        const s = st();
        return `<div class="cost">${Object.entries(cost).map(([k, v]) => `<span class="${(s.resources[k] || 0) >= v ? '' : 'no'}" ${tip(resTip(k))}>${icon(k)} ${U.fmt(v)}</span>`).join('')}</div>`;
    }
    // ── Tooltip text builders ────────────────────────────────────────────────
    function esc(t) { return String(t).replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;'); }
    function tip(t) { return t ? ` data-tip="${esc(t)}"` : ''; }
    const pct = v => Math.round(v * 100) + '%';
    const RES_DESC = {
        gold: 'Main currency. Earned from every expedition and by selling at the Market.',
        wood: 'Building material. Plentiful in the Frontier and Verdant realms; foragers gather some too.',
        stone: 'Building material. Found in the Frontier and Crystal realms.',
        hides: 'Smiths tan 2 hides into 1 leather.',
        iron_ore: 'Smiths smelt 2 ore into 1 iron bar.',
        berries: 'Main Health Potion ingredient. Foragers gather it at camp.',
        moonbloom: 'Herb used in every potion. Verdant realms and foragers.',
        leather: 'Crafting material for tier 1–2 gear.',
        iron: 'Crafting material for most gear, and some projects.',
        runite: 'Rare ore from the Crystal and Arcane realms. Tier 3+ gear.',
        void_essence: 'Volatile essence. Tonics, elixirs, tier 4 gear and Collapse Theory.',
        tome: 'Arcane knowledge. On the Roster: read one for a burst of XP, or spend several for a skill point (Insight). At the Forge: inscribe an extra affix on gear. In the Codex: buy realm mastery levels.',
        map_fragment: 'Collect 5 to Assemble the Map and reveal the Arcane chain.',
        health_potion: 'Auto-used when an adventurer drops below 35% HP: heals 50%.',
        mana_potion: 'Auto-used below 20% mana: restores 50% mana.',
        battle_tonic: 'Auto-used against bosses and elites: +35% damage for 5 rounds.',
        loot_elixir: 'Consumed when a run starts: +50% loot for that whole run.',
    };
    function resTip(k) {
        const R = D.RESOURCES[k], s = st();
        let t = `${resName(k)}\n${RES_DESC[k] || ''}`;
        if (R.sell) t += `\nSells for ${(R.sell * S.mods(s).sell).toFixed(1)} gold each.`;
        if (R.potion) t += `\nParties carry up to ${S.mods(s).carry} per run.`;
        return t;
    }
    function abilityTip(key, c) {
        const base = key.split('@')[0];
        const r = c ? K.rank(c, base) : 1;
        const a = K.ability(r > 1 ? `${base}@${r}` : base); if (!a) return key;
        const slot = K.slotOf(base);
        let t = `${a.name}${slot !== 'action' ? ` (${slot})` : ''}${a.type && a.type !== 'passive' ? ` · ${a.type}` : ''}\n${K.fillDesc(a)}`;
        const bits = [];
        if (a.mpCost) bits.push(`${a.mpCost} MP`);
        if (a.basePower) bits.push(`${a.isHeal ? 'Healing' : 'Power'} ${Math.round(a.basePower * 100)}%`);
        if (a.aoe) bits.push(a.aoe >= 2 ? 'hits everyone' : 'hits target + neighbours');
        if (a.chargeTime) bits.push('charges before casting');
        if (a.chance != null && slot === 'reaction') bits.push(`${Math.round(a.chance * 100)}% chance`);
        if (bits.length) t += '\n' + bits.join(' · ');
                if (c && K.upgradeable(base) && r < K.MAX_RANK) t += `\nRank ${['', 'I', 'II', 'III'][r + 1]}: +20% power, −15% MP${r + 1 === 3 ? ', +1 status turn' : ''}.`;
        return t;
    }
    function tierTip(realmKey, tier) {
        const m = D.tierMods(tier);
        return `Tier ${tier}\nEnemy HP ×${m.hpMult.toFixed(2)} · damage ×${m.dmgMult.toFixed(2)}\nEnemy count ×${m.countMult.toFixed(2)} · elite chance ${pct(m.eliteChance)}\nLoot ×${m.lootMult.toFixed(2)}${m.extraNodes ? ` · +${m.extraNodes} encounters` : ''}\nClear a tier to unlock the next.`;
    }
    // Mastery milestone perks for one realm: ✔ for reached, the level needed for the rest.
    function masteryPerksText(s, k) {
        const lv = s.persist.mastery[k]?.level || 1;
        return 'Mastery perks in this realm:\n' + D.MASTERY_PERKS.map(m => `${lv >= m.at ? '✔' : 'Lv ' + m.at}  ${m.name}: ${m.desc}`).join('\n');
    }
    function realmTip(k) {
        const R = D.REALMS[k], s = st();
        const ms = s.persist.mastery[k] || { level: 1 };
        const loot = [...new Set(R.loot.map(l => resName(l.resource)))].join(', ');
        const foes = R.fights ? [...new Set(R.fights.normal.flatMap(f => f.roster.map(e => e.name)))].slice(0, 6).join(', ') : '';
        return `${R.name}${R.rbName && R.rbName.replace(/^The /, '') !== R.name ? ' (' + R.rbName + ')' : ''}: ${D.CHAINS[R.chain].name} chain, difficulty ${R.difficulty}\n${R.blurb || ''}\n${R.nodes} encounters · foes: ${foes}${R.boss ? `\nBoss: ${R.boss.name} (${R.boss.phases.length} phases)` : ''}\nLoot: ${loot}\nMastery Lv ${ms.level}: +${ms.level - 1}% loot, +${((ms.level - 1) * 0.5).toFixed(1)}% walk speed.${(n => n ? `\nNext mastery perk at Lv ${n.at}: ${n.name}.` : '')(M.nextMasteryPerk(s, k))}\nEach run costs ${M.runCost(R, 1)}+ stamina.`;
    }
    const STAT_HELP = 'HP/MP: health and mana. ATK vs DEF: physical (damage = ATK×2 − DEF). MAT vs MDF: magic. SPD: how often they act. EVA: % to dodge physical attacks.';
    const NODE_TIP = {
        combat: 'Combat: a pack of realm enemies. Kills drop gold and sometimes materials.',
        elite: 'Elite: a tougher pack led by a leader with special affixes. Better item and relic drops.',
        chest: 'Chest: one or two rolls on the realm loot table, plus gold.',
        trap: 'Trap: damages a random adventurer. Rangers can spot and disarm traps.',
        opportunity: 'Opportunity: a choice you get about 14 seconds to make. Ignored ones take the safe option. Above 1× the game slows to 1× while one waits (toggle under Time Shards).',
        boss: 'Boss: a multi-phase fight with guaranteed bonus loot and a chance at unique gear.',
    };
    function memberTip(c, m) {
        const s = st(), stt = S.charStats(s, c);
        let t = `${c.name}, Lv ${S.level(c)} ${U.titleCase(c.race)} ${K.className(c.job)}\n${c.trait ? `${D.TRAITS[c.trait].name}: ${D.TRAITS[c.trait].desc}\n` : ''}`;
        if (m) t += `HP ${Math.ceil(m.hp)}/${m.base.maxHp}${m.base.maxMp ? ` · MP ${Math.floor(m.mp)}/${m.base.maxMp}` : ''}\n`;
        t += `ATK ${stt.atk.toFixed(0)} · DEF ${stt.def.toFixed(0)} · MAT ${stt.mat.toFixed(0)} · MDF ${stt.mdf.toFixed(0)} · SPD ${stt.spd} · EVA ${stt.eva}\n`;
        if (m && Object.keys(m.st).length) t += 'Status: ' + Object.keys(m.st).filter(k => m.st[k] > 0).map(k => RR.combat.STATUS_NAME[k] || k).join(', ') + '\n';
        t += `Stamina ${Math.floor(c.stamina)}/${S.STAMINA_MAX}\nSkills: ${K.actions(c).map(a => K.ability(a)?.name).join(', ') || 'Attack only'}`;
        const lo = c.loadout || {};
        t += `\nReaction: ${lo.reaction ? K.ability(lo.reaction).name : '—'} · Support: ${lo.support ? K.ability(lo.support).name : '—'}`;
        return t;
    }
    // Stamina bar tooltip: what the number means, what the next run costs, how fast it refills.
    function staminaTip(c) {
        const s = st(), now = Math.floor(c.stamina), max = S.STAMINA_MAX;
        const p = M.partyOf(s, c.id), away = M.isAway(s, c), tr = c.trait && D.TRAITS[c.trait];
        const mult = tr?.staminaCost || 1;
        const perMin = job => M.staminaRegen(s, c, job) * 60;
        const fullIn = rate => rate > 0 && now < max ? U.fmtTime(Math.ceil((max - c.stamina) / rate * 60)) : null;
        const job = M.jobUnlocked(s, c.work) ? c.work : 'rest';
        let t = `Stamina ${now}/${max}\nEvery expedition costs stamina from each member when it sets out: 10 + 1.5 × realm difficulty + 1.5 × tier. A company waits at camp until every member can pay.`;
        if (p?.realm) { const cost = Math.round(M.runCost(D.REALMS[p.realm], p.tier) * mult); t += `\nNext ${D.REALMS[p.realm].name} T${p.tier} run: ${cost} stamina${now >= cost ? ` (${Math.floor(c.stamina / cost)} run${Math.floor(c.stamina / cost) === 1 ? '' : 's'} in the tank)` : ' (not enough yet)'}.`; }
        t += `\n\nStamina only recovers at camp, never during a run.`;
        if (job === 'rest') t += `\nResting: +${perMin('rest').toFixed(1)} per minute${fullIn(perMin('rest')) ? `, full in ${fullIn(perMin('rest'))}` : ''}.`;
        else t += `\n${D.JOBS[job].name}: +${perMin(job).toFixed(1)} per minute${fullIn(perMin(job)) ? `, full in ${fullIn(perMin(job))}` : ''}.\nResting instead: +${perMin('rest').toFixed(1)} per minute (twice as fast).`;
        if (away) t += `\n${c.name} is on an expedition, so recovery starts when they get back.`;
        t += `\nFaster with Bunkhouse levels, Bunks camp works (resting) and the Deep Reserves collapse upgrade.`;
        if (tr && (tr.staminaCost || tr.regen)) t += `\n${tr.name}: ${tr.desc}`;
        return t;
    }
    function buildingNow(k, lv) {
        const s = st(), m = S.mods(s);
        if (!lv) return '';
        return {
            bunkhouse: `Now: +${pct(0.12 * lv)} stamina recovery`,
            tavern: `Now: roster capacity ${S.rosterCap(s)}`,
            herb_garden: `Now: +${pct(0.1 * lv)} foraging yield`,
            forge: `Now: +${pct(0.1 * lv)} smithing speed. Gear tiers need Forge 1/3/6/10.`,
            alchemy_lab: `Now: +${pct(0.1 * lv)} brewing speed, carry ${m.carry} of each potion`,
            training_yard: `Now: +${pct(0.06 * lv)} combat XP`,
            trading_post: `Now: +${pct(0.05 * lv)} sell prices, +${pct(0.04 * lv)} expedition gold`,
            library: `Now: +${pct(0.1 * lv)} scholarship, +${pct(0.02 * lv)} spell power`,
            gathering_circle: `Now: −${pct(1 - Math.pow(0.96, lv))} walking time`,
            vault: `Now: +${pct(0.05 * lv)} loot from every source`,
            mana_well: `Now: +${pct(0.08 * lv)} mana regen, +${pct(0.03 * lv)} spell power`,
            weather_vane: `Now: shift or hold the weather for ${pct(Math.pow(0.9, lv - 1))} of the base cost, holds ${U.fmtTime(D.VANE.holdSeconds + 60 * (lv - 1))}`,
        }[k] || '';
    }
    const TAB_TIP = {
        expeditions: 'Watch your parties and manage their realms, tiers and members.',
        roster: 'Recruit adventurers, assign camp jobs and equip gear.',
        camp: 'Build and upgrade camp buildings. See who is working where.',
        forge: 'Craft gear from smelted materials.',
        alchemy: 'Set potion stock targets for your alchemists.',
        market: 'Sell surplus resources for gold.',
        projects: 'One-time projects that unlock new mechanics.',
        codex: 'Realm mastery and the bestiary. Both are permanent.',
        stats: 'Achievements, lifetime records and your gold-per-hour history.',
        collapse: 'Reset for permanent Rift Shards and upgrades.',
        delve: 'The Deep Delve: an endless descent. Spend Delve Marks on upgrades, caches and empowered relics.',
        settings: 'Save, export/import, reset and dev tools.',
    };

    // Rifthold DOM stat bars (dithered sheen + white ghost recede), see js/bars.js.
    let barSeq = 0;
    function bar(cls, frac, key, width = 90) {
        const color = { hp: RR.bars.hpColor(frac), mp: RR.bars.MANA, st: RR.bars.STAMINA, xp: RR.bars.XP }[cls] || '#888';
        return RR.bars.html(key || ('tmp' + (barSeq++ % 4000)), 100 * U.clamp(frac, 0, 1), color, width, 0, cls === 'mp' ? 5 : 8);
    }
    // Toasts vanish after a few seconds, so keep the recent ones for the log's Notices filter (not saved).
    const notices = [];
    function toast(text, cls = '') {
        const t = document.createElement('div'); t.className = 'toast ' + cls; t.textContent = text;
        $('#toasts').appendChild(t); setTimeout(() => t.remove(), 3800);
        notices.unshift({ t: st()?.time || 0, text: esc(text), type: 'notice' + (cls ? ' ' + cls : '') });
        if (notices.length > 100) notices.length = 100;
    }
    function err(msg) { if (typeof msg === 'string') toast(msg, 'bad'); }
    // Collapsible section headers (same ▾/▸ style as the Forge recipe tiers); state lives in settings.folded.
    function folded(key) { return !!(st().settings.folded || {})[key]; }
    function foldHead(key, title, extra = '') {
        const f = folded(key);
        return `<h3 class="toggle-h" data-act="fold" data-k="${key}"${tip(f ? 'Click to expand.' : 'Click to collapse.')}>${f ? '▸' : '▾'} ${title}${extra ? ` <span class="dim">${extra}</span>` : ''}</h3>`;
    }
    function charPortrait(c, size = 32) {
        return `<canvas class="portrait px" data-char="${c.id}" width="${size}" height="${size}" style="width:${size}px;height:${size}px"></canvas>`;
    }
    function applicantPortrait(i, size = 48) {
        return `<canvas class="portrait px" data-ap="${i}" width="${size}" height="${size}" style="width:${size}px;height:${size}px"></canvas>`;
    }
    function paintPortraits(root) {
        root.querySelectorAll('canvas.portrait').forEach(cv => {
            const ap = cv.dataset.ap != null && Array.isArray(st().applicants) ? st().applicants[+cv.dataset.ap] : null;
            const c = ap ? { race: ap.race, look: ap.look, gear: {} } : M.charById(st(), +cv.dataset.char); if (!c) return;
            const spr = G.charSprite(c); if (!spr) { cv.dataset.retry = 1; return; }
            const x = cv.getContext('2d'); x.imageSmoothingEnabled = false; x.clearRect(0, 0, cv.width, cv.height);
            x.drawImage(spr, 0, 0, cv.width, cv.height);
            delete cv.dataset.retry; cv.dataset.painted = 1;
        });
    }
    function itemIcon(key, size) {
        if (!key) return '';
        const own = G.iconPath(key);
        const path = own !== `items/${key}.png` || G.ready(G.img(own)) ? own : `equipment_worn/${key}.png`;
        return `<img class="px" src="assets/${path}" alt=""${size ? ` style="width:${size}px;height:${size}px"` : ''} onerror="this.style.visibility='hidden'">`;
    }
    const STAT_LABEL = { maxHp: 'HP', maxMp: 'MP', atk: 'ATK', def: 'DEF', mat: 'MAT', mdf: 'MDF', spd: 'SPD', eva: 'EVA', crit: 'CRIT', mpRegen: 'MP/turn', move: 'Move', lootPct: '% loot', xpPct: '% XP' };
    const statLine = (k, v) => STAT_LABEL[k].startsWith('%') ? `+${v}${STAT_LABEL[k]}` : `${STAT_LABEL[k]} ${v > 0 ? '+' : ''}${v}`;
    function statsText(st) { return Object.entries(st).filter(([k, v]) => v && STAT_LABEL[k]).map(([k, v]) => statLine(k, v)).join(', '); }
    // Named after its strongest affix: "Iron Sword of Might +2".
    function itemName(inst) {
        const d = C.items[inst.key], af = (inst.affixes || []).slice().sort((a, b) => b.v / D.GEAR_AFFIXES[b.stat].base - a.v / D.GEAR_AFFIXES[a.stat].base)[0];
        return `${d.name}${af ? ' ' + D.GEAR_AFFIXES[af.stat].name : ''}${inst.ench ? ' +' + inst.ench : ''}`;
    }
    function affixText(inst) { return (inst.affixes || []).map(a => `${a.inscribed ? '✎ ' : ''}${statLine(a.stat, a.v)}`).join(', '); }
    function itemTip(inst) {
        const d = C.items[inst.key], rar = d.rarity || 'common';
        let t = `${itemName(inst)} (${rar} ${d.type.replace('_', ' ')} ${d.slot})\n${statsText(K.itemStats({ key: inst.key, ench: inst.ench }))}`;
        if (inst.affixes?.length) t += `\nAffixes: ${affixText(inst)}${inst.affixes.some(a => a.inscribed) ? '\n✎ = inscribed with tomes (kept on reroll, re-rolled itself)' : ''}`;
        for (const g of d.grants || []) if (C.abilities[g]) t += `\nGrants skill: ${C.abilities[g].name}: ${K.fillDesc(C.abilities[g])}`;
        for (const g of d.grantsPassive || []) if (C.abilities[g]) t += `\nGrants passive: ${C.abilities[g].name}: ${K.fillDesc(C.abilities[g])}`;
        if (d.move) t += `\nMove +${d.move}: the company walks ${5 * d.move}% faster (best traveller counts).`;
        if (inst.ench) t += `\nEnchanted +${inst.ench}: stats ×${K.enchantMult(inst.ench).toFixed(2)}`;
        const users = K.T1.filter(j => K.canEquip({ job: j }, inst.key)).map(K.className);
        t += `\nUsable by: ${users.length === K.T1.length ? 'everyone' : users.join(', ') + ' lines'}`;
        return t;
    }
    function rarityColor(key) { return K.RARITY[C.items[key]?.rarity || 'common'].color; }
    function collapseTip(s) {
        const b = M.collapseBreakdown(s), best = s.persist.bestCollapseValue || 0;
        const sm = M.shardMult(s);
        return `Collapse value breakdown\nRealm depth: ${b.depth.toFixed(1)}  (highest tier × realm difficulty ÷ 3)\nRift Pressure bonus: ${b.pressure.toFixed(1)}  (+15% of a realm's depth per pressure level cleared there)\nBosses slain: ${b.bosses}  (${b.bossCount} × 4)\nLifetime gold: ${b.gold.toFixed(1)}  (${U.fmt(b.lifetimeGold)} gold, log scale)\nRealm mastery: ${b.mastery.toFixed(1)}  (${b.masteryLevels} mastery levels × 0.25, kept through collapses)${b.delveBest ? `\nDeep Delve: ${b.delve}  (deepest floor ${b.delveBest} × ${D.DELVE.value})` : ''}${b.mult !== 1 ? `\nValue multiplier: ×${b.mult.toFixed(2)}  (Widening Scar, Unraveled Anchorage${s.echoGlints ? `, ${s.echoGlints} Echo Glint${s.echoGlints > 1 ? 's' : ''}` : ''})` : ''}\nTotal: ${M.collapseValue(s)} (best ${best})\nYou gain shards only for value above your best.${sm !== 1 ? `\nShard payout ×${sm.toFixed(2)}${s.persist.freefall > 0 ? ` (Freefall: ${s.persist.freefall} collapse${s.persist.freefall > 1 ? 's' : ''} left)` : ''}` : ''}`;
    }
    function relicTip(k) { const r = C.relics[k]; return `${r.name} (${r.rarity || 'common'} relic)\n${K.relicDesc(k)}`; }

    // ── Tabs ─────────────────────────────────────────────────────────────────
    const TAB_NAME = { expeditions: 'Expeditions', roster: 'Roster', camp: 'Camp', forge: 'Forge', alchemy: 'Alchemy', market: 'Market', projects: 'Projects', codex: 'Codex', stats: 'Stats', collapse: 'Collapse', delve: 'Delve', settings: 'Settings' };
    function tabsVisible(s) {
        const anyProj = Object.keys(s.projects).length > 0;
        return [
            ['expeditions', 'Expeditions', true],
            ['roster', 'Roster', S.proj(s, 'p_tavern_sign') || s.roster.length > 1 || S.proj(s, 'p_idle_hands') || rosterTodo(s).total > 0],
            ['camp', 'Camp', true],
            ['forge', 'Forge', S.bld(s, 'forge') > 0 || Object.keys(s.items).length > s.roster.length * 4],
            ['alchemy', 'Alchemy', S.bld(s, 'alchemy_lab') > 0],
            ['market', 'Market', (s.stats.lifetime.gold || 0) >= 30],
            ['projects', 'Projects', anyProj],
            ['codex', 'Codex', s.stats.runs >= 3],
            ['stats', 'Stats', s.stats.runs >= 3],
            ['collapse', 'Collapse', S.proj(s, 'p_collapse_theory') || s.persist.collapses > 0],
            ['delve', 'Delve', M.delveUnlocked(s)],
            ['settings', 'Settings', true],
        ].filter(t => t[2]);
    }
    // Things waiting for the player on the Roster: promotions and new upgrades.
    function rosterTodo(s) {
        const lines = [];
        for (const c of s.roster) {
            if (K.canPromote(c) && !c.autoPromote) lines.push(`${c.name} can promote`);
        }
        const stash = S.stash(s).filter(i => i.new);
        const ups = stash.filter(it => s.roster.some(c => K.canEquip(c, it.key) && K.itemScore(c, it) > K.itemScore(c, c.gear[C.items[it.key].slot] != null ? s.items[c.gear[C.items[it.key].slot]] : null) + 0.01));
        if (ups.length) lines.push(`${ups.length} new item${ups.length > 1 ? 's are upgrades' : ' is an upgrade'} for someone`);
        return { total: lines.length, lines };
    }

    function renderTabs() {
        const s = st();
        const avail = Object.values(s.projects).filter(v => v === 'available').length;
        const affordable = Object.keys(s.projects).filter(k => s.projects[k] === 'available' && M.canAfford(s, D.PROJECTS[k].cost)).length;
        setHTML($('#tabs'), tabsVisible(s).map(([k, label]) => {
            let badge = '';
            if (k === 'roster') { const td = rosterTodo(s); if (td.total) badge = `<span class="badge" style="background:var(--good)"${tip(td.lines.join('\n'))}>${td.total}</span>`; }
            if (k === 'stats' && s.newAchievement) badge = `<span class="badge" style="background:var(--gold)">🏆</span>`;
            if (k === 'projects' && avail) badge = `<span class="badge" style="${affordable ? '' : 'background:#666'}">${avail}</span>`;
            if (k === 'expeditions' && !s.opportunities.length && s.parties.some(p => { const a = laneAlerts(s, p); return a.tier || a.realms.length; })) badge = `<span class="badge" style="background:var(--good)">▲</span>`;
            if (k === 'expeditions' && s.opportunities.length) badge = `<span class="badge" style="background:var(--gold)">!</span>`;
            return `<button data-act="tab" data-k="${k}"${tip(TAB_TIP[k])} class="${tab === k ? 'active' : ''}">${label}${badge}</button>`;
        }).join(''));
        updateTabFades();
    }
    // On narrow screens the tab strip scrolls sideways; fade whichever edge has more tabs past it.
    function updateTabFades() {
        const el = $('#tabs'); if (!el) return;
        const max = el.scrollWidth - el.clientWidth;
        el.classList.toggle('more-l', el.scrollLeft > 8);
        el.classList.toggle('more-r', el.scrollLeft < max - 8);
    }
    function setupTabStrip() {
        const el = $('#tabs');
        el.addEventListener('scroll', updateTabFades, { passive: true });
        window.addEventListener('resize', updateTabFades);
        // Let a vertical mouse wheel scroll the strip sideways when it overflows.
        el.addEventListener('wheel', e => {
            if (el.scrollWidth <= el.clientWidth || Math.abs(e.deltaX) > Math.abs(e.deltaY)) return;
            el.scrollLeft += e.deltaY; e.preventDefault();
        }, { passive: false });
    }
    function revealActiveTab() {
        const b = $('#tabs button.active');
        if (b) b.scrollIntoView({ block: 'nearest', inline: 'nearest', behavior: 'smooth' });
    }

    // ── Sidebar ──────────────────────────────────────────────────────────────
    const rateTrack = {};
    function renderSidebar() {
        const s = st();
        const P = s.persist;
        const sp = s.settings.speed || 1;
        const speeds = RR.main.SPEEDS;
        const cap = S.shardCap(s);
        const slow = s.settings.promptSlowdown !== false;
        setHTML($('#time-panel'), `
            <h3 style="display:flex;justify-content:space-between"><span${tip(SHARD_DESC)}>${shardIcon(16)} Time Shards</span><button class="small" data-act="mute"${tip(s.settings.muted ? 'Sound is muted. Click to unmute.' : 'Mute music and sound. Volumes are in Settings.')}>${s.settings.muted ? '🔇' : '🔊'}</button></h3>
            <div class="shards"><span class="n">${U.fmt(P.timeShards)}</span><span class="dim">/ ${U.fmt(cap)}</span></div>
            <div class="speeds">${speeds.map(v => `<button class="small ${sp === v ? 'on' : ''}" data-act="speed" data-v="${v}"${tip(v === 1 ? 'Normal speed. Costs nothing.' : `Run the whole game ${v}× faster.\nCosts ${RR.main.shardCost(v)} Time Shard${RR.main.shardCost(v) > 1 ? 's' : ''} per real second\n(${U.fmtTime(P.timeShards / RR.main.shardCost(v))} at your current bank).`)} ${v > 1 && P.timeShards <= 0 && !RR.main.dev ? 'disabled' : ''}>${v}×</button>`).join('')}</div>
            <div class="info">${RR.main.promptHold ? `<span class="gold">Held at 1× until you answer the Opportunity.</span> No shards spent.`
                : sp > 1 ? `Burning <b>${U.fmt(RR.main.shardCost(sp))}</b>/s (${U.fmtTime(P.timeShards / RR.main.shardCost(sp))} left)` : 'Running at normal speed.'}</div>
            <button class="small ${slow ? 'on' : ''}" data-act="promptSlowdown" style="margin-top:6px;width:100%"${tip(slow
                ? 'On: while an Opportunity is waiting, the game drops to 1× (no shards spent) and returns to your speed once you answer.\nClick to turn off.'
                : 'Off: above 1×, Opportunities are answered automatically, the same way an ignored one would be (the safe choice, or the best one with Scrying Pool / Seasoned Instinct).\nClick to turn on.')}>${slow ? '⏸ Slow to 1× for choices' : '⏩ Auto-choose above 1×'}</button>`);
        setHTML($('#mb-stats'), `<span class="gold"${tip(resTip('gold'))}>${icon('gold', 16)} ${U.fmt(s.resources.gold)}</span> <span class="blue"${tip('Time Shards\n' + SHARD_DESC)}>${shardIcon(16)} ${U.fmt(P.timeShards)}</span>${collapseShown(s) ? ` <span class="accent"${tip('Rift Shards\n' + RIFT_DESC)}>${riftIcon(16)} ${U.fmt(P.riftShards)}</span>` : ''}${sp > 1 ? ` <span class="pill">${sp}×</span>` : ''}${s.buffs.length ? ` <span class="gold">✦ ${s.buffs[0].name}</span>` : ''}${s.opportunities.length ? ' <span class="badge-new" style="background:var(--gold)">!</span>' : ''} <button class="small" data-act="mute" style="margin-left:auto">${s.settings.muted ? '🔇' : '🔊'}</button>`);
        const wthr = s.weather && D.WEATHER[s.weather.key];
        const wHtml = wthr ? `<div class="buff weather"${S.bld(s, 'weather_vane') ? ' data-act="vane" style="cursor:pointer"' : ''}${tip(`Rift Weather: ${wthr.name}\n${wthr.desc}\nChanges in ${U.fmtTime(Math.max(0, s.weather.until - s.time))} of game time.\nNext: ${D.WEATHER[s.weather.next].name}: ${D.WEATHER[s.weather.next].desc}${S.bld(s, 'weather_vane') ? '\nClick to use the Weather Vane.' : ''}`)}><span>☁ ${wthr.name}</span><span>${U.fmtTime(Math.max(0, s.weather.until - s.time))}</span></div>` : '';
        setHTML($('#buffs'), wHtml + s.buffs.map(b => `<div class="buff"${tip(`${b.name}\n${({ frenzy: 'All loot and gold from every source is tripled (×3) while active.', haste: 'Parties walk between encounters twice as fast.' })[b.key] || D.CONTRACTS[b.key]?.desc || ''}\nEnds in ${Math.ceil(b.until - s.time)}s of game time.`)}><span>✦ ${b.name}</span><span>${Math.ceil(b.until - s.time)}s</span></div>`).join(''));
        // resources with per-minute rates (sampled)
        const now = s.time;
        if (!rateTrack.t || now - rateTrack.t > 30) { rateTrack.prev = Object.assign({}, s.stats.lifetime); rateTrack.prevT = rateTrack.t || now; rateTrack.t = now; }
        const span = Math.max(1, now - (rateTrack.prevT || now));
        let html = collapseShown(s) ? `<div class="res"${tip('Rift Shards\n' + RIFT_DESC)}>${riftIcon(20)}<span>Rift Shards</span><span class="n accent">${U.fmt(P.riftShards)}</span><span class="rate"></span></div>` : '';
        if (P.severs > 0 || P.echoes > 0) html += `<div class="res"${tip('Anchor Echoes\n' + ECHO_DESC + (P.site ? `\nAnchored in the ${D.ANCHOR_SITES[P.site].name}.` : ''))}>${echoIcon(20)}<span>Anchor Echoes</span><span class="n" style="color:#7fb7ff">${U.fmt(P.echoes)}</span><span class="rate"></span></div>`;
        if (s.challenge) { const c = D.CHALLENGES[s.challenge]; html += `<div class="res"${tip(`Rift Challenge: ${c.name}\n${c.desc}\nGoal: slay the ${D.CHAINS[c.goal].name} chain's boss.\nReward: ${c.rewardDesc}`)}><span>⚑</span><span class="gold">${c.name}</span><span class="n"></span><span class="rate"></span></div>`; }
        for (const k of D.RESOURCE_ORDER) {
            const v = s.resources[k] || 0;
            if (v <= 0 && !(s.stats.lifetime[k] > 0)) continue;
            const r = rateTrack.prev ? ((s.stats.lifetime[k] || 0) - (rateTrack.prev[k] || 0)) / span * 60 : 0;
            html += `<div class="res"${tip(resTip(k))}>${icon(k, 20)}<span>${resName(k)}</span><span class="n">${U.fmt(v)}</span><span class="rate">${r > 0.05 ? '+' + U.fmt(r) + '/m' : ''}</span></div>`;
        }
        setHTML($('#resources'), html);
        const gh = goalsHtml(s);
        $('#goals').classList.toggle('hidden', !gh);
        setHTML($('#goals'), gh);
        setHTML($('#eventlog'), logHead(s, false) + logLines(s, 40, false));
    }

    // ── Goals card ("Next steps"): shown until the first collapse, or whenever turned on in Settings ──
    function goalsOn(s) { const g = s.settings.goals; return g === true || (g === undefined && !s.persist.collapses); }
    function goalsHtml(s) {
        if (!goalsOn(s) || s.needsClass) return '';
        const list = M.goals(s);
        if (!list.length) return '';
        return `<h3 class="goals-h"><span${tip('Suggested next steps, worked out from where you are now.\nClick one to jump to its tab.\nTurn this card on or off in Settings.')}>Next steps</span><button class="small" data-act="hideGoals"${tip('Hide this card. You can turn it back on in Settings.')}>✕</button></h3>`
            + list.map(g => `<div class="goal${g.urgent ? ' urgent' : g.ready ? ' ready' : ''}" data-act="tab" data-k="${g.tab}"${tip(`${g.text}\nClick to open the ${TAB_NAME[g.tab] || g.tab} tab.`)}>
                <div class="gl"><span>${g.urgent ? '!' : g.ready ? '▶' : '›'} ${g.text}</span>${g.progress ? `<span class="gp">${g.progress}</span>` : ''}</div>
                ${!g.ready && g.frac > 0 ? `<div class="gbar"><i style="width:${Math.round(g.frac * 100)}%"></i></div>` : ''}</div>`).join('');
    }

    // ── Event log: filter chips, game-time stamps, full view ─────────────────
    // Notices are recent toasts. "All" leaves them out so routine confirmations don't bury the story.
    const LOG_FILTERS = { all: 'All', story: 'Story', finds: 'Finds', project: 'Projects', danger: 'Danger', notice: 'Notices' };
    const LOG_TYPES = { story: ['story'], finds: ['rare', 'glint'], project: ['project'], danger: ['danger'] };
    function logFilter(s) { return LOG_FILTERS[s.settings.logFilter] ? s.settings.logFilter : 'all'; }
    function logEntries(s) {
        const f = logFilter(s);
        if (f === 'notice') return notices;
        return f === 'all' ? s.log : s.log.filter(l => LOG_TYPES[f].includes(l.type));
    }
    function ago(s, l) { const d = Math.max(0, s.time - (l.t || 0)); return d < 60 ? 'now' : U.fmtTime(Math.floor(d / 60) * 60); }
    function logHead(s, full) {
        const f = logFilter(s);
        return `<div class="loghead">${Object.entries(LOG_FILTERS).map(([k, v]) => `<button class="chip${f === k ? ' on' : ''}" data-act="logFilter" data-k="${k}">${v}</button>`).join('')}
            ${full ? '' : `<button class="chip" data-act="logModal"${tip('Open the full log (L).')}>⤢</button>`}</div>`;
    }
    function logLines(s, n, full) {
        const list = logEntries(s).slice(0, n);
        if (!list.length) return `<div class="dim l">Nothing here yet.</div>`;
        return list.map(l => `<div class="l ${l.type}"${full ? '' : tip(`${ago(s, l)} ago (game time)`)}>${full ? `<span class="lt">${ago(s, l)}</span>` : ''}${l.text}</div>`).join('');
    }
    function logModal() {
        const s = st();
        modal(`<h2>Event log</h2>${logHead(s, true)}<div class="eventlog full">${logLines(s, 300, true)}</div>
            <p class="dim">Times are game time since each entry. The log keeps the last 300 entries of this run, and Notices keeps the last 100 pop-ups.</p>
            <div style="text-align:right"><button data-act="closeModal">Close</button></div>`, logModal);
    }

    // ── Expeditions ──────────────────────────────────────────────────────────
    function partySig(s) { return s.parties.map(p => p.id).join(',') + '|' + tab; }

    function buildLanes() {
        const s = st();
        const view = $('#view');
        lanes = {};
        let html = `<div class="row-flex" style="margin-bottom:10px"><h2 style="margin:0">Rift Lanes</h2>
            <span class="dim">Parties loop their realm automatically. Click golden glints when they appear!</span>
            <span class="spacer" style="flex:1"></span>
            <button class="small" data-act="compact">${s.settings.compactLanes ? 'Full lanes' : 'Compact lanes'}</button></div>`;
        for (const p of s.parties) {
            html += `<div class="lane ${s.settings.compactLanes ? 'compact' : ''}" id="lane-${p.id}">
                <div class="lane-head">
                    <span class="pname">${p.name}</span>
                    <select data-change="realm" data-p="${p.id}"></select><span class="realm-info pill" style="cursor:help">i</span>
                    <span class="tierctl"><button class="small" data-act="tier" data-p="${p.id}" data-d="-1">−</button><span class="tier"></span><button class="small" data-act="tier" data-p="${p.id}" data-d="1">+</button></span>
                    <span class="lane-alerts"></span>
                    <span class="status"></span>
                    <span class="spacer"></span>
                    <span class="stat lane-stats"></span>
                    <span class="lane-btns"></span>
                </div>
                <div class="nodemap"></div>
                <div class="lane-body"><canvas></canvas><div class="opp-holder"></div></div>
                <div class="lane-foot"><div class="members"></div><div class="lane-log"></div></div>
            </div>`;
        }
        if (s.parties.length < S.maxParties(s)) html += `<div class="dim">More companies available.</div>`;
        view.innerHTML = html;
        view._html = null;
        for (const p of s.parties) {
            const root = $('#lane-' + p.id);
            const cv = root.querySelector('canvas');
            const lane = new G.Lane(cv, p.id);
            cv.addEventListener('click', ev => {
                const r = cv.getBoundingClientRect();
                const cx = (ev.clientX - r.left) * (cv.width / r.width), cy = (ev.clientY - r.top) * (cv.height / r.height);
                if (lane.hitGlint(cx, cy)) grabGlint();
            });
            lanes[p.id] = { root, lane, sig: {} };
        }
        laneSig = partySig(s);
    }

    const NODE_ICON = { combat: '⚔', elite: '✪', chest: '◆', trap: '⚠', opportunity: '?', boss: '☠' };
    function updateLanes(full) {
        const s = st();
        if (partySig(s) !== laneSig) buildLanes();
        for (const p of s.parties) {
            const L = lanes[p.id]; if (!L) continue;
            const r = L.root;
            // realm select
            const unlocked = D.REALM_ORDER.filter(k => s.unlockedRealms[k]);
            const sig = unlocked.join(',') + p.realm;
            if (L.sig.realm !== sig) {
                L.sig.realm = sig;
                r.querySelector('select').innerHTML = `<option value="">— choose realm —</option>` + unlocked.map(k => {
                    const R = D.REALMS[k];
                    return `<option value="${k}" ${p.realm === k ? 'selected' : ''}>${D.CHAINS[R.chain].name}: ${R.name}${R.boss ? ' ☠' : ''}</option>`;
                }).join('');
            }
            const ut = p.realm ? M.realmStats(s, p.realm).unlockedTier : 1;
            // Make progress obvious: a newly opened tier or realm gets a pulsing chip.
            const al = laneAlerts(s, p);
            const alSig = JSON.stringify(al);
            if (L.sig.alerts !== alSig) {
                L.sig.alerts = alSig;
                r.querySelector('.lane-alerts').innerHTML = (al.tier ? `<button class="small alert" data-act="tierMax" data-p="${p.id}"${tip(`Tier ${al.tier} is open in ${D.REALMS[p.realm].name}.\nClick to move this company up to it.`)}>▲ NEW TIER ${al.tier}</button>` : '')
                    + (al.realms.length ? (k => `<button class="small alert realm" data-act="goRealm" data-p="${p.id}" data-k="${k}"${tip(`New realm discovered!\n${realmTip(k)}${al.realms.length > 1 ? `\n\nAlso new: ${al.realms.slice(0, -1).map(r => D.REALMS[r].name).join(', ')}` : ''}\n\nClick to send this company there.`)}>★ NEW REALM: ${D.REALMS[k].name}${al.realms.length > 1 ? ` (+${al.realms.length - 1})` : ''}</button>`)(al.realms[al.realms.length - 1]) : '');
                r.querySelector('.tierctl button[data-d="1"]').classList.toggle('pulse', !!al.tier);
            }
            r.querySelector('.tier').textContent = `T${p.tier}/${ut}`;
            r.querySelector('.tierctl').dataset.tip = p.realm ? tierTip(p.realm, p.tier) + `\nHighest unlocked here: T${ut}.` : 'Choose a realm first.';
            r.querySelector('select').parentElement.querySelector('.realm-info').dataset.tip = p.realm ? realmTip(p.realm) : 'Pick a realm for this company to loop.';
            // status
            let status = '';
            const chk = M.canStart(s, p);
            if (p.status === 'run') {
                const run = p.run;
                status = (run.delve ? `<span class="accent">Floor ${run.delve.floor}</span> · ` : '') + { walk: 'Exploring…', combat: 'In combat!', event: 'Searching…', pause: 'Catching breath…', opportunity: 'Awaiting your call!', return: 'Returning…' }[run.phase];
                status += ` <span class="gold">${U.fmt(run.gold)}g</span>`;
            } else if (p.status === 'defeated') status = `<span class="bad">Defeated: party is recovering</span>${isFinite(p.resumeAt) ? ` (medics in ${Math.ceil(p.resumeAt - s.time)}s)` : ''}`;
            else if (!p.running) status = '<span class="warn">Stopped</span>';
            else if (chk.reason === 'tired') {
                const need = Math.max(...chk.tired.map(c => (chk.cost - c.stamina) / (0.45 * S.mods(s).stamina * (c.work === 'rest' ? 2 : 1))));
                status = `Resting: needs ${chk.cost} stamina (~${U.fmtTime(need)})`;
            } else if (chk.reason === 'busy') status = `<span class="warn">Waiting for ${chk.busy.map(c => c.name).join(', ')} to return from another run</span>`;
            else if (!p.realm && p.mode !== 'delve') status = 'Choose a realm';
            else if (!p.members.length) status = 'No adventurers assigned';
            r.querySelector('.status').innerHTML = status;
            r.querySelector('.status').dataset.tip = p.status === 'run' ? `Gold carried this run. Banked when the party returns.\nIf the party is defeated, only half is kept.`
                : p.status === 'defeated' ? 'Defeated parties keep half their loot and pause.\nClick Resume to try again (or −1 tier to play it safe).\nThe Field Medic project resumes automatically.'
                : chk.reason === 'tired' ? `Every member needs ${chk.cost} stamina to start a run.\nAdventurers recover stamina at camp (Rest doubles it, Bunkhouse speeds it up).\nQuartermaster can rotate in benched adventurers.` : '';
            // stats
            if (S.proj(s, 'p_field_journal')) {
                const wins = p.history.reduce((a, b) => a + b, 0);
                const log = p.stats.lootLog.filter(e => e.t > s.time - 900);
                const span = Math.max(60, Math.min(900, s.time - (log[0]?.t ?? s.time)));
                const gph = log.reduce((a, e) => a + e.g, 0) / span * 3600;
                r.querySelector('.lane-stats').dataset.tip = 'Win %: last 20 runs.\ng/h: gold per hour over the last 15 minutes.';
                r.querySelector('.lane-stats').innerHTML = `Win <b>${p.history.length ? Math.round(100 * wins / p.history.length) : '–'}%</b> · <b>${U.fmt(gph)}</b> g/h · Runs <b>${p.stats.runs}</b>`;
            }
            // buttons
            const btnSig = `${JSON.stringify(p.mutators || {})}|${p.mode}|${M.delveUnlocked(s)}|${JSON.stringify(p.beasts || {})}|${JSON.stringify(s.persist.beasts)}|${p.status}|${p.running}|${p.autoAdvance}|${S.proj(s, 'p_forward_march')}|${p.relics.join()}|${p.pressure}|${s.pressureUnlocked}|${s.relics.length}`;
            if (L.sig.btn !== btnSig) {
                L.sig.btn = btnSig;
                let b = `<button class="small" data-act="editParty" data-p="${p.id}">Party</button> `;
                if (M.beastsUnlocked(s)) { const bp = M.beastOf(s, p, 'pack'), bw = M.beastOf(s, p, 'war'); b += `<button class="small" data-act="beasts" data-p="${p.id}"${tip(`Beasts\nPack: ${bp ? bp.def.name + ' Lv ' + bp.level : 'none'}\nWar: ${bw ? bw.def.name + ' Lv ' + bw.level : 'none'}\nClick to assign.`)}>Beasts ${(bp ? 1 : 0) + (bw ? 1 : 0)}/2</button> `; }
                if (M.delveUnlocked(s)) b += `<button class="small ${p.mode === 'delve' ? 'on' : ''}" data-act="delveMode" data-p="${p.id}"${tip(p.mode === 'delve'
                    ? `Delving: this company dives the Deep Delve instead of its realm, floor after floor, until it's driven back. Loot is always kept in full.\nClick to go back to ${p.realm ? D.REALMS[p.realm].name : 'its realm'} after this dive.`
                    : 'Deep Delve: send this company down an endless descent instead of its realm loop. One company at a time.\nEach new deepest floor pays Delve Marks (see the Delve tab).')}>${markIcon(14)} Delve</button> `;
                if (p.mode !== 'delve') b += `<button class="small" data-act="forecast" data-p="${p.id}"${tip('Forecast: simulate ~40 silent runs per tier with this company as it is now, to see its win chance and gold per hour before you switch.')}>📊 Forecast</button> `;
                b += `<button class="small" data-act="relics" data-p="${p.id}"${tip(`Relics: ${p.relics.map(k => C.relics[k].name).join(', ') || 'none'}${s.pressureUnlocked ? `\nRift Pressure: ${D.PRESSURE[p.pressure || 0].name}` : ''}\nClick to manage.`)}>✦ Relics ${p.relics.length}/${S.relicSlots(s)}${p.pressure ? ' · P' + ['', 'I', 'II', 'III', 'IV', 'V', 'VI'][p.pressure] : ''}${Object.keys(D.MUTATORS).filter(k => p.mutators?.[k]).map(k => ' · ' + D.MUTATORS[k].name).join('')}</button> `;
                if (S.proj(s, 'p_forward_march')) b += `<button class="small ${p.autoAdvance ? 'on' : ''}" data-act="autoAdv" data-p="${p.id}" data-tip="Advance a tier after 5 straight wins, fall back on defeat">Auto-tier</button> `;
                if (p.status === 'defeated') b += `<button class="small good" data-act="resume" data-p="${p.id}">Resume</button> <button class="small" data-act="resumeLow" data-p="${p.id}">Resume −1 tier</button>`;
                else if (p.status === 'run') b += `<button class="small bad" data-act="retreat" data-p="${p.id}" data-tip="Abort the run, keep half the loot">Retreat</button>`;
                else b += `<button class="small ${p.running ? '' : 'good'}" data-act="toggleRun" data-p="${p.id}">${p.running ? 'Stop' : 'Start'}</button>`;
                r.querySelector('.lane-btns').innerHTML = b;
            }
            // node map
            const nm = r.querySelector('.nodemap');
            if (p.run) {
                const run = p.run;
                const nmSig = run.nodes.length + ':' + run.nodeIdx + ':' + run.startTime;
                if (L.sig.nm !== nmSig) {
                    L.sig.nm = nmSig;
                    nm.innerHTML = run.nodes.map((n, i) => `<span class="n ${i < run.nodeIdx ? 'done' : i === run.nodeIdx ? 'cur' : ''}" ${tip(NODE_TIP[n.type])}>${NODE_ICON[n.type]}</span>`).join('')
                        + `<span class="prog">${run.delve ? `${markIcon(12)} Deep Delve · floor ${run.delve.floor} (deepest ${s.persist.delve.best}) · ${D.REALMS[run.realm].name}` : `${D.REALMS[run.realm].name} · Tier ${run.tier}`}${run.elixir ? ' · <span class="rare">Loot Elixir</span>' : ''}</span>`;
                }
            } else if (L.sig.nm !== 'none') { L.sig.nm = 'none'; nm.innerHTML = `<span class="prog">${p.realm ? D.REALMS[p.realm].name + ' · Tier ' + p.tier : 'No realm selected'}</span>`; }
            // members
            const memSig = p.members.join(',') + (p.run ? 'r' + p.run.startTime + p.run.party.length : '') + p.members.map(id => { const c = M.charById(s, id); return c ? Object.values(c.gear).join('.') + c.row + c.job : ''; }).join('');
            const mem = r.querySelector('.members');
            if (L.sig.mem !== memSig) {
                L.sig.mem = memSig;
                const inRun = p.run ? p.run.party.filter(u => !u.isSummon).map(u => u.cid) : [];
                const ids = [...new Set([...inRun, ...p.members])];
                mem.innerHTML = ids.map(id => {
                    const c = M.charById(s, id); if (!c) return '';
                    const joining = p.run && !inRun.includes(id), leaving = p.run && !p.members.includes(id);
                    const note = joining ? `<span class="pill warn"${tip('Joins from the next run.')}>next run</span>` : leaving ? `<span class="pill bad"${tip('Leaves when this run ends.')}>leaving</span>` : '';
                    return `<div class="mchip" data-cid="${id}" style="${joining ? 'opacity:0.6' : ''}">${charPortrait(c, 32)}<div class="nm">${c.name} <span class="dim">L${S.level(c)} ${K.className(c.job)}</span> ${note}
                        <div class="row" data-act="row" data-c="${c.id}" data-tip="Click to swap rows.\nFront row: takes +15% damage and enemies target it 3× as often.\nBack row: takes −15% damage, but melee (non-bow/crossbow/magic weapons) deals −30%.">${c.row} row</div>
                        <div class="bars"></div></div></div>`;
                }).join('') || '<span class="dim">Empty: click "Party" to assign adventurers.</span>';
                paintPortraits(mem);
            }
            mem.querySelectorAll('.mchip').forEach(ch => {
                const id = +ch.dataset.cid;
                const c = M.charById(s, id); if (!c) return;
                const m = p.run?.party.find(x => x.cid === id);
                ch.querySelector('canvas').dataset.tip = memberTip(c, m);
                const html = m
                    ? bar('hp', m.hp / m.base.maxHp, `lane:hp:${c.id}`) + (m.base.maxMp ? bar('mp', m.mp / m.base.maxMp, `lane:mp:${c.id}`) : '')
                    : bar('st', c.stamina / S.STAMINA_MAX, `lane:st:${c.id}`);
                const bEl = ch.querySelector('.bars');
                const sig = (m ? 'r' : 'c') + (m?.base.maxMp ? 'm' : '');
                if (m) delete bEl.dataset.tip; else bEl.dataset.tip = staminaTip(c);
                if (bEl.dataset.sig !== sig) { bEl.dataset.sig = sig; bEl.innerHTML = html; }
                else bEl.querySelectorAll('.stat-bar-fill').forEach((f, i) => { const v = m ? (i === 0 ? m.hp / m.base.maxHp : m.mp / m.base.maxMp) : c.stamina / S.STAMINA_MAX; f.dataset.barPct = (100 * U.clamp(v, 0, 1)).toFixed(1); if (i === 0 && m) f.style.background = RR.bars.hpColor(v); });
            });
            if (mem.querySelector('canvas[data-retry]')) paintPortraits(mem);
            // log
            const logSig = p.log.length + (p.log[0]?.text || '');
            if (L.sig.log !== logSig) { L.sig.log = logSig; r.querySelector('.lane-log').innerHTML = p.log.slice(0, 7).map(l => `<div class="${l.type}">${l.text}</div>`).join(''); }
            // opportunity
            const opp = s.opportunities.find(o => o.party === p.id);
            const oh = r.querySelector('.opp-holder');
            if (opp) {
                const def = M.oppDef(opp.key);
                if (oh.dataset.id !== opp.id) {
                    oh.dataset.id = opp.id;
                    const autoIdx = (S.proj(s, 'p_scrying_pool') || S.up(s, 'c_instinct')) ? def.best : def.safe;
                    const chk = c => c.effect.check && p.run ? ` (${Math.round(100 * M.checkChance(s, p.run, c.effect.check.tag))}%)` : '';
                    oh.innerHTML = `<div class="opp-card ${def.kind || ''}"><div class="t">${{ puzzle: '✧', npc: '☺', trap: '⚠' }[def.kind] || '?'} ${def.title}${def.kind ? ` <span class="pill">${def.kind === 'npc' ? 'encounter' : def.kind}</span>` : ''}</div><div class="txt">${def.text}</div>
                        <div class="choices">${def.choices.map((c, i) => `<button data-act="opp" data-o="${opp.id}" data-i="${i}" class="${i === def.best ? 'primary' : ''}">${c.label}${i === autoIdx ? ' <span class="dim">(auto)</span>' : ''}<small>${c.hint}${chk(c)}</small></button>`).join('')}</div>
                        <div class="always dim">Always answer <i>${def.title}</i> with: ${def.choices.map((c, i) => `<button class="chip" data-act="oppAlways" data-o="${opp.id}" data-i="${i}"${tip(`Answer "${c.label}" now, and every future ${def.title} the same way without stopping.\nClear standing answers in Settings.`)}>${c.label}</button>`).join(' ')}</div>
                        <div class="timer"><i></i></div></div>`;
                }
                oh.querySelector('.timer i').style.width = (100 * opp.remaining / opp.total) + '%';
            } else if (oh.dataset.id) { oh.dataset.id = ''; oh.innerHTML = ''; }
            r.querySelector('canvas').classList.toggle('glinty', !!(s.glint && s.glint.party === p.id));
        }
    }

    // Tiers above the company's current one that it hasn't been offered yet, and realms
    // nobody has run. Acknowledged (dismissed) per company once acted on.
    function laneAlerts(s, p) {
        const out = { tier: null, realms: [] };
        if (p.realm) {
            const ut = M.realmStats(s, p.realm).unlockedTier;
            p.seenTiers = p.seenTiers || {};
            if (ut > p.tier && ut > (p.seenTiers[p.realm] || 1)) out.tier = ut;
        }
        for (const k of D.REALM_ORDER) if (s.unlockedRealms[k] && !(s.realmStats[k]?.attempts) && !s.parties.some(q => q.realm === k)) out.realms.push(k);
        return out;
    }

    function renderLaneCanvases() {
        if (tab !== 'expeditions') return;
        const s = st();
        const vh = window.innerHeight;
        for (const id in lanes) {
            const L = lanes[id];
            const r = L.lane.cv.getBoundingClientRect();
            L.visible = r.bottom > 0 && r.top < vh;
            L.lane.audible = L.visible && !document.hidden;
            L.lane.render(s);
        }
    }

    function L_reset() { for (const id in lanes) lanes[id].sig = {}; }

    function partyModal(pid) {
        const s = st();
        const p = s.parties.find(q => q.id === pid);
        const rows = s.roster.map(c => {
            const inP = M.partyOf(s, c.id);
            const here = inP === p;
            const out = M.runOf(s, c);
            const pend = out && out !== p && here ? ' <span class="warn">(still on a run with ' + out.name + ')</span>' : out === p && !here ? '' : '';
            const busy = false;
            return `<tr><td>${here ? `<button class="small bad" data-act="unassign" data-c="${c.id}" data-p="${pid}">Remove</button>` : (inP ? `<button class="small" data-act="assign" data-c="${c.id}" data-p="${pid}"${tip(`Move ${c.name} out of ${inP.name} and into ${p.name}.${out ? '\n' + c.name + ' finishes the current run with ' + out.name + ' first.' : ''}`)}>Switch</button>` : `<button class="small good" data-act="assign" data-c="${c.id}" data-p="${pid}">Add</button>`)}</td><td>${charPortrait(c, 24)}</td><td>${c.name}</td><td>${K.className(c.job)}</td><td>L${S.level(c)}</td><td${tip(staminaTip(c))}>${bar('st', c.stamina / S.STAMINA_MAX)}</td>
                <td class="dim">${inP ? inP.name : 'Bench'}${out ? ` · <span class="warn">on a run with ${out.name}</span>` : ''}</td></tr>`;
        }).join('');
        modal(`<h2>${p.name}: party (${p.members.length}/${S.partyCap(s)})</h2>
            <p class="dim">Change members any time. ${p.status === 'run' ? '<span class="warn">This company is mid-run: changes apply from its next run.</span>' : 'Changes apply from the next run.'} Someone still out with another company joins once that run returns.</p>
            <table class="t">${rows}</table>${suppliesHtml(s, p)}<div style="margin-top:10px;text-align:right"><button data-act="closeModal">Done</button></div>`, () => partyModal(pid));
    }

    // Per-company potion thresholds and auto-retreat (party modal).
    function suppliesHtml(s, p) {
        const sel = (key, vals, cur, fmt) => `<select data-change="supply" data-p="${p.id}" data-k="${key}">${vals.map(v => `<option value="${v}" ${Math.abs(v - cur) < 1e-6 ? 'selected' : ''}>${fmt(v)}</option>`).join('')}</select>`;
        const pc = v => Math.round(v * 100) + '%';
        const sp = M.supplies(p);
        return `<h3 style="margin-top:12px">Supplies &amp; retreat</h3><div class="row-flex">
            <label class="statline"${tip('A member drinks a Health Potion when their HP drops below this. Each heals 50%.')}>Health Potion below ${sel('hp', [0.25, 0.35, 0.5, 0.65], sp.hp, pc)} HP</label>
            <label class="statline"${tip('A member drinks a Mana Potion when their MP drops below this. Each restores 50%.')}>Mana Potion below ${sel('mp', [0.1, 0.2, 0.35, 0.5], sp.mp, pc)} MP</label>
            <label class="statline"${tip('After any fight, if the whole company is below this share of its total HP, it leaves the realm with all the loot it carries (no clear, no mastery).\nA defeat only keeps half, so this trades the rest of the run for safety.\nNot used in the Deep Delve, where falling costs nothing.')}>Retreat below ${sel('retreat', [0, 0.15, 0.25, 0.4, 0.55], sp.retreat, v => v ? pc(v) + ' HP' : 'never')}</label></div>`;
    }
    // Forecast modal: silent sims for a range of tiers in a chosen realm.
    function forecastModal(pid, realm) {
        const s = st(), p = s.parties.find(q => q.id === pid); if (!p) return;
        realm = realm || p.realm || 'wild_frontiers';
        const ut = M.realmStats(s, realm).unlockedTier;
        const lo = Math.max(1, Math.min(p.realm === realm ? p.tier : ut, ut) - 2), hi = Math.min(S.maxTier(s), ut + 1);
        let rows = '';
        for (let t = lo; t <= hi; t++) {
            const f = M.forecast(s, pid, realm, t, 40, 250);
            if (!f) { rows = '<tr><td class="dim">Assign adventurers to this company first.</td></tr>'; break; }
            const wr = Math.round(f.winRate * 100), gph = f.goldPerRun / Math.max(1, f.secPerRun) * 3600;
            rows += `<tr class="${t === p.tier && realm === p.realm ? 'cur' : ''}"><td>T${t}${t > ut ? ' <span class="dim">(locked)</span>' : ''}${t === p.tier && realm === p.realm ? ' <span class="pill">now</span>' : ''}</td>
                <td class="${wr >= 90 ? 'good' : wr >= 60 ? 'warn' : 'bad'}"><b>${wr}%</b></td><td>${U.fmt(f.goldPerRun)}</td><td class="gold">${U.fmt(gph)}</td><td class="dim">${Math.round(f.secPerRun)}s</td><td class="dim">${f.runs}</td>
                <td>${t <= ut ? `<button class="small" data-act="fcGo" data-p="${pid}" data-k="${realm}" data-n="${t}">Go</button>` : ''}</td></tr>`;
        }
        const unlocked = D.REALM_ORDER.filter(k => s.unlockedRealms[k]);
        modal(`<h2>${p.name}: forecast</h2>
            <p class="dim">Silent simulated runs with this company's current members, gear, relics and pressure. Opportunities take their automatic choice and stamina is ignored. Results vary a little each time.</p>
            <label class="statline">Realm <select data-change="fcRealm" data-p="${pid}">${unlocked.map(k => `<option value="${k}" ${k === realm ? 'selected' : ''}>${D.CHAINS[D.REALMS[k].chain].name}: ${D.REALMS[k].name}</option>`).join('')}</select></label>
            <table class="t" style="margin-top:8px"><tr><th>Tier</th><th>Win</th><th>Gold/run</th><th${tip("Gold per hour of running, not counting time spent resting for stamina.")}>Gold/h (no rest)</th><th>Run time</th><th>Sims</th><th></th></tr>${rows}</table>
            <div style="margin-top:10px;text-align:right"><button data-act="forecast" data-p="${pid}" data-k="${realm}">Re-run</button> <button data-act="closeModal">Done</button></div>`);
    }

    function beastLine(key) {
        const b = D.BEASTS[key], lv = st().persist.beasts[key]?.level || 1;
        if (b.kind === 'pack') { const carry = b.carry + (lv >= 5 ? 1 : 0) + (lv >= 10 ? 1 : 0); return `+${carry} potion carry, +${Math.round((b.loot + 0.01 * (lv - 1)) * 100)}% loot${b.walk ? `, +${Math.round(b.walk * 100)}% walk speed` : ''}`; }
        const j = C.enemyJobs[b.job]; const g = b.mult * (1 + 0.12 * (lv - 1));
        return `HP ${Math.round(j.stats.maxHp * g)} · ATK ${Math.round(j.stats.atk * g)} · DEF ${Math.round(j.stats.def * g)} before company-level scaling`;
    }
    function beastModal(pid) {
        const s = st(), p = s.parties.find(q => q.id === pid); if (!p) return;
        let html = `<h2>${p.name}: beasts</h2><p class="dim">One pack animal and one war beast per company. A war beast fights as an extra ally, grows with the company's level and keeps its wounds between fights in a run. Tame and train beasts in the Camp's Beast Pen.</p>`;
        for (const kind of ['pack', 'war']) {
            const cur = M.beastOf(s, p, kind);
            html += `<h3>${kind === 'pack' ? 'Pack animal' : 'War beast'}${cur ? `: <span class="accent">${cur.def.name}</span>` : ''}</h3><table class="t">`;
            const owned = Object.keys(D.BEASTS).filter(k => D.BEASTS[k].kind === kind && s.persist.beasts[k]);
            for (const k of owned) {
                const b = D.BEASTS[k], on = cur?.key === k, other = s.parties.find(q => q !== p && q.beasts?.[kind] === k);
                html += `<tr class="${on ? 'cur' : ''}"><td><img class="px" src="assets/entities/${b.sprite}.png" width="32" height="32"></td><td>${b.name} <span class="dim">Lv ${s.persist.beasts[k].level}</span><div class="statline">${beastLine(k)}</div></td>
                    <td>${on ? `<button class="small" data-act="unbeast" data-p="${pid}" data-k="${kind}">Remove</button>` : `<button class="small good" data-act="beast" data-p="${pid}" data-k="${k}">${other ? 'Take from ' + other.name : 'Assign'}</button>`}</td></tr>`;
            }
            if (!owned.length) html += `<tr><td class="dim">None tamed yet. Visit the Beast Pen in Camp.</td></tr>`;
            html += `</table>`;
        }
        modal(html + `<p class="dim">Changes apply from the company's next run.</p><div style="margin-top:10px;text-align:right"><button data-act="closeModal">Done</button></div>`, () => beastModal(pid));
    }
    function campSectionsHtml(s) {
        const fl = s.campFloors || {};
        const built = Object.keys(D.CAMP_SECTIONS).reduce((n, k) => n + (fl[k] || 0), 0);
        if (folded('campWorks')) return `<div class="section">${foldHead('campWorks', 'Camp works', `${built} steps built`)}</div>`;
        let h = `<div class="section">${foldHead('campWorks', 'Camp works')}<p class="dim">Turn each corner of camp into a proper building: gravel paths, then real floors, then walls. Every step gives +5% speed to the job worked there (Bunks: +8% stamina recovery while resting).</p><div class="grid">`;
        for (const k in D.CAMP_SECTIONS) {
            const sec = D.CAMP_SECTIONS[k], t = fl[k] || 0, locked = sec.needs && !S.bld(s, sec.needs);
            if (locked && !t) continue;
            const maxed = t >= D.CAMP_TIERS.length, cost = maxed ? null : D.campTierCost(k, t);
            h += `<div class="card"><div class="head"><img class="px" src="assets/${sec.floors[Math.max(0, t - 1)]}"><span class="nm">${sec.name}</span><span class="lv">${t}/${D.CAMP_TIERS.length}</span></div>
                <div class="desc">${t ? `<span class="good">${D.CAMP_TIERS[t - 1].name}: +${t * (k === 'rest' ? 8 : 5)}% ${k === 'rest' ? 'rest recovery' : D.JOBS[k].name.toLowerCase() + ' speed'}</span><br>` : ''}${maxed ? 'Fully built.' : `Next: ${D.CAMP_TIERS[t].name}`}</div>
                ${maxed ? '' : costHtml(cost)}<button data-act="buildFloor" data-k="${k}" ${maxed || !M.canAfford(s, cost) ? 'disabled' : ''}>${maxed ? 'Done' : 'Build'}</button></div>`;
        }
        return h + `</div></div>`;
    }
    function beastPenHtml(s) {
        if (!M.beastsUnlocked(s)) return `<div class="section dim">🔒 Beast Pen: collapse the rift once to start taming pack animals and war beasts.</div>`;
        const tamed = Object.keys(s.persist.beasts || {}).length;
        if (folded('beastPen')) return `<div class="section">${foldHead('beastPen', 'Beast Pen', `${tamed} tamed`)}</div>`;
        let h = `<div class="section">${foldHead('beastPen', 'Beast Pen')}<p class="dim">Tamed beasts are yours for good: they survive every Rift Collapse. Assign them to companies from each lane's Beasts button.</p><div class="grid">`;
        for (const k in D.BEASTS) {
            const b = D.BEASTS[k], own = s.persist.beasts[k];
            const cost = own ? D.beastTrainCost(b, own.level) : b.cost, maxed = own && own.level >= D.BEAST_MAX_LEVEL;
            const where = s.parties.find(q => q.beasts?.[b.kind] === k);
            h += `<div class="card"><div class="head"><img class="px" src="assets/entities/${b.sprite}.png"><span class="nm">${b.name}</span><span class="lv">${own ? 'Lv ' + own.level : b.kind === 'pack' ? 'pack' : 'war'}</span></div>
                <div class="desc">${b.desc}${own ? `<br><span class="good">${beastLine(k)}</span><br><span class="dim">${where ? 'With ' + where.name : 'Unassigned'}</span>` : ''}</div>
                ${maxed ? '' : costHtml(cost)}<button data-act="${own ? 'trainBeast' : 'tameBeast'}" data-k="${k}" ${maxed || !M.canAfford(s, cost) ? 'disabled' : ''}>${own ? (maxed ? 'Max level' : 'Train') : 'Tame'}</button></div>`;
        }
        return h + `</div></div>`;
    }

    function tacticDoName(d) { return d.startsWith('skill:') ? `use ${K.ability(d.slice(6))?.name || d.slice(6)}` : (RR.combat.TACTIC_DO[d]?.name || d).toLowerCase(); }
    function tacticsModal(cid) {
        const s = st(), c = M.charById(s, cid); if (!c) return;
        const W = RR.combat.TACTIC_WHEN, Dd = RR.combat.TACTIC_DO;
        const doOpts = [...Object.entries(Dd).map(([k, v]) => [k, v.name]), ...K.actions(c).map(a => ['skill:' + a, 'Use ' + K.ability(a).name])];
        const rows = (c.tactics || []).map((r, i) => `<tr><td class="dim">${i + 1}.</td>
            <td>If <select data-change="tactic" data-c="${cid}" data-i="${i}" data-k="when">${Object.entries(W).map(([k, v]) => `<option value="${k}" ${r.when === k ? 'selected' : ''}>${v.name}</option>`).join('')}</select></td>
            <td>→ <select data-change="tactic" data-c="${cid}" data-i="${i}" data-k="do">${doOpts.map(([k, n]) => `<option value="${k}" ${r.do === k ? 'selected' : ''}>${n}</option>`).join('')}</select></td>
            <td>${i ? `<button class="small" data-act="tacticEdit" data-c="${cid}" data-i="${i}" data-k="up"${tip('Move up (checked earlier)')}>↑</button>` : ''} <button class="small bad" data-act="tacticEdit" data-c="${cid}" data-i="${i}" data-k="remove">✕</button></td></tr>`).join('');
        modal(`<h2>${c.name}: tactics</h2>
            <p class="dim">Each turn, rules are checked from the top. The first rule whose condition is true and whose action is possible decides what ${c.name} does; if none apply, ${c.name} uses their own judgement. "Target" rules keep the chosen skill but aim it at that enemy.</p>
            <table class="t">${rows || '<tr><td class="dim">No rules yet.</td></tr>'}</table>
            <div class="row-flex" style="margin-top:10px">${(c.tactics || []).length < 5 ? `<button class="small good" data-act="tacticEdit" data-c="${cid}" data-k="add">+ Add rule</button>` : '<span class="dim">5 rules max.</span>'}<span class="spacer" style="flex:1"></span><button data-act="closeModal">Done</button></div>`, () => tacticsModal(cid));
    }

    // ── Roster ───────────────────────────────────────────────────────────────
    const SLOT_LABEL = { weapon: 'Weapon', armor: 'Armor', helmet: 'Helmet', tool: 'Tool', boots: 'Boots', trinket: 'Trinket' };
    function classTip(job) {
        const c = K.cls(job);
        const st = c.stats;
        return `${K.className(job)}${c.role ? ' — ' + c.role : ''}\n${K.classDesc(job)}\nHP ${st.maxHp} · MP ${st.maxMp} · ATK ${st.atk} · DEF ${st.def} · MAT ${st.mat} · MDF ${st.mdf} · SPD ${st.spd} · EVA ${st.eva}${c.promotions ? `\nPromotes at Lv ${K.PROMOTION_LEVEL} into ${c.promotions.map(K.className).join(' or ')}.` : ''}`;
    }
    // Bonds with anyone on the roster: named tiers first, then the closest to forming.
    function bondsLine(s, c) {
        const list = M.bondsOf(s, c.id, s.roster.map(x => x.id)).sort((a, b) => b.runs - a.runs).slice(0, 4);
        if (!list.length) return '';
        const next = b => D.BONDS.find(x => x.at > b.runs);
        const help = `Bonds grow with every run two adventurers finish together (and every 2 Delve floors).\n${D.BONDS.map(x => `${x.name} at ${x.at} runs: +${Math.round(x.bonus * 100)}% damage and max HP while both are in the same company`).join('\n')}\nUp to +${Math.round(D.BOND_CAP * 100)}% in total. Bonds last through a collapse only if both are kept.`;
        return `<div class="statline"${tip(help)}>Bonds: ${list.map(b => { const o = M.charById(s, b.id), n = next(b); return `${o.name} <span class="${b.tier ? 'accent' : 'dim'}">${b.tier ? b.tier.name : `${b.runs}/${n.at}`}</span>`; }).join(' · ')}</div>`;
    }
    // Build picker: one dropdown per class the adventurer has (base class, and the promoted one).
    function buildPicker(s, c) {
        const cost = D.respecCost(S.level(c)), price = cost.gold ? `${U.fmt(cost.gold)} gold` : 'free';
        const rows = K.jobs(c).filter(j => K.builds(j).length > 1).map(j => {
            const cur = K.buildOf(c, j);
            const help = `${K.className(j)} build: ${cur.name}\n${cur.desc}\n\nOther option${K.builds(j).length > 2 ? 's' : ''}:\n${K.builds(j).filter(b => b !== cur).map(b => `${b.name}: ${b.desc}`).join('\n')}\n\nChanging build refunds every skill point and spends them again along the new plan.\nCost now: ${price} (free below Lv ${D.RESPEC_FREE_LEVEL}).${M.isAway(s, c) ? '\nOn a run now: the new skills apply from the next run.' : ''}`;
            return `<label class="statline"${tip(help)}>${K.jobs(c).length > 1 ? K.className(j) + ' build' : 'Build'} <select data-change="build" data-c="${c.id}" data-k="${j}">${K.builds(j).map(b => `<option value="${b.key}" ${b === cur ? 'selected' : ''}>${b.name}</option>`).join('')}</select></label>`;
        });
        return rows.length ? `<div class="row-flex" style="margin-top:4px">${rows.join('')}<span class="dim" style="font-size:11px">change: ${price}</span></div>` : '';
    }
    function renderRoster() {
        const s = st();
        const cost = M.act.buildingCost ? Object.assign({}, S.recruitCost(s)) : S.recruitCost(s);
        const full = s.roster.length >= S.rosterCap(s);
        let html = `<h2>Roster <span class="dim">${s.roster.length}/${S.rosterCap(s)}</span></h2>`;
        html += `<div class="section"><div class="row-flex"><h3 style="margin:0">Adventurers</h3>${S.stash(s).length ? '<button class="small" data-act="equipAll">Equip best gear (all)</button>' : ''}</div><div class="grid" style="margin-top:8px;grid-template-columns:repeat(auto-fill,minmax(330px,1fr))">`;
        for (const c of s.roster) {
            const stt = S.charStats(s, c);
            const L = S.level(c);
            const xpFrac = (c.xp - U.xpForLevel(L)) / Math.max(1, U.xpForLevel(L + 1) - U.xpForLevel(L));
            const p = M.partyOf(s, c.id), away = M.isAway(s, c);
            const jobs = Object.keys(D.JOBS).filter(j => M.jobUnlocked(s, j));
            const lo = c.loadout || {};
            const path = c.origin ? `${K.className(c.origin)} → <b>${K.className(c.job)}</b>` : `<b>${K.className(c.job)}</b>`;
            html += `<div class="card"><div class="char">${charPortrait(c, 64).replace('class="portrait', 'class="portrait big')}<div>
                <div class="head" style="margin:0"><span class="nm">${c.name}</span>${c.trait ? `<span class="pill accent"${tip(`${D.TRAITS[c.trait].name}: ${D.TRAITS[c.trait].desc}`)}>${D.TRAITS[c.trait].name}</span>` : ''}<span class="dim"${tip(`${U.titleCase(c.race)}: ${S.RACES[c.race].bonusText}\n\n${classTip(c.job)}`)}>${U.titleCase(c.race)} ${path}</span><span class="lv">Lv ${L}</span></div>
                <div${tip(`Combat XP: ${U.fmt(c.xp - U.xpForLevel(L))} / ${U.fmt(U.xpForLevel(L + 1) - U.xpForLevel(L))} to Lv ${L + 1}.\nEvery 2 levels grants a skill point, spent automatically.`)}>${bar('xp', xpFrac, 'xp:' + c.id, 150)}</div>
                <div class="statline"${tip(STAT_HELP)}>HP <b>${stt.maxHp}</b> · MP <b>${stt.maxMp}</b> · ATK <b>${Math.round(stt.atk)}</b> · DEF <b>${Math.round(stt.def)}</b> · MAT <b>${Math.round(stt.mat)}</b> · MDF <b>${Math.round(stt.mdf)}</b> · SPD <b>${stt.spd}</b> · EVA <b>${stt.eva}</b></div>
                <div class="statline">Skills: <b>${K.actions(c).map(a => `<span${tip(abilityTip(a, c))} class="hovertip">${K.ability(a).name}</span>`).join(', ') || '—'}</b></div>
                <div class="statline">Reaction <b>${lo.reaction ? `<span${tip(abilityTip(lo.reaction, c))} class="hovertip">${K.ability(lo.reaction).name}</span>` : '—'}</b> · Support <b>${lo.support ? `<span${tip(abilityTip(lo.support, c))} class="hovertip">${K.ability(lo.support).name}</span>` : '—'}</b> · Movement <b>${lo.movement ? `<span${tip(abilityTip(lo.movement, c))} class="hovertip">${K.ability(lo.movement).name}</span>` : '—'}</b></div>
                ${buildPicker(s, c)}${bondsLine(s, c)}
                <div class="row-flex" style="margin-top:4px"><button class="small" data-act="skills" data-c="${c.id}"${tip('See what this adventurer has learned and what comes next. Skill points are spent automatically along the chosen build.')}>Skills</button>${S.proj(s, 'p_battle_plans') ? `<button class="small ${c.tactics?.length ? 'on' : ''}" data-act="tactics" data-c="${c.id}"${tip(c.tactics?.length ? 'Tactics:\n' + c.tactics.map((r, i) => `${i + 1}. If ${RR.combat.TACTIC_WHEN[r.when]?.name.toLowerCase()} → ${tacticDoName(r.do)}`).join('\n') : 'No tactics set: this adventurer uses its own judgement.')}>Tactics${c.tactics?.length ? ` (${c.tactics.length})` : ''}</button>` : ''}
                    ${K.canPromote(c) ? K.cls(c.job).promotions.map(j => `<button class="small alert" data-act="promote" data-c="${c.id}" data-k="${j}"${tip(classTip(j))}>⬆ ${K.className(j)}</button>`).join('') : (!c.origin ? `<span class="dim" style="font-size:11px">Promotes at Lv ${K.PROMOTION_LEVEL}</span>` : '')}</div>
                <div class="gear">${S.SLOTS.map(sl => { const it = c.gear[sl] != null ? s.items[c.gear[sl]] : null; return `<div class="slot" data-act="gearSlot" data-c="${c.id}" data-k="${sl}" style="cursor:pointer;${it ? `border-color:${rarityColor(it.key)}` : ''}"${tip(it ? itemTip(it) + '\n\nClick to change.' : `${SLOT_LABEL[sl]}: empty. Click to equip.`)}>${it ? itemIcon(it.key) : `<span class="dim" style="font-size:9px">${SLOT_LABEL[sl].slice(0, 4)}</span>`}</div>`; }).join('')}
                    ${S.stash(s).some(i => K.canEquip(c, i.key)) ? `<button class="small" data-act="equipBest" data-c="${c.id}"${tip('Equip the best items from the stash for each slot.' + (away ? '\nThis adventurer is on a run: new gear applies from the next run.' : ''))}>Best</button>` : ''}</div>
                <div class="row-flex" style="margin-top:4px">
                    <span class="pill">${away ? '» on expedition' : p ? p.name : 'Bench'}</span>
                    <label class="statline">Camp job <select data-change="job" data-c="${c.id}">${jobs.map(j => `<option value="${j}" ${c.work === j ? 'selected' : ''}>${D.JOBS[j].name}</option>`).join('')}</select></label>
                    ${s.resources.tome > 0 ? `<button class="small" data-act="readTome" data-c="${c.id}"${tip('Consume an Arcane Tome for a burst of combat XP')}>Read tome</button>
                        <button class="small" data-act="tomeInsight" data-c="${c.id}" ${s.resources.tome >= D.TOME_INSIGHT_COST(c.tomeSp || 0) ? '' : 'disabled'}${tip(`Insight: spend ${D.TOME_INSIGHT_COST(c.tomeSp || 0)} Arcane Tomes for +1 skill point (permanent until a Collapse).\nEach one costs 2 more tomes.${c.tomeSp ? `\n${c.name} has ${c.tomeSp} so far.` : ''}`)}>Insight (${D.TOME_INSIGHT_COST(c.tomeSp || 0)})</button>` : ''}
                </div>
                <div class="skills">${['forage', 'smith', 'alchemy', 'study'].map(j => `<div${tip(`${D.JOBS[j].name} Lv ${S.skillLevel(c, j)}\n${D.JOBS[j].desc}`)}>${D.JOBS[j].name.slice(0, 5)} <b>${S.skillLevel(c, j)}</b></div>`).join('')}</div>
            </div></div></div>`;
        }
        html += `</div></div>`;
        if (S.proj(s, 'p_tavern_sign')) {
            if (!Array.isArray(s.applicants)) S.rollApplicants(s);
            const rr = D.APPLICANT_REROLL(s.applicantRerolls || 0);
            const open = s.parties.find(q => q.members.length < S.partyCap(s));
            html += `<div class="section recruit"><div class="row-flex"><h3 style="margin:0">Recruit at the Tavern</h3>${costHtml(cost)}${full ? '<span class="warn">Roster full: upgrade the Tavern.</span>' : ''}
                <span class="spacer" style="flex:1"></span><button class="small" data-act="rerollApplicants" ${M.canAfford(s, rr) ? '' : 'disabled'}${tip(`Send these four away and meet four new applicants (new classes, names, races and traits).\nCosts ${U.fmt(rr.gold)} gold, rising with each reroll.`)}>🎲 New applicants (${U.fmt(rr.gold)}g)</button></div>
                <p class="dim" style="margin:4px 0 8px">${open ? `New recruits join ${open.name} automatically.` : 'Every company is full: new recruits wait on the bench.'}</p><div class="grid">`;
            s.applicants.forEach((ap, i) => {
                const c = K.cls(ap.job), tr = D.TRAITS[ap.trait];
                html += `<div class="card"><div class="char">${applicantPortrait(i)}<div>
                    <div class="head" style="margin:0"><span class="nm">${ap.name}</span><span class="pill accent"${tip(`${tr.name}: ${tr.desc}`)}>${tr.name}</span></div>
                    <div><span class="dim"${tip(`${U.titleCase(ap.race)}: ${S.RACES[ap.race].bonusText}`)}>${U.titleCase(ap.race)}</span> <b style="color:${c.color || '#ddd'}"${tip(classTip(ap.job))}>${K.className(ap.job)}</b> <span class="pill">${K.FRONT.has(ap.job) ? 'front' : 'back'} row</span></div>
                    <div class="desc">${c.role || ''}<br><span class="dim">→ ${c.promotions.map(K.className).join(' / ')}</span></div></div></div>
                    <button data-act="recruit" data-k="${i}" ${full || !M.canAfford(s, cost) ? 'disabled' : ''} style="margin-top:6px">Hire ${ap.name}</button></div>`;
            });
            html += `</div></div>`;
        }
        return html;
    }

    // Skill overview: read-only. Skill points follow each class's default build automatically;
    // the only choice is which advanced class to promote into.
    function skillsModal(cid) {
        const s = st(), c = M.charById(s, cid); if (!c) return;
        let html = `<h2>${c.name}: skills <span class="dim">Lv ${S.level(c)} · ${K.spEarned(c)} skill points earned (1 per 2 levels)</span></h2>
            <p class="dim">Skill points are spent automatically along each class's build. ${c.name} learns new skills and ranks up existing ones as they level.</p>`;
        for (const job of K.jobs(c)) {
            const cl = K.cls(job), b = cl.builds?.[0];
            const order = b ? b.steps.map(x => x.replace('+', '')).filter((k, i, a) => a.indexOf(k) === i) : [];
            const keys = [...order, ...Object.keys(cl.learnable).filter(k => !order.includes(k))];
            html += `<h3 style="margin-top:12px">${K.className(job)} <span class="dim">${cl.skillsetName || ''}${b ? ' · ' + b.name : ''}</span></h3><table class="t">`;
            for (const key of keys) {
                const a = K.ability(key); if (!a) continue;
                const r = K.rank(c, key), slot = K.slotOf(key);
                const inUse = slot === 'action' ? r > 0 : c.loadout[slot] === key;
                const status = !r ? '<span class="dim">Coming later</span>' : slot === 'action' || inUse ? '<span class="good">In use</span>' : '<span class="dim">Learned</span>';
                html += `<tr class="${r ? '' : 'dim'}"><td><span${tip(abilityTip(key, c))} class="hovertip">${a.name}</span>${r > 1 ? ' ' + ['', 'I', 'II', 'III'][r] : ''}</td><td class="dim">${slot}</td><td style="font-size:11px">${K.fillDesc(a).slice(0, 110)}${K.fillDesc(a).length > 110 ? '…' : ''}</td><td>${status}</td></tr>`;
            }
            html += `</table>`;
        }
        if (!c.origin && K.cls(c.job).promotions) html += `<p class="dim">At Lv ${K.PROMOTION_LEVEL} ${c.name} can promote into ${K.cls(c.job).promotions.map(j => `<span${tip(classTip(j))} class="hovertip">${K.className(j)}</span>`).join(' or ')}, keeping these skills and gaining a new tree.
            Auto-promote: <select data-change="autoPromote" data-c="${c.id}"><option value="">ask me</option>${K.cls(c.job).promotions.map(j => `<option value="${j}" ${c.autoPromote === j ? 'selected' : ''}>${K.className(j)}</option>`).join('')}</select></p>`;
        modal(html + `<div style="margin-top:10px;text-align:right"><button data-act="closeModal">Done</button></div>`, () => skillsModal(cid));
    }

    // Enchant / reroll / inscribe buttons for one item (Forge table and the gear picker).
    function gearWorkButtons(s, it) {
        const forge = S.bld(s, 'forge') > 0;
        let h = '';
        if (it.ench < D.MAX_ENCHANT) {
            const ec = M.enchantCostFor(s, it.uid);
            h += `<button class="small" data-act="enchant" data-k="${it.uid}" ${M.canAfford(s, ec) && forge ? '' : 'disabled'}${tip(`${forge ? '' : 'Needs a Forge.\n'}Enchant to +${it.ench + 1}: stats ×${K.enchantMult(it.ench + 1).toFixed(2)}\nCost: ${Object.entries(ec).map(([k, v]) => U.fmt(v) + ' ' + resName(k)).join(', ')}`)}>Enchant +${it.ench + 1}</button> ${costHtml(ec)}`;
        } else h += '<span class="dim">Max enchant</span>';
        const rc = M.rerollCostFor(s, it.uid);
        h += `<button class="small" data-act="reroll" data-k="${it.uid}" ${M.canAfford(s, rc) && forge ? '' : 'disabled'}${tip(`Reroll affixes: ${U.fmt(rc.gold)} gold. Rolls new random affix lines (at least one).`)}>🎲 Reroll</button>`;
        if (!(it.affixes || []).some(a => a.inscribed)) h += `<button class="small" data-act="inscribe" data-k="${it.uid}" ${M.canAfford(s, D.INSCRIBE_COST) ? '' : 'disabled'}${tip(`Inscribe: ${D.INSCRIBE_COST.tome} Arcane Tomes for an extra affix line (once per item).`)}>✎ Inscribe</button>`;
        return h;
    }
    // Gear picker modal for one slot.
    // Stat changes from swapping `from` (or nothing) for `to`, e.g. "ATK +3 · DEF −2". short: at most 3.
    function statDelta(from, to, short = false) {
        const a = from ? K.itemStats(from) : {}, b = K.itemStats(to), out = [];
        for (const k of Object.keys(STAT_LABEL)) {
            const v = Math.round(((b[k] || 0) - (a[k] || 0)) * 10) / 10;
            if (v) out.push({ k, v, txt: STAT_LABEL[k].startsWith('%') ? `${v > 0 ? '+' : '−'}${Math.abs(v)}${STAT_LABEL[k]}` : `${STAT_LABEL[k]} ${v > 0 ? '+' : '−'}${Math.abs(v)}` });
        }
        if (short) out.sort((x, y) => Math.abs(y.v) - Math.abs(x.v));
        return (short ? out.slice(0, 3) : out).map(x => x.txt).join(' · ');
    }
    function gearModal(cid, slot) {
        const s = st(), c = M.charById(s, cid); if (!c) return;
        const cur = c.gear[slot] != null ? s.items[c.gear[slot]] : null;
        const curScore = K.itemScore(c, cur);
        const opts = Object.values(s.items).filter(i => C.items[i.key].slot === slot && K.canEquip(c, i.key) && i !== cur).sort((a, b) => K.itemScore(c, b) - K.itemScore(c, a));
        let html = `<h2>${c.name}: ${SLOT_LABEL[slot]}</h2>${cur ? `<p>Wearing <b style="color:${rarityColor(cur.key)}"${tip(itemTip(cur))}>${itemName(cur)}</b> <button class="small" data-act="unequip" data-c="${c.id}" data-k="${slot}">Unequip</button></p>
            <div class="statline">${statsText(K.itemStats({ key: cur.key, ench: cur.ench }))}${cur.affixes?.length ? ` · <span class="accent">${affixText(cur)}</span>` : ''}</div>
            <div class="row-flex" style="margin:6px 0 10px">${gearWorkButtons(s, cur)}</div>` : '<p class="dim">Nothing equipped.</p>'}<table class="t">`;
        for (const it of opts) {
            const owner = S.ownerOf(s, it.uid);
            const d = K.itemScore(c, it) - curScore;
            html += `<tr><td>${itemIcon(it.key)}</td><td style="color:${rarityColor(it.key)}"${tip(itemTip(it))}>${itemName(it)}</td><td style="font-size:11px">${statsText(K.itemStats(it))}</td>
                <td class="${d > 0 ? 'good' : 'bad'}"${tip(`Compared with ${cur ? itemName(cur) : 'an empty slot'}:\n${statDelta(cur, it) || 'no stat change'}`)}>${d > 0 ? '▲' : '▼'} <span style="font-size:11px">${statDelta(cur, it, true)}</span></td><td class="dim">${owner ? owner.name : ''}</td><td><button class="small good" data-act="equipItem" data-c="${c.id}" data-k="${it.uid}">${owner ? 'Take' : 'Equip'}</button></td></tr>`;
        }
        if (!opts.length) html += `<tr><td class="dim">No other items fit this slot. Craft some at the Forge, or find them on expeditions.</td></tr>`;
        modal(html + `</table><div style="margin-top:10px;text-align:right"><button data-act="closeModal">Done</button></div>`, () => gearModal(cid, slot));
    }

    // Relics & Rift Pressure for a company.
    // Set membership and empower level under a relic's description.
    function relicExtras(s, k) {
        const set = D.RELIC_SET_OF[k], lv = M.relicLv(s, k);
        return `<div class="dim" style="margin-top:3px">${set ? `Set: <span class="accent">${D.RELIC_SETS[set].name}</span>` : ''}${lv ? ` · <span class="gold">Empowered ${'★'.repeat(lv)}</span> (bonuses +${Math.round(lv * D.RELIC_EMPOWER.step * 100)}%)` : ''}</div>`;
    }
    function relicModal(pid) {
        const s = st(), p = s.parties.find(q => q.id === pid);
        const slots = S.relicSlots(s);
        let html = `<h2>${p.name}: relics <span class="dim">${p.relics.length}/${slots}</span></h2><p class="dim">Relics are party-wide modifiers. They drop from bosses, elites and (rarely) chests. Each relic can be carried by one company at a time.</p>${p.status === 'run' ? `<p class="bad">${p.name} is on an expedition. Relics can be changed between runs.</p>` : ''}<div class="grid">`;
        for (const k of s.relics) {
            const r = C.relics[k], on = p.relics.includes(k), other = s.parties.find(q => q !== p && q.relics.includes(k));
            html += `<div class="card" style="${on ? 'border-color:var(--accent)' : ''}"><div class="head"><span class="nm" style="color:${{ common: '#d8d0c0', uncommon: '#6fd36a', rare: '#6aa8ff' }[r.rarity || 'common']}">${r.name}</span><span class="lv pill">${r.rarity || 'common'}</span></div><div class="desc">${K.relicDesc(k)}${relicExtras(s, k)}</div>
                ${on ? `<button class="small" data-act="unrelic" data-p="${pid}" data-k="${k}">Remove</button>` : `<button class="small good" data-act="relic" data-p="${pid}" data-k="${k}" ${p.relics.length >= slots || p.status === 'run' ? 'disabled' : ''}>${other ? 'Take from ' + other.name : 'Carry'}</button>`}</div>`;
        }
        if (!s.relics.length) html += `<div class="dim">No relics yet.</div>`;
        html += `</div>`;
        const sets = M.relicSets(p);
        html += `<p class="dim" style="margin-top:8px">Relic sets: carry 2 relics of one set for its bonus, 3 for more.${sets.length ? ` <span class="good">Active: ${sets.map(x => `${D.RELIC_SETS[x.key].name} ${x.n} (${[2, 3].filter(n => x.n >= n).map(n => D.RELIC_SETS[x.key].desc[n]).join('; ')})`).join(', ')}.</span>` : ''}</p>`;
        if (s.pressureUnlocked >= D.MUTATOR_UNLOCK) {
            html += `<h3 style="margin-top:14px">Mutators</h3><p class="dim">Optional twists for this company, on top of Rift Pressure. They take effect from the next run.</p><div class="row-flex">${Object.entries(D.MUTATORS).map(([k, m]) => `<button class="small ${p.mutators?.[k] ? 'on' : ''}" data-act="mutator" data-p="${pid}" data-k="${k}"${tip(`${m.name}\n${m.desc}`)}>${m.name}${p.mutators?.[k] ? ': on' : ''}</button>`).join('')}</div>`;
        }
        if (s.pressureUnlocked > 0) {
            html += `<h3 style="margin-top:14px">Rift Pressure</h3><p class="dim">Each level keeps the ones below it and adds a twist, for more loot, mastery and XP. Beating a boss at your highest pressure opens the next.</p><div class="row-flex">`;
            D.PRESSURE.forEach((pr, i) => { if (i > s.pressureUnlocked) return; html += `<button class="small ${p.pressure === i ? 'on' : ''}" data-act="pressure" data-p="${pid}" data-k="${i}"${tip(`${pr.name}\n${pr.desc}${i ? `\nRewards +${Math.round(pr.bonus * 100)}% loot & mastery, +${Math.round(pr.bonus * 50)}% XP.` : ''}`)}>${i ? pr.name.split(':')[0] : 'None'}</button>`; });
            html += `</div>`;
        }
        modal(html + `<div style="margin-top:10px;text-align:right"><button data-act="closeModal">Done</button></div>`, () => relicModal(pid), true);
    }

    // ── Camp ─────────────────────────────────────────────────────────────────
    function renderCamp() {
        const s = st();
        let html = `<h2>Camp</h2><div id="camp-scene-slot"></div>
            <p class="dim">Adventurers who aren't on an expedition work a camp job and recover stamina. Resting doubles recovery; every other job trains a skill.</p>`;
        // jobs summary
        const groups = {};
        for (const c of s.roster) if (!M.isAway(s, c)) (groups[c.work] = groups[c.work] || []).push(c.name);
        const jobs = Object.keys(D.JOBS).filter(j => M.jobUnlocked(s, j));
        const atCamp = s.roster.filter(c => !M.isAway(s, c)).length;
        if (folded('campJobs')) html += `<div class="section">${foldHead('campJobs', 'Camp jobs', `${atCamp}/${s.roster.length} at camp`)}</div>`;
        else html += `<div class="section">${foldHead('campJobs', 'Camp jobs')}<table class="t">${s.roster.map(c => {
            const away = M.isAway(s, c), p = M.partyOf(s, c.id);
            return `<tr><td>${charPortrait(c, 24)}</td><td>${c.name} <span class="dim">Lv ${S.level(c)} ${K.className(c.job)}</span></td>
                <td${tip(staminaTip(c))}>${bar('st', c.stamina / S.STAMINA_MAX, 'camp:st:' + c.id, 80)}</td>
                <td>${jobs.map(j => `<button class="small ${c.work === j ? 'on' : ''}" data-act="setWork" data-c="${c.id}" data-k="${j}"${tip(`${D.JOBS[j].name}${j !== 'rest' ? ' (Lv ' + S.skillLevel(c, j) + ')' : ''}\n${D.JOBS[j].desc}`)}>${D.JOBS[j].name}${j !== 'rest' ? ' ' + S.skillLevel(c, j) : ''}</button>`).join(' ')}</td>
                <td class="dim">${away ? '» on expedition (works when back)' : p ? p.name + ', at camp' : 'Bench'}</td></tr>`;
        }).join('')}</table></div>`;
        html += campSectionsHtml(s);
        html += beastPenHtml(s);
        if (folded('buildings')) return html + `<div class="section">${foldHead('buildings', 'Buildings', `${Object.values(s.buildings).filter(v => v > 0).length} built`)}</div>`;
        html += `<div class="section">${foldHead('buildings', 'Buildings')}<div class="grid">`;
        for (const k in D.BUILDINGS) {
            const b = D.BUILDINGS[k];
            if (!M.buildingRevealed(s, k)) continue;
            const lv = S.bld(s, k);
            if (!lv && b.reveal) s.seenBuildings[k] = true;   // once seen, it stays listed
            const cost = M.act.buildingCost(s, k);
            html += `<div class="card"${tip(buildingNow(k, lv))}><div class="head"><img class="px" src="assets/${b.sprite}"><span class="nm">${b.name}</span><span class="lv">${lv ? 'Lv ' + lv : ''}</span></div>
                <div class="desc">${lv ? b.desc : `${b.first ? `<span class="good">${b.first}</span><br>` : ''}Each level: ${b.desc}`}</div>${costHtml(cost)}
                <button data-act="build" data-k="${k}" ${M.canAfford(s, cost) ? '' : 'disabled'}>${lv ? 'Upgrade' : 'Build'}</button></div>`;
        }
        html += `</div></div>`;
        return html;
    }

    // ── Forge ────────────────────────────────────────────────────────────────
    let forgeFilter = 'stash';
    function renderForge() {
        const s = st();
        const smith = M.bestSmith(s);
        let html = `<h2>Forge <span class="dim">Lv ${S.bld(s, 'forge')} · best smith Lv ${smith}</span></h2>
            <p class="dim">Craft commons and uncommons here; rares and legendaries only drop on expeditions. Enchanting raises an item's stats by +15% per level (up to +${D.MAX_ENCHANT}). Salvage returns some materials. A green ▲ means the item would be an upgrade for someone.${M.discount(s) ? ` <span class="good">Relic discount: ${Math.round(M.discount(s) * 100)}% off gold costs.</span>` : ''}</p>`;
        // stash
        // Sort order, saved in settings.forgeSort: slot (default), rarity, power or newest.
        const RANK = { common: 0, uncommon: 1, rare: 2, legendary: 3 }, sortBy = s.settings.forgeSort || 'slot';
        const rk = i => RANK[C.items[i.key].rarity || 'common'], pw = i => D.itemPower(K.itemStats(i));
        const SORTS = {
            slot: (a, b) => C.items[a.key].slot.localeCompare(C.items[b.key].slot) || rk(b) - rk(a),
            rarity: (a, b) => rk(b) - rk(a) || pw(b) - pw(a),
            power: (a, b) => pw(b) - pw(a),
            newest: (a, b) => b.uid - a.uid,
        };
        const all = Object.values(s.items).sort(SORTS[sortBy] || SORTS.slot);
        const stash = all.filter(i => !S.ownerOf(s, i.uid));
        const upFor = it => s.roster.filter(c => K.canEquip(c, it.key) && K.itemScore(c, it) > K.itemScore(c, c.gear[C.items[it.key].slot] != null ? s.items[c.gear[C.items[it.key].slot]] : null) + 0.01);
        html += `<div class="section"><div class="row-flex"><h3 style="margin:0">Items</h3>
            ${['all', 'stash', 'equipped'].map(f => `<button class="small ${forgeFilter === f ? 'on' : ''}" data-act="forgeFilter" data-k="${f}">${U.titleCase(f)}</button>`).join('')}
            <label class="statline"${tip('Power adds up an item\'s stats, including enchanting and affixes.')}>Sort <select data-change="forgeSort">${['slot', 'rarity', 'power', 'newest'].map(k => `<option value="${k}" ${sortBy === k ? 'selected' : ''}>${U.titleCase(k)}</option>`).join('')}</select></label>
            ${stash.length ? '<button class="small" data-act="equipAll">Equip best (all)</button>' : ''}
            ${stash.some(i => !upFor(i).length && !C.items[i.key].rarity) ? `<button class="small bad" data-act="salvageJunk"${tip('Salvage every unequipped common item that is not an upgrade for anyone.')}>Salvage junk</button>` : ''}</div>
            <table class="t" style="margin-top:6px">`;
        const shown = all.filter(i => forgeFilter === 'all' || (forgeFilter === 'stash') === !S.ownerOf(s, i.uid));
        for (const it of shown) {
            const d = C.items[it.key], owner = S.ownerOf(s, it.uid);
            const ups = owner ? [] : upFor(it);
            const ec = it.ench < D.MAX_ENCHANT ? M.enchantCostFor(s, it.uid) : null;
            html += `<tr><td>${itemIcon(it.key)}</td><td style="color:${rarityColor(it.key)}"${tip(itemTip(it))}>${itemName(it)}${it.new ? ' <span class="badge-new">new</span>' : ''}</td>
                <td class="dim" style="font-size:11px">${d.slot} · ${d.type.replace('_', ' ')}</td><td style="font-size:11px">${statsText(K.itemStats({ key: it.key, ench: it.ench }))}${it.affixes?.length ? `<div class="accent">${affixText(it)}</div>` : ''}</td>
                <td>${ups.length ? `<span class="upgrade"${tip('Upgrade for:\n' + ups.map(c => c.name + ' (' + K.className(c.job) + ')').join('\n'))}>▲${ups.length > 1 ? ups.length : ''}</span>` : ''}</td>
                <td class="dim">${owner ? owner.name : ''}</td>
                <td>${ec ? `<button class="small" data-act="enchant" data-k="${it.uid}" ${M.canAfford(s, ec) && S.bld(s, 'forge') ? '' : 'disabled'}${tip('Enchant to +' + (it.ench + 1) + ': stats ×' + K.enchantMult(it.ench + 1).toFixed(2) + '\nCost: ' + Object.entries(ec).map(([k, v]) => U.fmt(v) + ' ' + resName(k)).join(', '))}>+${it.ench + 1}</button>` : ''}
                    ${(() => { const rc = M.rerollCostFor(s, it.uid); return `<button class="small" data-act="reroll" data-k="${it.uid}" ${M.canAfford(s, rc) && S.bld(s, 'forge') ? '' : 'disabled'}${tip(`Reroll affixes: ${U.fmt(rc.gold)} gold\nRolls new random affix lines (at least one). Each reroll of the same item costs more.${it.rerolls ? `\nRerolled ${it.rerolls}×.` : ''}`)}>🎲</button>`; })()}
                    ${(it.affixes || []).some(a => a.inscribed) ? '' : `<button class="small" data-act="inscribe" data-k="${it.uid}" ${M.canAfford(s, D.INSCRIBE_COST) ? '' : 'disabled'}${tip(`Inscribe: spend ${D.INSCRIBE_COST.tome} Arcane Tomes to add one extra affix line (once per item).`)}>✎</button>`}
                    ${!owner ? `<button class="small bad" data-act="salvage" data-k="${it.uid}"${tip('Salvage for: ' + Object.entries(M.salvageValue(s, it.uid)).filter(([, v]) => v > 0).map(([k, v]) => U.fmt(v) + ' ' + resName(k)).join(', '))}>✕</button>` : ''}</td></tr>`;
        }
        if (!shown.length) html += `<tr><td class="dim">Nothing here.</td></tr>`;
        html += `</table></div>`;
        // recipes
        for (let t = 1; t <= 4; t++) {
            const req = D.TIER_REQ[t];
            const locked = S.bld(s, 'forge') < req.forge || smith < req.smith;
            const keys = Object.keys(D.RECIPES).filter(k => D.RECIPES[k].tier === t).sort((a, b) => C.items[a].slot.localeCompare(C.items[b].slot) || D.RECIPES[a].power - D.RECIPES[b].power);
            const hidden = (s.settings.forgeHidden || {})[t];
            html += `<div class="section"><h3 class="toggle-h" data-act="forgeTier" data-k="${t}"${tip(hidden ? 'Click to show these recipes.' : 'Click to hide these recipes.')}>${hidden ? '▸' : '▾'} Tier ${t} recipes <span class="dim">(Forge ${req.forge}, Smithing ${req.smith})${locked ? ' 🔒' : ''} · ${keys.length}${hidden ? ' hidden' : ''}</span></h3>`;
            if (hidden) { html += `</div>`; continue; }
            html += `<div class="grid">`;
            for (const k of keys) {
                const d = C.items[k], cost = M.craftCost(s, k);
                const inst = { key: k, ench: 0 };
                const ups = s.roster.filter(c => K.canEquip(c, k) && K.itemScore(c, inst) > Math.max(K.itemScore(c, c.gear[d.slot] != null ? s.items[c.gear[d.slot]] : null), ...stash.filter(i => C.items[i.key].slot === d.slot && K.canEquip(c, i.key)).map(i => K.itemScore(c, i))) + 0.01);
                const upHtml = ups.length ? `<span class="upgrade"${tip(`Upgrade for:\n${ups.map(c => `${c.name} (${K.className(c.job)})`).join('\n')}`)}>▲${ups.length > 1 ? ups.length : ''}</span>` : '';
                html += `<div class="card ${locked ? 'locked' : ''}"${tip(itemTip(inst))}><div class="head"><div class="gear"><div class="slot" style="border-color:${rarityColor(k)}">${itemIcon(k)}</div></div><span class="nm" style="color:${rarityColor(k)}">${d.name}</span>${upHtml}<span class="lv pill">${d.slot}</span></div>
                    <div class="desc">${statsText(K.itemStats(inst))}${(d.grants || d.grantsPassive) ? '<br><span class="accent">+ grants a skill</span>' : ''}</div>
                    ${costHtml(cost)}<button data-act="craft" data-k="${k}" ${locked || !M.canAfford(s, cost) ? 'disabled' : ''}>Craft</button></div>`;
            }
            html += `</div></div>`;
        }
        return html;
    }

    // ── Alchemy ──────────────────────────────────────────────────────────────
    function renderAlchemy() {
        const s = st();
        const best = Math.max(1, ...s.roster.map(c => S.skillLevel(c, 'alchemy')));
        let html = `<h2>Alchemy <span class="dim">Lv ${S.bld(s, 'alchemy_lab')} lab · best alchemist Lv ${best}</span></h2>
            <p class="dim">Alchemists at camp brew potions until each one reaches its stock target. Each party carries up to <b>${S.mods(s).carry}</b> of each potion per run, and uses them automatically.</p><div class="grid">`;
        for (const k in D.POTIONS) {
            const r = D.POTIONS[k];
            const locked = r.unlock && !S.proj(s, r.unlock);
            html += `<div class="card ${locked ? 'locked' : ''}"${tip(`${resName(k)}\n${RES_DESC[k]}\nAlchemists brew until stock reaches the target, if they have the ingredients and Alchemy ${r.level}.\nPotency scales with your best alchemist (+1% per level).`)}><div class="head">${icon(k, 32)}<span class="nm">${resName(k)}</span><span class="lv">${U.fmt(s.resources[k] || 0)} in stock</span></div>
                <div class="desc">${r.desc}<br>Brew time ${r.time}s · requires Alchemy ${r.level}${locked ? ' · <span class="warn">recipe unknown</span>' : ''}</div>${costHtml(r.cost)}
                <label class="statline">Stock target <input type="number" min="0" max="999" value="${s.brewTargets[k] || 0}" data-change="brew" data-k="${k}"></label></div>`;
        }
        return html + `</div>`;
    }

    // ── Market ───────────────────────────────────────────────────────────────
    // Bounty Board (project): three rotating goals, rewards, a reroll, and the Seal shop.
    let sealSlot = 'weapon';
    function bountyHtml(s) {
        if (!S.proj(s, 'p_bounty_board')) return '';
        const B = s.bounties || { list: [], refreshAt: s.time }, rr = M.bountyRerollCost(s);
        let h = `<div class="section"><div class="row-flex"><h3 style="margin:0">Bounty Board</h3><span class="dim">New bounties in ${U.fmtTime(Math.max(0, B.refreshAt - s.time))}</span>
            <button class="small" data-act="rerollBounties" ${M.canAfford(s, rr) ? '' : 'disabled'}${tip(`Post a fresh set of bounties now for ${U.fmt(rr.gold)} gold (about ${D.BOUNTY.rerollIncomeMin} minutes of income).`)}>🎲 New bounties (${U.fmt(rr.gold)})</button>
            <span class="pill"${tip('Bounty Seals: spend them below. They reset with a collapse.')}>Seals: <b>${s.seals || 0}</b></span></div>
            <p class="dim">Rewards are paid the moment a bounty is done. Gold rewards track your current income.</p><div class="grid">`;
        if (!B.list.length) h += `<div class="dim">Clear a realm to get bounties.</div>`;
        for (const b of B.list) h += `<div class="card" style="${b.done ? 'border-color:var(--good)' : ''}"><div class="head"><span class="nm ${b.done ? 'good' : ''}">${b.done ? '✔ ' : ''}${M.bountyText(b)}</span></div>
            ${b.need > 1 ? `<div class="gbar"><i style="width:${Math.round(100 * b.have / b.need)}%"></i></div><div class="dim" style="font-size:11px">${U.fmt(b.have)}/${U.fmt(b.need)}</div>` : ''}
            <div class="desc">Reward: ${icon('gold')} ${U.fmt(b.reward.gold)} · ${b.reward.seals} Seal${b.reward.seals > 1 ? 's' : ''}</div></div>`;
        h += `</div><h3 style="margin-top:10px">Seal shop</h3><div class="grid">`;
        for (const k in D.SEAL_SHOP) {
            const it = D.SEAL_SHOP[k];
            h += `<div class="card"><div class="head"><span class="nm">${it.name}</span><span class="lv">${it.cost} Seals</span></div><div class="desc">${it.desc}</div>
                ${k === 'slot_cache' ? `<label class="statline">Slot <select data-change="sealSlot">${S.SLOTS.map(sl => `<option value="${sl}" ${sealSlot === sl ? 'selected' : ''}>${SLOT_LABEL[sl]}</option>`).join('')}</select></label>` : ''}
                <button data-act="buySeal" data-k="${k}" ${(s.seals || 0) >= it.cost ? '' : 'disabled'}>Buy</button></div>`;
        }
        return h + `</div></div>`;
    }
    function renderMarket() {
        const s = st();
        const merchant = S.proj(s, 'p_merchant');
        let html = `<h2>Market</h2><p class="dim">Sell surplus for gold. Prices +${Math.round((S.mods(s).sell - 1) * 100)}% from the Trading Post.${merchant ? ' Merchant Contracts automatically sell anything above its limit (blank = never).' : ''}</p>
            ${bountyHtml(s)}${contractsHtml(s)}
            <h3>Trade</h3><table class="t"><tr><th></th><th>Resource</th><th>Have</th><th>Price</th><th>Sell</th><th${tip('Buy at about ' + D.BUY_MULT + '× the sell price (the Trading Post narrows the gap).')}>Buy</th>${merchant ? '<th>Auto-sell above</th>' : ''}</tr>`;
        for (const k of D.RESOURCE_ORDER) {
            const R = D.RESOURCES[k];
            if (!R.sell || !(s.stats.lifetime[k] > 0)) continue;
            const v = Math.floor(s.resources[k] || 0);
            const price = R.sell * S.mods(s).sell;
            html += `<tr><td>${icon(k, 20)}</td><td>${resName(k)}</td><td>${U.fmt(v)}</td><td class="gold">${price.toFixed(1)}</td>
                <td><button class="small" data-act="sell" data-k="${k}" data-n="10" ${v < 1 ? 'disabled' : ''}>10</button> <button class="small" data-act="sell" data-k="${k}" data-n="half" ${v < 1 ? 'disabled' : ''}>Half</button> <button class="small" data-act="sell" data-k="${k}" data-n="all" ${v < 1 ? 'disabled' : ''}>All</button></td>
                <td>${(bp => bp ? `<span class="dim">${bp}g</span> ${[10, 100].map(n => `<button class="small" data-act="buy" data-k="${k}" data-n="${n}" ${s.resources.gold >= bp * n ? '' : 'disabled'}>+${n}</button>`).join(' ')}` : '')(M.buyPrice(s, k))}</td>
                ${merchant ? `<td><input type="number" min="0" placeholder="never" value="${s.sellLimits[k] ?? ''}" data-change="sellLimit" data-k="${k}"></td>` : ''}</tr>`;
        }
        return html + `</table>`;
    }

    function contractsHtml(s) {
        if (!S.proj(s, 'p_tavern_sign')) return '';
        const active = s.buffs.filter(b => D.CONTRACTS[b.key] && b.until > s.time).length;
        if (folded('contracts')) return `<div class="section">${foldHead('contracts', 'Tavern Contracts', active ? `${active} active` : '')}</div>`;
        let h = `<div class="section">${foldHead('contracts', 'Tavern Contracts', active ? `${active} active` : '')}<p class="dim">Hire help for 10 minutes of game time. Prices follow your recent income.</p><div class="grid">`;
        for (const k in D.CONTRACTS) {
            const c = D.CONTRACTS[k];
            if (c.unlock && !S.proj(s, c.unlock)) continue;
            const b = s.buffs.find(x => x.key === k && x.until > s.time), cost = M.contractCost(s, k);
            h += `<div class="card" style="${b ? 'border-color:var(--good)' : ''}"><div class="head"><span class="nm">${c.name}</span>${b ? `<span class="lv good">${U.fmtTime(b.until - s.time)}</span>` : ''}</div><div class="desc">${c.desc}</div>
                ${b ? '' : costHtml(cost)}<button data-act="contract" data-k="${k}" ${b || !M.canAfford(s, cost) ? 'disabled' : ''}>${b ? 'Active' : 'Hire'}</button></div>`;
        }
        return h + `</div></div>`;
    }

    // ── Deep Delve ───────────────────────────────────────────────────────────
    const MARK_DESC = 'Earned the first time any company reaches a new deepest floor of the Deep Delve. They are never reset. Spend them in the Delve tab.';
    // The pickaxe emoji has no glyph in the pixel fonts, so the Delve uses the iron pickaxe sprite.
    function markIcon(size = 16) { return `<img class="px" src="assets/items/iron_pickaxe.png" width="${size}" height="${size}" alt="" style="vertical-align:-3px">`; }
    function renderDelve() {
        const s = st(), P = s.persist.delve, dv = s.parties.find(p => p.mode === 'delve');
        const f = n => D.DELVE.marks(n);
        let html = `<h2>The Deep Delve</h2><div class="card section" style="border-color:var(--gold)">
            <p>One company at a time can leave its realm loop and dive: floor after floor, with no camp in between, until it's driven back. Enemies get about 12% tougher every floor, and every 10th floor is a boss's lair. Nothing is lost when a dive ends: the loot is banked after every floor.</p>
            <p>Each floor draws on a realm you've cleared this run (it moves on every 5 floors). Reaching a floor for the first time ever pays <b class="gold">Delve Marks</b>: ${f(1)} per floor, ${f(10)} from floor 10, ${f(20)} from floor 20, and so on. Your deepest floor also adds ${D.DELVE.value} collapse value per floor.</p>
            <div class="row-flex"><span style="font-size:18px"${tip(MARK_DESC)}>${markIcon()} Delve Marks: <b class="gold">${P.marks}</b></span>
                <span class="pill">Deepest floor: <b>${P.best}</b></span><span class="pill">Dives: ${P.dives || 0}</span><span class="pill"${tip('Rope & Pitons let a dive start deeper.')}>Next dive starts at floor ${M.delveStartFloor(s)}</span></div>
            <p class="dim">${dv ? `${dv.name} is delving${dv.run?.delve ? `, now on floor ${dv.run.delve.floor}` : ''}.` : 'No company is delving.'} Use a company's Delve button on the Expeditions tab, or here:</p>
            <div class="row-flex">${s.parties.map(p => `<button class="small ${p.mode === 'delve' ? 'on' : ''}" data-act="delveMode" data-p="${p.id}">${markIcon(14)} ${p.name}${p.mode === 'delve' ? ': delving' : ''}</button>`).join('')}</div></div>`;
        html += `<div class="section"><h3>Delve upgrades</h3><div class="grid">`;
        for (const k in D.DELVE_UPGRADES) {
            const u = D.DELVE_UPGRADES[k], lv = P.upgrades[k] || 0, max = lv >= u.max, c = u.cost(lv);
            html += `<div class="card"><div class="head"><span class="nm">${u.name}</span><span class="lv">${lv}/${u.max}</span></div><div class="desc">${u.desc(Math.max(1, lv))}${lv ? '' : ' <span class="dim">(at level 1)</span>'}</div>
                ${max ? '<span class="good">Maxed</span>' : `<button data-act="delveUp" data-k="${k}" ${P.marks >= c ? '' : 'disabled'}>Buy (${c} ${markIcon(14)})</button>`}</div>`;
        }
        html += `</div></div><div class="section"><h3>Caches</h3><div class="grid">`;
        for (const k in D.DELVE_CACHES) {
            const c = D.DELVE_CACHES[k];
            html += `<div class="card"><div class="head"><span class="nm">${c.name}</span></div><div class="desc">${c.desc}</div><button data-act="delveCache" data-k="${k}" ${P.marks >= c.cost ? '' : 'disabled'}>Open (${c.cost} ${markIcon(14)})</button></div>`;
        }
        html += `</div></div><div class="section"><h3>Relic workshop</h3><p class="dim">Empower a relic you own to grow its bonuses by +${Math.round(D.RELIC_EMPOWER.step * 100)}% per level (helpful starting statuses last a turn longer), up to ${D.RELIC_EMPOWER.max} levels. Downsides don't grow. Empowering is permanent: it applies whenever you own that relic, in any run.</p><div class="grid">`;
        if (!s.relics.length) html += `<div class="dim">No relics this run yet.</div>`;
        for (const k of s.relics) {
            const r = C.relics[k], lv = M.relicLv(s, k), ok = D.relicEmpowerable(r), c = D.RELIC_EMPOWER.cost(lv);
            html += `<div class="card"><div class="head"><span class="nm">${r.name}</span><span class="lv gold">${'★'.repeat(lv)}</span></div><div class="desc">${K.relicDesc(k)}${relicExtras(s, k)}</div>
                ${!ok ? '<span class="dim">Its effect can’t be empowered.</span>' : lv >= D.RELIC_EMPOWER.max ? '<span class="good">Fully empowered</span>' : `<button data-act="empower" data-k="${k}" ${P.marks >= c ? '' : 'disabled'}>Empower (${c} ${markIcon(14)})</button>`}</div>`;
        }
        html += `</div></div><div class="section"><h3>Relic sets</h3><table class="t"><tr><th>Set</th><th>2 relics</th><th>3 relics</th><th>Relics (owned in bold)</th></tr>`;
        for (const k in D.RELIC_SETS) {
            const set = D.RELIC_SETS[k];
            html += `<tr><td class="accent">${set.name}</td><td>${set.desc[2]}</td><td>${set.desc[3]}</td><td>${set.relics.map(r => s.relics.includes(r) ? `<b>${C.relics[r].name}</b>` : `<span class="dim">${C.relics[r].name}</span>`).join(', ')}</td></tr>`;
        }
        return html + `</table></div>`;
    }

    // ── Projects ─────────────────────────────────────────────────────────────
    function renderProjects() {
        const s = st();
        let html = `<h2>Rift Projects</h2><p class="dim">New projects appear as you reach new milestones. Each one can only be completed once.</p>
            ${D.milestone(s, 'm_ledger') ? `<p><button class="small ${s.settings.ledger ? 'on' : ''}" data-act="ledger"${tip("Quartermaster's Ledger (collapse milestone): buys the cheapest affordable project for you, about once a second.")}>📒 Ledger: ${s.settings.ledger ? 'buying projects' : 'off'}</button></p>` : ''}<div class="grid">`;
        const avail = Object.keys(s.projects).filter(k => s.projects[k] === 'available');
        for (const k of avail) {
            const p = D.PROJECTS[k];
            html += `<div class="card" style="border-color:var(--accent)"><div class="head"><span class="nm accent">${p.name}</span></div><div class="desc">${p.desc}</div>${costHtml(p.cost)}
                <button class="primary" data-act="project" data-k="${k}" ${M.canAfford(s, p.cost) ? '' : 'disabled'}>Begin project</button></div>`;
        }
        if (!avail.length) html += `<div class="dim">No projects available right now.</div>`;
        html += `</div>`;
        const teasers = M.projectTeasers(s).slice(0, 3);
        if (teasers.length) html += `<h3 style="margin-top:16px">On the horizon</h3><p class="dim">Projects you haven't found yet, and what brings each one out.</p><div class="grid">${teasers.map(x => `<div class="card teaser"><div class="head"><span class="nm">??? project</span>${x.need > 1 ? `<span class="lv dim">${U.fmt(x.cur)}/${U.fmt(x.need)}</span>` : ''}</div>
            <div class="desc">${x.hint}</div>${x.need > 1 ? `<div class="gbar"><i style="width:${Math.round(100 * x.cur / x.need)}%"></i></div>` : ''}</div>`).join('')}</div>`;
        const done = Object.keys(s.projects).filter(k => s.projects[k] === 'done');
        if (done.length) html += `<h3 style="margin-top:16px">Completed</h3><div class="row-flex">${done.map(k => `<span class="pill" data-tip="${D.PROJECTS[k].desc}">✔ ${D.PROJECTS[k].name}</span>`).join('')}</div>`;
        return html;
    }

    // ── Codex ────────────────────────────────────────────────────────────────
    // Each realm is shown with its own 16×16 sprites: a floor tile with the realm's signature decoration.
    function realmSprite(k, size = 32) {
        const R = D.REALMS[k];
        return `<span class="realm-sprite" style="width:${size}px;height:${size}px;background-image:url(assets/${R.vis.floor})"><img class="px" src="assets/${R.vis.deco[(R.chainOrder - 1) % R.vis.deco.length]}" style="width:${size}px;height:${size}px"></span>`;
    }
    const SPRITE_SET = new Set(C.sprites);
    function enemySpriteOf(name, job, sprite) {
        const slug = String(name).normalize('NFKD').toLowerCase().replace(/'/g, '').replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '');
        if (SPRITE_SET.has('enemy_' + slug)) return 'enemy_' + slug;
        if (sprite && SPRITE_SET.has(sprite)) return sprite;
        const j = C.enemyJobs[job]; if (j?.sprite && SPRITE_SET.has(j.sprite)) return j.sprite;
        return 'shadow_imp';
    }
    // Rifthold's Story text for the realm; the epilogue appears once its boss has fallen.
    function realmLore(s, k) {
        const L = RR.lore?.[k]; if (!L) return D.REALMS[k].blurb ? `<div class="statline lore">${D.REALMS[k].blurb}</div>` : '';
        const after = L.after && s.persist.bestiary['boss_' + k] ? `<p class="good">${L.after}</p>` : '';
        return `<div class="statline lore">${L.text.map(t => `<p>${t}</p>`).join('')}${after}</div>`;
    }
    // Glossary: one place to look up terms that are otherwise only explained in tooltips.
    // Later-game terms appear once the player has reached them, so the list doesn't spoil anything.
    function glossaryHtml(s) {
        const F = s.settings.folded || (s.settings.folded = {});
        if (F.glossary === undefined) F.glossary = true;   // starts folded so the realm table stays on top
        if (folded('glossary')) return `<div class="section">${foldHead('glossary', 'Glossary', 'stats, currencies, encounters and terms')}</div>`;
        const row = (k, v) => `<tr><td class="gold" style="white-space:nowrap;vertical-align:top">${k}</td><td>${v.charAt(0).toUpperCase() + v.slice(1)}</td></tr>`;
        const group = (h, rows) => `<tr><th colspan="2" style="text-align:left;padding-top:8px">${h}</th></tr>` + rows.join('');
        const stats = STAT_HELP.split('. ').map(x => x.replace(/\.$/, '')).map(x => { const i = x.indexOf(':'); return row(x.slice(0, i), x.slice(i + 1).trim() + '.'); });
        stats.push(row('CRIT', '% chance to land a critical hit for extra damage.'));
        const cur = [row('Gold', RES_DESC.gold), row('Time Shards', SHARD_DESC)];
        if (collapseShown(s)) cur.push(row('Rift Shards', RIFT_DESC));
        if (s.persist.severs > 0 || s.persist.echoes > 0) cur.push(row('Anchor Echoes', ECHO_DESC));
        if (M.delveUnlocked(s)) cur.push(row('Delve Marks', MARK_DESC));
        const nodes = Object.entries(NODE_TIP).map(([k, v]) => { const i = v.indexOf(':'); return row(v.slice(0, i), v.slice(i + 1).trim()); });
        const terms = [
            row('Tier', 'Each realm has difficulty tiers. Higher tiers mean tougher, more numerous enemies and more loot. Clear a tier to open the next. The T2/5 on a lane means Tier 2, with Tier 5 the highest open.'),
            row('Stamina', 'Every run costs stamina from each member. Adventurers recover it at camp, twice as fast when resting.'),
            row('Mastery', 'Each clear earns mastery in that realm: +1% loot and +0.5% walk speed per level there. Kept through a collapse.'),
            row('Glints', 'Golden sparkles on a lane. Click one (or press G) for a short boost.'),
        ];
        if (s.pressureUnlocked > 0) terms.push(row('Rift Pressure', 'A per-company difficulty setting (Relics button) that adds twists for more loot, mastery and XP.'));
        return `<div class="section">${foldHead('glossary', 'Glossary')}<table class="t">${group('Stats', stats)}${group('Currencies', cur)}${group('Encounters', nodes)}${group('Terms', terms)}</table></div>`;
    }
    function renderCodex() {
        const s = st();
        let html = `<h2>Codex</h2>` + glossaryHtml(s) + `<div class="section"><h3>Realms &amp; Mastery</h3><p class="dim">Every clear earns realm mastery: +1% loot and +0.5% walk speed per level in that realm, plus a perk at Lv ${D.MASTERY_PERKS.map(m => m.at).join(', ')} (hover a mastery bar). Mastery survives a Rift Collapse.</p><table class="t">
            <tr><th></th><th>Realm</th><th>Clears</th><th>Wipes</th><th>Best tier</th><th>Mastery</th></tr>`;
        for (const k of D.REALM_ORDER) {
            const R = D.REALMS[k];
            const un = s.unlockedRealms[k];
            const rs = s.realmStats[k] || {};
            const ms = s.persist.mastery[k] || { xp: 0, level: 1 };
            const req = R.requires ? (R.requires.project ? `Project: ${D.PROJECTS[R.requires.project].name}` : `${R.requires.clears || 1}× ${D.REALMS[R.requires.realm].name}`) : '';
            html += `<tr class="${un ? '' : 'dim'}"><td${un ? tip(realmTip(k)) : ''}>${un ? realmSprite(k) : '<span class="realm-sprite" style="width:32px;height:32px;background:#222"></span>'}</td>
                <td>${un ? R.name : '???'}${un && R.rbName && R.rbName.replace(/^The /, '') !== R.name ? ` <span class="dim">(${R.rbName})</span>` : ''} <span class="pill" style="color:${D.CHAINS[R.chain].color}">${D.CHAINS[R.chain].name}</span>${R.boss ? ' ☠' : ''}${un ? realmLore(s, k) : `<div class="statline">Unlock: ${req}</div>`}</td>
                <td>${rs.clears || 0}</td><td>${rs.wipes || 0}</td><td>${rs.maxTier || '–'}</td>
                <td${un ? tip(`Mastery Lv ${ms.level}: +${ms.level - 1}% loot, +${((ms.level - 1) * 0.5).toFixed(1)}% walk speed here.\n${Math.floor(ms.xp)} / ${M.masteryNeed(ms.level)} XP to next level.\n\n${masteryPerksText(s, k)}`) : ''}>${un ? `Lv ${ms.level} ${bar('xp', ms.xp / M.masteryNeed(ms.level), 'mastery:' + k, 110)}${(n => n ? ` <span class="pill gold">★${n}</span>` : '')(D.MASTERY_PERKS.filter(m => ms.level >= m.at).length)}${s.resources.tome >= D.TOME_LORE_COST && ms.level < 99 ? ` <button class="small" data-act="tomeLore" data-k="${k}"${tip(`Realm Lore: spend ${D.TOME_LORE_COST} Arcane Tomes for +1 mastery level here.`)}>+1 (${D.TOME_LORE_COST} tomes)</button>` : ''}` : ''}</td></tr>`;
        }
        html += `</table></div><div class="section"><h3>Bestiary</h3><p class="dim">Each foe gives permanent loot: +1% at 10 kills, +2% more at 100, +3% more at 1,000. Survives a Rift Collapse.</p>`;
        for (const chain of D.CHAIN_ORDER) {
            const realms = D.REALM_ORDER.filter(k => D.REALMS[k].chain === chain);
            if (!realms.some(k => s.unlockedRealms[k])) continue;
            const foes = new Map();
            for (const rk of realms) {
                const f = D.REALMS[rk].fights; if (!f) continue;
                for (const fight of [...f.normal, ...f.elite]) for (const e of fight.roster) if (!foes.has(e.name)) foes.set(e.name, enemySpriteOf(e.name, e.job, e.sprite));
                if (D.REALMS[rk].boss) foes.set('boss_' + rk, D.REALMS[rk].boss.phases[0].sprite);
            }
            html += `<h3 style="color:${D.CHAINS[chain].color}">${D.CHAINS[chain].name}</h3><div class="bestiary">`;
            for (const [name, sprite] of foes) {
                const n = s.persist.bestiary[name] || 0;
                const boss = name.startsWith('boss_');
                const label = boss ? D.REALMS[name.slice(5)].boss.name : name;
                const tier = n >= 1000 ? '★★★' : n >= 100 ? '★★' : n >= 10 ? '★' : '';
                html += `<div class="beast ${n ? '' : 'unseen'}"${tip(n ? `${label}: ${U.fmt(n)} kills\nLoot bonus earned: +${(n >= 10 ? 1 : 0) + (n >= 100 ? 2 : 0) + (n >= 1000 ? 3 : 0)}%\nNext star at ${n < 10 ? 10 : n < 100 ? 100 : n < 1000 ? 1000 : '—'} kills.` : 'Not yet encountered.')}><img class="px" src="assets/entities/${sprite}.png"><div>${n ? label : '???'}</div><div class="dim">${U.fmt(n)} kills <span class="rare">${tier}</span></div></div>`;
            }
            html += `</div>`;
        }
        return html + `</div>`;
    }

    // ── Stats & achievements ─────────────────────────────────────────────────
    // Gold/hour over time: one series (no legend), 2px line, recessive grid, hover bins with a crosshair.
    function goldChart(hist) {
        if (!hist || hist.length < 3) return '<p class="dim">The chart fills in as you play (one point per game minute).</p>';
        const W = 760, H = 180, L = 52, R = 10, T = 12, Bm = 26;
        const max = Math.max(1, ...hist.map(h => h.g)) * 1.1, t0 = hist[0].t, t1 = hist[hist.length - 1].t, span = Math.max(1, t1 - t0);
        const X = t => L + (t - t0) / span * (W - L - R), Y = g => T + (1 - g / max) * (H - T - Bm);
        const line = hist.map((h, i) => `${i ? 'L' : 'M'}${X(h.t).toFixed(1)},${Y(h.g).toFixed(1)}`).join('');
        const area = line + `L${X(t1).toFixed(1)},${Y(0)}L${X(t0).toFixed(1)},${Y(0)}Z`;
        const ticks = [0, 0.5, 1].map(f => max / 1.1 * f);
        const grid = ticks.map(v => `<line x1="${L}" x2="${W - R}" y1="${Y(v)}" y2="${Y(v)}" class="grid"/><text x="${L - 6}" y="${Y(v) + 4}" text-anchor="end">${U.fmt(v)}</text>`).join('');
        const xl = [t0, t0 + span / 2, t1].map((t, i) => `<text x="${X(t)}" y="${H - 6}" text-anchor="${['start', 'middle', 'end'][i]}">${i === 2 ? 'now' : '−' + U.fmtTime(t1 - t)}</text>`).join('');
        const bw = (W - L - R) / hist.length;
        const bins = hist.map((h, i) => `<g class="bin"${tip(`${i === hist.length - 1 ? 'Now' : U.fmtTime(t1 - h.t) + ' ago'}
${U.fmt(h.g)} gold per hour`)}><rect x="${(X(h.t) - bw / 2).toFixed(1)}" y="${T}" width="${(bw + 0.5).toFixed(1)}" height="${H - T - Bm}" fill="transparent"/><line x1="${X(h.t).toFixed(1)}" x2="${X(h.t).toFixed(1)}" y1="${T}" y2="${Y(0)}" class="xh"/><circle cx="${X(h.t).toFixed(1)}" cy="${Y(h.g).toFixed(1)}" r="4" class="pt"/></g>`).join('');
        const last = hist[hist.length - 1];
        return `<svg class="chart" viewBox="0 0 ${W} ${H}" role="img" aria-label="Gold per hour over the last ${U.fmtTime(span)}">${grid}${xl}<path d="${area}" class="area"/><path d="${line}" class="ln"/>
            <text x="${X(t1) - 4}" y="${Y(last.g) - 8}" text-anchor="end" class="lbl">${U.fmt(last.g)}/h</text>${bins}</svg>`;
    }
    function renderStats() {
        const s = st(), P = s.persist, Lf = P.life || {}, A = P.achievements || {};
        s.newAchievement = 0;
        const got = Object.keys(D.ACHIEVEMENTS).filter(k => A[k]).length, all = Object.keys(D.ACHIEVEMENTS).length;
        let html = `<h2>Stats</h2><div class="section"><h3>Gold per hour</h3><p class="dim">Your camp's income rate, sampled every game minute (rolling 10-minute average). Resets with a Rift Collapse.</p>${goldChart(s.stats.goldHist)}
            <details class="dim" style="margin-top:4px"><summary>Table view</summary><table class="t">${(s.stats.goldHist || []).slice(-12).reverse().map((h, i, a) => `<tr><td>${i ? U.fmtTime(a[0].t - h.t) + ' earlier' : 'Latest'}</td><td>${U.fmt(h.g)} gold/h</td></tr>`).join('')}</table></details></div>`;
        const row = (k, v) => `<tr><td>${k}</td><td><b>${v}</b></td></tr>`;
        html += `<div class="row-flex" style="align-items:flex-start;gap:16px"><div class="section" style="flex:1;min-width:260px"><h3>This run</h3><table class="t">
            ${row('Runs', U.fmt(s.stats.runs))}${row('Wipes', U.fmt(s.stats.wipes))}${row('Enemies defeated', U.fmt(s.stats.kills))}${row('Bosses defeated', U.fmt(s.stats.bossKills))}
            ${row('Gold earned', U.fmt(s.stats.lifetime.gold || 0))}${row('Opportunities answered', U.fmt(s.stats.opportunities))}${row('Glints clicked', U.fmt(s.stats.glints))}${row('Time played', U.fmtTime(Math.floor(s.time / 60) * 60))}</table></div>
            <div class="section" style="flex:1;min-width:260px"><h3>Lifetime</h3><table class="t">
            ${row('Runs', U.fmt(Lf.runs || 0))}${row('Enemies defeated', U.fmt(Lf.kills || 0))}${row('Bosses defeated', U.fmt(Lf.bosses || 0))}${row('Gold earned', U.fmt(Lf.gold || 0))}
            ${row('Rift Collapses', P.collapses)}${row('Rift Shards earned', U.fmt(P.lifetimeShards))}${row('Total play time', U.fmtTime(Math.floor(P.totalPlaySeconds / 60) * 60))}</table></div></div>`;
        html += `<div class="section"><h3>Achievements <span class="dim">${got}/${all} · +${got}% loot</span></h3><div class="grid achievements">`;
        for (const k in D.ACHIEVEMENTS) {
            const a = D.ACHIEVEMENTS[k], on = !!A[k];
            html += `<div class="card ach ${on ? 'on' : ''}"><div class="head"><span class="nm">${on ? '🏆' : '🔒'} ${a.name}</span></div><div class="desc">${a.desc}${on ? `<br><span class="dim">${new Date(A[k]).toLocaleDateString()}</span>` : ''}</div></div>`;
        }
        return html + `</div></div>`;
    }

    // ── Collapse ─────────────────────────────────────────────────────────────
    function renderCollapse() {
        const s = st();
        const P = s.persist;
        const gain = M.collapseGain(s);
        let html = `<h2>Rift Collapse</h2>
            <div class="card section" style="border-color:var(--accent)"><p>Collapse the rift to reset your camp, buildings, resources, gear, skills and projects. You keep <b>Rift Shards</b>, upgrades, realm mastery, the bestiary and Time Shards.
            You choose up to ${M.keepCap(P)} adventurers to keep, but they lose their levels unless you have Veteran Memory.</p>
            <p${tip(collapseTip(s))}>Collapse value: <b style="text-decoration:underline dotted;cursor:help">${M.collapseValue(s)}</b> (best so far ${P.bestCollapseValue || 0}). It grows with the highest tier you've cleared in each realm (weighted by realm difficulty, and by the Rift Pressure you cleared it at), the bosses you've slain, your lifetime gold and your total realm mastery.${gain <= 0 ? ` <span class="warn">You gain shards once the value passes ${P.bestCollapseValue || 0}${M.collapseValue(s) <= (P.bestCollapseValue || 0) ? `: ${(P.bestCollapseValue || 0) - M.collapseValue(s) + 1} to go` : ''}.</span>` : ''}</p>
            ${P.freefall > 0 ? `<p class="gold">⚓ Freefall: your next ${P.freefall} collapse${P.freefall > 1 ? 's pay' : ' pays'} double Rift Shards.</p>` : ''}
            <div class="row-flex"><span style="font-size:18px">Collapse now for <b class="accent">+${gain}</b> Rift Shards</span>
            <button class="primary" data-act="collapse" ${gain > 0 ? '' : 'disabled'}>Collapse the Rift</button></div></div>
            <h3${tip(RIFT_DESC)}>${riftIcon(16)} Rift Shards: <span class="accent">${P.riftShards}</span> <span class="dim">(lifetime ${P.lifetimeShards}, collapses ${P.collapses})</span></h3>`;
        html += milestoneStrip(s);
        html += `<div class="scar-wrap">${scarSvg(s)}<div class="card scar-info">${scarInfo(s)}</div></div>`;
        html += challengesHtml(s);
        html += anchorHtml(s);
        if (RR.main.dev) html += `<div class="card section"><h3>Dev: collapse tree</h3><div class="row-flex">${devCollapseButtons()}</div></div>`;
        return html;
    }
    // Collapse milestones: reached ones ✔, the next one with progress.
    function milestoneStrip(s) {
        const P = s.persist, next = D.COLLAPSE_MILESTONES.find(m => P.collapses < m.at);
        const chips = D.COLLAPSE_MILESTONES.map(m => {
            const got = P.collapses >= m.at;
            return `<span class="pill ${got ? 'good' : 'dim'}"${tip(`${m.name} (collapse ${m.at})\n${m.desc}${got ? '' : `\n${m.at - P.collapses} more collapse${m.at - P.collapses > 1 ? 's' : ''} to go.`}`)}>${got ? '✔' : m.at} ${m.name}</span>`;
        }).join(' ');
        return `<div class="section"><h3>Collapse milestones <span class="dim">${next ? `next at ${next.at} collapses (${P.collapses}/${next.at})` : 'all reached'}</span></h3><div class="row-flex">${chips}</div></div>`;
    }
    // ── Rift Challenges ──
    function challengesHtml(s) {
        const P = s.persist;
        if (folded('challenges')) return `<div class="section">${foldHead('challenges', 'Rift Challenges', `${Object.keys(P.challenges).length}/${Object.keys(D.CHALLENGES).length} done`)}</div>`;
        let h = `<div class="section">${foldHead('challenges', 'Rift Challenges', `${Object.keys(P.challenges).length}/${Object.keys(D.CHALLENGES).length} done`)}
            <p class="dim">Collapse into a restricted run. Slay the goal chain's boss and the restriction lifts, and you keep the reward for good. You can enter a challenge even when the collapse would pay no shards.</p><div class="grid">`;
        for (const [k, c] of Object.entries(D.CHALLENGES)) {
            const lock = M.challengeLock(s, k), done = P.challenges[k], active = s.challenge === k;
            h += `<div class="card"${active ? ' style="border-color:var(--gold)"' : done ? ' style="border-color:var(--good)"' : ''}><div class="head"><span class="nm ${active ? 'gold' : done ? 'good' : ''}">${lock ? '🔒 ' : done ? '✔ ' : '⚑ '}${c.name}</span>${active ? '<span class="pill gold">active</span>' : ''}</div>
                <div class="desc">${c.desc}<br><span class="dim">Goal:</span> slay the ${D.CHAINS[c.goal].name} chain's boss.<br><span class="dim">Reward:</span> <span class="good">${c.rewardDesc}</span></div>
                ${lock ? `<p class="bad" style="font-size:12px">${lock}</p>` : active ? '' : `<button class="small" data-act="enterChallenge" data-k="${k}">${done ? 'Replay' : 'Enter'} (collapse)</button>`}</div>`;
        }
        return h + '</div></div>';
    }
    // ── Sever the Anchor ──
    const ECHO_DESC = 'Anchor Echoes come from severing the anchor. They survive everything. Spend them on echo upgrades in the Collapse tab.';
    function echoIcon(n = 16) { return `<span style="font-size:${Math.round(n * 0.85)}px">⚓</span>`; }
    function anchorHtml(s) {
        const P = s.persist, lock = M.severLock(s), gain = M.severGain(s);
        const unlocked = !lock || P.severs > 0;
        let h = `<h2 style="margin-top:22px">${echoIcon(22)} Sever the Anchor</h2>`;
        if (!unlocked && !S.bossSlain(s, 'chaos')) return h + `<div class="card section dim">Something holds this rift in place, deep below the Unraveling. Slay the Unraveling chain's boss to find it. Then, once you've earned ${D.SEVER_MIN_SHARDS} Rift Shards, you can cut it loose for <b>Anchor Echoes</b>.</div>`;
        const site = P.site && D.ANCHOR_SITES[P.site];
        h += `<div class="card section" style="border-color:#7fb7ff"><p>Severing the anchor wipes the <b>Rift Scar</b> (every node, keystone and Deep level), your Rift Shards and your best collapse value, and starts a new run.
            You keep collapse milestones, Rift Challenge rewards, mastery, the bestiary, beasts, achievements, Time Shards, and everything bought with echoes.
            Then you drop the new anchor in a chain you've conquered, and that site shapes the whole next climb.</p>
            <p>Shards earned since the last sever: <b class="accent">${P.anchorShards || 0}</b>. Severing now pays <b style="color:#7fb7ff">+${gain}</b> Anchor Echoes <span class="dim">(next echo at ${M.nextEchoAt(s)} shards; echoes = 3 × √(shards ÷ 100))</span>.</p>
            <div class="row-flex"><button class="primary" data-act="sever" ${lock ? 'disabled' : ''}>⚓ Sever the Anchor</button>${lock ? `<span class="bad">${lock}</span>` : ''}</div></div>`;
        h += `<h3${tip(ECHO_DESC)}>${echoIcon(16)} Anchor Echoes: <span style="color:#7fb7ff">${P.echoes}</span> <span class="dim">(lifetime ${P.lifetimeEchoes}, severs ${P.severs})</span></h3>`;
        // Anchor site
        const old = Object.entries(P.sites || {});
        h += `<div class="card section"><h3>Anchor site</h3>${site ? `<p>Anchored in the <b style="color:${D.CHAINS[P.site].color}">${site.name}</b>: ${site.boonDesc}, and ${D.CHAINS[P.site].name} realms give +${D.ANCHORED_REALM_BONUS * 100}% loot and mastery XP.</p>` : '<p class="dim">No anchor dropped yet. Your first sever lets you choose a site.</p>'}
            ${old.length ? `<p class="dim">Old Anchorages (permanent): ${old.map(([ch, n]) => `<span class="pill"${tip(`${D.ANCHOR_SITES[ch].name} ×${n}\n${D.ANCHOR_SITES[ch].levelDesc} each`)}>${D.CHAINS[ch].name} ×${n}</span>`).join(' ')}</p>` : '<p class="dim">Every site you leave becomes an Old Anchorage with a small permanent bonus, so it pays to move the anchor around.</p>'}</div>`;
        // Echo upgrades
        h += `<div class="section"><h3>Echo upgrades</h3>`;
        for (const band of [1, 2, 3]) {
            h += `<div class="dim" style="margin:6px 0 2px">${['', 'Echoes of habit', 'Echoes of depth', 'Rule-breakers'][band]}</div><div class="grid">`;
            for (const [k, u] of Object.entries(D.ANCHOR_UPGRADES).filter(([, u]) => u.band === band)) {
                const lv = S.an(s, k), maxed = lv >= u.max, cost = maxed ? 0 : u.cost(lv);
                h += `<div class="card"${maxed ? ' style="border-color:var(--good)"' : ''}><div class="head"><span class="nm" style="color:#7fb7ff">${u.name}</span><span class="lv">${lv}/${u.max}</span></div>
                    <div class="desc">${maxed ? u.desc(lv) : u.desc(lv + 1)}${lv && !maxed ? `<br><span class="good">Now: ${u.desc(lv)}</span>` : ''}</div>
                    <button class="small primary" data-act="aup" data-k="${k}" ${maxed || P.echoes < cost ? 'disabled' : ''}>${maxed ? 'Owned' : `Buy (${cost} ${echoIcon(11)})`}</button>
                    ${k === 'a_auto_collapse' && lv ? `<div class="row-flex statline" style="margin-top:6px"><button class="small ${P.autoCollapse.on ? 'on' : ''}" data-act="autoCollapse">${P.autoCollapse.on ? 'On' : 'Off'}</button>
                        <label${tip('Collapse automatically once your collapse value beats your best by this much. It keeps your highest-level adventurers, and never fires during a Rift Challenge.')}>when value beats best by <input type="number" min="0" max="500" step="5" value="${P.autoCollapse.pct}" data-change="autoPct" style="width:56px">%</label></div>` : ''}</div>`;
            }
            h += '</div>';
        }
        h += '</div>';
        if (P.chronicle?.length) {
            h += `<div class="section">${foldHead('chronicle', 'Anchor Chronicle')}`;
            if (!folded('chronicle')) h += `<table class="t"><tr class="dim"><td>#</td><td>Dropped in</td><td>Left</td><td>Shards</td><td>Echoes</td><td>Keepsake</td><td>At</td></tr>${P.chronicle.map(e => `<tr><td>${e.n}</td><td style="color:${D.CHAINS[e.site].color}">${D.CHAINS[e.site].name}</td><td>${e.left ? D.CHAINS[e.left].name : '—'}</td><td>${e.shards}</td><td>+${e.echoes}</td><td>${e.keepsake ? D.COLLAPSE_UPGRADES[e.keepsake].name : '—'}</td><td>${U.fmtTime(e.at)}</td></tr>`).join('')}</table>`;
            h += '</div>';
        }
        return h;
    }
    function devCollapseButtons() {
        return [['collapseUnlock', 'Unlock Collapse'], ['rift', '+20 Rift Shards'], ['rift100', '+100 Rift Shards'], ['rift1000', '+1000 Rift Shards'], ['bosses', 'Open all keystones (bosses + mastery)'],
            ['treeMax', 'Max whole tree'], ['deep10', '+10 levels on every Deep node'], ['treeRefund', 'Refund tree'], ['keySwap', 'Reset keystone swap'], ['forceCollapse', 'Force collapse (keep all)'],
            ['collapses5', '+5 collapses (milestones)'], ['challengeDone', 'Complete active challenge'], ['severUnlock', 'Unlock Sever (bosses + 600 shards)'], ['echoes5', '+5 Anchor Echoes']]
            .map(([k, t]) => `<button data-act="dev" data-k="${k}">${t}</button>`).join('');
    }

    // ── The Rift Scar: radial collapse tree ──
    let scarSel = null;
    const SCAR = { size: 980, c: 490, rings: [0, 95, 175, 262, 345], bridgeR: 215 };
    function scarAngle(u) {
        if (u.kind === 'bridge') {
            const [a, b] = u.between.map(ch => D.CHAIN_ORDER.indexOf(ch));
            const mid = (b - a + 8) % 8 === 1 ? a + 0.5 : b + 0.5;     // between neighbours, wrapping chaos → frontier
            return (mid * 45 - 90) * Math.PI / 180;
        }
        return (D.CHAIN_ORDER.indexOf(u.branch) * 45 - 90 + (u.off || 0)) * Math.PI / 180;
    }
    function scarPos(key) {
        if (key === 'center') return [SCAR.c, SCAR.c];
        const u = D.COLLAPSE_UPGRADES[key], r = u.kind === 'bridge' ? SCAR.bridgeR : SCAR.rings[u.ring], a = scarAngle(u);
        return [SCAR.c + r * Math.cos(a), SCAR.c + r * Math.sin(a)];
    }
    function scarParents(key) { const u = D.COLLAPSE_UPGRADES[key]; return u.requires?.length ? u.requires : ['center']; }
    function scarColor(key) { const u = D.COLLAPSE_UPGRADES[key]; return u.kind === 'bridge' ? '#d8c8ff' : D.CHAINS[u.branch].color; }
    // Every edge on the way from a node back to the Breach, so the path to a keystone shows its full cost.
    function scarAncestry(key) {
        const edges = new Set();
        const walk = k => { if (k === 'center' || !k) return; for (const p of scarParents(k)) { edges.add(p + '>' + k); walk(p); } };
        walk(key);
        return edges;
    }
    // A jagged crack between two points, jittered the same way every render.
    function crack(a, b, seed) {
        let h = 0; for (const ch of seed) h = (h * 31 + ch.charCodeAt(0)) | 0;
        const rnd = () => { h = (h * 1103515245 + 12345) | 0; return ((h >>> 16) & 0x7fff) / 0x7fff - 0.5; };
        const dx = b[0] - a[0], dy = b[1] - a[1], len = Math.hypot(dx, dy) || 1, nx = -dy / len, ny = dx / len;
        const pts = [a];
        for (const t of [0.33, 0.66]) { const j = rnd() * Math.min(18, len * 0.18); pts.push([a[0] + dx * t + nx * j, a[1] + dy * t + ny * j]); }
        pts.push(b);
        return pts.map(p => p[0].toFixed(1) + ',' + p[1].toFixed(1)).join(' ');
    }
    function scarNodeState(s, key) {
        const u = D.COLLAPSE_UPGRADES[key], lv = S.up(s, key);
        if (lv >= u.max) return 'maxed';
        if (M.nodeLock(s, key)) return lv ? 'owned' : 'locked';
        return s.persist.riftShards >= u.cost(lv) ? 'afford' : lv ? 'owned' : 'open';
    }
    function scarTip(s, key) {
        const u = D.COLLAPSE_UPGRADES[key], lv = S.up(s, key), lock = M.nodeLock(s, key);
        const kind = u.kind === 'keystone' ? 'Keystone' : u.kind === 'bridge' ? 'Bridge' : u.kind === 'deep' ? `Deep node, ${D.CHAINS[u.branch].name}` : D.CHAINS[u.branch].name;
        return `${u.name} (${kind})  ${lv}/${u.max === Infinity ? '∞' : u.max}\n${u.desc(Math.max(1, lv + (lv < u.max ? 1 : 0)))}` + (lv < u.max ? `\nCost: ${u.cost(lv)} Rift Shards` : '') + (lock && lv < u.max ? `\n🔒 ${lock}` : '');
    }
    function scarSvg(s) {
        const keys = Object.keys(D.COLLAPSE_UPGRADES), anc = scarAncestry(scarSel), P = s.persist;
        let edges = '', nodes = '', labels = '';
        // Faint ring guides and branch names around the rim.
        for (const r of SCAR.rings.slice(1)) edges += `<circle cx="${SCAR.c}" cy="${SCAR.c}" r="${r}" class="scar-ring"/>`;
        D.CHAIN_ORDER.forEach((ch, i) => {
            const a = (i * 45 - 90) * Math.PI / 180, r = SCAR.rings[4] + 38, lit = S.bossSlain(s, ch), cx = Math.cos(a);
            // Side labels grow away from the centre so they never sit on a keystone.
            const anchor = cx > 0.3 ? 'start' : cx < -0.3 ? 'end' : 'middle', dy = Math.sin(a) < -0.9 ? -4 : Math.sin(a) > 0.9 ? 14 : 6;
            labels += `<text x="${(SCAR.c + r * cx).toFixed(1)}" y="${(SCAR.c + r * Math.sin(a) + dy).toFixed(1)}" text-anchor="${anchor}" class="scar-label" fill="${lit ? D.CHAINS[ch].color : '#5a5244'}"${tip(lit ? `${D.CHAINS[ch].name} is conquered: this branch's keystone can be bought.` : `${S.chainGateText(ch)} to open this branch's keystone.`)}>${D.CHAINS[ch].name}</text>`;
        });
        for (const k of keys) for (const p of scarParents(k)) {
            const on = S.up(s, k) > 0, hot = anc.has(p + '>' + k);
            edges += `<polyline points="${crack(scarPos(p), scarPos(k), p + k)}" class="scar-edge${on ? ' on' : ''}${hot ? ' hot' : ''}" stroke="${on || hot ? scarColor(k) : '#3a342b'}"/>`;
        }
        for (const k of keys) {
            const u = D.COLLAPSE_UPGRADES[k], [x, y] = scarPos(k), st = scarNodeState(s, k), col = scarColor(k), lv = S.up(s, k);
            const sel = scarSel === k ? ' sel' : '', att = u.kind === 'keystone' && S.attunedIn(P, k) ? ' attuned' : '';
            const fill = st === 'maxed' || st === 'owned' ? col : '#1c1a17', stroke = st === 'locked' ? '#4a4236' : col;
            const hex = () => [0, 1, 2, 3, 4, 5].map(i => { const t = (i * 60 + 30) * Math.PI / 180; return (x + 19 * Math.cos(t)).toFixed(1) + ',' + (y + 19 * Math.sin(t)).toFixed(1); }).join(' ');
            const shape = u.kind === 'deep'
                ? `<polygon points="${hex()}" fill="${fill}" fill-opacity="${st === 'owned' ? 0.55 : 1}" stroke="${stroke}"/>`
                : u.kind === 'keystone'
                ? `<rect x="${(x - 17).toFixed(1)}" y="${(y - 17).toFixed(1)}" width="34" height="34" transform="rotate(45 ${x.toFixed(1)} ${y.toFixed(1)})" fill="${fill}" stroke="${stroke}"/>`
                : `<circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="${u.kind === 'bridge' ? 12 : 18}" fill="${fill}" fill-opacity="${st === 'owned' ? 0.55 : 1}" stroke="${stroke}"/>`;
            const txt = st === 'locked' ? '🔒' : u.kind === 'deep' ? (lv ? `${lv}` : '∞') : u.max > 1 ? `${lv}/${u.max}` : lv ? '✔' : '';
            nodes += `<g class="scar-node ${st}${sel}${att}" data-act="scarNode" data-k="${k}"${tip(scarTip(s, k))}>${shape}<text x="${x.toFixed(1)}" y="${(y + 4).toFixed(1)}" class="scar-lv${st === 'maxed' || st === 'owned' ? ' dark' : ''}">${txt}</text></g>`;
        }
        const res = S.resonance(s);
        nodes += `<g class="scar-node center${scarSel === 'center' ? ' sel' : ''}" data-act="scarNode" data-k="center"${tip('The Breach\nThe crack your first collapse left behind. Every branch grows from here.')}>
            <circle cx="${SCAR.c}" cy="${SCAR.c}" r="32" fill="#2a1f3d" stroke="#b48cff"/><image href="assets/materials/abyss_sliver.png" x="${SCAR.c - 16}" y="${SCAR.c - 16}" width="32" height="32" class="px"/>
            ${res ? `<text x="${SCAR.c}" y="${SCAR.c + 48}" class="scar-lv" fill="#ffd479">Resonance ${res}</text>` : ''}</g>`;
        return `<svg class="scar" viewBox="0 0 ${SCAR.size} ${SCAR.size}" xmlns="http://www.w3.org/2000/svg">${edges}${labels}${nodes}</svg>`;
    }
    function scarInfo(s) {
        const P = s.persist, res = S.resonance(s);
        const resLine = `<p class="dim"${tip('A branch is mastered when every regular node in it is maxed (keystones not needed).')}>Resonance: <b class="gold">${res}</b> mastered branch${res === 1 ? '' : 'es'}, +${Math.round(res * D.RESONANCE.loot * 100)}% loot & +${Math.round(res * D.RESONANCE.dmg * 100)}% damage.</p>`;
        const twin = S.an(s, 'a_twin_keystone') > 0, kn = k => k ? D.COLLAPSE_UPGRADES[k].name : 'none', sl = M.swapsLeft(s);
        const ksLine = `<p class="dim">Attuned keystone${twin ? 's' : ''}: <b class="gold">${kn(P.keystone)}</b>${twin ? ` + <b class="gold">${kn(P.keystone2)}</b>` : ''} <span class="dim">(${sl > 0 ? `${sl} switch${sl > 1 ? 'es' : ''} left this run` : 'no switches left this run'})</span></p>`;
        if (!scarSel || !D.COLLAPSE_UPGRADES[scarSel]) {
            return `<div class="head"><span class="nm accent">The Rift Scar</span></div><div class="desc">Every collapse widens the crack. Click a node to see it.<br><br>
                ● Ring nodes open outward from the Breach.<br>◆ <b>Keystones</b> change the rules with a downside. Only one is attuned at a time${twin ? ' (two with Twin Keystone)' : ''}, and switching is limited per run.<br>
                ⬢ <b>Deep nodes</b> sit past each keystone and never max out. Each level costs 25% more.<br>
                • <b>Bridges</b> link neighbouring branches and need a node from each.<br>Keystones open once you've slain that chain's boss in any run (the Frontier, which has no boss, opens at realm mastery 10).</div>${resLine}${ksLine}`;
        }
        const k = scarSel, u = D.COLLAPSE_UPGRADES[k], lv = S.up(s, k), maxed = lv >= u.max, lock = M.nodeLock(s, k);
        const kind = u.kind === 'keystone' ? 'Keystone' : u.kind === 'bridge' ? `Bridge: ${u.between.map(c => D.CHAINS[c].name).join(' ↔ ')}` : u.kind === 'deep' ? `${D.CHAINS[u.branch].name} branch, Deep node (no cap)` : `${D.CHAINS[u.branch].name} branch, ring ${u.ring}`;
        let h = `<div class="head"><span class="nm" style="color:${scarColor(k)}">${u.name}</span><span class="lv">${u.kind === 'deep' ? `Lv ${lv}` : `${lv}/${u.max}`}</span></div>
            <div class="dim" style="font-size:11px;margin-bottom:4px">${kind}</div>
            <div class="desc">${maxed ? u.desc(lv) : u.desc(lv + 1)}${lv && !maxed ? `<br><span class="good">Now: ${u.desc(lv)}</span>` : ''}</div>`;
        if (lock && !maxed) h += `<p class="bad" style="font-size:12px">🔒 ${lock}</p>`;
        h += `<div class="row-flex"><button class="primary" data-act="cup" data-k="${k}" ${maxed || lock || P.riftShards < u.cost(lv) ? 'disabled' : ''}>${maxed ? (lv > 1 ? 'Maxed' : 'Owned') : `Buy (${u.cost(lv)} ${riftIcon(12)})`}</button>`;
        if (u.kind === 'keystone' && lv) {
            for (const slot of twin ? [1, 2] : [1]) {
                const cur = slot === 2 ? P.keystone2 : P.keystone, lbl = twin ? ` (slot ${slot})` : '';
                if (cur === k) h += `<button data-act="attune" data-k="" data-slot="${slot}"${tip('Turn this keystone off. Uses one of this run\'s switches.')} ${sl <= 0 ? 'disabled' : ''}>Unattune${lbl}</button>`;
                else if (!(P.keystone === k || (twin && P.keystone2 === k))) h += `<button class="good" data-act="attune" data-k="${k}" data-slot="${slot}" ${cur && sl <= 0 ? 'disabled' : ''}${tip(cur ? `Replace ${kn(cur)} with this keystone. Uses one of this run's switches.` : 'Attune this keystone.')}>Attune${lbl}</button>`;
            }
        }
        return h + `</div>${resLine}${ksLine}`;
    }

    // Confirm dialog: pick which adventurers survive the collapse, plus an optional challenge and relic.
    let collapseKeep = [], collapseOpts = {}, modalKind = '';
    const keepCap = () => M.keepCap(st().persist);
    function keepRows(s, cap) {
        collapseKeep = collapseKeep.filter(id => M.charById(s, id));
        return s.roster.map(c => {
            const on = collapseKeep.includes(c.id), tr = c.trait && D.TRAITS[c.trait];
            return `<tr class="${on ? 'cur' : 'dim'}"><td>${charPortrait(c, 24)}</td><td>${c.name}${tr ? ` <span class="pill accent"${tip(`${tr.name}: ${tr.desc}`)}>${tr.name}</span>` : ''}</td><td>${U.titleCase(c.race)} ${K.className(S.an(s, 'a_echo_veterans') ? c.job : (c.origin || c.job))}</td><td>Lv ${S.level(c)}</td>
                <td><button class="small ${on ? 'on' : ''}" data-act="collapseKeep" data-c="${c.id}" ${!on && collapseKeep.length >= cap ? 'disabled' : ''}>${on ? '✔ Keep' : 'Keep'}</button></td></tr>`;
        }).join('');
    }
    function keepNote(s) {
        const mem = S.up(s, 'c_memory') * 10, vet = S.an(s, 'a_echo_veterans') > 0;
        return `<p class="dim">Kept adventurers ${vet ? 'keep their class (Echo Veterans)' : 'return to their Tier 1 class'} with their name, race and trait${mem ? `, keeping ${mem}% of their combat XP (Veteran Memory)` : ', starting again from Lv 1'}. Everyone else leaves.</p>`;
    }
    function collapseModal() {
        const s = st(), P = s.persist, cap = keepCap();
        const rows = keepRows(s, cap);
        const chOpts = Object.keys(D.CHALLENGES).filter(k => !M.challengeLock(s, k));
        const chPick = chOpts.length ? `<h3>Rift Challenge <span class="dim">optional</span></h3><div class="row-flex"><select data-change="collapseChallenge"><option value="">None: a normal run</option>${chOpts.map(k => `<option value="${k}" ${collapseOpts.challenge === k ? 'selected' : ''}>${P.challenges[k] ? '✔ ' : ''}${D.CHALLENGES[k].name}: ${D.CHALLENGES[k].desc}</option>`).join('')}</select></div>
            ${collapseOpts.challenge ? `<p class="dim">Goal: slay the ${D.CHAINS[D.CHALLENGES[collapseOpts.challenge].goal].name} chain's boss. Reward: <span class="good">${D.CHALLENGES[collapseOpts.challenge].rewardDesc}</span>.</p>` : ''}` : '';
        const relicPick = D.milestone(P, 'm_relic') && s.relics.length ? `<h3>Pocketed Relic <span class="dim">keep one</span></h3><div class="row-flex"><select data-change="collapseRelic"><option value="">None</option>${[...new Set(s.relics)].map(k => `<option value="${k}" ${collapseOpts.relic === k ? 'selected' : ''}>${C.relics[k]?.name || k}</option>`).join('')}</select></div>` : '';
        const gain = M.collapseGain(s);
        modal(`<h2>Collapse the Rift?</h2><p>You will gain <b class="accent">${gain}</b> Rift Shards and restart from the Wild Frontiers.</p>
            <h3>Who stays? <span class="dim">${collapseKeep.length}/${cap}</span></h3>${keepNote(s)}
            <table class="t">${rows}</table>${chPick}${relicPick}
            <div class="row-flex" style="margin-top:10px"><button class="primary" data-act="collapseYes" ${collapseKeep.length && (gain > 0 || collapseOpts.challenge) ? '' : 'disabled'}>${collapseOpts.challenge ? 'Collapse into the challenge' : 'Collapse'}</button><button data-act="closeModal">Cancel</button></div>`);
    }
    // Sever dialog: choose the new anchor site, a keepsake node and who stays.
    let severOpts = {};
    function severModal() {
        const s = st(), P = s.persist, cap = keepCap();
        const sites = M.siteOptions(s);
        if (!sites.includes(severOpts.site)) severOpts.site = null;
        const siteCards = sites.map(ch => {
            const site = D.ANCHOR_SITES[ch], on = severOpts.site === ch, lv = P.sites[ch] || 0;
            return `<div class="card" style="border-color:${on ? 'var(--gold)' : D.CHAINS[ch].color}"><div class="head"><span class="nm" style="color:${D.CHAINS[ch].color}">${site.name}</span>${lv ? `<span class="pill">old ×${lv}</span>` : ''}</div>
                <div class="desc">${site.boonDesc}.<br>${D.CHAINS[ch].name} realms: +${D.ANCHORED_REALM_BONUS * 100}% loot & mastery XP.<br><span class="dim">When you later leave: ${site.levelDesc} for good.</span></div>
                <button class="small ${on ? 'on' : ''}" data-act="severSite" data-k="${ch}">${on ? '✔ Chosen' : 'Drop it here'}</button></div>`;
        }).join('');
        const ks = M.keepsakeOptions(s);
        const ksPick = `<select data-change="severKeepsake"><option value="">None</option>${ks.map(k => `<option value="${k}" ${severOpts.keepsake === k ? 'selected' : ''}>${D.COLLAPSE_UPGRADES[k].name} (${S.up(s, k)}/${D.COLLAPSE_UPGRADES[k].max})</option>`).join('')}</select>`;
        const refund = Math.floor(M.scarSpent(s) * 0.15 * S.an(s, 'a_scar_memory'));
        modal(`<h2>⚓ Sever the Anchor?</h2><p>You gain <b style="color:#7fb7ff">+${M.severGain(s)}</b> Anchor Echoes. The Rift Scar, your Rift Shards and your best collapse value are wiped${refund ? ` (Scar Memory gives back <b class="accent">${refund}</b> shards)` : ''}, and a new run begins. Your next ${D.FREEFALL_COLLAPSES} collapses pay double shards.</p>
            ${P.site ? `<p class="dim">The ${D.ANCHOR_SITES[P.site].name} becomes an Old Anchorage: ${D.ANCHOR_SITES[P.site].levelDesc} for good.</p>` : ''}
            <h3>Where does the new anchor drop?</h3><div class="grid">${siteCards || '<p class="bad">No other conquered chain to anchor in.</p>'}</div>
            <h3>Keepsake <span class="dim">one Scar node survives at its level</span></h3><div class="row-flex">${ksPick}</div>
            <h3>Who stays? <span class="dim">${collapseKeep.length}/${cap}</span></h3>${keepNote(s)}<table class="t">${keepRows(s, cap)}</table>
            <div class="row-flex" style="margin-top:10px"><button class="primary" data-act="severYes" ${severOpts.site && collapseKeep.length ? '' : 'disabled'}>Sever</button><button data-act="closeModal">Cancel</button></div>`);
    }

    // ── Settings ─────────────────────────────────────────────────────────────
    // The company whose realm music should play: the most visible lane, else the first running one.
    function featuredParty() {
        const s = st();
        if (tab === 'expeditions') {
            let best = null, bestArea = 0;
            for (const id in lanes) {
                const r = lanes[id].lane.cv.getBoundingClientRect();
                const vis = Math.max(0, Math.min(r.bottom, window.innerHeight) - Math.max(r.top, 0));
                const p = s.parties.find(q => q.id === +id);
                if (p && p.realm && p.running && vis > bestArea) { best = p; bestArea = vis; }
            }
            if (best) return best;
        }
        return s.parties.find(p => p.status === 'run') || s.parties.find(p => p.realm && p.running) || null;
    }
    function vaneModal() {
        const s = st(), w = D.WEATHER[s.weather.key], nx = D.WEATHER[s.weather.next], lock = M.vaneLock(s), cost = M.vaneCost(s);
        const hold = D.VANE.holdSeconds + 60 * Math.max(0, S.bld(s, 'weather_vane') - 1);
        modal(`<h2>Weather Vane</h2><p>Now: <b>${w.name}</b>, ${w.desc} <span class="dim">(${U.fmtTime(Math.max(0, s.weather.until - s.time))} left)</span></p>
            <p>Next: <b>${nx.name}</b>, ${nx.desc}</p>
            <p class="dim">Either action costs ${U.fmt(cost.gold)} gold (about ${D.VANE.incomeMin} minutes of income) and the vane then needs ${U.fmtTime(D.VANE.cooldown)} of game time to settle.</p>
            ${lock ? `<p class="warn">${lock}</p>` : ''}
            <div class="row-flex"><button data-act="vaneUse" data-k="shift" ${lock ? 'disabled' : ''}>Shift to ${nx.name} now</button><button data-act="vaneUse" data-k="hold" ${lock ? 'disabled' : ''}>Hold ${w.name} ${U.fmtTime(hold)} longer</button><button data-act="closeModal">Close</button></div>`, vaneModal, true);
    }
    function standingAnswersHtml(s) {
        const a = Object.entries(s.settings.oppAlways || {}).filter(([k]) => M.oppDef(k));
        if (!a.length) return '';
        return `<h3 style="margin-top:10px">Standing answers</h3><p class="dim">These Opportunities are answered for you at once. Click one to forget it.</p><div class="row-flex">${a.map(([k, i]) => { const d = M.oppDef(k); return `<button class="small" data-act="oppForget" data-k="${k}"${tip('Forget this standing answer.')}>${d.title}: ${d.choices[i]?.label || '?'} ✕</button>`; }).join('')}</div>`;
    }
    function renderSettings() {
        const s = st();
        const se = s.settings;
        return `<h2>Settings</h2><div class="card section"><h3>Audio</h3>
            <div class="row-flex"><label class="statline">Music <input type="range" min="0" max="100" value="${se.music ?? 50}" data-change="vol" data-k="music"></label>
            <label class="statline">Sound effects <input type="range" min="0" max="100" value="${se.sfx ?? 70}" data-change="vol" data-k="sfx"></label>
            <button class="small ${se.muted ? 'on' : ''}" data-act="mute">${se.muted ? 'Unmute' : 'Mute all'}</button></div>
            <div class="row-flex statline" style="margin-top:6px">Music: ${[['summer', 'Summer theme', "Rifthold's summer season theme, all the time."], ['seasons', 'Season rotation', "Rifthold's four season themes, changing every 30 game minutes."], ['realms', 'Realm tracks', 'Each realm\'s expedition track, following the company on screen.']].map(([k, n, d]) => `<button class="small ${(se.musicMode || 'summer') === k ? 'on' : ''}" data-act="musicMode" data-k="${k}"${tip(d)}>${n}</button>`).join('')}</div>
            <p class="dim"> Battle sounds only play for lanes you can see; big moments (rare finds, relics, bosses, level-ups, glints) play from any tab.</p></div>
            <div class="card section">
            <div class="row-flex"><button data-act="save">Save now</button><button data-act="export">Export save</button><button data-act="import">Import save</button><button class="bad" data-act="hardReset">Hard reset</button><button data-act="credits">Credits</button></div>
            <div class="row-flex" style="margin-top:8px"><button class="small ${goalsOn(s) ? 'on' : ''}" data-act="goalsToggle"${tip('The Next steps card in the sidebar suggests what to do next.\nIt turns itself off after your first collapse.')}>Next steps card: ${goalsOn(s) ? 'on' : 'off'}</button><button class="small" data-act="shortcuts">Keyboard shortcuts (?)</button></div>
            ${standingAnswersHtml(s)}
            <div class="row-flex" style="margin-top:8px"><label class="statline">Autosave every <select data-change="autosave">${[10, 30, 60, 120].map(v => `<option value="${v}" ${(se.autosave || 10) === v ? 'selected' : ''}>${v} s</option>`).join('')}</select></label>
                <label class="statline">Numbers <select data-change="notation"><option value="short" ${se.notation !== 'sci' ? 'selected' : ''}>Short (1.23M)</option><option value="sci" ${se.notation === 'sci' ? 'selected' : ''}>Scientific (1.23e6)</option></select></label></div>
            <p class="dim">The game also saves when you leave the page. While it's closed you earn 1 Time Shard per second, up to ${U.fmtTime(S.shardCap(s))} worth.</p>
            <p class="dim">Played ${U.fmtTime(s.persist.totalPlaySeconds)} · ${s.stats.runs} runs · ${U.fmt(s.stats.kills)} kills · ${s.stats.glints} glints clicked</p></div>
            ${RR.main.dev ? `<div class="card section"><h3>Dev tools</h3><div class="row-flex">
                <button data-act="dev" data-k="shards">+10k Time Shards</button><button data-act="dev" data-k="gold">+10k gold</button><button data-act="dev" data-k="mats">+500 all materials</button>
                <button data-act="dev" data-k="glint">Spawn glint</button><button data-act="dev" data-k="levels">+10 levels all</button><button data-act="dev" data-k="unlock">Unlock all realms</button></div>
                <h3 style="margin-top:10px">Collapse tree</h3><div class="row-flex">${devCollapseButtons()}</div></div>` : `<p class="dim"></p>`}`;
    }

    // Same layout as Rifthold's credits panel (Rifthold js/ui/changelog.js renderCreditsHTML).
    function renderCredits() {
        const line = (href, work, author, mb = 4) => `<div style="color:#aaa; margin-bottom:${mb}px;"><a style="color:#aaa;" href="${href}" target="_blank" rel="noopener noreferrer">${work}</a> by ${author}</div>`;
        const head = t => `<div style="color:#ccc; margin-bottom:8px;"><b>${t}</b></div>`;
        return `<div style="text-align:center; padding:20px 0;">
            <div style="color:var(--gold); font-size:16px; font-weight:bold; margin-bottom:16px;">Riftrunners</div>
            <div style="color:#aaa; margin-bottom:20px;">An idle expedition spin-off of Rifthold</div>
            ${head('Design &amp; Development')}
            <div style="color:#aaa; margin-bottom:20px;">Juniper Kingsbury</div>
            ${head('Additional Sprites')}
            ${line('https://merchant-shade.itch.io/16x16-mini-world-sprites', 'Mini World', 'Shade')}
            ${line('https://merchant-shade.itch.io/16x16-puny-world', 'Puny World', 'Shade')}
            ${line('https://merchant-shade.itch.io/16x16-puny-dungeon', 'Puny Dungeon', 'Shade')}
            ${line('https://glionox.itch.io/items16', '16x16 Items', 'Glionox')}
            ${line('https://bdragon1727.itch.io/free-effect-and-bullet-16x16', 'Free Effect and Bullet 16x16', 'BDragon1727')}
            ${line('https://bdragon1727.itch.io/free-smoke-fx-pixel-2', 'Free Smoke Fx Pixel 2', 'BDragon1727', 20)}
            ${head('Music &amp; SFX')}
            ${line('https://flowerheadmusic.itch.io/somewhat-good-lofi', 'Somewhat Good Lofi', 'Flowerhead')}
            ${line('https://not-jam.itch.io/not-jam-music-pack', 'NOT JAM MUSIC PACK', 'NOT JAM')}
            ${line('https://www.bfxr.net/', 'bfxr (custom SFX maker)', 'increpare')}
            ${line('https://dagurasusk.itch.io/retrosounds', 'Retro Sounds', 'DASK', 20)}
            ${head('Fonts')}
            ${line('https://github.com/eifetx/Pixelify-Sans', 'Pixelify Sans', 'The Pixelify Sans Project Authors')}
            ${line('https://departuremono.com/', 'Departure Mono', 'Helena Zhang', 24)}
            <div style="color:#aaa; font-size:10px;"><i>Thank you for playing my game!</i> -Juniper</div>
            <img class="px" style="float:none; margin-top:8px;" src="assets/portraits/juniper_heart.png" alt="A drawing of game dev Juniper">
            <div style="margin-top:16px; border-top:1px solid var(--line); padding-top:12px;"><button data-act="closeModal">Close</button></div>
        </div>`;
    }

    // ── Modal / tooltip ──────────────────────────────────────────────────────
    let modalRefresh = null;
    // live: re-render on game ticks (only for modals without inputs), skipping unchanged HTML.
    let modalLive = false, lastModal = 0;
    function modal(html, refresh = null, live = false) {
        const el = $('#modal'), full = `<div class="box">${html}</div>`;
        const reopen = live && modalLive && !el.classList.contains('hidden');
        if (reopen) {
            const sc = el.querySelector('.box')?.scrollTop || 0;
            if (!setHTML(el, full)) return;
            const box = el.querySelector('.box'); if (box) box.scrollTop = sc;
        } else { el.innerHTML = full; el._html = full; }
        el.classList.remove('hidden'); modalRefresh = refresh; modalLive = live; paintPortraits(el);
    }
    function closeModal() { $('#modal').classList.add('hidden'); modalRefresh = null; modalLive = false; }

    let mouse = null;
    // Touch: a tooltip is pinned to the tapped element's text for a few seconds (re-renders
    // replace the element, so we keep the text, not the node). Tapping elsewhere dismisses it.
    let pinned = null, lastTouch = 0, heldPress = 0;
    function updateTooltip() {
        const tipEl = $('#tooltip');
        if (pinned) {
            if (performance.now() > pinned.until) pinned = null;
            else {
                if (tipEl.textContent !== pinned.text) tipEl.textContent = pinned.text;
                tipEl.classList.remove('hidden');
                const x = U.clamp(pinned.x - tipEl.offsetWidth / 2, 6, window.innerWidth - tipEl.offsetWidth - 6);
                const y = pinned.below + tipEl.offsetHeight + 8 > window.innerHeight ? pinned.above - tipEl.offsetHeight - 8 : pinned.below + 8;
                tipEl.style.left = x + 'px'; tipEl.style.top = Math.max(6, y) + 'px';
                return;
            }
        }
        if (!mouse) { tipEl.classList.add('hidden'); return; }
        const el = document.elementFromPoint(mouse.x, mouse.y);
        const t = el && el.closest('[data-tip]');
        if (!t || !t.dataset.tip) { tipEl.classList.add('hidden'); return; }
        if (tipEl.textContent !== t.dataset.tip) tipEl.textContent = t.dataset.tip;
        tipEl.classList.remove('hidden');
        const x = Math.min(window.innerWidth - tipEl.offsetWidth - 8, mouse.x + 14);
        const y = mouse.y + 16 + tipEl.offsetHeight > window.innerHeight ? mouse.y - tipEl.offsetHeight - 8 : mouse.y + 16;
        tipEl.style.left = x + 'px'; tipEl.style.top = y + 'px';
    }
    function setupTouch() {
        let timer = null;
        const pin = t => { const r = t.getBoundingClientRect(); pinned = { text: t.dataset.tip, x: r.left + r.width / 2, above: r.top, below: r.bottom, until: performance.now() + 6000 }; mouse = null; updateTooltip(); };
        document.addEventListener('touchstart', e => {
            lastTouch = Date.now();
            const se = st()?.settings;
            if (se && !se.touchHinted) { se.touchHinted = true; setTimeout(() => toast('Tip: press and hold a button to see what it does. Tap info text to read it.'), 600); }
            const t = e.target.closest('[data-tip]');
            clearTimeout(timer);
            if (!t || !t.dataset.tip) { if (pinned && !e.target.closest('#tooltip')) { pinned = null; updateTooltip(); } return; }
            // plain info chips show at once; buttons need a press-and-hold so a tap still clicks
            if (t.closest('[data-act], button, select, input, canvas')) timer = setTimeout(() => { pin(t); heldPress = Date.now(); }, 380);
            else pin(t);
        }, { passive: true });
        document.addEventListener('touchend', () => { lastTouch = Date.now(); clearTimeout(timer); }, { passive: true });
        document.addEventListener('touchmove', () => clearTimeout(timer), { passive: true });
        const toggle = open => document.body.classList.toggle('sidebar-open', open);
        $('#menu-btn').addEventListener('click', () => toggle(!document.body.classList.contains('sidebar-open')));
        $('#sidebar-scrim').addEventListener('click', () => toggle(false));
    }
    function setupTooltip() {
        // ignore the synthetic mouse events a tap generates, so they don't hide a pinned tooltip
        document.addEventListener('mousemove', e => { if (Date.now() - lastTouch < 1000) return; pinned = null; mouse = { x: e.clientX, y: e.clientY }; updateTooltip(); });
        document.addEventListener('mouseleave', () => { mouse = null; updateTooltip(); });
    }

    // ── Events ───────────────────────────────────────────────────────────────
    // Clicking the dark backdrop closes any dismissable modal (one with a closeModal button).
    // Only when the press also started on the backdrop, so drag-selecting text inside the box doesn't close it.
    let downOnBackdrop = false;
    function onClick(e) {
        const m = $('#modal');
        if (e.target === m && downOnBackdrop && !m.classList.contains('hidden') && m.querySelector('[data-act="closeModal"]')) { RR.sound?.play('panel'); closeModal(); refresh(true); return; }
        const b = e.target.closest('[data-act]');
        if (!b || b.disabled) return;
        if (Date.now() - heldPress < 1500 && Date.now() - lastTouch < 1500) { heldPress = 0; return; }   // press-and-hold was for the tooltip
        const s = st(), d = b.dataset;
        const pid = d.p !== undefined ? +d.p : null, cid = d.c !== undefined ? +d.c : null;
        const SND = { tab: 'panel', editParty: 'panel', relics: 'panel', skills: 'panel', gearSlot: 'panel', closeModal: 'panel', craft: 'craft', enchant: 'enchant', equipItem: 'equip', equipBest: 'equip', equipAll: 'equip', build: 'build', project: 'project', learn: 'skill_learned', upgrade: 'skill_learned', promote: 'promote', recruit: 'notify', sell: 'coins', opp: 'event', salvage: 'craft', collapseYes: 'rift_travel' };
        RR.sound?.play(SND[d.act] || 'click');
        switch (d.act) {
            case 'tab': tab = d.k; document.body.classList.remove('sidebar-open'); $('#view').scrollTop = 0; refresh(true); revealActiveTab(); return;
            case 'speed': RR.main.setSpeed(+d.v); break;
            case 'promptSlowdown': s.settings.promptSlowdown = s.settings.promptSlowdown === false; break;
            case 'compact': s.settings.compactLanes = !s.settings.compactLanes; laneSig = ''; break;
            case 'tier': { const p = s.parties.find(q => q.id === pid); M.act.setTier(s, pid, p.tier + (+d.d)); if (p.realm) { p.seenTiers = p.seenTiers || {}; p.seenTiers[p.realm] = Math.max(p.seenTiers[p.realm] || 1, p.tier); } break; }
            case 'tierMax': { const p = s.parties.find(q => q.id === pid); const ut = M.realmStats(s, p.realm).unlockedTier; M.act.setTier(s, pid, ut); p.seenTiers = p.seenTiers || {}; p.seenTiers[p.realm] = ut; toast(`${p.name} heads to Tier ${ut}.`); break; }
            case 'goRealm': { const p = s.parties.find(q => q.id === pid); M.act.setRealm(s, pid, d.k); L_reset(); toast(`${p.name} will head into ${D.REALMS[d.k].name} after this run.`); break; }
            case 'toggleRun': { const p = s.parties.find(q => q.id === pid); p.running = !p.running; break; }
            case 'retreat': M.act.retreat(s, pid); break;
            case 'resume': M.act.resumeParty(s, s.parties.find(q => q.id === pid)); break;
            case 'resumeLow': M.act.resumeParty(s, s.parties.find(q => q.id === pid), true); break;
            case 'autoAdv': { const p = s.parties.find(q => q.id === pid); p.autoAdvance = !p.autoAdvance; break; }
            case 'editParty': partyModal(pid); return;
            case 'setWork': M.act.setJob(s, cid, d.k); break;
            case 'relics': relicModal(pid); return;
            case 'relic': err(M.act.equipRelic(s, pid, d.k)); break;
            case 'unrelic': err(M.act.unequipRelic(s, pid, d.k)); break;
            case 'pressure': M.act.setPressure(s, pid, +d.k); laneSig = ''; break;
            case 'skills': skillsModal(cid); return;
            case 'promote': { err(M.act.promote(s, cid, d.k)); toast(`${M.charById(s, cid).name} is now a ${K.className(d.k)}!`, 'gold'); break; }
            case 'gearSlot': gearModal(cid, d.k); return;
            case 'equipItem': err(M.act.equip(s, cid, +d.k)); break;
            case 'unequip': M.act.unequip(s, cid, d.k); break;
            case 'enchant': err(M.act.enchant(s, +d.k)); break;
            case 'salvage': err(M.act.salvage(s, +d.k)); break;
            case 'reroll': err(M.act.rerollAffixes(s, +d.k)); break;
            case 'inscribe': err(M.act.inscribe(s, +d.k)); break;
            case 'tomeInsight': { const r = M.act.tomeInsight(s, cid); if (r) toast(r); break; }
            case 'tomeLore': { const r = M.act.tomeLore(s, d.k); if (r) toast(r); break; }
            case 'buy': { const r = M.act.buy(s, d.k, +d.n); if (r) err(r); break; }
            case 'contract': err(M.act.hireContract(s, d.k)); break;
            case 'beasts': beastModal(pid); return;
            case 'tactics': tacticsModal(cid); return;
            case 'tacticEdit': M.act.setTactic(s, cid, +d.i, d.k); break;
            case 'beast': M.act.assignBeast(s, pid, d.k); break;
            case 'unbeast': M.act.unassignBeast(s, pid, d.k); break;
            case 'fold': { const f = s.settings.folded = s.settings.folded || {}; f[d.k] = !f[d.k]; break; }
            case 'forgeTier': { const h = s.settings.forgeHidden = s.settings.forgeHidden || {}; h[d.k] = !h[d.k]; break; }
            case 'buildFloor': err(M.act.buildFloor(s, d.k)); break;
            case 'tameBeast': err(M.act.tameBeast(s, d.k)); break;
            case 'trainBeast': err(M.act.trainBeast(s, d.k)); break;
            case 'rerollApplicants': err(M.act.rerollApplicants(s)); break;
            case 'forecast': forecastModal(pid, d.k); return;
            case 'fcGo': M.act.setRealm(s, pid, d.k); M.act.setTier(s, pid, +d.n); closeModal(); L_reset(); break;
            case 'salvageJunk': { let n = 0; for (const it of S.stash(s)) { if (C.items[it.key].rarity) continue; if (s.roster.some(c => K.canEquip(c, it.key) && K.itemScore(c, it) > K.itemScore(c, c.gear[C.items[it.key].slot] != null ? s.items[c.gear[C.items[it.key].slot]] : null))) continue; M.act.salvage(s, it.uid); n++; } toast(`Salvaged ${n} items.`); break; }
            case 'forgeFilter': forgeFilter = d.k; break;
            case 'startClass': M.act.chooseStartClass(s, d.k); closeModal(); toast(`${s.roster[0].name} takes up the ${K.className(d.k)}'s path.`, 'gold'); laneSig = ''; break;
            case 'assign': err(M.act.assign(s, cid, pid)); break;
            case 'unassign': err(M.act.assign(s, cid, null)); break;
            case 'row': M.act.toggleRow(s, cid); break;
            case 'opp': M.act.resolveOpportunity(s, d.o, +d.i); break;
            case 'recruit': { const r = M.act.recruit(s, +d.k); if (typeof r === 'string') err(r); else if (r) { toast(`${r.char.name} joins ${r.party ? r.party.name : 'the bench'}.`, 'gold'); laneSig = ''; } break; }
            case 'build': err(M.act.buyBuilding(s, d.k)); break;
            case 'project': err(M.act.buyProject(s, d.k)); break;
            case 'craft': { const r = M.act.craft(s, d.k); if (typeof r === 'string') err(r); else { const got = M.act.equipAll(s).filter(g => g.endsWith(C.items[d.k].name)); toast(`Crafted ${C.items[d.k].name}${got.length ? ` and equipped it on ${got[0].split(':')[0]}` : '. It went to the stash'}.`); } break; }
            case 'equipBest': { const c = M.charById(s, cid); const got = M.act.equipBest(s, cid); toast(got.length ? `${c.name} equipped ${got.join(', ')}${M.isAway(s, c) ? ' (takes effect next run)' : ''}.` : `Nothing in the stash is better for ${c.name}.`); break; }
            case 'equipAll': { const got = M.act.equipAll(s); toast(got.length ? `Equipped: ${got.slice(0, 6).join('; ')}${got.length > 6 ? ` and ${got.length - 6} more` : ''}.` : 'Nothing in the stash is an upgrade for anyone.'); break; }
            case 'readTome': { const r = M.act.readTome(s, cid); if (r) toast(r); break; }
            case 'sell': { const have = Math.floor(s.resources[d.k] || 0); const n = d.n === 'all' ? have : d.n === 'half' ? Math.floor(have / 2) : +d.n; const g = M.act.sell(s, d.k, n); if (g) toast(`Sold for ${U.fmt(g)} gold.`, 'gold'); break; }
            case 'collapse': collapseKeep = s.roster.slice(0, keepCap()).map(c => c.id); collapseOpts = {}; modalKind = 'collapse'; collapseModal(); return;
            case 'enterChallenge': collapseKeep = s.roster.slice(0, keepCap()).map(c => c.id); collapseOpts = { challenge: d.k }; modalKind = 'collapse'; collapseModal(); return;
            case 'collapseKeep': { const i = collapseKeep.indexOf(cid); if (i >= 0) collapseKeep.splice(i, 1); else if (collapseKeep.length < keepCap()) collapseKeep.push(cid); (modalKind === 'sever' ? severModal : collapseModal)(); return; }
            case 'sever': collapseKeep = s.roster.slice(0, keepCap()).map(c => c.id); severOpts = {}; modalKind = 'sever'; severModal(); return;
            case 'severSite': severOpts.site = d.k; severModal(); return;
            case 'severYes': { const ns = M.sever(s, { site: severOpts.site, keepsake: severOpts.keepsake, keepIds: collapseKeep }); if (typeof ns === 'string') { err(ns); return; } RR.main.replaceState(ns); closeModal(); tab = 'collapse'; laneSig = ''; scarSel = null; toast('The anchor is cut. The rift drifts… and catches somewhere new.', 'gold'); break; }
            case 'aup': err(M.buyAnchorUpgrade(s, d.k)); break;
            case 'autoCollapse': s.persist.autoCollapse.on = !s.persist.autoCollapse.on; break;
            case 'ledger': s.settings.ledger = !s.settings.ledger; break;
            case 'collapseYes': { const ns = M.collapse(s, collapseKeep, collapseOpts); RR.main.replaceState(ns); closeModal(); tab = 'collapse'; laneSig = ''; toast('The rift collapses… and reforms.', 'gold'); break; }
            case 'cup': err(M.buyCollapseUpgrade(s, d.k)); break;
            case 'scarNode': scarSel = scarSel === d.k ? null : d.k; break;
            case 'attune': err(M.attuneKeystone(s, d.k || null, false, +(d.slot || 1))); break;
            case 'closeModal': closeModal(); break;
            case 'credits': modal(renderCredits()); return;
            case 'save': S.save(s); toast('Saved.'); break;
            case 'export': modal(`<h2>Export save</h2><textarea readonly>${S.exportSave(s)}</textarea><div style="text-align:right;margin-top:8px"><button data-act="closeModal">Close</button></div>`); return;
            case 'import': modal(`<h2>Import save</h2><textarea id="import-box" placeholder="Paste a save string"></textarea><div class="row-flex" style="margin-top:8px"><button class="primary" data-act="importGo">Import</button><button data-act="closeModal">Cancel</button></div>`); return;
            case 'importGo': try { RR.main.replaceState(S.importSave($('#import-box').value)); closeModal(); toast('Save imported.'); laneSig = ''; } catch (ex) { err('Invalid save string.'); } break;
            case 'hardReset': modal(`<h2>Hard reset?</h2><p class="bad">This wipes everything, including Rift Shards.</p><div class="row-flex"><button class="bad" data-act="hardResetYes">Wipe it all</button><button data-act="closeModal">Cancel</button></div>`); return;
            case 'hardResetYes': S.wipeSave(); RR.main.replaceState(S.newGame()); closeModal(); laneSig = ''; tab = 'expeditions'; setTimeout(startClassModal, 0); break;
            case 'dev':
                if (d.k === 'forceCollapse') { const ns = M.collapse(s, s.roster.map(c => c.id)); RR.main.replaceState(ns); tab = 'collapse'; laneSig = ''; toast('Dev: forced a collapse.', 'gold'); break; }
                RR.main.devAction(d.k); break;
            case 'mute': s.settings.muted = !s.settings.muted; applyAudio(); break;
            case 'delveMode': { const p = s.parties.find(q => q.id === pid); const e = M.act.setMode(s, pid, p.mode === 'delve' ? null : 'delve'); if (e) err(e); else toast(p.mode === 'delve' ? `${p.name} will dive the Deep Delve${p.status === 'run' ? ' after this run' : ''}.` : `${p.name} returns to ${p.realm ? D.REALMS[p.realm].name : 'its realm'} after this dive.`); laneSig = ''; break; }
            case 'delveUp': err(M.act.buyDelveUpgrade(s, d.k)); break;
            case 'delveCache': { const r = M.act.buyCache(s, d.k); if (r?.item) toast(`The cache holds ${r.item}. It's in your stash.`, 'gold'); else err(r); break; }
            case 'empower': err(M.act.empowerRelic(s, d.k)); break;
            case 'oppAlways': { const o = s.opportunities.find(x => x.id === d.o); if (!o) break; s.settings.oppAlways = Object.assign({}, s.settings.oppAlways, { [o.key]: +d.i }); const def = M.oppDef(o.key); M.act.resolveOpportunity(s, d.o, +d.i); toast(`From now on, ${def.title}: ${def.choices[+d.i].label}.`); break; }
            case 'oppForget': { const a = Object.assign({}, s.settings.oppAlways); delete a[d.k]; s.settings.oppAlways = a; break; }
            case 'vane': vaneModal(); return;
            case 'vaneUse': err(M.act.vaneUse(s, d.k)); if (modalRefresh) modalRefresh(); break;
            case 'mutator': { const p = s.parties.find(q => q.id === pid); err(M.act.setMutator(s, pid, d.k, !p.mutators?.[d.k])); if (modalRefresh) modalRefresh(); laneSig = ''; break; }
            case 'rerollBounties': err(M.act.rerollBounties(s)); break;
            case 'buySeal': { const r = M.act.buySeal(s, d.k, sealSlot); if (r?.item) toast(`Bought: ${r.item}.`, 'gold'); else err(r); break; }
            case 'hideGoals': s.settings.goals = false; toast('Next steps hidden. Turn the card back on in Settings.'); break;
            case 'goalsToggle': s.settings.goals = !goalsOn(s); break;
            case 'logFilter': s.settings.logFilter = d.k; break;
            case 'logModal': logModal(); return;
            case 'shortcuts': shortcutsModal(); return;
            case 'musicMode': s.settings.musicMode = d.k; break;
        }
        if (modalRefresh) modalRefresh();
        refresh(true);
    }

    function onChange(e) {
        const t = e.target; const d = t.dataset; const s = st();
        if (!d.change) return;
        switch (d.change) {
            case 'realm': M.act.setRealm(s, +d.p, t.value || null); break;
            case 'fcRealm': forecastModal(+d.p, t.value); return;
            case 'tactic': M.act.setTactic(s, +d.c, +d.i, d.k, t.value); if (modalRefresh) modalRefresh(); return;
            case 'job': M.act.setJob(s, +d.c, t.value); break;
            case 'build': { const c = M.charById(s, +d.c), e = M.act.setBuild(s, +d.c, d.k, t.value); if (e) { err(e); t.value = K.buildOf(c, d.k).key; } else toast(`${c.name} now follows the ${K.buildOf(c, d.k).name} build.`); refresh(true); return; }
            case 'autoPromote': M.act.setAutoPromote(s, +d.c, t.value); break;
            case 'brew': s.brewTargets[d.k] = Math.max(0, Math.floor(+t.value || 0)); break;
            case 'vol': s.settings[d.k] = +t.value; applyAudio(); break;
            case 'sellLimit': s.sellLimits[d.k] = t.value === '' ? null : Math.max(0, Math.floor(+t.value)); break;
            case 'collapseChallenge': collapseOpts.challenge = t.value || null; collapseModal(); return;
            case 'collapseRelic': collapseOpts.relic = t.value || null; collapseModal(); return;
            case 'severKeepsake': severOpts.keepsake = t.value || null; severModal(); return;
            case 'supply': { const p = s.parties.find(q => q.id === +d.p); if (p) p.supplies = Object.assign({}, M.supplies(p), { [d.k]: +t.value }); if (modalRefresh) modalRefresh(); return; }
            case 'sealSlot': sealSlot = t.value; return;
            case 'forgeSort': s.settings.forgeSort = t.value; break;
            case 'autosave': s.settings.autosave = +t.value || 10; break;
            case 'notation': s.settings.notation = t.value; U.setNotation(t.value); laneSig = ''; break;
            case 'autoPct': s.persist.autoCollapse.pct = U.clamp(Math.floor(+t.value || 0), 0, 500); break;
        }
        refresh(true);
    }

    // ── Refresh ──────────────────────────────────────────────────────────────
    // The camp scene canvas lives outside the re-rendered markup. Recreating it on every
    // re-render reset it to the default 300×150 size for a frame, which made the page jump.
    let campCanvas = null;
    function mountCampScene() {
        const slot = $('#camp-scene-slot'); if (!slot) return;
        if (!campCanvas) { campCanvas = document.createElement('canvas'); campCanvas.className = 'camp-scene'; campCanvas.id = 'camp-scene'; }
        if (campCanvas.parentNode !== slot) slot.appendChild(campCanvas);
    }
    // Hold timed re-renders while the player is scrolling, so a rewrite never fights the scroll.
    let lastScroll = 0;
    function refresh(force = false) {
        const now = performance.now();
        renderTabs();
        renderSidebar();
        if (modalLive && modalRefresh && now - lastModal > 400) { lastModal = now; modalRefresh(); }
        updateTooltip();
        if (tab === 'expeditions') { if (laneSig !== partySig(st())) buildLanes(); updateLanes(); return; }
        laneSig = '';
        // avoid clobbering a focused input
        const ae = document.activeElement;
        if (!force && ae && $('#view').contains(ae) && (ae.tagName === 'INPUT' || ae.tagName === 'SELECT')) return;
        if (!force && (now - lastFull < 400 || now - lastScroll < 250)) return;
        lastFull = now;
        const scroll = $('#view').scrollTop;
        const fn = { roster: renderRoster, camp: renderCamp, forge: renderForge, alchemy: renderAlchemy, market: renderMarket, projects: renderProjects, codex: renderCodex, stats: renderStats, collapse: renderCollapse, delve: renderDelve, settings: renderSettings }[tab];
        if (!fn) { tab = 'expeditions'; return; }
        let html;
        try { html = fn(); } catch (e) { console.error(e); html = `<h2>Something went wrong</h2><p class="bad">${esc(e.message)}</p><pre class="dim" style="white-space:pre-wrap;font-size:11px">${esc((e.stack || '').split('\n').slice(0, 4).join('\n'))}</pre><p class="dim">Please send this to the developer. Other tabs still work.</p>`; }
        if (!setHTML($('#view'), html)) return;
        mountCampScene();
        $('#view').scrollTop = scroll;
        paintPortraits($('#view'));
    }

    function frame() {
        renderLaneCanvases();
        RR.bars.runPass(document);
        const pending = document.querySelectorAll('canvas.portrait[data-retry], canvas.portrait:not([data-painted])');
        if (pending.length) pending.forEach(cv => paintPortraits(cv.parentNode || document));
        if (tab === 'camp') { const cv = $('#camp-scene'); if (cv) G.renderCampScene(cv, st()); }
    }

    function init() {
        let lastErr = 0;
        window.addEventListener('error', e => { if (Date.now() - lastErr < 3000) return; lastErr = Date.now(); toast('Error: ' + e.message + ' (' + String(e.filename || '').split('/').pop().split('?')[0] + ':' + e.lineno + ')', 'bad'); });
        document.addEventListener('pointerdown', e => { pointerHeld = true; downOnBackdrop = e.target === $('#modal'); }, true);
        const release = () => { pointerHeld = false; };
        document.addEventListener('pointerup', release, true);
        document.addEventListener('pointercancel', release, true);
        window.addEventListener('blur', release);
        document.addEventListener('click', onClick);
        document.addEventListener('change', onChange);
        document.addEventListener('keydown', onKey);
        const onScroll = () => { lastScroll = performance.now(); };
        $('#view').addEventListener('scroll', onScroll, { passive: true });
        window.addEventListener('scroll', onScroll, { passive: true });   // mobile layout scrolls the page
        setupTooltip();
        setupTouch();
        setupTabStrip();
        refresh(true);
    }

    // ── Keyboard shortcuts ───────────────────────────────────────────────────
    function grabGlint() {
        const m = M.act.clickGlint(st());
        if (m) { toast('✦ ' + m, 'gold'); RR.sound?.play('coins', { semitones: 5 }); RR.sound?.play('glint', { semitones: 7 }); }
        return !!m;
    }
    function shortcutsModal() {
        const k = (key, what) => `<tr><td><span class="pill">${key}</span></td><td>${what}</td></tr>`;
        modal(`<h2>Keyboard shortcuts</h2><table class="t">${k('1–9, 0', 'Switch tabs, in the order they appear')}${k('G', 'Grab the current Rift Glint')}${k('L', 'Open the full event log')}${k('Esc', 'Close a window')}${k('?', 'Show this list')}</table>
            <div style="text-align:right;margin-top:10px"><button data-act="closeModal">Close</button></div>`);
    }
    function onKey(e) {
        if (e.ctrlKey || e.metaKey || e.altKey) return;
        const tag = e.target?.tagName;
        if (tag === 'INPUT' || tag === 'SELECT' || tag === 'TEXTAREA') return;
        const m = $('#modal'), open = !m.classList.contains('hidden');
        if (e.key === 'Escape') {
            if (open && m.querySelector('[data-act="closeModal"]')) { closeModal(); refresh(true); e.preventDefault(); }
            else document.body.classList.remove('sidebar-open');
            return;
        }
        if (open || st().needsClass) return;   // keys don't act behind a window
        const tabs = tabsVisible(st());
        const i = e.key === '0' ? 9 : '123456789'.indexOf(e.key);
        if (i >= 0 && tabs[i]) { if (tab !== tabs[i][0]) { RR.sound?.play('panel'); tab = tabs[i][0]; $('#view').scrollTop = 0; refresh(true); revealActiveTab(); } e.preventDefault(); return; }
        const key = e.key.toLowerCase();
        if (key === 'g') { if (!grabGlint()) toast('No Rift Glint right now.'); refresh(true); }
        else if (key === 'l') logModal();
        else if (e.key === '?') shortcutsModal();
    }

    function applyAudio() { const se = st().settings; RR.sound?.setVolumes(se.music ?? 50, se.sfx ?? 70, se.muted); }
    function startClassModal() {
        const s = st();
        modal(`<h2>Riftrunners</h2>
            <p>A rift has opened beside your camp. Your first adventurer, <b>${s.roster[0].name}</b>, will explore it on their own: walking through fights, chests, traps and <span class="accent">Opportunities</span> automatically, run after run.</p>
            <p>Choose ${s.roster[0].name}'s class. There are ten starting classes, and each promotes at Lv ${K.PROMOTION_LEVEL} into one of two advanced classes. You can recruit the others later at the Tavern.</p>
            <p class="dim">The game only progresses while it's open. Time away becomes <span class="blue">Time Shards</span>, which you spend to run the game 2× to 10× faster.</p>
            <div class="grid" style="grid-template-columns:repeat(auto-fill,minmax(150px,1fr))">${K.T1.map(j => `<button data-act="startClass" data-k="${j}"${tip(classTip(j))} style="text-align:left"><b style="color:${K.cls(j).color}">${K.className(j)}</b><br><small class="dim">${K.cls(j).role || ''}</small></button>`).join('')}</div>
            <p class="dim" style="margin-top:8px">Hover a class for details. Solo-friendly picks: Spellblade, Stoneshaper or Warlord.</p>`);
    }

    return { init, refresh, frame, toast, modal, closeModal, startClassModal, applyAudio, featuredParty, get tab() { return tab; } };
})();
