# Riftrunners: design notes & backlog

An incremental / semi-idle spin-off of Rifthold's expedition system.
Open `index.html` to play (add `?dev` for dev tools). If your browser blocks the
pixel fonts over `file://`, run `python3 -m http.server` in this folder and open
http://localhost:8000.

## Files
| File | What it holds |
|---|---|
| `js/data.js` | All tuning data: realms, enemies and bosses (ported from Rifthold), roles, abilities, gear, buildings, projects, opportunities, glints, collapse tree |
| `js/state.js` | State shape, derived character stats, global multipliers (`mods`), save/load |
| `js/sim.js` | Headless simulation: expedition state machine, combat, camp jobs, projects, glints, collapse, player actions |
| `js/render.js` | Rift Lane renderer (per-party pixel diorama) and camp scene, composited from Rifthold's 16×16 skin |
| `js/ui.js` | DOM tabs and lane headers |
| `js/main.js` | Real-time loop, Time Shards, offline handling, autosave, dev actions |
| `scripts/balance.js` | `node scripts/balance.js [minutes] [-v]`: a greedy bot plays N minutes and prints a milestone timeline |
| `scripts/shot.js` | Electron screenshot harness (uses Rifthold's electron): `electron scripts/shot.js out.png "<js>" <waitMs>` |

## How Rifthold systems were mapped
- **Realms, chains and boss phases**: copied stats. The realm `power` multiplier stands in for Rifthold's realm difficulty.
- **Difficulty 1–15**: turned into a formula (`tierMods`) so tiers can go past 15 later. Loot grows ×1.16 per tier and HP ×1.29.
- **Decisions** (each with a `safeIndex`): became **Opportunities**. They have a 14 s real-time timer and resolve to the safe choice if ignored (Scrying Pool / Seasoned Instinct switch that to the best choice).
- **Fatigue**: became **stamina**. Each run costs stamina, and anyone not on a run recovers it while working a camp job (Melvor-style skills: Foraging, Smithing, Alchemy, Scholarship). Rest doubles recovery.
- **Potions with auto-use thresholds**: Melvor-style "food". Alchemists brew to stock targets and parties carry a capped amount per run.
- **Streak diminishing returns**: removed. **Realm mastery** rewards farming instead, and **Rift Resonance** rewards running different chains at once.
- **Bestiary completion bonuses**: per-species kill milestones (+1/+2/+3% loot), kept through a collapse.
- **Party wipe**: keeps half the loot and pauses the party (Field Medic project = auto-resume at −1 tier).
- **Offline time**: becomes **Time Shards** (1/s, capped at 12 h). Speeds 2×/3×/5×/10× burn 1/2/4/9 shards per real second.

## Visuals ported from Rifthold (`js/anim.js`)
- 1px black colonist outline (`skin-manager._addOutline`), done by stamping a silhouette so it also works over file://. Elites get the same outline in their affix colour.
- Expedition animation composer (`ui-arcane._composeEntityAnim`): priority one-shots (death 100 > enrage 60 > crit 50 > attack/cast 40 > dodge 30 > block 25 > recoil 20), Swing/Stab/DrawAndShoot attack motions (from each enemy's `attackAnim`), projectiles and melee slashes released 45% into the motion, hits landing on impact.
- Locomotion: eased party glide, walk sway driven by distance travelled, footstep bob, travel lean, idle weight-shift, breathing (deeper below 30% HP).
- Particles: campfire embers + smoke + flame sway (renderer.js), candle wisps, gain motes (+ / • / ○), block sparks, death puffs, forge sparks / cauldron bubbles in the camp scene.

## Riftbreakers port (Dec 2026)
`scripts/import-content.mjs` generates `js/content.js` from Riftbreakers (classes, 249 abilities, enemy jobs, realm encounters/looks/events, 34 relics, 10 elite affixes, 241 items, tile materials) and Rifthold (realm chains, loot, multi-phase bosses). Re-run it after changing either game.
- **Classes** (`js/classes.js`): 10 Tier 1 classes promote at Lv 15 into two Tier 2 classes. Skill points come at 1 per 2 levels and are spent on the learnable trees (ranks I–III, using Riftbreakers' rank rules). Auto-spend follows the class's builds. Each character has one reaction, one support and one movement slot. Stats are Riftbreakers' base stats plus idle growth per level (+7% HP, +6% ATK/MAT, +5% DEF/MDF).
- **Combat** (`js/combat.js`): a gauge-based auto battle that interprets Riftbreakers' ability fields directly. It covers statuses, reactions/triggers, supports, summons, corpses, charge times, splash and reflect. Rows replace the grid: "adjacent" means same-row neighbours, aoe 1 is the target plus its neighbours, aoe 2 is everyone. Movement skills fire their effect at the start of each fight.
- **Realms**: all 22 Rifthold realms across 8 chains, each chain gated by the previous chain's boss. Enemy rosters come from Riftbreakers' realm encounters (normal/elite/boss) with named per-enemy sprites (`assets/entities/enemy_*.png`). Bosses use Rifthold's multi-phase sprites plus Riftbreakers boss adds. Lanes use the Riftbreakers realm `look` (weighted material mixes with tints).
- **Items**: instances with enchant levels from +0 to +10. Commons and uncommons can be crafted (4 tiers by item power); rares and legendaries only drop. Salvage returns materials, and items can grant skills.
- **Relics**: 2 slots per company (3 with the Relic Rack project). They drop from bosses, elites and chests. Shop discounts apply to Forge and Tavern gold costs.
- **Rift Pressure I–VI**: Riftbreakers' Rift Tiers, set per company. Beating a boss at your highest pressure opens the next level.
- **Opportunities**: the 44 Riftbreakers realm events plus 3 generic ones. The safe and best choices are worked out automatically.
- **Bars** (`js/bars.js`): ported from Rifthold's bar-fx/stat-bar: a dithered sheen and a white ghost that recedes after damage.

## Pacing (bot, 2 h, greedy play)
Post-port bot (greedy): first boss about 20–25 min, Collapse at about 40 min, Abyss at about 40 min, Kingdom at about 65 min, all 8 chains at about 100 min, with rising wipes from the Void Pact onward. The bot pushes faster than a person would.
Runs average 35–45 s, about 25–60% of which is combat.

## Known rough edges
- Combat balance has only been checked by the bot. Boss realms (Treant, Colossus) wall the bot for a while, which may be too harsh or just right.
- Gold piles up late in a run. It needs more sinks (building levels past 20, rerollable gear affixes, tavern contracts).
- Tomes pile up, and Read Tome is the only real use for them.
- Only one opportunity per run, and the 5 opportunity types repeat quickly.
- Multiple alchemists can race for the same potion (harmless overshoot).
- The UI re-renders non-lane tabs every 400 ms, so hovering a tooltip can flicker in rare cases.
- No audio yet (Rifthold has a sound manifest that could be ported).

## Backlog / expansion ideas
**Content**
- Shadow, Void Pact, Chaos and Kingdom chains (sprites already exist in the skin; enemies and bosses are in Rifthold's config).
- Rifthold puzzles, NPC encounters and traps as more Opportunity types (they already have safe defaults).
- Realm events (Crystal Surge…) as rotating global modifiers, a "weather report" for the rift.
- Mutators as per-party toggles (Blood Moon: +50% enemy damage, +50% rare loot).
- War beasts and pack animals as a party slot (pack animal = +potion carry, war beast = extra attacker).

**Systems**
- Gambit-style party tactics scripts (e.g. "if a boss is present, Mender holds Ward", "use tonic below 50% HP"). This is the Paperclips-like automation the second prestige layer could unlock.
- A second prestige layer ("Sever the Anchor") that resets Rift Shards for a meta-currency, as in Paperclips' phase shifts.
- Gear affixes, upgrading (+1…+10, Melvor-style) and a salvage loop.
- Character traits from Rifthold (Brave, Lazy…) as recruit rolls. Rerolling recruits at the Tavern costs gold.
- Synergies (friend/rival bonuses) from Rifthold's social system, built up by being in the same party.
- Mastery pool checkpoints (Melvor): spend pooled mastery XP for realm-wide bonuses.
- Achievements and stats screen, plus a gold-per-hour graph.
- Forecast (Rifthold's `expedition-forecast.js` idea): run 50 silent sims to show the party's win chance before switching realm or tier.

**Visuals**
- A larger "watch" view: click a lane to open a 2× fullscreen diorama with the full combat log.
- Walking animation frames (the current bob uses one frame), and boss intro cards.
- Day/night tint and realm weather on lanes.
- Camp scene grows with building levels (more beds, tents, carts).

## Audio (`js/sound.js`)
A port of Riftbreakers' sound manager (which itself follows Rifthold's), using the same `audio/` files (copied from Riftbreakers).
- **Music:** each realm's `expedition_<realm>` track plays for the most visible company. A track change is held back about 3.5 s so scrolling doesn't thrash between tracks. With nobody out, a season theme rotates every 20 game minutes. All tracks crossfade over 2 s, and the music bus is trimmed by −10 dB.
- **SFX:** effect names and gains follow Riftbreakers' `sound-manifest.js`, plus idle cues (coins, glint, build, project, rare_find). Each sound gets a random pitch spread, a 200 ms cooldown per name and an 8-voice cap.
  - Battle sounds (mapped like Riftbreakers' `battleEventSound`) only play for lanes on screen.
  - Global moments (rare items, relics, boss kills, wipes, level-ups, promotions, new realms and projects, glints, Opportunities) play from anywhere.
- **Over `file://`,** `fetch()` is blocked, so it falls back to `<audio>` elements with the same behaviour (pitch via playbackRate).
- **Settings:** Music/SFX sliders and mute (also 🔊 in the sidebar and mobile bar).
- **Adding a sound:** add a `.ogg` and an `SFX`/`MUSIC` entry in `js/sound.js`. Missing files are skipped quietly. `battle_boss`, `battle_won` and `battle_lost` would be natural additions (Riftbreakers wires those names too).
