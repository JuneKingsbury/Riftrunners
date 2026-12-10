// Shared helpers. Everything hangs off the global RR namespace so the game runs
// straight from file:// (no modules) and the sim files can be loaded in Node.
var RR = globalThis.RR || (globalThis.RR = {});

RR.util = (function () {
    function rand(a, b) { return a + Math.random() * (b - a); }
    function randInt(a, b) { return Math.floor(a + Math.random() * (b - a + 1)); }
    function roll(range) { return Array.isArray(range) ? randInt(range[0], range[1]) : range; }
    function chance(p) { return Math.random() < p; }
    function pick(arr) { return arr[Math.floor(Math.random() * arr.length)]; }
    function clamp(v, a, b) { return v < a ? a : v > b ? b : v; }
    function weighted(list, wKey = 'weight') {
        let total = 0;
        for (const e of list) total += e[wKey];
        let r = Math.random() * total;
        for (const e of list) { r -= e[wKey]; if (r <= 0) return e; }
        return list[list.length - 1];
    }

    // Melvor-style XP curve: level 2 = 83 xp, 10 = 1,154, 20 = 4,470, 50 = 101k, 99 = 13M.
    const XP_TABLE = [0, 0];
    (function build() {
        let pts = 0;
        for (let l = 1; l < 120; l++) {
            pts += Math.floor(l + 300 * Math.pow(2, l / 7));
            XP_TABLE[l + 1] = Math.floor(pts / 4);
        }
    })();
    function levelFromXp(xp, max = 99) {
        let l = 1;
        while (l < max && xp >= XP_TABLE[l + 1]) l++;
        return l;
    }
    function xpForLevel(l) { return XP_TABLE[l] || 0; }

    const SUFFIX = ['', 'K', 'M', 'B', 'T', 'Qa', 'Qi', 'Sx', 'Sp', 'Oc', 'No', 'Dc'];
    // Number notation (Settings): 'short' uses K/M/B suffixes, 'sci' uses 1.23e6 from a million up.
    let notation = 'short';
    function setNotation(v) { notation = v === 'sci' ? 'sci' : 'short'; }
    function fmt(n, dec = 1) {
        if (n === undefined || n === null || isNaN(n)) return '0';
        const neg = n < 0; n = Math.abs(n);
        let s;
        if (n < 1000) s = (n < 10 && n % 1 !== 0) ? n.toFixed(dec) : Math.floor(n).toString();
        else if (notation === 'sci' && n >= 1e6) s = n.toExponential(2).replace('e+', 'e');
        else {
            const tier = Math.min(SUFFIX.length - 1, Math.floor(Math.log10(n) / 3));
            const v = n / Math.pow(1000, tier);
            s = v.toFixed(v < 10 ? 2 : v < 100 ? 1 : 0) + SUFFIX[tier];
        }
        return (neg ? '-' : '') + s;
    }
    function fmtTime(sec) {
        sec = Math.max(0, Math.floor(sec));
        const h = Math.floor(sec / 3600), m = Math.floor((sec % 3600) / 60), s = sec % 60;
        if (h > 0) return `${h}h ${m}m`;
        if (m > 0) return `${m}m ${s}s`;
        return `${s}s`;
    }
    function titleCase(key) {
        return key.replace(/_/g, ' ').replace(/\b\w/g, c => c.toUpperCase());
    }

    return { rand, randInt, roll, chance, pick, clamp, weighted, levelFromXp, xpForLevel, fmt, fmtTime, titleCase, setNotation };
})();
