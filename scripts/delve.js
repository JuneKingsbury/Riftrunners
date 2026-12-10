// node scripts/delve.js [level]: a 3-person company (Warlord, Warden, Evoker) at the given level dives
// the Deep Delve twice after one collapse, with four Act 1 realms cleared. Prints floors, marks and pacing.
const fs = require('fs'), path = require('path'), vm = require('vm');
const ROOT = path.join(__dirname, '..');
globalThis.RR = {};
for (const f of ['util', 'content', 'data', 'classes', 'state', 'combat', 'sim']) vm.runInThisContext(fs.readFileSync(path.join(ROOT, 'js', f + '.js'), 'utf8'), { filename: f });
const S = RR.state, M = RR.sim, U = RR.util, K = RR.cls, D = RR.data;
const LV = +(process.argv[2] || 30);   // adventurer level for the test company
const s = S.newGame(); M.act.chooseStartClass(s, 'warlord'); S.current = s;
s.persist.collapses = 1;
for (const k of ['wild_frontiers', 'verdant_depths', 'fungal_hollows', 'crystal_caves']) s.realmStats[k] = { clears: 3, attempts: 3, wipes: 0, maxTier: 1, unlockedTier: 2 };
for (const j of ['warden', 'evoker']) { const c = S.makeCharacter(s, j); s.roster.push(c); s.parties[0].members.push(c.id); }
for (const c of s.roster) { c.xp = U.xpForLevel(LV); K.autoSpend(c); }
s.resources.health_potion = 40; s.resources.mana_potion = 20;
const p = s.parties[0];
console.log('setMode:', M.act.setMode(s, p.id, 'delve'), 'mode', p.mode);
let lastFloor = 0, t0 = s.time; const floorTimes = [];
let ended = 0;
for (let i = 0; i < 4 * 60 * 30 && ended < 2; i++) {
    M.step(s, 0.25);
    if (p.run?.delve && p.run.delve.floor !== lastFloor) { floorTimes.push(Math.round(s.time - t0)); t0 = s.time; lastFloor = p.run.delve.floor; }
    if (!p.run && lastFloor) { ended++; console.log(`dive ended at floor ${lastFloor}; best ${s.persist.delve.best}, marks ${s.persist.delve.marks}, dives ${s.persist.delve.dives}, gold ${Math.round(s.resources.gold)}`); lastFloor = 0; }
}
console.log('seconds per floor:', floorTimes.slice(1, 16).join(' '));
console.log('floor realm/tier sample:', [1, 5, 6, 10, 11, 20, 30].map(f => `${f}:${M.delveFloorRealm(s, f)}@T${M.delveTier(M.delveFloorRealm(s, f), f).toFixed(1)}`).join(' '));
console.log('collapse breakdown delve term:', M.collapseBreakdown(s).delve, 'start floor', M.delveStartFloor(s));
console.log('log:', s.log.slice(0, 6).map(l => l.text).join(' | '));
