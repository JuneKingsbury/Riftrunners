// Procedural animation + particles, ported from Rifthold's expedition view
// (js/ui/ui-arcane.js `_composeEntityAnim`, effects) and map renderer
// (campfire embers / chimney smoke / candle wisps, js/ui/renderer.js).
//
// Rifthold draws expedition sprites at 32px; Riftrunners lanes draw them at 48px,
// so every pixel distance below is Rifthold's value × K.
var RR = globalThis.RR || (globalThis.RR = {});

RR.anim = (function () {
    const K = 1.5;
    // Values from Rifthold's RENDER_CONFIG (js/core/config/rendering.js).
    const R = {
        breathePeriodMs: 3200, breatheAmplitudePx: 1.4 * K,
        walkSwayAmplitudeRad: 0.09, walkCyclePx: 32,  // screen px travelled per sway cycle
        footstepBobPx: 1.6 * K, travelLeanRad: 0.06,
        idleShiftPeriodMs: 2600, idleShiftRad: 0.02,
        attackSwingDurationMs: 320, attackSwingAmplitudeRad: 0.35, attackStabThrustPx: 7 * K,
        critSwingAmplitudeRad: 0.6, critPunchScale: 0.15,
        hitRecoilDurationMs: 260, hitRecoilPx: 4 * K,
        deathToppleDurationMs: 700, deathToppleRad: 1.4,
        dodgeHopDurationMs: 240, dodgeHopPx: 6 * K,
        castWindupDurationMs: 360, castWindupPx: 3 * K,
        enrageStompDurationMs: 520, enrageStompPx: 5 * K, enrageStompScale: 0.2,
        blockBraceDurationMs: 300, blockBracePx: 3 * K, blockBraceScale: 0.12,
        lowHpThreshold: 0.3, lowHpBreathMult: 2.2,
        priority: { death: 100, enrage: 60, crit: 50, attack: 40, cast: 40, dodge: 30, block: 25, recoil: 20 },
        gainHpColor: '#66ff88', gainManaColor: '#5599ff', gainPotionColor: '#ffcc66',
        gainRisePxPerSec: 0.6 * 60 * K, gainLifeMs: 22 / 60 * 1000, gainSpreadPx: 5 * K, gainMax: 8,
        blockSparkColor: '#ffe9a0',
    };

    // ── Outline (Rifthold `_addOutline`: 1px 4-neighbour black ring) ─────────
    // Done with a stamped silhouette instead of getImageData so it also works
    // when the page is opened over file:// (tainted canvases can't be read).
    function outline(src, color = '#000') {
        const w = src.width, h = src.height;
        const sil = document.createElement('canvas'); sil.width = w; sil.height = h;
        const sx = sil.getContext('2d');
        sx.drawImage(src, 0, 0); sx.globalCompositeOperation = 'source-in'; sx.fillStyle = color; sx.fillRect(0, 0, w, h);
        const out = document.createElement('canvas'); out.width = w + 2; out.height = h + 2;
        const x = out.getContext('2d'); x.imageSmoothingEnabled = false;
        x.drawImage(sil, 0, 1); x.drawImage(sil, 2, 1); x.drawImage(sil, 1, 0); x.drawImage(sil, 1, 2);
        x.drawImage(src, 1, 1);
        return out;
    }

    // ── One-shot stamps ──────────────────────────────────────────────────────
    // An entity's anim state: { shots: { name: { start, dur } }, kind, deathStart, seed, hp, maxHp }
    function stamp(st, name, start, dur) { st.shots[name] = { start, dur }; }
    function shotT(st, name, now) {
        const s = st.shots[name]; if (!s) return null;
        const t = (now - s.start) / s.dur;
        if (t >= 1) { delete st.shots[name]; return null; }
        return t >= 0 ? t : null;
    }

    // Compose a transform for this frame. Returns screen-px offsets about the feet.
    //   opts: now, facing (+1 party, −1 enemy), speed (0..1 walk intensity),
    //         phase (walk sway phase), party (bool), work (bool: camp work bob)
    function compose(st, opts) {
        const now = opts.now, f = opts.facing, seed = st.seed || 0;
        const out = { rot: 0, dx: 0, dy: 0, sx: 1, sy: 1, alpha: 1, grow: 0 };
        const P = R.priority;
        const alive = !(st.hp <= 0);
        let best = null;
        const consider = (name, t, pr) => { if (t == null) return; if (!best || pr >= best.pr) best = { name, t, pr }; };
        if (!alive) {
            if (st.deathStart == null) st.deathStart = now;
            const dt = (now - st.deathStart) / R.deathToppleDurationMs;
            consider('death', dt < 0 ? 0 : Math.min(dt, 0.999), P.death);
        } else st.deathStart = null;
        if (alive) for (const n of ['enrage', 'crit', 'attack', 'cast', 'dodge', 'block', 'recoil']) consider(n, shotT(st, n, now), P[n]);

        if (best) {
            const t = best.t, arc = Math.sin(t * Math.PI);
            switch (best.name) {
                case 'death':
                    out.rot += R.deathToppleRad * f * (1 - (1 - t) * (1 - t));
                    out.alpha *= opts.party ? Math.max(0.55, 1 - t) : Math.max(0, 1 - t);
                    break;
                case 'enrage':
                    out.dy -= Math.abs(Math.sin(t * Math.PI * 2)) * R.enrageStompPx;
                    out.sx *= 1 + R.enrageStompScale * arc; out.sy *= 1 + R.enrageStompScale * arc;
                    break;
                case 'crit':
                    if (st.kind === 'DrawAndShoot') out.dx += (t < 0.45 ? -(t / 0.45) * R.hitRecoilPx : arc * R.hitRecoilPx * 1.5) * f;
                    else if (st.kind === 'Stab') out.dx += arc * R.attackStabThrustPx * 1.3 * f;
                    else out.rot += R.critSwingAmplitudeRad * f * arc;
                    out.sx *= 1 + R.critPunchScale * arc; out.sy *= 1 + R.critPunchScale * arc;
                    break;
                case 'attack':
                    if (st.kind === 'DrawAndShoot') {
                        const draw = t < 0.5 ? t / 0.5 : 1 - (t - 0.5) / 0.5;
                        out.dx += (t < 0.45 ? -draw * R.hitRecoilPx : arc * R.hitRecoilPx * 1.5) * f;
                    } else if (st.kind === 'Stab') {
                        out.dx += arc * R.attackStabThrustPx * f; out.rot += 0.08 * f * arc;
                    } else out.rot += R.attackSwingAmplitudeRad * f * arc;
                    break;
                case 'cast':
                    out.dx -= R.castWindupPx * f * arc; out.rot -= 0.08 * f * arc;
                    break;
                case 'dodge':
                    out.dy -= R.dodgeHopPx * arc; out.dx -= R.hitRecoilPx * 0.5 * f * arc;
                    break;
                case 'block':
                    out.dx += R.blockBracePx * f * arc; out.sy *= 1 - R.blockBraceScale * arc; out.sx *= 1 + R.blockBraceScale * 0.5 * arc;
                    break;
                case 'recoil':
                    out.dx -= R.hitRecoilPx * f * arc; out.rot -= 0.08 * f * arc;
                    break;
            }
        }
        if (!best) {
            const sp = opts.speed || 0;
            if (sp > 0.01) {
                const dir = (seed & 1) ? -1 : 1;
                const ph = (opts.phase || 0) + (seed % 1000) / 1000 * 6.28;
                out.rot += Math.sin(ph) * R.walkSwayAmplitudeRad * dir * sp;
                out.dy -= Math.abs(Math.sin(ph)) * R.footstepBobPx * sp;
                out.rot += R.travelLeanRad * f * sp;
            }
            if (sp < 0.02) {
                const ph = (now / R.idleShiftPeriodMs) * Math.PI * 2 + (seed % 1000) / 1000 * 6.28;
                out.rot += Math.sin(ph) * R.idleShiftRad;
            }
            if (opts.work) {
                // Rifthold's continuous work bob: a small nod + dip at a work cadence.
                const ph = now / 260 + seed;
                out.rot += Math.sin(ph) * 0.06 * f;
                out.dy += Math.max(0, Math.sin(ph)) * 1.2 * K;
            }
        }
        if (alive) {
            let mult = 1;
            if (st.maxHp > 0 && st.hp / st.maxHp < R.lowHpThreshold) mult = 1 + (R.lowHpBreathMult - 1) * (1 - (st.hp / st.maxHp) / R.lowHpThreshold);
            const period = R.breathePeriodMs * (mult > 1 ? 1.3 : 1);
            const ph = (now / period) * Math.PI * 2 + (seed % 1000) / 1000 * 6.28;
            out.grow = (0.5 - 0.5 * Math.cos(ph)) * R.breatheAmplitudePx * mult;
        }
        return out;
    }

    // Draw a sprite about its feet with a composed transform.
    // footX/footY in canvas px; size = drawn size of the 16px body in canvas px.
    function drawComposed(ctx, spr, footX, footY, size, a, flip, flash, silhouetteFn) {
        if (!spr) return;
        const sw = spr.width || spr.naturalWidth || 16, sh = spr.height || spr.naturalHeight || 16;
        const k = size / 16;
        const pad = (sw - 16) / 2 * k;          // outlined sprites are 18px
        const w = sw * k, h = sh * k;
        ctx.save();
        ctx.globalAlpha *= a.alpha;
        ctx.translate(Math.round(footX + a.dx), Math.round(footY + a.dy));
        if (a.rot) ctx.rotate(a.rot);
        const gy = (size + (a.grow || 0)) / size;
        ctx.scale(a.sx * (flip ? -1 : 1), a.sy * gy);
        ctx.drawImage(spr, -w / 2, -h + pad, w, h);
        if (flash && silhouetteFn) { ctx.globalAlpha *= 0.75; ctx.drawImage(silhouetteFn(spr), -w / 2, -h + pad, w, h); }
        ctx.restore();
    }

    // ── Particles (time-based port of Rifthold's frame-based emitters) ───────
    class Particles {
        constructor() { this.list = []; }
        add(p) { p.born = p.born ?? performance.now(); this.list.push(p); if (this.list.length > 400) this.list.splice(0, 50); }
        // Campfire embers + smoke (renderer.js campfire emitter, chimneySmoke.active).
        campfire(x, y, dt, scale = 1) {
            if (Math.random() < 6 * dt) this.add({ kind: 'sq', x: x + (Math.random() - 0.5) * 14 * scale, y: y - 4, vx: (Math.random() - 0.5) * 18, vy: -(45 + Math.random() * 30), life: 550 + Math.random() * 300,
                color: Math.random() < 0.5 ? '#ff6600' : '#ffaa00', size: (1.5 + Math.random() * 1.5) * K, alpha: 0.75 });
            if (Math.random() < 3.5 * dt) this.add({ kind: 'smoke', x: x + (Math.random() - 0.5) * 8, y: y - 14 * scale, vx: 6 + Math.random() * 6, vy: -(18 + Math.random() * 10), life: 1800 + Math.random() * 600,
                size: 4 * K, grow: 10 * K, alpha: 0.32, tint: [170, 140, 110] });
        }
        // Candle wisp (renderer.js candleEmitter).
        candle(x, y, dt) {
            if (Math.random() < 1.8 * dt) this.add({ kind: 'sq', x: x + (Math.random() - 0.5) * 4, y, vx: (Math.random() - 0.5) * 4, vy: -(12 + Math.random() * 8), life: 900,
                color: Math.random() < 0.6 ? '#ffcc44' : '#ff8822', size: (1 + Math.random()) * K, alpha: 0.7 });
        }
        // HP / mana / potion gain motes (ui-arcane _spawnExpedGain).
        gain(kind, x, y, count) {
            const n = Math.max(1, Math.min(R.gainMax, count || 1));
            for (let i = 0; i < n; i++) this.add({ kind: 'glyph', glyph: kind === 'mana' ? '•' : kind === 'potion' ? '○' : '+',
                color: kind === 'mana' ? R.gainManaColor : kind === 'potion' ? R.gainPotionColor : R.gainHpColor,
                x: x + (Math.random() * 2 - 1) * R.gainSpreadPx, y, vx: 0, vy: -R.gainRisePxPerSec, wob: Math.random() * 6.28, life: R.gainLifeMs * (1.6 + Math.random() * 0.6), born: performance.now() + i * 40, alpha: 1 });
        }
        // Parry starburst (ui-arcane block_spark).
        spark(x, y, delay = 0) { this.add({ kind: 'spark', x, y, life: 200, born: performance.now() + delay, alpha: 1 }); }
        // Death puff: a few grey squares bursting outward.
        puff(x, y, delay = 0) {
            for (let i = 0; i < 7; i++) { const a = Math.random() * 6.28, v = 20 + Math.random() * 30; this.add({ kind: 'sq', x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v - 15, life: 450, born: performance.now() + delay, color: '#bbb', size: 2 * K, alpha: 0.7 }); }
        }

        draw(ctx, now, ox = 0) {
            this.list = this.list.filter(p => now < p.born + p.life);
            for (const p of this.list) {
                if (now < p.born) continue;
                const t = (now - p.born) / p.life, sec = (now - p.born) / 1000;
                const x = p.x + (p.vx || 0) * sec - ox, y = p.y + (p.vy || 0) * sec;
                ctx.globalAlpha = p.alpha * (1 - t);
                if (p.kind === 'sq') { ctx.fillStyle = p.color; ctx.fillRect(Math.round(x), Math.round(y), p.size, p.size); }
                else if (p.kind === 'smoke') {
                    const r = (p.size + p.grow * t) / 2;
                    ctx.fillStyle = `rgba(${p.tint[0]},${p.tint[1]},${p.tint[2]},1)`;
                    ctx.globalAlpha = p.alpha * Math.sin(Math.min(1, t * 1.3) * Math.PI) * 0.9;
                    ctx.fillRect(Math.round(x - r), Math.round(y - r), Math.round(r * 2), Math.round(r * 2));
                } else if (p.kind === 'glyph') {
                    ctx.fillStyle = p.color; ctx.font = `${Math.round(9 * K)}px 'RR', monospace`; ctx.textAlign = 'center';
                    ctx.fillText(p.glyph, x + Math.sin(sec * 15 + p.wob) * 2 * K, y);
                } else if (p.kind === 'spark') {
                    const len = (4 + t * 7) * K;
                    ctx.strokeStyle = R.blockSparkColor; ctx.lineWidth = 1.5 * K;
                    for (let s = 0; s < 6; s++) {
                        const a = (s / 6) * Math.PI * 2 + 0.4;
                        ctx.beginPath(); ctx.moveTo(x + Math.cos(a) * len * 0.4, y + Math.sin(a) * len * 0.4); ctx.lineTo(x + Math.cos(a) * len, y + Math.sin(a) * len); ctx.stroke();
                    }
                    if (t < 0.4) { ctx.globalAlpha = (0.4 - t) * 2.5; ctx.fillStyle = '#fff'; ctx.beginPath(); ctx.arc(x, y, 2.5 * K, 0, Math.PI * 2); ctx.fill(); }
                }
            }
            ctx.globalAlpha = 1;
        }
    }

    return { R, K, outline, stamp, shotT, compose, drawComposed, Particles };
})();
