// Rift Lanes: a side-scrolling pixel diorama per party, built from Rifthold's
// 16×16 skin. The sim emits fx events; this file turns them into short-lived
// animations (lunges, projectiles, damage numbers, chests, loot pops).
var RR = globalThis.RR || (globalThis.RR = {});

RR.gfx = (function () {
    const D = RR.data, S = RR.state, U = RR.util, A = RR.anim;
    let SC = 3;              // screen px per sprite px (2 on narrow screens / compact lanes)
    const TILE = 16;
    const ROWS = 3;          // wall row + two floor rows
    const LANE_H = TILE * ROWS;

    // ── Sprites ──────────────────────────────────────────────────────────────
    const cache = new Map();
    function img(path) {
        let im = cache.get(path);
        if (!im) {
            im = new Image();
            im.src = 'assets/' + path;
            im.onerror = () => { im._bad = true; };
            cache.set(path, im);
        }
        return im;
    }
    function ready(im) { return im && im.complete && !im._bad && im.naturalWidth > 0; }
    function ent(key) { return img('entities/' + key + '.png'); }

    function tint(im, color) {
        const c = document.createElement('canvas'); c.width = 16; c.height = 16;
        const x = c.getContext('2d'); x.imageSmoothingEnabled = false;
        x.fillStyle = color; x.fillRect(0, 0, 16, 16);
        x.globalCompositeOperation = 'multiply'; x.drawImage(im, 0, 0);
        x.globalCompositeOperation = 'destination-in'; x.drawImage(im, 0, 0);
        return c;
    }

    // Composite adventurer sprite: body → hair → tinted shirt → armor → helmet → weapon.
    const charCache = new Map();
    function gearKey(c, slot) { const uid = c.gear[slot]; const it = uid != null ? RR.state.current?.items[uid] : null; return it ? it.key : null; }
    // Items without their own worn art borrow a similar item's (js/itemsprites.js).
    function wornPath(key) { const fb = RR.itemSprites?.[key]; return fb && 'worn' in fb ? fb.worn : `equipment_worn/${key}.png`; }
    function iconPath(key) { return RR.itemSprites?.[key]?.icon || `items/${key}.png`; }
    function wornSprite(key) { if (!key) return null; const p = wornPath(key); if (!p) return null; const im = img(p); return im._bad ? null : im; }
    function charSprite(c) {
        const gk = ['armor', 'helmet', 'tool', 'weapon'].map(sl => gearKey(c, sl));
        const key = `${c.race}|${c.look.body}|${c.look.hair}|${c.look.shirt}|${c.look.color}|${gk.join('|')}`;
        let cv = charCache.get(key);
        if (cv) return cv;
        const parts = [
            img(`entities/colonist_${c.race}_body_${c.look.body}.png`),
            img(`entities/colonist_hair_${c.look.hair}.png`),
            img(`entities/colonist_shirt_${c.look.shirt}.png`),
        ];
        const gear = gk.map(wornSprite);
        if (![...parts, ...gear].every(p => !p || ready(p) || p._bad)) return null; // not loaded yet
        let base = document.createElement('canvas'); base.width = 16; base.height = 16; cv = base;
        const x = cv.getContext('2d'); x.imageSmoothingEnabled = false;
        if (ready(parts[0])) x.drawImage(parts[0], 0, 0);
        if (ready(parts[1]) && c.race !== 'bufos') x.drawImage(parts[1], 0, 0);   // Bufos are bald
        if (ready(parts[2])) x.drawImage(tint(parts[2], c.look.color), 0, 0);
        for (const g of gear) if (ready(g)) x.drawImage(g, 0, 0);
        cv = RR.anim.outline(cv);          // Rifthold's 1px black colonist outline
        if (charCache.size > 300) charCache.clear();
        charCache.set(key, cv);
        return cv;
    }

    function preload() {
        const paths = new Set();
        for (const k in D.RESOURCES) paths.add(D.RESOURCES[k].icon);
        for (const k of RR.content.sprites) if (k.startsWith('enemy_') || k.startsWith('boss_')) paths.add('entities/' + k + '.png');
        for (const k in D.REALMS) {
            const v = D.REALMS[k].vis; paths.add(v.floor); paths.add(v.wall); if (v.ground) paths.add(v.ground);
            v.deco.concat(v.wallDeco).forEach(d => paths.add(d));
            if (D.REALMS[k].boss) D.REALMS[k].boss.phases.forEach(ph => paths.add('entities/' + ph.sprite + '.png'));
        }
        ['effects/hit.png', 'effects/slash.png', 'effects/death.png', 'effects/loot.png', 'effects/danger.png', 'effects/portal.png', 'effects/summon_sparkle.png',
            'effects/projectile_arrow.png', 'effects/projectile_spell.png', 'effects/projectile_arcane.png', 'effects/projectile_bolt.png', 'effects/fire.png',
            'effects/spell_heal.png', 'effects/spell_shield.png', 'effects/heal_tick.png', 'effects/shield_block.png', 'effects/smite.png', 'effects/rally.png',
            'buildings/ancient_chest.png', 'buildings/ancient_chest_open.png', 'buildings/campfire.png', 'terrain/grass.png', 'terrain/dirt.png',
            'effects/attack_swing.png', 'effects/attack_stab.png', 'effects/xp_gain.png', 'effects/spell_divination.png', 'buildings/rift_gate.png']
            .forEach(p => paths.add(p));
        for (const k in D.BUILDINGS) paths.add(D.BUILDINGS[k].sprite);
        paths.forEach(p => img(p));
    }

    const silCache = new WeakMap();
    function silhouette(im) {
        let c = silCache.get(im);
        if (c) return c;
        c = document.createElement('canvas'); c.width = im.width || 16; c.height = im.height || 16;
        const x = c.getContext('2d'); x.imageSmoothingEnabled = false;
        x.drawImage(im, 0, 0); x.globalCompositeOperation = 'source-in'; x.fillStyle = '#fff'; x.fillRect(0, 0, c.width, c.height);
        silCache.set(im, c);
        return c;
    }

    function draw(x, im, sx, sy, opts = {}) {
        if (!im || (im instanceof HTMLImageElement && !ready(im))) return;
        const size = (opts.size || 16) * SC;
        const layers = opts.flash ? [im, silhouette(im)] : [im];
        x.save();
        if (opts.alpha !== undefined) x.globalAlpha = opts.alpha;
        if (opts.flip) { x.translate(Math.round(sx * SC) + size, Math.round(sy * SC)); x.scale(-1, 1); }
        else if (opts.rot) { x.translate(Math.round(sx * SC) + size / 2, Math.round(sy * SC) + size / 2); x.rotate(opts.rot); x.translate(-size / 2, -size / 2); }
        else x.translate(Math.round(sx * SC), Math.round(sy * SC));
        layers.forEach((l, i) => { if (i === 1) x.globalAlpha *= 0.75; x.drawImage(l, 0, 0, size, size); });
        x.restore();
    }

    function hash(n) { n = (n ^ 61) ^ (n >>> 16); n = n + (n << 3); n = n ^ (n >>> 4); n = Math.imul(n, 0x27d4eb2d); return ((n ^ (n >>> 15)) >>> 0) / 4294967295; }

    // ── Terrain edge dithering (ported from Rifthold's renderer: _generateDitherMasks / _getDitherTile /
    // _drawTerrainDither) ──
    // Where a tile borders a different terrain, the neighbour's sprite bleeds over that edge through an
    // ordered-dither (4×4 Bayer) mask: about half the pixels at the seam, thinning to none DITHER_DEPTH of
    // a tile in. Masks are built at sprite resolution (16×16), so the dots land on the art's own pixel grid.
    const DITHER_DEPTH = 0.3;   // Rifthold's 'normal' dither distance
    const BAYER4 = [[0, 8, 2, 10], [12, 4, 14, 6], [3, 11, 1, 9], [15, 7, 13, 5]];
    const DITHER_DIRS = [['north', 0, -1], ['south', 0, 1], ['west', -1, 0], ['east', 1, 0]];
    let ditherMasks = null;
    function getDitherMasks() {
        if (ditherMasks) return ditherMasks;
        const depth = Math.max(1, Math.round(TILE * DITHER_DEPTH));
        ditherMasks = {};
        for (const [dir] of DITHER_DIRS) {
            const c = document.createElement('canvas'); c.width = TILE; c.height = TILE;
            const mx = c.getContext('2d'), im = mx.createImageData(TILE, TILE), d = im.data;
            for (let y = 0; y < TILE; y++) for (let x = 0; x < TILE; x++) {
                const edge = dir === 'north' ? y : dir === 'south' ? TILE - 1 - y : dir === 'west' ? x : TILE - 1 - x;
                if (edge >= depth) continue;
                // 0.5 at the seam fading to 0 at full depth; a pixel lights where that beats its Bayer threshold.
                if (0.5 * (1 - edge / depth) > (BAYER4[y % 4][x % 4] + 0.5) / 16) { const i = (y * TILE + x) * 4; d[i] = d[i + 1] = d[i + 2] = d[i + 3] = 255; }
            }
            mx.putImageData(im, 0, 0);
            ditherMasks[dir] = c;
        }
        return ditherMasks;
    }
    // A terrain sprite cut through one direction's mask, cached per sprite and direction.
    const ditherTiles = new Map();
    function ditherTile(path, dir) {
        const key = path + ':' + dir;
        if (ditherTiles.has(key)) return ditherTiles.get(key);
        const c = document.createElement('canvas'); c.width = TILE; c.height = TILE;
        const tx = c.getContext('2d');
        tx.drawImage(img(path), 0, 0);
        tx.globalCompositeOperation = 'destination-in';
        tx.drawImage(getDitherMasks()[dir], 0, 0);
        ditherTiles.set(key, c);
        return c;
    }
    // A cols×rows terrain grid baked once at sprite resolution, with dithered seams. terrainAt(tx, ty)
    // gives each tile's sprite path. Returns null until every sprite has loaded, so the caller can fall
    // back for a frame without caching a half-drawn bake.
    const terrainBakes = new Map();
    function terrainLayer(key, cols, rows, terrainAt) {
        if (terrainBakes.has(key)) return terrainBakes.get(key);
        const grid = [];
        for (let ty = 0; ty < rows; ty++) { grid.push([]); for (let tx = 0; tx < cols; tx++) grid[ty].push(terrainAt(tx, ty)); }
        if (![...new Set(grid.flat())].every(p => ready(img(p)))) return null;
        const c = document.createElement('canvas'); c.width = cols * TILE; c.height = rows * TILE;
        const bx = c.getContext('2d'); bx.imageSmoothingEnabled = false;
        for (let ty = 0; ty < rows; ty++) for (let tx = 0; tx < cols; tx++) {
            const base = grid[ty][tx];
            bx.drawImage(img(base), tx * TILE, ty * TILE);
            for (const [dir, dx, dy] of DITHER_DIRS) {
                const n = grid[ty + dy]?.[tx + dx];
                if (n && n !== base) bx.drawImage(ditherTile(n, dir), tx * TILE, ty * TILE);
            }
        }
        terrainBakes.set(key, c);
        return c;
    }
    // Draws a baked terrain layer at the current scale, or plain tiles while sprites are still loading.
    function drawTerrain(x, key, cols, rows, terrainAt) {
        const layer = terrainLayer(key, cols, rows, terrainAt);
        if (layer) { x.imageSmoothingEnabled = false; x.drawImage(layer, 0, 0, layer.width * SC, layer.height * SC); return; }
        for (let tx = 0; tx < cols; tx++) for (let ty = 0; ty < rows; ty++) draw(x, img(terrainAt(tx, ty)), tx * TILE, ty * TILE);
    }

    // Battle event → sound (after Riftbreakers' js/audio/game-sounds.js battleEventSound).
    const WARDS = new Set(['protect', 'shell', 'reflect', 'slipped']);
    const CONTROL = new Set(['stun', 'sleep', 'charm', 'berserk', 'frog', 'doom']);
    function laneSound(au, e) {
        switch (e.type) {
            case 'attack': if (e.ranged === 'projectile_arrow') au.play('arrow_fire'); else if (e.ranged) au.play('bolt_fire'); break;
            case 'ability': au.play(e.friendly || e.magic ? 'spell_cast' : e.ranged === 'projectile_arrow' ? 'arrow_fire' : 'spell_cast'); break;
            case 'dmg': au.play(e.kind === 'crit' ? 'hit_crit' : e.side === 'p' ? 'hit_party' : 'hit_enemy'); break;
            case 'miss': au.play('miss'); break;
            case 'block': au.play('block'); break;
            case 'heal': au.play('spell_heal'); break;
            case 'death': au.play(e.side === 'e' ? 'enemy_down' : 'party_down'); break;
            case 'status': au.play(WARDS.has(e.status) ? 'spell_shield' : !e.harmful ? 'spell_buff' : CONTROL.has(e.status) ? 'spell_affliction' : 'spell_cast'); break;
            case 'summon': au.play('summon'); break;
            case 'phase': au.play('battle_alert'); break;
            case 'enemyAoe': au.play('thunder'); break;
            case 'chest': au.play('loot'); break;
            case 'loot': au.play('coins'); break;
            case 'potion': au.play('spell_heal', { semitones: 4 }); break;
            case 'trap': au.play(e.disarmed ? 'block' : 'hit_party'); break;
            case 'bank': au.play('coins', { semitones: 2 }); break;
            case 'runStart': au.play('rift_travel', { gain: 0.5 }); break;
            case 'combatStart': break;
        }
    }

    // ── Lane ─────────────────────────────────────────────────────────────────

    // Elite / special outlines (coloured ring around an enemy sprite), cached.
    const outlineCache = new Map();
    function outlined(im, color) {
        if (!ready(im)) return null;
        const k = im.src + color;
        let c = outlineCache.get(k);
        if (!c) { c = A.outline(im, color); outlineCache.set(k, c); }
        return c;
    }

    // Attack motion class (Rifthold attackAnim: Swing | Stab | DrawAndShoot).
    function partyAttackKind(c) {
        const w = gearKey(c, 'weapon'), t = w ? RR.content.items[w]?.type : null;
        if (t === 'bow' || t === 'crossbow' || t === 'magic') return 'DrawAndShoot';
        return (w || '').includes('spear') || (w || '').includes('dagger') ? 'Stab' : 'Swing';
    }
    const STAB = /spider|stalker|cutthroat|leech|penitent/, SHOOT = /archer|mage|hexer|wisp|tome|broker|martyr|walker|mimic|shade/;
    function enemyAttackKind(e) { if (e.boss) return 'Swing'; const j = e.job || ''; return SHOOT.test(j) ? 'DrawAndShoot' : STAB.test(j) ? 'Stab' : 'Swing'; }

    // Riftbreakers realm looks: a material (or weighted mix) per block → tile sprite × tint.
    const tintCache = new Map();
    function tinted(path, color) {
        const im = img(path); if (!color) return im;
        if (!ready(im)) return null;
        const k = path + color; let c = tintCache.get(k);
        if (!c) { c = tint(im, color); tintCache.set(k, c); }
        return c;
    }
    function material(name) { const t = RR.content.tiles[name]; if (!t || !t.tex) return null; const [cat, key] = t.tex.split(':'); return { path: `${cat}/${key}.png`, tint: t.tint }; }
    function pickMix(mix, h) {
        if (!mix) return null;
        if (typeof mix === 'string') return mix;
        const tot = mix.reduce((a, m) => a + m[1], 0); let r = h * tot;
        for (const m of mix) { r -= m[1]; if (r <= 0) return m[0]; }
        return mix[mix.length - 1][0];
    }
    function lookTile(realm, kind, h) {
        const look = realm.vis.look;
        const m = look ? material(pickMix(look[kind] || (kind === 'floor' ? look.grass : null), h)) : null;
        if (m) return tinted(m.path, m.tint);
        return img(kind === 'wall' ? realm.vis.wall : realm.vis.floor);
    }

    // Flame sway for campfires/candles (renderer.js flameRot).
    function drawFlame(x, sx, sy, now, seed, amp = 0.07, size = 16) {
        const rot = Math.sin(now * 0.0006 * 6 + seed) * amp;
        const im = img('buildings/campfire.png'); if (!ready(im)) return;
        const S2 = size * SC;
        x.save(); x.translate(sx * SC + S2 / 2, sy * SC + S2); x.rotate(rot); x.drawImage(im, -S2 / 2, -S2, S2, S2); x.restore();
        // warm pulsing glow (additive)
        const gx = sx * SC + S2 / 2, gy = sy * SC + S2 * 0.6, r = S2 * (1.6 + 0.15 * Math.sin(now / 130 + seed) + 0.1 * Math.sin(now / 47));
        x.save(); x.globalCompositeOperation = 'lighter';
        const g = x.createRadialGradient(gx, gy, 0, gx, gy, r);
        g.addColorStop(0, 'rgba(255,150,50,0.35)'); g.addColorStop(1, 'rgba(255,120,40,0)');
        x.fillStyle = g; x.fillRect(gx - r, gy - r, r * 2, r * 2); x.restore();
    }
    function glow(x, cx, cy, r, rgb, a) {
        x.save(); x.globalCompositeOperation = 'lighter';
        const g = x.createRadialGradient(cx, cy, 0, cx, cy, r);
        g.addColorStop(0, `rgba(${rgb},${a})`); g.addColorStop(1, `rgba(${rgb},0)`);
        x.fillStyle = g; x.fillRect(cx - r, cy - r, r * 2, r * 2); x.restore();
    }

    // ── Lane ─────────────────────────────────────────────────────────────────
    // ── Sky: day/night cycle + Rift Weather overlay, shared by lanes ──────────
    // Night darkens toward navy, dusk/dawn warm the edges. 0 = midday … 0.5 = midnight.
    function dayPhase(s) { return ((s.time / D.DAY_LENGTH) + 0.15) % 1; }
    function nightAmount(s) { const ph = dayPhase(s); return Math.max(0, -Math.cos(ph * Math.PI * 2)) ** 0.8; }
    function drawSky(lane, s, chain, now) {
        const x = lane.x, W = lane.cv.width, H = lane.cv.height;
        const n = nightAmount(s), ph = dayPhase(s);
        if (n > 0.02) { x.fillStyle = `rgba(14,18,48,${(0.34 * n).toFixed(3)})`; x.fillRect(0, 0, W, H); }
        const dusk = Math.max(0, 1 - Math.abs(ph - 0.25) * 12) + Math.max(0, 1 - Math.abs(ph - 0.75) * 12);
        if (dusk > 0.02) { x.fillStyle = `rgba(255,120,60,${(0.1 * dusk).toFixed(3)})`; x.fillRect(0, 0, W, H); }
        const w = RR.state.weather(s, chain);
        const fx = w.fx; if (!fx) return;
        if (fx.tint) { x.fillStyle = fx.tint; x.fillRect(0, 0, W, H); }
        if (fx.fog) for (let i = 0; i < 3; i++) {
            const fy = H * (0.35 + 0.2 * i), off = ((now / (60 + i * 25)) % W);
            const g = x.createLinearGradient(0, fy - 30, 0, fy + 30);
            g.addColorStop(0, fx.fog + '0)'); g.addColorStop(0.5, fx.fog + (0.12 + 0.04 * Math.sin(now / 1500 + i)).toFixed(3) + ')'); g.addColorStop(1, fx.fog + '0)');
            x.fillStyle = g; x.fillRect(-off, fy - 30, W * 2, 60);
        }
        if (fx.lightning) {
            if (!lane.bolt && Math.random() < 0.002) lane.bolt = now;
            if (lane.bolt) { const a = 1 - (now - lane.bolt) / 260; if (a <= 0) lane.bolt = null; else { x.fillStyle = `rgba(220,230,255,${(0.35 * a * (Math.random() < 0.5 ? 1 : 0.5)).toFixed(3)})`; x.fillRect(0, 0, W, H); } }
        }
        const kind = fx.particle; if (!kind) return;
        lane.wx = lane.wx || [];
        const want = kind === 'rain' ? 60 : 22;
        if (lane.wx.length < want && Math.random() < (kind === 'rain' ? 0.9 : 0.25)) lane.wx.push({ x: Math.random() * (W / SC + 20), y: kind === 'rain' || kind === 'petal' ? -4 : Math.random() * LANE_H, t: now, life: kind === 'rain' ? 700 : 3000 + Math.random() * 2000, seed: Math.random() * 10 });
        lane.wx = lane.wx.filter(pt => now - pt.t < pt.life);
        for (const pt of lane.wx) {
            const k = (now - pt.t) / pt.life, sec = (now - pt.t) / 1000;
            if (kind === 'rain') { const px = pt.x - sec * 30, py = pt.y + sec * 110; x.fillStyle = 'rgba(170,190,255,0.45)'; x.fillRect(Math.round(px * SC), Math.round(py * SC), 1 * SC / 2 + 1, 3 * SC); continue; }
            const a = Math.sin(k * Math.PI);
            let px = pt.x + Math.sin(sec * 1.5 + pt.seed) * 3, py = pt.y, col;
            if (kind === 'petal') { px -= sec * 6; py += sec * 9; col = ['255,170,200', '190,240,150'][Math.floor(pt.seed) % 2]; }
            else if (kind === 'ember') { px += sec * 10; py -= sec * 5; col = '255,150,60'; }
            else if (kind === 'gold') { py -= sec * 3; col = '255,220,110'; }
            else if (kind === 'void') { py -= sec * 2; col = '170,110,255'; }
            else { col = '160,210,255'; }
            x.fillStyle = `rgba(${col},${(a * 0.8).toFixed(2)})`;
            x.fillRect(Math.round(px * SC), Math.round(py * SC), SC, SC);
        }
    }

    class Lane {
        constructor(canvas, partyId) {
            this.cv = canvas; this.x = canvas.getContext('2d'); this.partyId = partyId;
            this.anims = []; this.flash = {}; this.st = {}; this.impact = {};
            this.parts = new A.Particles(); this.ambient = [];
            this.disp = 0; this.phase = 0; this.speed = 0; this.lastT = performance.now();
            this.shake = 0; this.screenFlash = null; this.runKey = null; this.camX = 0;
        }
        resize() {
            const w = this.cv.clientWidth || 600;
            const h = LANE_H * SC;
            if (this.cv.width !== w || this.cv.height !== h) { this.cv.width = w; this.cv.height = h; }
        }
        get W() { return this.cv.width / SC; }
        state(k) { return this.st[k] || (this.st[k] = { shots: {}, seed: Math.floor(Math.random() * 100000), hp: 1, maxHp: 1, deathStart: null }); }

        // Sprite-unit positions (top-left of the 16px body) of everyone on the field.
        layout(s, p) {
            const run = p.run;
            const now = performance.now();
            const pos = {};
            const anchor = Math.floor(Math.max(this.W * 0.34, 84));
            const B = run.battle || run.lastBattle;
            const partyUnits = run.battle ? run.battle.units.filter(u => u.side === 'p') : [...run.party, ...(run.summons || [])];
            const heroes = partyUnits.filter(u => !u.isSummon);
            // summons: alive ones, plus fallen/expired ones while they fade out
            const summons = partyUnits.filter(u => u.isSummon && (u.hp > 0 || (this.st['m' + u.uid] && now - (this.st['m' + u.uid].deathStart ?? now) < 900)));
            const shift = summons.length ? 14 : 0;   // the company steps back to make room
            const fronts = heroes.filter(m => m.row === 'front'), backs = heroes.filter(m => m.row !== 'front');
            const place = (list, baseX, baseY) => list.forEach((m, i) => { pos['m' + m.uid] = { x: baseX - i * 13, y: baseY + (i % 2) * 6, m }; });
            place(fronts, anchor - shift, 17);
            place(backs, anchor - shift - 20 - Math.max(0, fronts.length - 1) * 13, 14);
            const SLOTS = [[2, 26], [11, 18], [-6, 31], [13, 30]];
            summons.forEach((m, i) => { const sl = SLOTS[i % 4]; pos['m' + m.uid] = { x: anchor - shift + 8 + sl[0], y: sl[1], m, summon: true }; });
            const fightX = run.combatX;
            if (B && fightX != null) {
                const ex0 = fightX - this.disp + anchor + 8;
                const foes = B.units.filter(u => u.side === 'e');
                let i = 0;
                for (const e of foes) {
                    if (e.boss) pos['e' + e.uid] = { x: ex0 + 6, y: 8, e, big: true };
                    else { const j = i + (foes[0]?.boss ? 2 : 0); pos['e' + e.uid] = { x: ex0 + Math.floor(j / 2) * 13 + (j % 2) * 5, y: 15 + (j % 2) * 8, e }; i++; }
                }
            }
            return { pos, anchor };
        }
        // centre of an actor in canvas px
        ctr(q) { const sz = q.big ? 32 : 16; return { x: (q.x + sz / 2) * SC, y: (q.y + sz / 2) * SC }; }

        consumeFx(s, p, L) {
            const now = performance.now();
            const sp = Math.max(1, s.settings.speed || 1);
            const k = 1 / Math.min(sp, 3);
            const dur = ms => ms * k;
            const P = id => L.pos[id];
            const worldX = px => px + this.camX * SC;
            const R = A.R;
            const key = (side, uid) => (side === 'e' ? 'e' : 'm') + uid;
            const charOf = q => q?.m?.cid != null ? RR.sim.charById(s, q.m.cid) : null;
            const attackKindOf = q => q?.e ? enemyAttackKind(q.e) : q?.m ? (charOf(q) ? partyAttackKind(charOf(q)) : 'Swing') : 'Swing';
            const au = this.audible && RR.sound ? RR.sound : null;
            if (au) for (const e of p.fx) laneSound(au, e);
            for (const e of p.fx) {
                switch (e.type) {
                    case 'attack': case 'ability': {
                        const srcKey = key(e.srcSide, e.src), tgtKey = key(e.tgtSide, e.target);
                        const src = P(srcKey), tgt = P(tgtKey);
                        const st = this.state(srcKey);
                        const isAttack = e.type === 'attack';
                        let release;
                        if (!isAttack && (e.magic || e.friendly)) { const cd = dur(R.castWindupDurationMs); A.stamp(st, 'cast', now, cd); release = now + cd * 0.6; }
                        else {
                            st.kind = attackKindOf(src);
                            const adur = dur(R.attackSwingDurationMs * (st.kind === 'DrawAndShoot' ? 1.15 : 1));
                            A.stamp(st, isAttack ? 'attack' : 'crit', now, adur); release = now + adur * 0.45;
                        }
                        if (!isAttack) this.anims.push({ kind: 'label', t: now, d: dur(1000), at: srcKey, text: e.name, color: e.friendly ? '#8f8' : e.srcSide === 'e' ? '#ff9a8a' : '#ffd479' });
                        if (src && tgt && srcKey !== tgtKey) {
                            if (e.ranged) { this.anims.push({ kind: 'proj', t: release, d: dur(240), from: srcKey, to: tgtKey, sprite: 'effects/' + e.ranged + '.png', big: e.aoe }); this.impact[tgtKey] = release + dur(240); }
                            else if (!e.friendly) { this.anims.push({ kind: 'melee', t: release, d: dur(135), from: srcKey, to: tgtKey, sprite: st.kind === 'Stab' ? 'effects/attack_stab.png' : 'effects/attack_swing.png', big: !isAttack }); this.impact[tgtKey] = release + dur(90); }
                            else this.impact[tgtKey] = release;
                        }
                        if (e.aoe) for (const kk in L.pos) if (kk[0] === tgtKey[0] && kk !== tgtKey) this.impact[kk] = (this.impact[tgtKey] || release) + dur(60);
                        if (e.friendly && tgt) this.anims.push({ kind: 'fxAt', t: release, d: dur(380), at: tgtKey, sprite: 'effects/spell_heal.png', rise: true });
                        break;
                    }
                    case 'dmg': {
                        const kk = key(e.side, e.target);
                        const at = Math.max(now, this.impact[kk] || now);
                        const st = this.state(kk);
                        this.flash[kk] = at + dur(110);
                        if (e.kind !== 'dot') A.stamp(st, 'recoil', at, dur(R.hitRecoilDurationMs));
                        if (e.kind === 'crit' && e.src != null) { const ss = this.state(key(e.srcSide, e.src)); if (!ss.shots.crit) A.stamp(ss, 'crit', now, dur(320)); }
                        const col = e.side === 'p' ? '#ff6060' : e.kind === 'crit' ? '#ffd040' : e.kind === 'spell' ? '#c9a0ff' : e.kind === 'dot' ? '#9fd060' : '#ffffff';
                        this.anims.push({ kind: 'num', t: at, d: dur(850), at: kk, text: U.fmt(e.amount), color: col, big: e.kind === 'crit', dx: (Math.random() - 0.5) * 8 });
                        if (e.kind === 'aoe' || e.kind === 'trap') this.anims.push({ kind: 'fxAt', t: at, d: dur(220), at: kk, sprite: 'effects/hit.png' });
                        break;
                    }
                    case 'heal': {
                        const kk = key(e.side, e.target), q = P(kk);
                        const at = Math.max(now, this.impact[kk] || now);
                        this.anims.push({ kind: 'num', t: at, d: dur(850), at: kk, text: '+' + U.fmt(e.amount), color: '#60ff80', dx: 0 });
                        if (q) { const c = this.ctr(q); this.parts.gain('hp', worldX(c.x), c.y - 10, Math.min(8, Math.ceil(e.amount / 6))); }
                        break;
                    }
                    case 'miss': {
                        const kk = key(e.side, e.target);
                        const at = Math.max(now, this.impact[kk] || now);
                        A.stamp(this.state(kk), 'dodge', at, dur(R.dodgeHopDurationMs));
                        this.anims.push({ kind: 'num', t: at, d: dur(600), at: kk, text: 'miss', color: '#aaa', dx: 0 });
                        break;
                    }
                    case 'death': {
                        const kk = key(e.side, e.target);
                        const at = Math.max(now, this.impact[kk] || now);
                        this.state(kk).deathStart = at;
                        const q = P(kk);
                        if (q && e.side === 'e') { const c = this.ctr(q); this.parts.puff(worldX(c.x), c.y + 8, at - now + 250); }
                        break;
                    }
                    case 'label': this.anims.push({ kind: 'label', t: now, d: dur(900), at: key(e.side, e.who), text: e.text, color: e.color || '#9cf' }); break;
                    case 'status': {
                        const kk = key(e.side, e.who);
                        const at = Math.max(now, this.impact[kk] || now);
                        this.anims.push({ kind: 'label', t: at, d: dur(900), at: kk, text: RR.combat.STATUS_NAME[e.status] || e.status, color: e.harmful ? '#ff9a8a' : '#9cf', low: true });
                        if (!e.harmful) A.stamp(this.state(kk), 'cast', at, dur(240));
                        break;
                    }
                    case 'summon': {
                        // Entrance by kind: the dead rise, spirits fade in, beasts bound in, plants burst up, copies shimmer.
                        const kk = key(e.side, e.who), st = this.state(kk), q = P(kk);
                        const kind = e.job === 'skeleton' ? 'rise' : e.job === 'summoned_wisp' ? 'fade' : e.job === 'decoy' ? 'shimmer' : e.job === 'summoned_thorn_beast' ? 'sprout' : 'bound';
                        st.entrance = { kind, start: now, dur: dur(kind === 'bound' ? 520 : 700) };
                        if (q) {
                            const c = this.ctr(q), wx = worldX(c.x);
                            const burst = (n, col, vy, spread, life, size = 3) => { for (let i = 0; i < n; i++) this.parts.add({ kind: 'sq', x: wx + (Math.random() - 0.5) * spread, y: c.y + 18 + Math.random() * 6, vx: (Math.random() - 0.5) * 30, vy: vy * (0.6 + Math.random() * 0.8), life, color: Array.isArray(col) ? col[i % col.length] : col, size, alpha: 0.9 }); };
                            if (kind === 'rise') { burst(10, ['#cfc6b0', '#8a8270'], -35, 30, 700); burst(6, '#7fd04a', -55, 20, 900, 2); }
                            else if (kind === 'fade') for (let i = 0; i < 10; i++) { const a = i / 10 * 6.28; this.parts.add({ kind: 'sq', x: wx + Math.cos(a) * 26, y: c.y + Math.sin(a) * 18, vx: -Math.cos(a) * 34, vy: -Math.sin(a) * 26, life: 700, color: '#a8e8ff', size: 3, alpha: 0.9 }); }
                            else if (kind === 'sprout') { burst(12, ['#5fbf4a', '#3e8a34', '#a8e070'], -45, 26, 800); }
                            else if (kind === 'shimmer') { burst(8, '#ffffff', -20, 30, 600, 2); }
                            else { this.anims.push({ kind: 'fxAt', t: now, d: dur(400), at: kk, sprite: 'effects/summon_arrive.png' }); burst(6, '#a08a68', -10, 40, 500); }
                        }
                        break;
                    }
                    case 'expire': {
                        const kk = key(e.side, e.who), st = this.state(kk), q = P(kk);
                        st.deathStart = now; st.expired = true;
                        this.anims.push({ kind: 'label', t: now, d: dur(900), at: kk, text: 'fades', color: '#c9a0ff', low: true });
                        if (q) { const c = this.ctr(q); for (let i = 0; i < 8; i++) this.parts.add({ kind: 'sq', x: worldX(c.x) + (Math.random() - 0.5) * 24, y: c.y + (Math.random() - 0.5) * 24, vx: 0, vy: -25 - Math.random() * 20, life: 800, color: '#d8c8ff', size: 2, alpha: 0.8 }); }
                        break;
                    }
                    case 'charge': this.anims.push({ kind: 'fxAt', t: now, d: dur(600), at: key(e.side, e.who), sprite: 'effects/spell_cast.png', rise: true }); if (e.name) this.anims.push({ kind: 'label', t: now, d: dur(900), at: key(e.side, e.who), text: e.name + '…', color: '#c9a0ff' }); break;
                    case 'potion': {
                        const kk = 'm' + e.who, q = P(kk);
                        this.anims.push({ kind: 'fxAt', t: now, d: dur(800), at: kk, sprite: D.RESOURCES[e.potion].icon, rise: true });
                        if (q) { const c = this.ctr(q); this.parts.gain(e.potion === 'mana_potion' ? 'mana' : 'potion', worldX(c.x), c.y - 6, 5); }
                        break;
                    }
                    case 'phase': A.stamp(this.state('e' + e.target), 'enrage', now, dur(A.R.enrageStompDurationMs)); this.shake = now + 400; this.screenFlash = { t: now, d: 300, color: 'rgba(255,60,40,' }; break;
                    case 'enemyAoe': { A.stamp(this.state('e' + e.src), 'cast', now, dur(360)); this.shake = now + 200; for (const kk in L.pos) if (kk[0] === 'm') this.impact[kk] = now + dur(220); break; }
                    case 'bossIntro': this.anims.push({ kind: 'bossCard', t: now, d: Math.max(1600, dur(2800)), name: e.name, sub: e.sub, sprite: e.sprite, color: e.color }); break;
                    case 'instability': this.screenFlash = { t: now, d: 700, color: 'rgba(160,60,255,' }; break;
                    case 'chest': {
                        const loot = Object.entries(e.loot || {});
                        if (e.gold) loot.unshift(['gold', e.gold]);
                        loot.slice(0, 4).forEach(([res, amt], i) => this.anims.push({ kind: 'loot', t: now + dur(i * 140), d: dur(1200), x: L.anchor + 18 + i * 7, y: 18, sprite: D.RESOURCES[res]?.icon, text: '+' + U.fmt(amt) }));
                        break;
                    }
                    case 'loot': if (P('e' + e.at)) { const q = P('e' + e.at); this.anims.push({ kind: 'loot', t: now + dur(500), d: dur(1000), x: q.x, y: q.y, sprite: D.RESOURCES[e.res]?.icon, text: '+' + U.fmt(e.amount) }); } break;
                    case 'trap':
                        if (e.disarmed) this.anims.push({ kind: 'label', t: now, d: dur(900), x: L.anchor + 14, y: 14, text: 'disarmed', color: '#9f9' });
                        else { this.anims.push({ kind: 'fxAt', t: now, d: dur(400), at: 'm' + e.target, sprite: 'effects/danger.png' }); A.stamp(this.state('m' + e.target), 'dodge', now, dur(240)); }
                        break;
                    case 'wipe': this.screenFlash = { t: now, d: 900, color: 'rgba(200,0,0,' }; break;
                    case 'unique': this.anims.push({ kind: 'banner', t: now, d: e.small ? 1600 : 2600, text: (e.rarity === 'relic' ? '✦ ' : '★ ') + e.item, color: RR.cls.RARITY[e.rarity]?.color || '#ffcc44', small: e.small }); break;
                    case 'bank': this.anims.push({ kind: 'banner', t: now, d: 1400, text: '+' + U.fmt(e.gold) + ' gold', color: '#ffd479', small: true }); break;
                    case 'runStart': this.st = {}; this.flash = {}; break;
                }
            }
            p.fx.length = 0;
        }

        render(s) {
            SC = (this.cv.clientWidth < 700 || s.settings.compactLanes) ? 2 : 3;
            this.resize();
            const p = s.parties.find(q => q.id === this.partyId);
            const x = this.x;
            const now = performance.now();
            const dt = Math.min(0.1, (now - this.lastT) / 1000); this.lastT = now;
            x.imageSmoothingEnabled = false;
            x.clearRect(0, 0, this.cv.width, this.cv.height);
            if (!p) return;
            if (p.status !== 'run' || !p.run) { p.fx.length = 0; this.runKey = null; this.renderCamp(s, p, now, dt); return; }
            const run = p.run;
            const realm = D.REALMS[run.realm];

            // Smooth party glide (Rifthold eases partyX toward the target) + walk-sway phase
            // driven by distance travelled, intensity ramped by speed.
            const rk = run.startTime + run.realm;
            if (rk !== this.runKey) { this.runKey = rk; this.disp = run.pos; this.st = {}; this.impact = {}; this.flash = {}; this.anims = []; this.speed = 0; }
            const prev = this.disp;
            this.disp += (run.pos - this.disp) * (1 - Math.exp(-dt * 10));
            if (run.pos - this.disp > 60) this.disp = run.pos - 60;
            const moved = Math.abs(this.disp - prev) * SC;
            const target = Math.min(1, (dt > 0 ? moved / dt : 0) / 54);
            this.speed += (target - this.speed) * (1 - Math.exp(-dt * 13));
            this.phase += moved * Math.PI * 2 / A.R.walkCyclePx;

            const L = this.layout(s, p);
            this.camX = this.disp - L.anchor;
            this.consumeFx(s, p, L);
            const camX = this.camX;

            x.save();
            if (this.shake > now) x.translate((Math.random() - 0.5) * 6, (Math.random() - 0.5) * 4);

            // background tiles + decorations
            x.fillStyle = realm.vis.sky; x.fillRect(0, 0, this.cv.width, this.cv.height);
            const t0 = Math.floor(camX / TILE) - 1;
            const lights = [];
            const props = [];   // floor objects, drawn depth-sorted with the actors (by feet)
            for (let tx = t0; tx < t0 + this.W / TILE + 3; tx++) {
                const sx = tx * TILE - camX;
                draw(x, lookTile(realm, 'wall', hash(tx * 5 + 1)), sx, 0);
                draw(x, lookTile(realm, 'floor', hash(tx * 7)), sx, 16);
                draw(x, lookTile(realm, hash(tx * 29) < 0.12 ? 'dirt' : 'floor', hash(tx * 13)), sx, 32);
                const h = hash(tx + run.realm.length * 31);
                // Wall slots draw only from the chain's wall-safe list, so tables and trees never hang on a wall.
                const onWall = h < 0.2, pool = onWall ? realm.vis.wallDeco : realm.vis.deco;
                if (h < 0.45 && pool.length) {
                    const deco = pool[Math.floor(hash(tx * 3) * pool.length)];
                    const dy = onWall ? 1 : 30;
                    if (onWall) draw(x, img(deco), sx, dy);
                    else props.push({ foot: dy + 16, draw: () => draw(x, img(deco), sx, dy, { alpha: 0.9 }) });
                    lights.push({ deco, sx, dy, tx });
                }
            }
            const grd = x.createLinearGradient(0, 0, 0, 20 * SC); grd.addColorStop(0, 'rgba(0,0,0,0.35)'); grd.addColorStop(1, 'rgba(0,0,0,0)');
            x.fillStyle = grd; x.fillRect(0, 0, this.cv.width, 20 * SC);
            // light-emitting decorations: candle wisps, crystal glows
            for (const l of lights) {
                const cx = (l.sx + 8) * SC, cy = (l.dy + 6) * SC;
                if (l.deco.includes('candle')) { this.parts.candle(cx + camX * SC, cy - 10, dt); glow(x, cx, cy, 28, '255,190,90', 0.25 + 0.05 * Math.sin(now / 90 + l.tx)); }
                else if (/glowstone|mana_crystal|runite_ore|arcane_core/.test(l.deco)) glow(x, cx, cy + 6, 40, l.deco.includes('runite') ? '90,200,255' : '150,170,255', 0.16 + 0.08 * Math.sin(now / 600 + l.tx));
            }

            // nodes on the floor
            run.nodes.forEach((n, i) => {
                const sx = n.x - camX + 4;
                if (sx < -20 || sx > this.W + 20) return;
                if (n.type === 'chest') {
                    const open = i < run.nodeIdx || (i === run.nodeIdx && run.phase === 'event');
                    if (!open) glow(x, (sx + 8) * SC, 30 * SC, 26, '255,210,120', 0.12 + 0.06 * Math.sin(now / 400 + i));
                    props.push({ foot: 40, draw: () => draw(x, img(open ? 'buildings/ancient_chest_open.png' : 'buildings/ancient_chest.png'), sx, 24) });
                }
                if (n.type === 'opportunity' && i >= run.nodeIdx) { glow(x, (sx + 8) * SC, 30 * SC, 30, '190,140,255', 0.2); props.push({ foot: 38, draw: () => draw(x, img('effects/spell_divination.png'), sx, 22 + Math.sin(now / 300) * 1.5) }); }
                if (n.type === 'trap' && i === run.nodeIdx && run.phase === 'event') props.push({ foot: 42, draw: () => draw(x, img('effects/danger.png'), sx, 26) });
            });
            const exitX = (run.nodes.length + 1) * RR.sim.NODE_GAP - camX - 8;
            if (exitX < this.W + 20) { glow(x, (exitX + 8) * SC, 26 * SC, 50, '170,110,255', 0.25 + 0.1 * Math.sin(now / 250)); props.push({ foot: 34, draw: () => draw(x, img('effects/portal.png'), exitX, 18, { alpha: 0.9 }) }); }

            this.updateAmbient(realm, now);

            // Depth: everything standing on the floor is drawn back-to-front by where its feet are,
            // so a character further back appears behind a chest, portal or plant in front of it.
            const layer = props.slice();
            for (const [k, q] of Object.entries(L.pos)) layer.push({ foot: q.y + (q.big ? 32 : 16), actor: true, draw: () => this.drawActor(s, k, q, now, run) });
            // pack animal plods along behind the company
            const pack = RR.sim.beastsUnlocked(s) && RR.sim.beastOf(s, p, 'pack');
            if (pack) {
                const heroesX = Object.values(L.pos).filter(q => q.m && q.m.side === 'p').map(q => q.x);
                const px = (heroesX.length ? Math.min(...heroesX) : L.anchor) - 18, py = 22;
                const bob = run.phase === 'walk' ? Math.abs(Math.sin(this.phase * 0.5)) * 1.5 : 0;
                layer.push({ foot: py + 16, draw: () => { draw(x, img('effects/shadow.png'), px, py + 2, { alpha: 0.4 }); draw(x, ent(pack.def.sprite), px, py - bob); } });
            }
            layer.sort((a, b) => a.foot - b.foot || (a.actor ? 1 : 0) - (b.actor ? 1 : 0));
            for (const it of layer) it.draw();

            this.parts.draw(x, now, camX * SC);
            this.drawAnims(L, now);
            if (s.glint && s.glint.party === p.id) this.drawGlint(s, now); else this.glintHit = null;

            if (this.screenFlash) {
                const f = this.screenFlash, a = 1 - (now - f.t) / f.d;
                if (a <= 0) this.screenFlash = null; else { x.fillStyle = f.color + (a * 0.35).toFixed(3) + ')'; x.fillRect(0, 0, this.cv.width, this.cv.height); }
            }
            drawSky(this, s, realm.chain, now);
            if (run.phase === 'opportunity') { x.fillStyle = 'rgba(0,0,0,0.35)'; x.fillRect(0, 0, this.cv.width, this.cv.height); }
            x.restore();
            this.lastBarT = now;
        }

        drawActor(s, k, q, now, run) {
            const x = this.x;
            const st = this.state(k);
            const flash = this.flash[k] && this.flash[k] > now && this.flash[k] - now < 140;
            const u = q.m || q.e;
            const size = q.big ? 32 : 16;
            const foot = { x: (q.x + size / 2) * SC, y: (q.y + size) * SC };
            // hold the death pose until the blow visibly lands
            st.maxHp = u.base.maxHp;
            st.hp = u.hp > 0 ? u.hp : (st.deathStart != null && now < st.deathStart ? 1 : 0);
            const party = u.side === 'p';
            const walking = run.phase === 'walk' || run.phase === 'return';
            const a = A.compose(st, { now, facing: party ? 1 : -1, speed: party && walking ? this.speed : 0, phase: this.phase, party: party && !u.isSummon });
            if (st.expired) { a.rot = 0; a.dy -= Math.min(1, (now - st.deathStart) / 700) * 6; }   // dissolve upward, no topple
            if (st.entrance) {
                const en = st.entrance, k = (now - en.start) / en.dur;
                if (k >= 1) st.entrance = null;
                else if (k >= 0) {
                    const ease = 1 - (1 - k) * (1 - k);
                    if (en.kind === 'rise') { a.dy += (1 - ease) * 16 * SC; a.alpha *= Math.min(1, k * 2); }
                    else if (en.kind === 'fade') { a.alpha *= ease; a.sx *= 0.6 + 0.4 * ease; a.sy *= 0.6 + 0.4 * ease; }
                    else if (en.kind === 'sprout') { a.sy *= Math.max(0.05, ease); a.sx *= 0.7 + 0.3 * ease; }
                    else if (en.kind === 'shimmer') { a.alpha *= (Math.sin(k * 40) > 0 ? 1 : 0.3) * k; }
                    else { a.dx -= (1 - ease) * 60 * SC; a.dy -= Math.abs(Math.sin(k * Math.PI * 3)) * 5 * SC * (1 - k); }
                }
            }
            if (a.alpha <= 0.01) return;
            // summons glow in their summoner's colour
            const ownerColor = u.isSummon && party ? (RR.sim.charById(s, run.party.find(m => m.uid === u.owner)?.cid)?.look.color || '#c9a0ff') : null;
            if (ownerColor) glow(x, foot.x, foot.y - 22, 34, hexRgb(ownerColor), (0.22 + 0.08 * Math.sin(now / 300 + u.uid)) * a.alpha);
            let spr;
            if (party && !u.isSummon) { const c = RR.sim.charById(s, u.cid); spr = c ? charSprite(c) : null; }
            else {
                spr = ent(u.sprite || 'ghost');
                if (u.elite) spr = outlined(spr, '#ff8844') || spr;
                if (u.isSummon && u.decoy) { const c = RR.sim.charById(s, run.party.find(m => m.uid === u.owner)?.cid); if (c) spr = charSprite(c); }
                else if (ownerColor && ready(spr)) spr = outlined(spr, ownerColor) || spr;
            }
            if (u.elite && a.alpha > 0.5) glow(x, foot.x, foot.y - size * SC / 2, size * SC * 0.9, '255,136,68', 0.12 + 0.08 * Math.sin(now / 150));
            if (RR.combat.has(u, 'haste') || RR.combat.has(u, 'protect')) glow(x, foot.x, foot.y - 24, 30, RR.combat.has(u, 'haste') ? '255,220,120' : '140,180,255', 0.18);
            draw(x, img('effects/shadow.png'), q.x + (q.big ? 8 : 0), q.y + size - 14, { alpha: 0.5 * Math.max(0.4, a.alpha), size: 16 });
            if (u.decoy) a.alpha *= 0.6;
            if (spr) A.drawComposed(x, spr, foot.x, foot.y, size * SC, a, !party, flash, silhouette);
            if (st.hp > 0 && u.hp > 0) this.bars(k, q, u, now);
        }

        // Rifthold-style ghost bars over each unit (HP + MP) and status pips.
        bars(k, q, u, now) {
            const x = this.x, B = RR.bars;
            const w = (q.big ? 24 : 14) * SC, X = Math.round((q.x + (q.big ? 4 : 1)) * SC), Y = Math.round((q.y - 2) * SC);
            const dt = now - (this.lastBarT || now);
            this.bst = this.bst || {};
            const hb = this.bst[k] = B.advance(this.bst[k], 100 * u.hp / u.base.maxHp, u.base.maxHp, dt);
            const hasMp = u.side === 'p' && u.base.maxMp > 0;
            x.fillStyle = 'rgba(0,0,0,0.75)'; x.fillRect(X - 2, Y - 2, w + 4, (hasMp ? 11 : 7) + 2);
            B.drawGhostBar(x, X, Y, w, 5, hb, u.side === 'e' ? '#d23c3c' : B.hpColor(u.hp / u.base.maxHp), '#333', 1);
            if (u.absorb > 0) { x.fillStyle = '#9cf'; x.fillRect(X, Y, w, 1); }
            if (hasMp) {
                const mb = this.bst[k + 'm'] = B.advance(this.bst[k + 'm'], 100 * u.mp / u.base.maxMp, u.base.maxMp, dt);
                B.drawGhostBar(x, X, Y + 6, w, 3, mb, B.MANA, '#333', 1);
            }
            const COL = { poison: '#7fd04a', slow: '#6aa8ff', stun: '#ffd040', sleep: '#b0c8ff', charm: '#ff8ad0', silence: '#bbb', doom: '#a040ff', haste: '#ffe080', protect: '#8cb4ff', shell: '#c9a0ff', regen: '#60ff80', reraise: '#fff0a0', taunted: '#ff6040', enfeebled: '#c08060', slipped: '#e0e0e0', hidden: '#666', reflect: '#a0ffff' };
            let px = X;
            for (const sk in u.st) { if (!(u.st[sk] > 0) || !COL[sk]) continue; x.fillStyle = '#000'; x.fillRect(px - 1, Y - 6, 6, 5); x.fillStyle = COL[sk]; x.fillRect(px, Y - 5, 4, 3); px += 6; if (px > X + w - 4) break; }
            if (u.isSummon && u.lifeMax) {
                const oc = u.side === 'p' ? (RR.sim.charById(RR.state.current, RR.state.current.parties.flatMap(p => p.run ? p.run.party : []).find(m => m.uid === u.owner)?.cid)?.look.color || '#c9a0ff') : '#c9a0ff';
                const ly = Y + (hasMp ? 10 : 6);
                x.fillStyle = 'rgba(0,0,0,0.75)'; x.fillRect(X - 2, ly - 1, w + 4, 4);
                RR.bars.drawBarFill(x, X, ly, w * Math.max(0, u.life) / u.lifeMax, 2, oc);
            }
            if (u.charge) { x.fillStyle = '#c9a0ff'; x.fillRect(X, Y + (hasMp ? 10 : 6), w * (0.3 + 0.2 * Math.sin(now / 90)), 2); }
        }

        drawAnims(L, now) {
            const x = this.x;
            this.anims = this.anims.filter(a => now < a.t + a.d);
            for (const a of this.anims) {
                if (now < a.t) continue;
                const k = (now - a.t) / a.d;
                const at = a.at ? L.pos[a.at] : null;
                if (a.at && !at) continue;
                switch (a.kind) {
                    case 'proj': case 'melee': {
                        const f = L.pos[a.from], t = L.pos[a.to];
                        if (!f || !t) break;
                        const fc = this.ctr(f), tc = this.ctr(t);
                        const px = fc.x + (tc.x - fc.x) * k, py = fc.y + (tc.y - fc.y) * k - (a.kind === 'proj' ? Math.sin(k * Math.PI) * 14 : 0);
                        const im = img(a.sprite); if (!ready(im)) break;
                        const sz = (a.kind === 'melee' ? 24 : 18) * (a.big ? 1.4 : 1) * 1.5;
                        x.save(); x.translate(px, py); x.rotate(Math.atan2(tc.y - fc.y, tc.x - fc.x));
                        if (a.kind === 'melee') x.globalAlpha = 1 - k * 0.5;
                        x.drawImage(im, -sz / 2, -sz / 2, sz, sz); x.restore();
                        break;
                    }
                    case 'fxAt': draw(x, img(a.sprite), at.x + (at.big ? 8 : 0), at.y + (at.big ? 8 : 0) - (a.rise ? k * 8 : 0), { alpha: 1 - k * 0.6 }); break;
                    case 'num': {
                        const nx = (at.x + 8 + (a.dx || 0)) * SC, ny = (at.y - 2 - k * 10) * SC;
                        const pop = k < 0.15 ? 1 + (0.15 - k) * 3 : 1;
                        x.globalAlpha = 1 - Math.max(0, k - 0.6) / 0.4;
                        x.font = `${Math.round((a.big ? 18 : 14) * pop)}px 'RR', 'Pixelify Sans', monospace`; x.textAlign = 'center';
                        x.lineWidth = 3; x.strokeStyle = '#000'; x.strokeText(a.text, nx, ny);
                        x.fillStyle = a.color; x.fillText(a.text, nx, ny); x.globalAlpha = 1;
                        break;
                    }
                    case 'label': {
                        const lx = ((at ? at.x : a.x) + 8) * SC, ly = ((at ? at.y : a.y) - (a.low ? 12 : 7) - k * 4) * SC;
                        x.globalAlpha = 1 - k * k;
                        x.font = `12px 'RR', 'Pixelify Sans', monospace`; x.textAlign = 'center';
                        x.lineWidth = 3; x.strokeStyle = '#000'; x.strokeText(a.text, lx, ly);
                        x.fillStyle = a.color; x.fillText(a.text, lx, ly); x.globalAlpha = 1;
                        break;
                    }
                    case 'loot': {
                        const lx = a.x + k * 6, ly = a.y - Math.sin(Math.min(1, k * 1.4) * Math.PI * 0.8) * 14;
                        x.globalAlpha = 1 - Math.max(0, k - 0.7) / 0.3;
                        if (a.sprite) draw(x, img(a.sprite), lx, ly, { size: 10 });
                        x.font = `12px 'RR', 'Pixelify Sans', monospace`; x.textAlign = 'left';
                        x.lineWidth = 3; x.strokeStyle = '#000'; x.strokeText(a.text, (lx + 10) * SC, (ly + 7) * SC);
                        x.fillStyle = '#ffe9a0'; x.fillText(a.text, (lx + 10) * SC, (ly + 7) * SC); x.globalAlpha = 1;
                        break;
                    }
                    case 'bossCard': {
                        // slides in, holds, fades: a dark band with the boss portrait, name and subtitle
                        const W = this.cv.width, H = this.cv.height;
                        const inK = Math.min(1, k / 0.12), outA = k > 0.8 ? 1 - (k - 0.8) / 0.2 : 1;
                        const ease = 1 - Math.pow(1 - inK, 3);
                        const bandH = Math.round(H * 0.42), by = Math.round(H * 0.29);
                        x.save(); x.globalAlpha = outA;
                        const g = x.createLinearGradient(0, 0, W, 0);
                        g.addColorStop(0, 'rgba(0,0,0,0)'); g.addColorStop(0.15, 'rgba(8,4,12,0.82)'); g.addColorStop(0.85, 'rgba(8,4,12,0.82)'); g.addColorStop(1, 'rgba(0,0,0,0)');
                        x.fillStyle = g; x.fillRect(0, by, W, bandH);
                        x.fillStyle = a.color; x.fillRect(W * 0.1, by, W * 0.8 * ease, 2); x.fillRect(W * 0.9 - W * 0.8 * ease, by + bandH - 2, W * 0.8 * ease, 2);
                        const cx = W / 2 + (1 - ease) * -W * 0.4;
                        const im = ent(a.sprite), sz = Math.round(bandH * 0.9);
                        if (ready(im)) { x.imageSmoothingEnabled = false; x.drawImage(im, cx - sz - 18, by + (bandH - sz) / 2, sz, sz); }
                        x.textAlign = 'left'; x.lineWidth = 4; x.strokeStyle = '#000';
                        x.font = `${Math.round(bandH * 0.32)}px 'RR', 'Pixelify Sans', monospace`;
                        x.strokeText(a.name, cx, by + bandH * 0.5); x.fillStyle = '#ffe9c0'; x.fillText(a.name, cx, by + bandH * 0.5);
                        x.font = `${Math.round(bandH * 0.19)}px 'RR', 'Pixelify Sans', monospace`;
                        x.strokeText(a.sub, cx + 2, by + bandH * 0.78); x.fillStyle = a.color; x.fillText(a.sub, cx + 2, by + bandH * 0.78);
                        x.restore();
                        break;
                    }
                    case 'banner': {
                        x.globalAlpha = Math.min(1, (1 - k) * 3);
                        x.font = `${a.small ? 16 : 22}px 'RR', 'Pixelify Sans', monospace`; x.textAlign = 'center';
                        const by = (a.small ? 10 : 24) * SC - k * 12;
                        x.lineWidth = 4; x.strokeStyle = '#000'; x.strokeText(a.text, this.cv.width / 2, by);
                        x.fillStyle = a.color; x.fillText(a.text, this.cv.width / 2, by); x.globalAlpha = 1;
                        break;
                    }
                }
            }
        }

        updateAmbient(realm, now) {
            const x = this.x, kind = realm.vis.particle;
            if (!kind) return;
            if (this.ambient.length < 18 && Math.random() < 0.15) {
                this.ambient.push({ x: Math.random() * this.W, y: kind === 'leaf' ? -2 : Math.random() * LANE_H, t: now, life: 2500 + Math.random() * 2500, vx: (Math.random() - 0.5) * 4, vy: kind === 'leaf' ? 6 : -2 - Math.random() * 3 });
            }
            const col = { spore: '200,255,150', sparkle: '150,200,255', mote: '210,160,255', leaf: '120,200,80', void: '170,110,255', chaos: ['255,110,200', '120,220,255', '255,220,120'][Math.floor(now / 400) % 3] }[kind];
            this.ambient = this.ambient.filter(pt => now - pt.t < pt.life);
            for (const pt of this.ambient) {
                const k = (now - pt.t) / pt.life, sec = (now - pt.t) / 1000;
                const px = pt.x + pt.vx * sec + Math.sin(sec * 2 + pt.life) * 2, py = pt.y + pt.vy * sec;
                const a = Math.sin(k * Math.PI) * (kind === 'sparkle' ? 0.5 + 0.5 * Math.sin(now / 90 + pt.life) : 0.8);
                x.fillStyle = `rgba(${col},${a.toFixed(2)})`;
                const sz = kind === 'leaf' ? 2 : 1;
                x.fillRect(Math.round(px * SC), Math.round(py * SC), sz * SC, sz * SC);
            }
        }

        drawGlint(s, now) {
            const g = s.glint, x = this.x;
            const gx = g.x * this.W, gy = g.y * LANE_H;
            const pulse = 1 + 0.25 * Math.sin(now / 120);
            const fade = Math.min(1, g.remaining / 2);
            x.save();
            x.globalAlpha = fade;
            const rad = x.createRadialGradient(gx * SC, gy * SC, 0, gx * SC, gy * SC, 18 * SC * pulse);
            rad.addColorStop(0, 'rgba(255,240,160,0.9)'); rad.addColorStop(0.3, 'rgba(255,200,80,0.35)'); rad.addColorStop(1, 'rgba(255,200,80,0)');
            x.fillStyle = rad; x.fillRect((gx - 20) * SC, (gy - 20) * SC, 40 * SC, 40 * SC);
            x.translate(gx * SC, gy * SC); x.rotate(now / 600);
            const sz = 16 * pulse * SC;
            x.drawImage(img('effects/summon_sparkle.png'), -sz / 2, -sz / 2, sz, sz);
            x.restore();
            if (Math.random() < 0.3) this.parts.add({ kind: 'sq', x: gx * SC + (Math.random() - 0.5) * 30 + this.camX * SC, y: gy * SC + (Math.random() - 0.5) * 30, vx: 0, vy: -20, life: 600, color: '#ffe080', size: 3, alpha: 0.9 * fade });
            this.glintHit = { x: gx * SC, y: gy * SC, r: 16 * SC };
        }

        hitGlint(cx, cy) {
            if (!this.glintHit) return false;
            const dx = cx - this.glintHit.x, dy = cy - this.glintHit.y;
            return dx * dx + dy * dy <= this.glintHit.r * this.glintHit.r;
        }

        // Party at camp: campfire scene with embers, smoke and idle body language.
        renderCamp(s, p, now, dt) {
            const x = this.x;
            this.glintHit = null;
            x.fillStyle = '#1d2a18'; x.fillRect(0, 0, this.cv.width, this.cv.height);
            const cols = Math.ceil(this.W / TILE) + 1;
            drawTerrain(x, 'lane:' + cols, cols, ROWS, (tx, ty) => hash(tx * 17 + ty) > 0.8 ? 'terrain/dirt.png' : 'terrain/grass.png');
            for (let tx = 0; tx < this.W / TILE + 1; tx++) { const h = hash(tx * 5 + 3); if (h < 0.3) draw(x, img(h < 0.12 ? 'resources/tree.png' : 'buildings/tall_grass.png'), tx * TILE, 0); }
            const cx = Math.floor(this.W / 2) - 8;
            // camp sits under the same sky as the rift (camp chain = Frontier)
            x.fillStyle = 'rgba(10,10,30,0.12)'; x.fillRect(0, 0, this.cv.width, this.cv.height);
            drawSky(this, s, 'scouting', now);
            drawFlame(x, cx, 18, now, p.id);
            this.parts.campfire((cx + 8) * SC, 30 * SC, dt);
            const members = p.members.map(id => RR.sim.charById(s, id)).filter(Boolean);
            const sprites = [];
            members.forEach((c, i) => {
                const ang = (i / Math.max(1, members.length)) * Math.PI * 2 + 0.6;
                const px = cx + Math.cos(ang) * 24, py = 18 + Math.sin(ang) * 9;
                sprites.push({ c, px, py });
            });
            sprites.sort((a, b) => a.py - b.py);
            for (const { c, px, py } of sprites) {
                const spr = charSprite(c);
                const st = this.state('c' + c.id);
                st.hp = p.status === 'defeated' ? 1 : 100; st.maxHp = 100;
                if (p.status === 'defeated') st.hp = 20; // labored breathing while recovering
                const a = A.compose(st, { now, facing: px > cx ? -1 : 1, speed: 0 });
                draw(x, img('effects/shadow.png'), px, py + 2, { alpha: 0.5 });
                if (spr) A.drawComposed(x, spr, (px + 8) * SC, (py + 16) * SC, 16 * SC, a, px > cx);
                const stam = c.stamina / S.STAMINA_MAX;
                x.fillStyle = 'rgba(0,0,0,0.7)'; x.fillRect((px + 1) * SC - 1, (py - 2) * SC - 1, 14 * SC + 2, 5);
                x.fillStyle = '#e8c050'; x.fillRect((px + 1) * SC, (py - 2) * SC, 14 * SC * stam, 3);
                if (p.status === 'defeated' || stam < 0.5) {
                    x.font = `12px 'RR', 'Pixelify Sans', monospace`; x.fillStyle = 'rgba(200,220,255,' + (0.5 + 0.5 * Math.sin(now / 400 + c.id)) + ')';
                    x.fillText('z', (px + 13 + Math.sin(now / 500 + c.id) * 2) * SC, (py - 3 - ((now / 60 + c.id * 20) % 20) / 4) * SC);
                }
            }
            this.parts.draw(x, now, 0);
            if (p.status === 'defeated') { x.fillStyle = 'rgba(80,0,0,0.3)'; x.fillRect(0, 0, this.cv.width, this.cv.height); }
            if (!members.length) {
                x.font = `16px 'RR', 'Pixelify Sans', monospace`; x.fillStyle = '#cdb'; x.textAlign = 'center';
                x.fillText('Assign adventurers to this company', this.cv.width / 2, this.cv.height / 2);
            }
        }
    }
    function hexRgb(h) { const n = parseInt(h.slice(1), 16); return `${(n >> 16) & 255},${(n >> 8) & 255},${n & 255}`; }

    // ── Camp diorama (Camp tab) ──────────────────────────────────────────────
    const STATIONS = {
        rest:    { sprite: 'buildings/bed.png', b: null },
        forage:  { sprite: 'buildings/wildflowers.png', b: 'herb_garden', extra: ['buildings/bramble.png', 'resources/tree.png'] },
        smith:   { sprite: 'buildings/anvil.png', b: 'forge', extra: ['buildings/forge_core.png'] },
        alchemy: { sprite: 'buildings/cauldron.png', b: 'alchemy_lab', extra: ['buildings/alchemy_table.png'] },
        study:   { sprite: 'buildings/bookcase.png', b: 'library', extra: ['buildings/research_desk.png', 'buildings/candle.png'] },
    };
    // Every job gets the same whole number of tiles. If five side by side would leave each
    // job under 4 tiles (phones, narrow windows), the camp wraps into two rows (3 + 2) instead.
    // Each row is centred; spare tiles are split between its ends.
    const CAMP_ROW_H = 64;
    function campSections(W) {
        const keys = Object.keys(STATIONS), tiles = Math.floor(W / 16);
        let perRow = keys.length, per = Math.floor(tiles / perRow);
        if (per < 4) { perRow = Math.ceil(keys.length / 2); per = Math.max(2, Math.floor(tiles / perRow)); }
        const out = { rows: Math.ceil(keys.length / perRow) };
        keys.forEach((j, i) => {
            const row = Math.floor(i / perRow), inRow = Math.min(perRow, keys.length - row * perRow);
            const off = Math.max(0, Math.floor((tiles - per * inRow) / 2)) * 16, x0 = off + (i % perRow) * per * 16;
            out[j] = { x0, x1: x0 + per * 16, mid: x0 + per * 8, w: per * 16, oy: row * CAMP_ROW_H };
        });
        return out;
    }
    // A fully built section's standing prop (crate, shelf, chest...), not its torch or rug.
    function floorProp(j, tier) { return tier >= 3 ? (D.CAMP_SECTIONS[j]?.props || []).find(pp => !pp.includes('torch') && !pp.includes('rug')) || null : null; }
    // Where a job's station items sit in its section: the main sprite, then as many extras as fit, ending at `end`.
    // Outside Bunks, a standing prop claims the section's right end first, since it shows the camp-works upgrade.
    function stationLayout(j, sec, tier) {
        const st = STATIONS[j], sx = sec.x0 + (sec.w >= 64 ? 10 : 4);
        const bound = j !== 'rest' && floorProp(j, tier) ? sec.x1 - 18 : sec.x1 + 2;
        const extras = (st.extra || []).filter((e, i) => sx + 16 + i * 14 + 16 <= bound);
        return { sx, extras, end: sx + 16 + (extras.length ? (extras.length - 1) * 14 + 16 : 0) };
    }
    const camp = { parts: null, st: {}, last: 0 };
    function renderCampScene(cv, s) {
        SC = (cv.clientWidth || 600) < 700 ? 2 : 3;
        const w = cv.clientWidth || 600, W = w / SC, SEC = campSections(W), h = CAMP_ROW_H * SEC.rows * SC;
        if (cv.width !== w || cv.height !== h) { cv.width = w; cv.height = h; }
        const x = cv.getContext('2d'); x.imageSmoothingEnabled = false;
        const now = performance.now();
        const dt = Math.min(0.1, (now - (camp.last || now)) / 1000); camp.last = now;
        if (!camp.parts) camp.parts = new A.Particles();
        const cols = Math.ceil(W / TILE) + 1, rows = 4 * SEC.rows;
        drawTerrain(x, `camp:${cols}x${rows}`, cols, rows, (tx, ty) => hash(tx * 11 + ty * 3) > 0.85 ? 'terrain/dirt.png' : 'terrain/grass.png');
        // camp sections: paths → floors → walls, each spanning its station's share of the camp
        const fl = s.campFloors || {};
        Object.keys(STATIONS).forEach(j => {
            const t = fl[j] || 0; if (!t) return;
            const sec = D.CAMP_SECTIONS[j]; if (!sec) return;
            const { x0, x1, oy } = SEC[j];
            for (let px = x0; px < x1; px += 16) {
                if (t === 1) draw(x, img(sec.floors[0]), px, oy + 44);
                else { draw(x, img(sec.floors[t - 1]), px, oy + 32); draw(x, img(sec.floors[t - 1]), px, oy + 48); }
                if (t >= 3) draw(x, img(sec.wall), px, oy + 16);
            }
            if (t >= 2) { x.fillStyle = 'rgba(0,0,0,0.35)'; x.fillRect(Math.round(x0 * SC), (oy + 32) * SC, SC, 32 * SC); x.fillRect(Math.round(x1 * SC) - SC, (oy + 32) * SC, SC, 32 * SC); }
            if (t >= 3) {
                const mid = (x0 + x1) / 2;
                if (j !== 'forage') draw(x, img('buildings/door_open.png'), mid - 8, oy + 16);
                // Torches hang on the wall's right end and rugs lie mid-floor. The standing prop takes the right
                // end (in Bunks: beside the bed, clear of the campfire); it's skipped only if there's no room at all.
                const lay = stationLayout(j, SEC[j], t);
                (sec.props || []).forEach((pp, k) => {
                    if (pp.includes('torch')) { const px = x1 - 18; draw(x, img(pp), px, oy + 16); glow(x, (px + 8) * SC, (oy + 20) * SC, 26, '255,170,70', 0.3 + 0.06 * Math.sin(now / 110 + k)); }
                    else if (pp.includes('rug')) draw(x, img(pp), mid - 8, oy + 46, { alpha: 0.9 });
                    else {
                        const px = j === 'rest' ? lay.end + 1 : x1 - 18, limit = (j === 'rest' ? SEC.rest.x1 - 22 : x1) + 2;   // sprites have a transparent pixel border
                        if (px >= lay.end && px + 16 <= limit) draw(x, img(pp), px, oy + 30);
                    }
                });
            }
        });
        let bx = 4;
        for (const k in D.BUILDINGS) { if (!S.bld(s, k)) continue; draw(x, img(D.BUILDINGS[k].sprite), bx, 2); bx += 17; }
        // campfire at the far side of the Rest corner, clear of the bed
        const fx = SEC.rest.x1 - 22, fy = SEC.rest.oy + 34;
        drawFlame(x, fx, fy, now, 7);
        camp.parts.campfire((fx + 8) * SC, (fy + 12) * SC, dt);
        const atCamp = s.roster.filter(c => !RR.sim.isAway(s, c));
        const groups = {};
        for (const c of atCamp) { const j = RR.sim.jobUnlocked(s, c.work) ? c.work : 'rest'; (groups[j] = groups[j] || []).push(c); }
        const actors = [];
        for (const j in STATIONS) {
            const st = STATIONS[j];
            if (st.b && !S.bld(s, st.b)) continue;
            if (j === 'forage' && !RR.sim.jobUnlocked(s, 'forage')) continue;
            const { x0, x1, w: sw, mid, oy } = SEC[j];
            const { sx, extras } = stationLayout(j, SEC[j], (s.campFloors || {})[j] || 0);
            draw(x, img(st.sprite), sx, oy + 30);
            extras.forEach((e, i) => draw(x, img(e), sx + 16 + i * 14, oy + 26));
            const busy = (groups[j] || []).length > 0;
            // station effects while someone works there
            if (busy && j === 'smith') { glow(x, (sx + 30) * SC, (oy + 34) * SC, 40, '255,130,40', 0.25 + 0.1 * Math.sin(now / 80)); if (Math.random() < 4 * dt) for (let i = 0; i < 4; i++) camp.parts.add({ kind: 'sq', x: (sx + 8) * SC, y: (oy + 32) * SC, vx: (Math.random() - 0.5) * 80, vy: -40 - Math.random() * 40, life: 350, color: Math.random() < 0.5 ? '#ffdd55' : '#ff8822', size: 3, alpha: 1 }); }
            if (busy && j === 'alchemy' && Math.random() < 3 * dt) camp.parts.add({ kind: 'sq', x: (sx + 5 + Math.random() * 6) * SC, y: (oy + 31) * SC, vx: (Math.random() - 0.5) * 6, vy: -18 - Math.random() * 10, life: 900, color: Math.random() < 0.5 ? '#88ff88' : '#c9a0ff', size: 3, alpha: 0.8 });
            if (j === 'study' && extras.length > 1) { const cx = (sx + 16 + 14 + 8) * SC; camp.parts.candle(cx, (oy + 28) * SC, dt); glow(x, cx, (oy + 30) * SC, 30, '255,190,90', 0.22); }
            if (busy && j === 'forage' && Math.random() < 1.2 * dt) camp.parts.add({ kind: 'sq', x: (sx + Math.random() * Math.min(30, sw - 10)) * SC, y: (oy + 28) * SC, vx: 10, vy: 12, life: 1500, color: '#7cc850', size: 3, alpha: 0.8 });
            x.font = `12px 'RR', 'Pixelify Sans', monospace`; x.textAlign = 'center'; x.fillStyle = 'rgba(0,0,0,0.6)';
            const lw = Math.min(40, sw - 4);
            x.fillRect((mid - lw / 2) * SC, (oy + 57) * SC, lw * SC, 6 * SC);
            x.fillStyle = '#e8dcb0'; x.fillText(D.JOBS[j].name, mid * SC, (oy + 62) * SC);
            // Workers stand in up to 4 columns; in Rest they keep clear of the campfire on the right.
            const ax = Math.max(x0 + 2, sx - 8), room = (j === 'rest' ? fx : x1) - ax;
            const cols = U.clamp(Math.floor((room - 16) / 11) + 1, 2, 4);
            (groups[j] || []).forEach((c, i) => actors.push({ c, j, px: ax + (i % cols) * 11 + (Math.floor(i / cols) % 2) * 5, py: oy + 38 + Math.min(2, Math.floor(i / cols)) * 6 }));
        }
        actors.sort((a, b) => a.py - b.py);
        for (const { c, j, px, py } of actors) {
            const spr = charSprite(c); if (!spr) continue;
            const st = camp.st[c.id] || (camp.st[c.id] = { shots: {}, seed: c.id * 7919, hp: 1, maxHp: 1 });
            const flip = (c.id % 2) === 1;
            const a = A.compose(st, { now, facing: flip ? -1 : 1, speed: 0, work: j !== 'rest' });
            draw(x, img('effects/shadow.png'), px, py + 2, { alpha: 0.45 });
            A.drawComposed(x, spr, (px + 8) * SC, (py + 16) * SC, 16 * SC, a, flip);
            if (j === 'rest') { x.font = `12px 'RR', 'Pixelify Sans', monospace`; x.fillStyle = 'rgba(200,220,255,0.8)'; x.fillText('z', (px + 14) * SC, (py - ((now / 80 + c.id * 13) % 16) / 3) * SC); }
        }
        camp.parts.draw(x, now, 0);
    }

    return { img, ready, nightAmount, charSprite, iconPath, wornPath, preload, Lane, renderCampScene, get SC() { return SC; } };
})();
