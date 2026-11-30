// Auto-battle engine that runs Riftbreakers' ability data (js/content.js) without a grid.
//
// Model: every unit (party member, summon, enemy) has a turn gauge filled by SPD each
// round; at ≥1 it takes a turn. Damage uses Riftbreakers' formula (ATK×2 − DEF, MAT×2 − MDF,
// × basePower) with a floor so deep tiers never fully wall a party. Statuses, reactions,
// supports, summons, corpses and charge times follow js/content/vocab.js. Positions are
// replaced by rows: "adjacent" = same row neighbours, aoe 1 = target + neighbours, aoe 2 = all.
var RR = globalThis.RR || (globalThis.RR = {});

RR.combat = (function () {
    const K = RR.cls, C = RR.content, U = RR.util;
    const HARMFUL = new Set(['poison', 'slow', 'silence', 'sleep', 'stun', 'berserk', 'charm', 'frog', 'enfeebled', 'doom', 'taunted']);
    const BOSS_IMMUNE = new Set(['stun', 'sleep', 'charm', 'frog', 'berserk']);
    const STATUS_NAME = { poison: 'Poison', slow: 'Slow', silence: 'Silence', sleep: 'Sleep', stun: 'Stun', berserk: 'Berserk', charm: 'Charm', frog: 'Frog', enfeebled: 'Enfeeble', doom: 'Doom', taunted: 'Taunt', haste: 'Haste', protect: 'Protect', shell: 'Shell', regen: 'Regen', reflect: 'Reflect', reraise: 'Reraise', slipped: 'Slipped', hidden: 'Hidden', defend: 'Defend' };
    const CRIT_MULT = 1.5;
    const MAX_SUMMONS = 4;

    // ── Unit helpers ─────────────────────────────────────────────────────────
    function has(u, st) { return (u.st[st] || 0) > 0; }
    function alive(u) { return u.hp > 0; }
    function stat(u, k) {
        let v = u.base[k] || 0;
        for (const b of u.buffs) if (b.stat === k) v += b.value * (u.scale || 1);
        if (k === 'atk' && has(u, 'enfeebled')) v *= 0.75;
        if (has(u, 'frog')) { if (k === 'atk' || k === 'mat') v *= 0.4; if (k === 'def') v *= 0.5; }
        if (has(u, 'defend') && (k === 'def' || k === 'mdf')) v *= 1.5;
        return Math.max(0, v);
    }
    function P(u) { return u.P; }
    function side(B, s) { return B.units.filter(x => x.side === s && alive(x)); }
    function foes(B, u) { const s = u.side === 'p' ? 'e' : 'p'; const l = side(B, s); const vis = l.filter(x => !has(x, 'hidden')); return vis.length ? vis : l; }
    function friends(B, u) { return side(B, u.side); }
    function rowmates(B, u) { return friends(B, u).filter(x => x !== u && x.row === u.row); }
    function neighbours(B, t) {
        const l = side(B, t.side); const i = l.indexOf(t);
        return [l[i - 1], l[i + 1]].filter(Boolean);
    }
    function areaOf(B, t, aoe) { if (!aoe) return [t]; if (aoe >= 2) return side(B, t.side); return [t, ...neighbours(B, t)]; }

    // ── Passive aggregation ──────────────────────────────────────────────────
    const SUM_FIELDS = ['evaBonus', 'matToPhysical', 'mdfPierce', 'lifestealFrac', 'statusDurationBonus', 'turnRegenHp', 'summonBoost', 'mpOnFall', 'partyStartCt', 'thornsFrac'];
    const MULT_FIELDS = ['aoeDmgMult', 'healMult', 'drainMult', 'chargeMult', 'xpMult'];
    function aggregate(keys) {
        const p = { dmgDealt: { physical: 1, magic: 1 }, dmgTaken: { physical: 1, magic: 1 }, lowHpDmgDealt: { physical: 1, magic: 1 }, statusImmune: new Set(), turnAlliesBuff: [], attackProc: [], upkeep: 0, evasionPierce: 0 };
        for (const f of SUM_FIELDS) p[f] = 0;
        for (const f of MULT_FIELDS) p[f] = 1;
        for (const k of keys) {
            const a = C.abilities[k]; if (!a) continue;
            for (const f of ['dmgDealt', 'dmgTaken', 'lowHpDmgDealt']) if (a[f]) for (const t of ['physical', 'magic']) if (a[f][t]) p[f][t] *= a[f][t];
            for (const f of SUM_FIELDS) if (a[f]) p[f] += a[f];
            for (const f of MULT_FIELDS) if (a[f]) p[f] *= a[f];
            if (a.evasionPierce) p.evasionPierce = Math.max(p.evasionPierce, a.evasionPierce);
            if (a.highGroundMult) { p.dmgDealt.physical *= 1.15; p.dmgDealt.magic *= 1.15; }
            if (a.statusImmune) a.statusImmune.forEach(x => p.statusImmune.add(x));
            if (a.turnAlliesBuff) p.turnAlliesBuff.push(...a.turnAlliesBuff);
            if (a.attackProc) p.attackProc.push(a.attackProc);
            if (a.surviveLethal) p.surviveLethal = true;
            if (a.precise) p.precise = true;
            if (a.passiveMpCost) p.upkeep += a.passiveMpCost;
            if (a.rootedHealPct) p.turnRegenPct = (p.turnRegenPct || 0) + a.rootedHealPct;
        }
        return p;
    }

    // ── Unit construction ────────────────────────────────────────────────────
    let uidSeq = 1;
    function partyUnit(s, c, relicMods, relicPassives) {
        const inv = RR.sim.invMap(s);
        const st = K.stats(c, inv, relicMods);
        const grants = K.itemGrants(c, inv);
        const pass = [c.loadout?.reaction, c.loadout?.support, c.loadout?.movement].filter(Boolean);
        const supports = [c.loadout?.support, ...grants.pass, ...relicPassives].filter(k => k && K.slotOf(k) !== 'reaction');
        const L = K.level(c);
        return {
            uid: uidSeq++, side: 'p', cid: c.id, name: c.name, job: c.job, base: st, hp: st.maxHp, mp: st.maxMp, gauge: 0,
            st: {}, buffs: [], acts: [...K.actions(c), ...grants.acts], reaction: c.loadout?.reaction ? (K.rank(c, c.loadout.reaction) > 1 ? `${c.loadout.reaction}@${K.rank(c, c.loadout.reaction)}` : c.loadout.reaction) : null,
            movement: c.loadout?.movement || null, passives: supports, P: aggregate(supports), cds: {}, flags: {}, row: c.row,
            ranged: K.ranged(Object.assign({}, c, { gearItems: { weapon: c.gear.weapon != null ? inv[c.gear.weapon] : null } })), scale: 1 + 0.06 * (L - 1), lure: 0,
            dmgDealt: 0, healDone: 0, tactics: (c.tactics || []).filter(r => r && r.when && r.do),
        };
    }
    function scaleOf(stats, mult) { const o = Object.assign({}, stats); for (const k in mult) if (o[k] != null) o[k] *= mult[k]; return o; }

    function enemyUnit(entry, ctx) {
        const job = C.enemyJobs[entry.job] || null;
        const pc = !job && C.classes[entry.job];
        const base = Object.assign({ maxHp: 30, maxMp: 0, atk: 8, def: 4, mat: 6, mdf: 4, spd: 8, eva: 8 }, job ? job.stats : pc ? pc.stats : {});
        const mods = Object.assign({}, ctx.actMods || {});
        for (const k in entry.statMods || {}) mods[k] = (mods[k] || 0) + entry.statMods[k];
        for (const k in mods) base[k] = (base[k] || 0) + mods[k];
        if (entry.maxHpPct) base.maxHp *= 1 + entry.maxHpPct;
        const sc = scaleOf(base, ctx.mult);
        sc.maxHp = Math.max(1, Math.round(sc.maxHp)); sc.crit = 0; sc.mpRegen = 3;
        let acts = job ? job.abilities.filter(a => a !== 'attack' && C.abilities[a] && K.slotOf(a) === 'action') : pc ? pc.abilities.filter(a => K.slotOf(a) === 'action').slice(0, 3) : [];
        acts = acts.concat((entry.extraAbilities || []).filter(a => C.abilities[a]));
        const passives = (job?.passives || []).concat(entry.passives || []);
        const reaction = passives.find(k => K.slotOf(k) === 'reaction') || null;
        const supports = passives.filter(k => K.slotOf(k) !== 'reaction');
        return {
            uid: uidSeq++, side: 'e', name: entry.name || U.titleCase(entry.job), job: entry.job, key: entry.name || entry.job,
            sprite: ctx.sprite(entry, job), base: sc, hp: sc.maxHp, mp: sc.maxMp, gauge: 0, st: {}, buffs: [], acts, reaction, passives: supports, P: aggregate(supports),
            cds: {}, flags: {}, row: 'front', ranged: true, scale: ctx.mult.atk || 1, lure: 0, dr: entry.dr || 0,
            affixes: entry.affixes || [], elite: !!entry.affixes?.length, leader: !!entry.leader, battleStart: entry.battleStart || [],
        };
    }

    // ── Battle state ─────────────────────────────────────────────────────────
    function newBattle(party, enemies, opts = {}) {
        const B = { units: [...party, ...enemies], round: 0, corpses: [], depth: 0, log: opts.log, fx: opts.fx, hooks: opts.hooks || {}, relic: opts.relic || {}, boss: null, timer: 0.35 };
        for (const u of B.units) { u.st = {}; u.buffs = []; u.cds = {}; u.flags = {}; u.charge = null; u.gauge = Math.random() * 0.5; }
        // battle-start effects
        for (const u of party) {
            u.gauge += (party.reduce((m, x) => Math.max(m, x.P.partyStartCt || 0), 0)) / 100;
            for (const bs of B.relic.battleStart || []) addStatus(B, u, u, bs.status, bs.duration, true);
            // Movement skills (no grid here): their "after moving" effect fires as each fight starts.
            const mv = u.movement && C.abilities[u.movement];
            const om = mv?.onMove;
            if (om) {
                const longer = b => Object.assign({}, b, { duration: (b.duration || 1) + 1 });
                if (om.alliesBuff) for (const t of [u, ...rowmates(B, u)]) addBuff(B, t, longer(om.alliesBuff));
                if (om.selfBuff) addBuff(B, u, longer(om.selfBuff));
                if (om.mpPct) u.mp = Math.min(u.base.maxMp, u.mp + u.base.maxMp * om.mpPct);
                if (om.hpPct) heal(B, u, u, u.base.maxHp * om.hpPct, { silent: true });
                if (om.alliesHealPct) for (const t of rowmates(B, u)) heal(B, u, t, t.base.maxHp * om.alliesHealPct, { silent: true });
                if (om.enemiesCt) for (const e of enemies) e.gauge += om.enemiesCt / 100;
                if (om.enemiesStatus) for (const e of enemies.slice().sort(() => Math.random() - 0.5).slice(0, 2)) addStatus(B, u, e, om.enemiesStatus.status, (om.enemiesStatus.duration || 1) + 1, true);
                if (om.cleanse) u.flags.pilgrim = true;
            }
            if (mv?.momentumPct) u.flags.momentum = 1 + mv.momentumPct * 5;
            if (mv?.rootedHealPct) u.flags.rooted = 0.06;
        }
        for (const e of enemies) for (const bs of e.battleStart) addStatus(B, e, e, bs.status, bs.duration, true);
        return B;
    }

    // ── Statuses & buffs ─────────────────────────────────────────────────────
    function immune(u, stName) {
        if (u.P.statusImmune.has(stName)) return true;
        if (u.boss && BOSS_IMMUNE.has(stName)) return true;
        return false;
    }
    function addStatus(B, src, t, stName, dur, silent) {
        if (!stName || !alive(t)) return false;
        if (HARMFUL.has(stName) && immune(t, stName)) { if (!silent) B.fx({ type: 'label', who: t.uid, side: t.side, text: 'Immune', color: '#aaa' }); return false; }
        let d = (dur || 2) + (HARMFUL.has(stName) && stName !== 'doom' && src ? (src.P.statusDurationBonus || 0) : 0);
        if (t.boss && stName === 'doom') d = Math.max(d, 3);
        t.st[stName] = Math.max(t.st[stName] || 0, d);
        if (stName === 'taunted') t.taunter = src.uid;
        if (stName === 'charm') t.gauge = Math.min(t.gauge, 0.5);
        if (!silent) B.fx({ type: 'status', who: t.uid, side: t.side, status: stName, harmful: HARMFUL.has(stName) });
        if (HARMFUL.has(stName) && src && src.side !== t.side) react(B, t, 'statusHit', { src });
        return true;
    }
    function addBuff(B, t, b) { if (!b || !alive(t)) return; t.buffs.push({ stat: b.stat, value: b.value, rounds: b.duration || 2 }); }
    function cure(t) { let n = 0; for (const k of Object.keys(t.st)) if (HARMFUL.has(k)) { delete t.st[k]; n++; } t.buffs = t.buffs.filter(b => b.value > 0); return n; }
    function dispel(t) { for (const k of Object.keys(t.st)) if (!HARMFUL.has(k)) delete t.st[k]; t.buffs = t.buffs.filter(b => b.value < 0); }

    // ── Damage & healing ─────────────────────────────────────────────────────
    function rawDamage(src, t, a) {
        const phys = a.type === 'physical';
        const sp = src.P;
        const A = phys ? stat(src, 'atk') + (sp.matToPhysical || 0) * stat(src, 'mat') : stat(src, 'mat');
        const pierce = Math.min(1, (sp.mdfPierce || 0) + (a.mdfPierce || 0));
        const D = phys ? stat(t, 'def') : stat(t, 'mdf') * (1 - pierce);
        let raw = Math.max(A * 2 * 0.25, A * 2 - D) * (a.basePower || 1);
        if (phys && has(t, 'protect')) raw *= 0.75;
        if (!phys && has(t, 'shell')) raw *= 0.75;
        const kind = phys ? 'physical' : 'magic';
        raw *= sp.dmgDealt[kind] * t.P.dmgTaken[kind];
        if (src.hp < src.base.maxHp * 0.5) raw *= sp.lowHpDmgDealt[kind];
        if (a.aoe > 0) raw *= sp.aoeDmgMult;
        for (const [st, m] of Object.entries(a.bonusVsStatus || {})) if (has(t, st)) raw *= m;
        if (phys && src.side === 'p' && !src.ranged && src.row === 'back' && !src.isSummon) raw *= 0.7;
        if (t.side === 'p' && !t.isSummon) raw *= t.row === 'front' ? 1.15 : 0.85;
        if (t.dr) raw *= 1 - t.dr;
        raw *= src.dmgMult || 1;
        if (src.flags?.momentum) raw *= src.flags.momentum;
        return raw;
    }
    function dodgeChance(src, t, a) {
        if (a.type !== 'physical' || a.ignoreEvasion || a.noEvade) return 0;
        if (has(t, 'sleep') || has(t, 'stun')) return 0;
        let e = (stat(t, 'eva') + (t.P.evaBonus || 0) + (has(t, 'defend') ? 20 : 0)) / 100;
        e *= 1 - (src.P.evasionPierce || 0);
        return U.clamp(e, 0, 0.6);
    }

    // Deal one hit. Returns damage dealt (0 on a miss).
    function hit(B, src, t, a, opts = {}) {
        if (!alive(t)) return 0;
        // reflect
        if (a.type === 'magic' && !a.ignoreReflect && has(t, 'reflect') && t.side !== src.side && !opts.reflected) {
            B.fx({ type: 'label', who: t.uid, side: t.side, text: 'Reflect', color: '#9cf' });
            return hit(B, t, src, a, { reflected: true });
        }
        if (a.type === 'physical' && has(t, 'slipped') && !a.noEvade) { delete t.st.slipped; B.fx({ type: 'miss', target: t.uid, side: t.side }); return 0; }
        if (Math.random() < dodgeChance(src, t, a)) { B.fx({ type: 'miss', target: t.uid, side: t.side }); return 0; }
        let dmg = rawDamage(src, t, a);
        const crit = Math.random() < 0.05 + (stat(src, 'crit') || 0) / 100;
        if (crit) dmg *= CRIT_MULT;
        dmg = Math.max(1, Math.round(dmg * U.rand(0.9, 1.1) * (opts.mult || 1)));
        return applyDamage(B, src, t, dmg, { kind: a.type === 'physical' ? 'physical' : 'magic', crit, ability: a, ranged: src.ranged || a.type === 'magic' });
    }

    function applyDamage(B, src, t, dmg, info) {
        if (!alive(t)) return 0;
        // interpose: a guardian takes a share (Marshal)
        if (t.side === src?.side) { /* friendly fire from splashes */ }
        if (info.kind !== 'dot') for (const g of rowmates(B, t)) {
            const r = g.reaction && K.ability(g.reaction);
            if (r?.shareDamageFrac && canReact(g, r) && Math.random() < (r.chance ?? 0.4)) {
                const share = Math.round(dmg * r.shareDamageFrac);
                dmg -= share; g.hp = Math.max(1, g.hp - share);
                B.fx({ type: 'label', who: g.uid, side: g.side, text: r.name, color: '#9cf' });
                B.fx({ type: 'dmg', target: g.uid, side: g.side, amount: share, kind: 'hit' });
                break;
            }
        }
        if (has(t, 'sleep')) delete t.st.sleep;
        if (t.invulnerable) dmg = 0;
        const before = t.hp;
        t.hp -= dmg;
        if (src) { src.dmgDealt += Math.min(before, dmg); if (B.hooks.xp && src.side === 'p') B.hooks.xp(src, Math.min(before, dmg) * 0.5); }
        B.fx({ type: 'dmg', src: src?.uid, srcSide: src?.side, target: t.uid, side: t.side, amount: dmg, kind: info.crit ? 'crit' : info.kind === 'magic' ? 'spell' : info.kind === 'dot' ? 'dot' : info.kind === 'aoe' ? 'aoe' : 'hit' });
        // lifesteal / thorns
        if (src && alive(src) && src.P.lifestealFrac && info.kind !== 'dot') heal(B, src, src, dmg * src.P.lifestealFrac, { silent: true });
        if (src && info.kind === 'physical' && t.P.thornsFrac && src !== t) { const th = Math.round(dmg * t.P.thornsFrac); if (th > 0) { src.hp -= th; B.fx({ type: 'dmg', target: src.uid, side: src.side, amount: th, kind: 'hit' }); if (src.hp <= 0) knockOut(B, src, t); } }
        if (src && info.kind === 'physical') for (const ap of src.P.attackProc) if (Math.random() < (ap.chance ?? 0.35)) addStatus(B, src, t, ap.status, ap.duration || 1);
        if (t.hp <= 0) { knockOut(B, t, src); return dmg; }
        // reactions
        if (src && src.side !== t.side && info.kind !== 'dot') {
            react(B, t, 'anyHit', { src, dmg });
            react(B, t, info.kind === 'physical' ? 'physicalHit' : 'magicHit', { src, dmg });
            if (info.ranged) react(B, t, 'rangedHit', { src, dmg });
            if (t.hp < t.base.maxHp * 0.5 && !t.flags.lowHpFired) react(B, t, 'lowHp', { src, dmg });
            for (const g of rowmates(B, t)) react(B, g, 'allyHit', { src, ally: t, dmg });
            if (t.side === 'p' && B.hooks.hpBelow) B.hooks.hpBelow(B, t);
        }
        return dmg;
    }

    function heal(B, src, t, amt, opts = {}) {
        if (!alive(t)) return 0;
        const before = t.hp;
        t.hp = Math.min(t.base.maxHp, t.hp + Math.round(amt));
        const h = t.hp - before;
        if (h > 0 && !opts.silent) B.fx({ type: 'heal', src: src?.uid, target: t.uid, side: t.side, amount: h });
        if (h > 0 && src && src.side === 'p') { src.healDone += h; if (B.hooks.xp) B.hooks.xp(src, h * 0.5); }
        return h;
    }
    function healAmount(src, a) { return (stat(src, 'mat') * 2 + 8) * (a.basePower || 1) * src.P.healMult; }

    function knockOut(B, t, src) {
        if (t.hp > 0) return;
        // providence / undying
        if (t.P.surviveLethal && !t.flags.survived) { t.flags.survived = true; t.hp = 1; B.fx({ type: 'label', who: t.uid, side: t.side, text: 'Survives!', color: '#ffd479' }); return; }
        if (has(t, 'reraise')) { delete t.st.reraise; t.hp = 1; B.fx({ type: 'label', who: t.uid, side: t.side, text: 'Reraise', color: '#ffd479' }); return; }
        // an ally holds their soul in place
        for (const g of friends(B, t)) {
            if (g === t) continue;
            const r = g.reaction && K.ability(g.reaction);
            if (r?.saveFromDown && canReact(g, r) && Math.random() < (r.chance ?? 0.4)) { t.hp = 1; B.fx({ type: 'label', who: g.uid, side: g.side, text: r.name, color: '#c9a0ff' }); return; }
        }
        // boss phases
        if (t.boss && t.phase < t.phases.length - 1) { B.hooks.nextPhase(B, t); return; }
        t.hp = 0;
        react(B, t, 'onDown', { src });
        if (t.hp > 0) return; // revived (phylactery)
        B.fx({ type: 'death', target: t.uid, side: t.side });
        if (t.side === 'e' && !t.isSummon) B.corpses.push(t);
        if (t.isSummon && t.decoy) { const owner = B.units.find(x => x.uid === t.owner); if (owner) react(B, owner, 'decoyDown', { src }); }
        for (const u of B.units) if (alive(u) && u.P.mpOnFall) u.mp = Math.min(u.base.maxMp, u.mp + u.P.mpOnFall);
        if (B.hooks.down) B.hooks.down(B, t, src);
    }

    // ── Reactions ────────────────────────────────────────────────────────────
    function canReact(u, r) {
        if (!alive(u) && r.trigger !== 'onDown') return false;
        if (has(u, 'stun') || has(u, 'sleep') || has(u, 'charm')) return false;
        if (has(u, 'silence') && r.counterWith && K.ability(r.counterWith)?.type === 'magic') return false;
        return true;
    }
    function react(B, u, trigger, ctx) {
        if (!u.reaction || B.depth > 1) return;
        const r = K.ability(u.reaction);
        if (!r || r.trigger !== trigger || !canReact(u, r)) return;
        if (r.oncePerBattle && u.flags['r_' + r.name]) return;
        if (trigger === 'lowHp') { if (u.flags.lowHpFired) return; }
        if (trigger === 'allyHit' && r.whenAllyBelow && ctx.ally.hp > ctx.ally.base.maxHp * r.whenAllyBelow) return;
        if (r.shareDamageFrac || r.saveFromDown) return; // handled inline
        if (Math.random() > (r.chance ?? 0.4)) return;
        if (trigger === 'lowHp') u.flags.lowHpFired = true;
        if (r.oncePerBattle) u.flags['r_' + r.name] = true;
        B.depth++;
        try {
            B.fx({ type: 'label', who: u.uid, side: u.side, text: r.name, color: u.side === 'p' ? '#9cf' : '#f99' });
            const src = ctx.src;
            if (r.counterWith && src && alive(src)) { const ca = K.ability(r.counterWith); if (ca && (!ca.mpCost || u.mp >= ca.mpCost)) { u.mp -= ca.mpCost || 0; perform(B, u, r.counterWith, [src], { free: true }); } }
            if (r.base === 'counter' && !r.counterWith && src && alive(src)) perform(B, u, 'attack', [src], { free: true });
            if (r.selfCast) { const ca = K.ability(r.selfCast); if (ca && (!ca.mpCost || u.mp >= ca.mpCost)) { u.mp -= ca.mpCost || 0; perform(B, u, r.selfCast, [u], { free: true }); } }
            if (r.allyCast && ctx.ally && alive(ctx.ally)) { const ca = K.ability(r.allyCast); if (ca && (!ca.mpCost || u.mp >= ca.mpCost)) { u.mp -= ca.mpCost || 0; perform(B, u, r.allyCast, [ctx.ally], { free: true }); } }
            if (r.selfStatus) addStatus(B, u, u, r.selfStatus, r.selfStatus === 'defend' ? 1 : (r.statusDuration || 2));
            if (r.selfBuff) addBuff(B, u, r.selfBuff);
            if (r.mpRestoreFrac && ctx.dmg) u.mp = Math.min(u.base.maxMp, u.mp + ctx.dmg * r.mpRestoreFrac);
            if (r.attackerStatus && src && alive(src)) addStatus(B, u, src, r.attackerStatus.status, r.attackerStatus.duration);
            if (r.thornsFrac && src && ctx.dmg) { const th = Math.round(ctx.dmg * r.thornsFrac); src.hp -= th; B.fx({ type: 'dmg', target: src.uid, side: src.side, amount: th, kind: 'hit' }); if (src.hp <= 0) knockOut(B, src, u); }
            if (r.phaseAway) addStatus(B, u, u, 'slipped', 2);
            if (r.cleanseSelf) cure(u);
            if (r.summon) summon(B, u, { summonJob: r.summon.job, summonName: r.summon.name, summonCount: 1 });
            if (r.reviveFrac && trigger === 'onDown') { u.hp = Math.max(1, Math.round(u.base.maxHp * r.reviveFrac)); B.fx({ type: 'label', who: u.uid, side: u.side, text: 'Rises again!', color: '#c9a0ff' }); }
            if (r.downBurst) { const ba = K.ability(r.downBurst); if (ba) for (const t of foes(B, u).slice(0, 3)) hit(B, u, t, ba); }
            if (r.splitInto && trigger === 'onDown' && !u.isCopy) {
                for (let i = 0; i < r.splitInto.count; i++) {
                    const cp = Object.assign({}, u, { uid: uidSeq++, isCopy: true, st: {}, buffs: [], cds: {}, flags: {}, name: u.name + ' Shard' });
                    cp.base = Object.assign({}, u.base, { maxHp: Math.round(u.base.maxHp * r.splitInto.hpFrac) });
                    for (const k of ['atk', 'def', 'mat', 'mdf']) cp.base[k] = u.base[k] * r.splitInto.statFrac;
                    cp.hp = cp.base.maxHp; cp.reaction = null;
                    B.units.push(cp);
                }
                B.fx({ type: 'spawn' });
            }
            if (r.delayCharge && src?.charge) { src.charge.rounds += Math.ceil(r.delayCharge / 30); }
        } finally { B.depth--; }
    }

    // ── Summons & corpses ────────────────────────────────────────────────────
    function summon(B, owner, a, at) {
        const job = C.enemyJobs[a.summonJob]; if (!job) return 0;
        const mine = B.units.filter(x => alive(x) && x.owner === owner.uid);
        const allSummons = B.units.filter(x => alive(x) && x.isSummon && x.side === owner.side);
        let n = 0;
        for (let i = 0; i < (a.summonCount || 1); i++) {
            if (a.summonLimit && mine.length + n >= a.summonLimit) break;
            if (allSummons.length + n >= MAX_SUMMONS) break;
            const boost = (1 + (owner.P.summonBoost || 0)) * (a.summonScale || 1) * (B.relic.summonMult || 1);
            const base = Object.assign({}, job.stats);
            for (const k in a.summonMods || {}) base[k] = (base[k] || 0) + a.summonMods[k];
            const sc = owner.scale || 1;
            const st = { maxHp: Math.round(base.maxHp * boost * sc), maxMp: base.maxMp || 0, atk: base.atk * boost * sc, mat: base.mat * boost * sc, def: base.def * sc, mdf: base.mdf * sc, spd: base.spd, eva: base.eva, crit: 0, mpRegen: 3 };
            const acts = job.abilities.filter(k => k !== 'attack' && C.abilities[k]);
            // Summons last a set number of combat rounds and can carry over between fights.
            const life = a.summonJob === 'decoy' ? 6 : a.summonJob === 'skeleton' ? 12 : 10;
            const u = {
                uid: uidSeq++, side: owner.side, owner: owner.uid, isSummon: true, decoy: a.summonJob === 'decoy', name: a.summonName || U.titleCase(a.summonJob), job: a.summonJob,
                life, lifeMax: life, viaCorpse: !!a.viaCorpse,
                sprite: job.sprite, base: st, hp: st.maxHp, mp: st.maxMp, gauge: 0.3, st: {}, buffs: [], acts, reaction: null, passives: [], P: aggregate([]), cds: {}, flags: {},
                row: owner.side === 'p' ? 'front' : 'front', ranged: true, scale: sc, lure: a.summonLure ?? (a.summonJob === 'decoy' ? 2 : 0), dmgDealt: 0, healDone: 0,
            };
            B.units.push(u); n++;
            B.fx({ type: 'summon', who: u.uid, side: u.side, owner: owner.uid, name: u.name, job: a.summonJob, corpse: a.corpseUid });
        }
        return n;
    }
    function freeCorpses(B, u) { return u.side === 'p' ? B.corpses.filter(c => !c.used) : []; }

    // ── Performing an ability ────────────────────────────────────────────────
    function perform(B, u, key, targets, opts = {}) {
        const a = key === 'attack' ? C.abilities.attack : K.ability(key);
        if (!a) return;
        const friendly = a.isHeal || a.isCure || (a.targetType === 'ally' || a.targetType === 'self') && !a.basePower;
        const primary = targets[0];
        B.fx({
            type: key === 'attack' ? 'attack' : 'ability', src: u.uid, srcSide: u.side, target: primary?.uid, tgtSide: primary?.side,
            name: a.name, friendly, ranged: a.type === 'magic' || u.ranged ? projFor(a, u) : null, aoe: a.aoe > 0, magic: a.type === 'magic', element: a.element,
        });
        if (has(u, 'hidden') && !friendly) delete u.st.hidden;
        if (a.isSummon) { summon(B, u, a); return; }
        if (a.corpseEffect) { corpse(B, u, a); return; }
        // splash (Alchemist): spills onto one unit of the other side
        let area = [];
        for (const t of targets) for (const x of areaOf(B, t, a.aoe)) if (!area.includes(x)) area.push(x);
        if (a.targetType === 'all' && !u.P.precise && area.length) {
            const other = side(B, area[0].side === 'p' ? 'e' : 'p');
            if (other.length) area.push(U.pick(other));
        }
        const dur = a.statusDuration;
        for (const t of area) {
            const enemy = t.side !== u.side;
            if (a.isHeal && !(enemy && a.targetType !== 'all')) {
                heal(B, u, t, healAmount(u, a) * (enemy ? 0.5 : 1));
                if (a.alsoCure) cure(t);
            } else if (a.basePower && !a.isHeal) {
                const d = hit(B, u, t, a, { mult: !enemy ? 0.5 : 1 });
                if (d > 0 && a.drainFrac) heal(B, u, u, d * a.drainFrac * u.P.drainMult);
                if (d > 0 && a.applyStatus) addStatus(B, u, t, a.applyStatus, dur);
                if (d > 0 && a.buffs) for (const b of a.buffs) addBuff(B, t, b);
                if (d > 0 && a.ctGain) t.gauge += a.ctGain / 100;
            } else {
                if (a.isCure) { if (cure(t)) B.fx({ type: 'label', who: t.uid, side: t.side, text: 'Cured', color: '#aaffcc' }); }
                if (a.isDispel) dispel(t);
                if (a.applyStatus) addStatus(B, u, t, a.applyStatus, dur);
                if (a.buffs) for (const b of a.buffs) addBuff(B, t, b);
                if (a.ctGain) { t.gauge += a.ctGain / 100; B.fx({ type: 'label', who: t.uid, side: t.side, text: a.ctGain > 0 ? 'Rally!' : 'Delayed', color: a.ctGain > 0 ? '#9f9' : '#f99' }); }
                if (a.floatText && !a.applyStatus) B.fx({ type: 'label', who: t.uid, side: t.side, text: a.floatText, color: '#9cf' });
            }
        }
        if (a.selfCtGain) u.gauge += a.selfCtGain / 100;
        if (a.swapPlaces && primary && primary.side === u.side) { const r = u.row; u.row = primary.row; primary.row = r; }
    }
    function projFor(a, u) {
        if (a.type === 'physical') return u.ranged ? 'projectile_arrow' : null;
        return { void: 'projectile_void', arcane: 'projectile_arcane', thunder: 'projectile_bolt', holy: 'projectile_spell', fire: 'projectile_spell' }[a.element] || 'projectile_spell';
    }
    function corpse(B, u, a) {
        const cs = freeCorpses(B, u); if (!cs.length) return;
        const take = cs.slice(0, a.corpseCount || 1);
        for (const c of take) c.used = true;
        if (a.corpseEffect === 'raise') summon(B, u, { summonJob: a.summonJob || 'skeleton', summonName: a.summonName || 'Skeleton', summonCount: take.length, corpseUid: take[0].uid });
        else if (a.corpseEffect === 'burst') { for (const t of foes(B, u).slice(0, 1 + (a.aoe || 1))) hit(B, u, t, a); }
        else if (a.corpseEffect === 'ward') { for (const t of friends(B, u).slice(0, 3)) addStatus(B, u, t, a.applyStatus, a.statusDuration); }
    }

    // ── AI ───────────────────────────────────────────────────────────────────
    function usable(B, u, key) {
        const a = key === 'attack' ? C.abilities.attack : K.ability(key);
        if (!a) return false;
        if (a.mpCost && u.mp < a.mpCost) return false;
        if (a.type === 'magic' && has(u, 'silence')) return false;
        if ((u.cds[key] || 0) > 0) return false;
        if (a.isSummon && a.summonLimit && B.units.filter(x => alive(x) && x.owner === u.uid).length >= a.summonLimit) return false;
        if (a.isSummon && B.units.filter(x => alive(x) && x.isSummon && x.side === u.side).length >= MAX_SUMMONS) return false;
        if (a.corpseEffect && !freeCorpses(B, u).length) return false;
        return true;
    }
    function estimate(B, u, a, t) { return Math.min(t.hp, rawDamage(u, t, a) * (1 - dodgeChance(u, t, a))); }

    function pickTargetFoe(B, u) {
        const l = foes(B, u); if (!l.length) return null;
        if (has(u, 'taunted')) { const tt = l.find(x => x.uid === u.taunter); if (tt) return tt; }
        if (u.side === 'e') {
            // weighted: front row ×3, decoys/lure, ranged party members less
            let tot = 0;
            const w = l.map(x => { const v = (x.row === 'front' ? 3 : 1) * (1 + (x.lure || 0)) * (x.isSummon && !x.decoy ? 0.8 : 1); tot += v; return v; });
            let r = Math.random() * tot;
            for (let i = 0; i < l.length; i++) { r -= w[i]; if (r <= 0) return l[i]; }
            return l[l.length - 1];
        }
        // party: focus the lowest-HP foe (finish kills), bosses otherwise
        return l.reduce((a, b) => (a.hp < b.hp ? a : b));
    }

    function choose(B, u) {
        const fs = foes(B, u), al = friends(B, u);
        if (!fs.length) return null;
        if (has(u, 'charm')) { const t = U.pick(al.filter(x => x !== u)) || null; return t ? { key: 'attack', targets: [t] } : null; }
        if (has(u, 'berserk')) return { key: 'attack', targets: [pickTargetFoe(B, u)] };
        const basicT = pickTargetFoe(B, u);
        const basic = estimate(B, u, C.abilities.attack, basicT) || 1;
        let best = { key: 'attack', targets: [basicT], score: 30 };
        const cands = { attack: best };
        const lowMp = u.base.maxMp > 0 && u.mp < u.base.maxMp * 0.3;
        for (const key of u.acts) {
            if (!usable(B, u, key)) continue;
            const a = K.ability(key);
            let score = 0, targets = null;
            const st = a.applyStatus;
            if (a.isHeal) {
                const pool = a.targetType === 'self' ? [u] : al;
                const t = pool.filter(x => x.hp < x.base.maxHp * 0.65).sort((x, y) => x.hp / x.base.maxHp - y.hp / y.base.maxHp)[0];
                if (t) { const area = areaOf(B, t, a.aoe); const miss = area.reduce((m, x) => m + (1 - x.hp / x.base.maxHp), 0); score = 40 + 70 * miss; targets = [t]; }
            } else if (a.isCure) {
                const t = al.find(x => Object.keys(x.st).some(k => HARMFUL.has(k) && x.st[k] > 0));
                if (t) { score = 55; targets = [t]; }
            } else if (a.isSummon) { score = 52; targets = [u]; }
            else if (a.corpseEffect) { score = 46; targets = [u]; }
            else if (a.swapPlaces) {
                // pull a badly hurt front-liner into the back row (and step forward yourself)
                const t = al.find(x => x !== u && x.row === 'front' && u.row !== 'front' && x.hp < x.base.maxHp * 0.4 && !x.isSummon);
                if (t) { score = 38; targets = [t]; }
            }
            else if (a.basePower && (a.targetType === 'enemy' || a.targetType === 'all' || !a.targetType)) {
                let bestT = null, bestV = 0;
                for (const t of fs) {
                    const area = areaOf(B, t, a.aoe);
                    let v = area.reduce((m, x) => m + estimate(B, u, a, x), 0);
                    if (a.targetType === 'all' && !u.P.precise) v *= 0.85;
                    if (st && HARMFUL.has(st) && !has(t, st) && !immune(t, st)) v *= st === 'stun' || st === 'sleep' ? 1.4 : 1.15;
                    if (a.drainFrac && u.hp < u.base.maxHp * 0.6) v *= 1.3;
                    if (v > bestV) { bestV = v; bestT = t; }
                }
                if (bestT) { score = 12 + 26 * (bestV / basic); targets = [bestT]; }
            } else if (st && HARMFUL.has(st)) {
                const cand = fs.filter(t => !has(t, st) && !immune(t, st));
                if (cand.length) {
                    const t = cand.reduce((x, y) => (stat(x, 'atk') + stat(x, 'mat') > stat(y, 'atk') + stat(y, 'mat') ? x : y));
                    score = { stun: 46, sleep: 44, charm: 46, doom: t.boss ? 30 : 42, silence: t.acts.some(k => K.ability(k)?.type === 'magic') ? 40 : 0, slow: 30, enfeebled: 28, taunted: al.some(x => x.row === 'back' && x.hp < x.base.maxHp * 0.7) ? 40 : 24, poison: 32, frog: 40, berserk: 30 }[st] || 26;
                    targets = [t];
                }
            } else if (st || a.buffs || a.ctGain) {
                const pool = a.targetType === 'self' ? [u] : al;
                let cand = pool.filter(x => !(st && has(x, st)) && !(a.buffs && x.buffs.some(b => b.stat === a.buffs[0].stat && b.value > 0)));
                if (a.ctGain && a.ctGain > 0) cand = pool.filter(x => x !== u);
                if (a.ctGain && a.ctGain < 0) { const t = fs.reduce((x, y) => (stat(x, 'spd') > stat(y, 'spd') ? x : y)); score = 26; targets = [t]; }
                else if (cand.length) {
                    let t = cand[0];
                    if (st === 'protect' || st === 'reraise' || st === 'regen') t = cand.reduce((x, y) => (x.row === 'front' ? x : y.row === 'front' ? y : x.hp < y.hp ? x : y));
                    if (st === 'haste' || a.ctGain > 0) t = cand.reduce((x, y) => (stat(x, 'atk') + stat(x, 'mat') > stat(y, 'atk') + stat(y, 'mat') ? x : y));
                    score = { protect: 34, shell: fs.some(f => f.acts.some(k => K.ability(k)?.type === 'magic')) ? 32 : 12, haste: 36, regen: 30, reraise: 34, slipped: 26, hidden: 22, reflect: 20 }[st] || 28;
                    if (a.ctGain > 0) score = 30;
                    targets = [t];
                }
            }
            if (!targets) continue;
            if (a.mpCost && lowMp && !a.isHeal) score -= 12;
            score += Math.random() * 6;
            cands[key] = { key, targets, score };
            if (score > best.score) best = { key, targets, score };
        }
        if (u.tactics?.length) { const t = applyTactics(B, u, cands, best, fs, al); if (t) return t; }
        return best;
    }

    // ── Tactics (gambit-style rules set per adventurer) ──────────────────────
    // First rule whose condition holds and whose action is possible decides the turn.
    const TACTIC_WHEN = {
        always:     { name: 'Always', test: () => true },
        boss:       { name: 'A boss is present', test: (B, u, fs) => fs.some(f => f.boss) },
        elite:      { name: 'An elite leader is present', test: (B, u, fs) => fs.some(f => f.affixes?.length) },
        self_low:   { name: 'My HP is below 50%', test: (B, u) => u.hp < u.base.maxHp * 0.5 },
        ally_low:   { name: 'An ally is below 50% HP', test: (B, u, fs, al) => al.some(x => !x.isSummon && x.hp < x.base.maxHp * 0.5) },
        many_foes:  { name: '3+ enemies remain', test: (B, u, fs) => fs.length >= 3 },
        one_foe:    { name: 'Only 1 enemy remains', test: (B, u, fs) => fs.length === 1 },
        mp_high:    { name: 'My MP is above 60%', test: (B, u) => u.base.maxMp > 0 && u.mp > u.base.maxMp * 0.6 },
        mp_low:     { name: 'My MP is below 30%', test: (B, u) => u.base.maxMp > 0 && u.mp < u.base.maxMp * 0.3 },
        opening:    { name: 'First 2 rounds of a fight', test: B => B.round <= 2 },
    };
    const TACTIC_DO = {
        attack:          { name: 'Basic attack' },
        save_mp:         { name: 'Only use free skills' },
        heal:            { name: 'Heal or cure if I can' },
        support:         { name: 'Buff or debuff if I can' },
        aoe:             { name: 'Use my best area skill' },
        focus_boss:      { name: 'Target the boss / elite leader' },
        focus_weakest:   { name: 'Target the weakest enemy' },
        focus_strongest: { name: 'Target the strongest enemy' },
    };
    function retarget(c, t) { if (!c || !t) return c; const a = c.key === 'attack' ? C.abilities.attack : K.ability(c.key); if (a.isHeal || a.targetType === 'self' || a.targetType === 'ally' || a.isSummon || !c.targets[0] || c.targets[0].side === 'p') return c; return Object.assign({}, c, { targets: [t] }); }
    function applyTactics(B, u, cands, best, fs, al) {
        const list = Object.values(cands);
        const top = f => list.filter(f).sort((a, b) => b.score - a.score)[0];
        for (const r of u.tactics) {
            const w = TACTIC_WHEN[r.when]; if (!w || !w.test(B, u, fs, al)) continue;
            const d = r.do;
            if (d.startsWith('skill:')) { const c = cands[d.slice(6)]; if (c) return c; continue; }
            if (d === 'attack') return cands.attack;
            if (d === 'save_mp') return top(c => c.key === 'attack' || !K.ability(c.key)?.mpCost) || cands.attack;
            if (d === 'heal') { const c = top(c => c.key !== 'attack' && (K.ability(c.key).isHeal || K.ability(c.key).isCure)); if (c) return c; continue; }
            if (d === 'support') { const c = top(c => c.key !== 'attack' && !K.ability(c.key).basePower && !K.ability(c.key).isHeal); if (c) return c; continue; }
            if (d === 'aoe') { const c = top(c => c.key !== 'attack' && K.ability(c.key).basePower && (K.ability(c.key).aoe || K.ability(c.key).targetType === 'all')); if (c) return c; continue; }
            if (d === 'focus_boss') { const t = fs.find(f => f.boss) || fs.find(f => f.affixes?.length); if (t) return retarget(best, t); continue; }
            if (d === 'focus_weakest') return retarget(best, fs.reduce((a, b) => (a.hp < b.hp ? a : b)));
            if (d === 'focus_strongest') return retarget(best, fs.reduce((a, b) => (stat(a, 'atk') + stat(a, 'mat') > stat(b, 'atk') + stat(b, 'mat') ? a : b)));
        }
        return null;
    }

    // ── Turn & round ─────────────────────────────────────────────────────────
    function startOfTurn(B, u) {
        if (u.P.upkeep) { if (u.mp >= u.P.upkeep) { u.mp -= u.P.upkeep; u.upkeepOff = false; } else u.upkeepOff = true; }
        if (u.base.maxMp) u.mp = Math.min(u.base.maxMp, u.mp + (u.base.mpRegen || 3) * B.manaMult(u));
        if (has(u, 'poison')) applyDamage(B, null, u, Math.max(1, Math.round(u.base.maxHp * 0.06)), { kind: 'dot' });
        if (!alive(u)) return false;
        if (has(u, 'regen')) heal(B, u, u, u.base.maxHp * 0.08);
        if (u.P.turnRegenHp) heal(B, u, u, u.P.turnRegenHp * (u.scale || 1), { silent: true });
        if (u.P.turnRegenPct) heal(B, u, u, u.base.maxHp * u.P.turnRegenPct, { silent: true });
        for (const b of u.P.turnAlliesBuff) for (const t of [u, ...rowmates(B, u)]) addBuff(B, t, b);
        if (has(u, 'doom') && u.st.doom === 1) {
            delete u.st.doom;
            if (u.boss) applyDamage(B, null, u, Math.round(u.base.maxHp * 0.25), { kind: 'dot' });
            else { B.fx({ type: 'label', who: u.uid, side: u.side, text: 'Doom!', color: '#c060ff' }); u.hp = 0; knockOut(B, u, null); }
            if (!alive(u)) return false;
        }
        if (has(u, 'defend')) delete u.st.defend;
        if (u.flags.pilgrim && Math.random() < 0.3) cure(u);
        return true;
    }
    function endOfTurn(u) {
        u.flags.momentum = 0;
        if (u.flags.rooted && u.hp > 0) u.hp = Math.min(u.base.maxHp, u.hp + u.base.maxHp * u.flags.rooted);
        for (const k of Object.keys(u.st)) { if (k === 'reraise' && u.st[k] >= 90) continue; u.st[k]--; if (u.st[k] <= 0) delete u.st[k]; }
        u.buffs = u.buffs.filter(b => --b.rounds > 0);
        for (const k in u.cds) if (u.cds[k] > 0) u.cds[k]--;
    }

    function takeTurn(B, u) {
        if (!startOfTurn(B, u)) return;
        if (has(u, 'stun')) { B.fx({ type: 'label', who: u.uid, side: u.side, text: 'Stunned', color: '#ffd040' }); endOfTurn(u); return; }
        if (has(u, 'sleep')) { B.fx({ type: 'label', who: u.uid, side: u.side, text: 'zzz', color: '#9cf' }); endOfTurn(u); return; }
        if (u.charge) {
            if (--u.charge.rounds <= 0) {
                const ch = u.charge; u.charge = null;
                const t = B.units.find(x => x.uid === ch.target);
                const tg = t && alive(t) ? t : (K.ability(ch.key).isHeal ? u : pickTargetFoe(B, u));
                if (tg) perform(B, u, ch.key, [tg]);
            } else B.fx({ type: 'charge', who: u.uid, side: u.side });
            endOfTurn(u); return;
        }
        if (B.hooks.bossTurn && u.boss && B.hooks.bossTurn(B, u)) { endOfTurn(u); return; }
        const c = choose(B, u);
        if (!c || !c.targets[0]) { endOfTurn(u); return; }
        const a = c.key === 'attack' ? C.abilities.attack : K.ability(c.key);
        if (a.mpCost) u.mp -= a.mpCost;
        if (!a.basePower || a.isSummon || a.applyStatus && !a.basePower) u.cds[c.key] = 3;
        if (a.chargeTime > 0 && !u.flags.noCharge) {
            const rounds = Math.max(1, Math.round(a.chargeTime * (u.P.chargeMult || 1) / 40));
            u.charge = { key: c.key, target: c.targets[0].uid, rounds };
            B.fx({ type: 'charge', who: u.uid, side: u.side, name: a.name });
            for (const f of foes(B, u)) react(B, f, 'enemyCharge', { src: u });
        } else perform(B, u, c.key, c.targets);
        endOfTurn(u);
    }

    // One combat round. Returns 'win' | 'lose' | null.
    function round(B) {
        B.round++;
        for (const u of B.units) if (alive(u)) u.gauge += stat(u, 'spd') / 8 * (has(u, 'haste') ? 1.5 : 1) * (has(u, 'slow') ? 0.5 : 1);
        for (let pass = 0; pass < 3; pass++) {
            const ready = B.units.filter(u => alive(u) && u.gauge >= 1).sort((a, b) => b.gauge - a.gauge);
            if (!ready.length) break;
            for (const u of ready) {
                if (!alive(u) || u.gauge < 1) continue;
                u.gauge -= 1;
                takeTurn(B, u);
                const r = outcome(B); if (r) return r;
            }
        }
        // Summons tick down once per round and fade when their time is up.
        for (const u of B.units) if (u.isSummon && alive(u) && u.life != null && --u.life <= 0) { u.hp = 0; u.expired = true; B.fx({ type: 'expire', who: u.uid, side: u.side }); }
        // Rift Instability: long fights get deadly
        if (B.round > 40) { if (B.round === 41) { B.log('The rift grows unstable! Enemies strike harder each round.', 'warn'); B.fx({ type: 'instability' }); } for (const u of side(B, 'e')) u.dmgMult = (u.dmgMult || 1) * 1.12; }
        return outcome(B);
    }
    function outcome(B) {
        // A party with nobody standing has lost, even if the last enemy fell in the same exchange
        // (thorns, reflect, poison…).
        if (!B.units.some(u => u.side === 'p' && alive(u) && !u.isSummon)) return 'lose';
        if (!B.units.some(u => u.side === 'e' && alive(u) && !u.isSummon)) return 'win';
        return null;
    }

    return { TACTIC_WHEN, TACTIC_DO, HARMFUL, STATUS_NAME, partyUnit, enemyUnit, newBattle, round, addStatus, addBuff, heal, applyDamage, perform, summon, stat, has, alive, aggregate, cure };
})();
