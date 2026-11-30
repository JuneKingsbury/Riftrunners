// Bars ported from Rifthold (js/ui/bar-fx.js + js/ui/stat-bar.js) so every HP, mana,
// stamina and progress bar matches: a flat fill with a pixel-art dithered sheen
// (highlight strip on top, shadow strip on the bottom) and a white "ghost" that lingers
// at the old value after damage and recedes slowly.
var RR = globalThis.RR || (globalThis.RR = {});

RR.bars = (function () {
    const FILL_BASE = 0.25, LEAD_BASE = 0.05, EPS = 0.4, LEAD_HIDE = 2;
    const TOP_H = 2, BOT_H = 1;
    const TOP_MASK = [[0.55, 0, 0.55, 0], [0, 0.45, 0, 0]];
    const BOT_MASK = [[0, 0.4, 0, 0.4]];
    let tiles = null;
    function buildTile(mask, rgb) {
        const c = document.createElement('canvas'); c.width = mask[0].length; c.height = mask.length;
        const g = c.getContext('2d');
        mask.forEach((row, y) => row.forEach((a, x) => { if (a > 0) { g.fillStyle = `rgba(${rgb},${a})`; g.fillRect(x, y, 1, 1); } }));
        return c;
    }
    function getTiles() { return tiles || (tiles = { top: buildTile(TOP_MASK, '255,255,255'), bottom: buildTile(BOT_MASK, '0,0,0') }); }
    const patterns = new WeakMap();
    function pattern(ctx, tile) {
        let m = patterns.get(ctx); if (!m) { m = new Map(); patterns.set(ctx, m); }
        let p = m.get(tile); if (p === undefined) { p = ctx.createPattern(tile, 'repeat'); m.set(tile, p); }
        return p;
    }
    function strip(ctx, tile, x, y, w, h, scale) {
        if (w <= 0 || h <= 0) return;
        const p = pattern(ctx, tile); if (!p) return;
        ctx.save(); ctx.translate(x, y); if (scale !== 1) ctx.scale(scale, scale);
        ctx.fillStyle = p; ctx.fillRect(0, 0, w / scale, h / scale); ctx.restore();
    }
    function clampPct(v) { return !Number.isFinite(v) ? 0 : v < 0 ? 0 : v > 100 ? 100 : v; }

    // Canvas fill with the dithered sheen. `scale` = canvas px per dither pixel
    // (lanes draw sprites at 3×, so their bars use a 2–3× dither to stay chunky).
    function drawBarFill(ctx, x, y, w, h, color, scale = 1) {
        x = Math.round(x); y = Math.round(y); w = Math.round(w); h = Math.round(h);
        if (w <= 0 || h <= 0) return;
        ctx.fillStyle = color; ctx.fillRect(x, y, w, h);
        const t = getTiles();
        strip(ctx, t.top, x, y, w, Math.min(TOP_H * scale, h), scale);
        if (h >= (TOP_H + BOT_H) * scale) strip(ctx, t.bottom, x, y + h - BOT_H * scale, w, BOT_H * scale, scale);
    }
    function factors(dt) { const r = dt > 0 ? dt / 16.67 : 1; return { fillK: 1 - Math.pow(1 - FILL_BASE, r), leadK: 1 - Math.pow(1 - LEAD_BASE, r) }; }
    function advance(st, target, max, dt) {
        const t = clampPct(target), { fillK, leadK } = factors(dt);
        if (!st || st.max !== max) return { fill: t, lead: t, max };
        if (t >= st.fill) { st.fill += (t - st.fill) * fillK; if (t - st.fill < EPS) st.fill = t; st.lead = Math.max(0, st.fill - LEAD_HIDE); }
        else {
            if (st.lead < st.fill) st.lead = st.fill;
            st.fill += (t - st.fill) * fillK; if (st.fill - t < EPS) st.fill = t;
            const rest = Math.max(0, st.fill - LEAD_HIDE);
            st.lead += (rest - st.lead) * leadK; if (st.lead - rest < EPS) st.lead = rest;
        }
        return st;
    }
    function drawGhostBar(ctx, x, y, w, h, st, color, bg, scale = 1) {
        if (bg) { ctx.fillStyle = bg; ctx.fillRect(Math.round(x), Math.round(y), Math.round(w), Math.round(h)); }
        if (st.lead > 0) { ctx.fillStyle = '#ffffff'; ctx.fillRect(Math.round(x), Math.round(y), Math.round(w * st.lead / 100), Math.round(h)); }
        drawBarFill(ctx, x, y, w * st.fill / 100, h, color, scale);
    }
    // Rifthold's HP colour ramp (green → yellow → red).
    function hpColor(frac) { return `hsl(${Math.round(120 * Math.max(0, Math.min(1, frac)))},80%,40%)`; }
    const MANA = '#4466ff', STAMINA = '#ddcc44', XP = '#aa66ff';

    // ── DOM bars (stat-bar.js) ───────────────────────────────────────────────
    function html(key, pct, color, width = 80, max = 0, height = 8) {
        const c = clampPct(pct);
        return `<span class="stat-bar-track" style="width:${width}px;height:${height}px"><span class="stat-bar-ghost"></span>` +
            `<span class="stat-bar-fill" data-bar-key="${key}" data-bar-pct="${c}" data-bar-max="${max}" style="width:${c}%;background:${color}"></span></span>`;
    }
    const domState = new Map();
    let lastPass = performance.now();
    function runPass(root) {
        const now = performance.now(), dt = now - lastPass; lastPass = now;
        const { fillK, leadK } = factors(dt);
        for (const el of (root || document).querySelectorAll('.stat-bar-fill[data-bar-key]')) {
            const key = el.getAttribute('data-bar-key');
            const target = clampPct(parseFloat(el.getAttribute('data-bar-pct')));
            const max = parseFloat(el.getAttribute('data-bar-max')) || 0;
            let st = domState.get(key);
            if (!st || st.max !== max) { st = { fill: target, lead: target, max }; domState.set(key, st); }
            if (target >= st.fill) { st.fill += (target - st.fill) * fillK; if (target - st.fill < EPS) st.fill = target; st.lead = Math.max(0, st.fill - LEAD_HIDE); }
            else {
                if (st.lead < st.fill) st.lead = st.fill;
                st.fill += (target - st.fill) * fillK; if (st.fill - target < EPS) st.fill = target;
                const rest = Math.max(0, st.fill - LEAD_HIDE);
                st.lead += (rest - st.lead) * leadK; if (st.lead - rest < EPS) st.lead = rest;
            }
            el.style.width = st.fill + '%';
            const g = el.parentNode && el.parentNode.querySelector('.stat-bar-ghost');
            if (g) g.style.width = st.lead + '%';
        }
        if (domState.size > 2000) domState.clear();
    }
    function installCss() {
        const t = getTiles();
        document.documentElement.style.setProperty('--bar-dither-top', `url(${t.top.toDataURL()})`);
        document.documentElement.style.setProperty('--bar-dither-bottom', `url(${t.bottom.toDataURL()})`);
    }
    if (typeof document !== 'undefined') {
        if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', installCss, { once: true }); else installCss();
    }
    return { drawBarFill, advance, drawGhostBar, hpColor, MANA, STAMINA, XP, html, runPass };
})();
