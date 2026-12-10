// node scripts/check-goals.js
// Each project's need(s) (goals card / Projects teasers) must agree with its trigger(s):
// trigger(s) is true exactly when need(s) reports current >= target. Fuzzes random states.
const fs = require('fs'), path = require('path'), vm = require('vm');
globalThis.RR = {};
for (const f of ['util', 'content', 'data', 'classes', 'state', 'combat', 'sim']) vm.runInThisContext(fs.readFileSync(path.join(__dirname, '..', 'js', f + '.js'), 'utf8'), { filename: f });
const D = RR.data, S = RR.state, U = RR.util;

const rnd = n => Math.floor(Math.random() * (n + 1));
let fails = 0;
for (let i = 0; i < 4000; i++) {
    const s = S.newGame();
    s.stats.runs = rnd(6); s.stats.wipes = rnd(2); s.stats.glints = rnd(5); s.stats.opportunities = rnd(9);
    s.stats.bossKills = rnd(1); s.stats.restSeconds = Math.random() * 40;
    s.stats.lifetime.gold = Math.random() * 12000; s.stats.lifetime.map_fragment = rnd(1);
    s.persist.collapses = rnd(1);
    s.roster = Array.from({ length: 1 + rnd(9) }, () => ({ xp: U.xpForLevel(1 + rnd(25)) + rnd(50) }));
    s.parties = Array.from({ length: 1 + rnd(3) }, () => ({}));
    s.relics = Array.from({ length: rnd(4) }, (_, j) => 'r' + j);
    s.realmStats = { crystal_caves: { clears: rnd(1), maxTier: rnd(4) }, wild_frontiers: { clears: 1, maxTier: rnd(4) } };
    s.persist.mastery = { wild_frontiers: { level: 1 + rnd(12) } };
    for (const k in D.PROJECTS) {
        const P = D.PROJECTS[k];
        if (!P.need) { console.log(`${k}: no need()`); fails++; continue; }
        const [cur, need] = P.need(s), trig = !!P.trigger(s);
        if (trig !== (cur >= need)) { fails++; if (fails < 10) console.log(`${k}: trigger ${trig} but need says ${cur}/${need}`); }
    }
}
console.log(fails ? `FAIL: ${fails} mismatches` : 'OK: every project hint matches its trigger');
process.exit(fails ? 1 : 0);
