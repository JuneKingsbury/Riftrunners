// Builds js/content.js from the author's other two games:
//   Riftbreakers (classes, abilities, enemy jobs, realm encounters/looks/events, relics,
//                 elite affixes, items, tile materials)
//   Rifthold     (realm chains, loot tables, multi-phase bosses)
// Re-run after either game changes:  node scripts/import-content.mjs
import { writeFileSync } from 'fs';
import { homedir } from 'os';
const RB = homedir() + '/Desktop/Riftbreakers/js/content/';
const RH = homedir() + '/Desktop/Rifthold/js/core/config/';

const { CLASSES } = await import(RB + 'classes/index.js');
const { ABILITY_DATA, ABILITY_TEMPLATES } = await import(RB + 'abilities.js');
const { JOB_DATA } = await import(RB + 'jobs.js');
const { CHAINS: RB_CHAINS } = await import(RB + 'realms/index.js');
const { RELICS } = await import(RB + 'relics.js');
const { AFFIXES } = await import(RB + 'affixes.js');
const itemsMod = await import(RB + 'items/index.js');
const { TILE_RENDER } = await import(homedir() + '/Desktop/Riftbreakers/js/tactical/tile-render.js');
const { REALMS: RH_REALMS } = await import(RH + 'exploration.js');

// ── Abilities: resolve `extends` chains ────────────────────────────────────
const resolved = {};
function resolve(key, seen = new Set()) {
    if (resolved[key]) return resolved[key];
    const a = ABILITY_DATA[key] || ABILITY_TEMPLATES[key];
    if (!a) return null;
    if (seen.has(key)) throw new Error('extends loop at ' + key);
    seen.add(key);
    let out = {};
    if (a.extends) out = { ...(resolve(a.extends, seen) || {}) };
    for (const [k, v] of Object.entries(a)) if (k !== 'extends') out[k] = v;
    out.base = a.extends ? (resolve(a.extends, seen)?.base || a.extends) : key;
    resolved[key] = out;
    return out;
}
for (const k of Object.keys(ABILITY_DATA)) resolve(k);
const strip = a => { const o = { ...a }; delete o.animType; delete o.projectileColor; delete o.requiresLos; delete o.range; delete o.aoePattern; delete o.terrainEffect; return o; };

// ── Classes ────────────────────────────────────────────────────────────────
const classes = {};
for (const c of CLASSES) {
    const j = c.job;
    classes[c.key] = {
        name: c.key.replace(/_/g, ' ').replace(/\b\w/g, m => m.toUpperCase()),
        tier: j.tier, promotions: j.promotions || null, role: j.role || null, desc: j.desc,
        stats: { maxHp: j.maxHp, maxMp: j.maxMp, atk: j.atk, def: j.def, mat: j.mat, mdf: j.mdf, spd: j.spd, eva: j.eva },
        schools: j.schools || [], skillsetName: j.skillsetName || null,
        equip: j.allowedEquipment || null, startingGear: j.startingGear || null,
        learnable: j.learnable || {}, builds: j.builds || [], ai: j.ai || null, color: j.color,
        abilities: Object.keys(c.abilities || {}),
    };
}
// Tier 2 jobs inherit equipment from their Tier 1 origin.
for (const [k, c] of Object.entries(classes)) if (c.promotions) for (const p of c.promotions) { classes[p].origin = k; if (!classes[p].equip) classes[p].equip = c.equip; }

// ── Enemy jobs ─────────────────────────────────────────────────────────────
const enemyJobs = {};
for (const [k, j] of Object.entries(JOB_DATA)) {
    if (classes[k]) continue;
    enemyJobs[k] = { stats: { maxHp: j.maxHp, maxMp: j.maxMp || 0, atk: j.atk, def: j.def, mat: j.mat, mdf: j.mdf, spd: j.spd, eva: j.eva }, abilities: j.abilities || ['attack'], sprite: j.spriteKey, passives: j.passives || [] };
}

// ── Realms: Rifthold chain/loot/boss + Riftbreakers encounters/look/events ─
const rbRealm = {};
for (const ch of Object.values(RB_CHAINS)) for (const m of ch.realms) rbRealm[m.realm.id] = m;
const realms = {};
const resSeen = new Set();
for (const [id, r] of Object.entries(RH_REALMS)) {
    const rb = rbRealm[id];
    for (const l of r.loot || []) resSeen.add(l.resource || ('item:' + l.item));
    realms[id] = {
        rbName: rb?.realm.name || null, blurb: rb?.realm.blurb || null, look: rb?.realm.look || null,
        difficulty: r.difficulty, chain: r.chain, chainOrder: r.chainOrder, requiresRealm: r.requiresRealm || null,
        encounters: r.encounters, combatEncounters: r.combatEncounters, enemyCount: r.enemies?.count,
        loot: r.loot, rare: r.events?.rare || [], vis: r.vis,
        boss: r.boss ? { name: null, bonusResources: r.boss.bonusResources, guaranteedLoot: r.boss.guaranteedLoot, phases: r.boss.phases.map(p => ({ hp: p.hp, damage: p.damage, damageReduction: p.damageReduction || 0, sprite: p.sprite, abilities: p.abilities || [], name: p.name || null })) } : null,
        fights: rb ? { normal: rb.encounters.normal || [], elite: rb.encounters.elite || [], boss: rb.encounters.boss || [] } : null,
        events: rb?.events || [],
    };
}

// ── Items ──────────────────────────────────────────────────────────────────
const items = {};
for (const file of Object.values(itemsMod.ITEM_FILES)) for (const [ik, it] of Object.entries(file)) items[ik] = it;

const tiles = {};
for (const [k, v] of Object.entries(TILE_RENDER)) tiles[k] = { tex: v.tex, tint: v.tint || null, color: v.color, fx: v.fx || null };

const abilities = {};
for (const [k, a] of Object.entries(resolved)) abilities[k] = strip(a);

import { readdirSync } from 'fs';
const enemySprites = readdirSync(new URL('../assets/entities/', import.meta.url)).filter(f => f.endsWith('.png')).map(f => f.slice(0, -4));
const out = { sprites: enemySprites, classes, abilities, enemyJobs, realms, relics: RELICS, affixes: AFFIXES, items, tiles, generated: new Date().toISOString() };
const js = `// GENERATED by scripts/import-content.mjs from Riftbreakers + Rifthold. Do not edit by hand.\nvar RR = globalThis.RR || (globalThis.RR = {});\nRR.content = ${JSON.stringify(out)};\n`;
writeFileSync(new URL('../js/content.js', import.meta.url), js);
console.log(`classes ${Object.keys(classes).length}, abilities ${Object.keys(abilities).length}, enemy jobs ${Object.keys(enemyJobs).length}, realms ${Object.keys(realms).length}, relics ${Object.keys(RELICS).length}, affixes ${Object.keys(AFFIXES).length}, items ${Object.keys(items).length}, ${(js.length / 1024).toFixed(0)} KB`);
console.log('loot resources:', [...resSeen].join(' '));
