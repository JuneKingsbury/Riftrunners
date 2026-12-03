# Riftrunners: design notes & backlog

An incremental / semi-idle spin-off of Rifthold's expedition system.
Open `index.html` to play (add `?dev` for dev tools). If your browser blocks the
pixel fonts over `file://`, run `python3 -m http.server` in this folder and open
http://localhost:8000.

## Files
| File | What it holds |
|---|---|
| `js/data.js` | All tuning data: realms, enemies and bosses (ported from Rifthold), roles, abilities, gear, buildings, projects, opportunities, glints, collapse tree, plus the expansion tables (gear affixes, traits, contracts, weather, beasts, camp sections, achievements) |
| `js/lore.js` | Codex realm descriptions: each realm's Story text from Rifthold (`locale/en.json`, `story_milestone.realm_*`), plus the post-boss epilogue |
| `js/itemsprites.js` | Fallback icon/worn sprites for items without their own art (borrowed from a similar item of the same slot and type) |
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
- **Classes** (`js/classes.js`): 10 Tier 1 classes promote at Lv 15 into two Tier 2 classes. Skill points come at 1 per 2 levels and are spent on the learnable trees (ranks I–III, using Riftbreakers' rank rules). Skill points are always spent automatically along each class's first (default) build; there is no build or skill choice, only the promotion. Each character has one reaction, one support and one movement slot, filled automatically. Stats are Riftbreakers' base stats plus idle growth per level (+7% HP, +6% ATK/MAT, +5% DEF/MDF).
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

## Expansion (Nov 2026)
- **Gear affixes** (`GEAR_AFFIXES`): dropped and crafted items roll 0–3 bonus lines by rarity (stats, % loot, % XP), scaled by realm act or recipe tier, and scaled by enchanting. Items are named after their strongest affix ("Iron Sword of Might"). At the Forge (or from a Roster gear slot): 🎲 reroll affixes for gold (gets pricier each time) and ✎ Inscribe one extra line for 2 tomes.
- **Gold sinks**: Market buying (about 4× the sell price), **Tavern Contracts** in the Market (10-minute boons priced from recent income), applicant rerolls, affix rerolls, beasts and camp works.
- **Tome uses**: Read (XP), **Insight** (+1 skill point, costs 3, 5, 7… tomes), Inscribe (gear affix), **Realm Lore** in the Codex (+1 mastery level for 2 tomes).
- **Recruit traits** (`TRAITS`): each class at the Tavern has a pre-rolled applicant (name, race, trait). Traits are kept through a collapse, and New applicants costs gold.
- **Forecast** (📊 on each lane): `sim.forecast` runs silent runs on a JSON copy of the state, about 6 ms per 30 runs, and shows win %, gold per run and gold per hour (not counting rest) for nearby tiers.
- **Opportunities**: 11 new generic ones: puzzles (party skill checks: mind / nimble / stout, with the success % shown), NPC encounters and trap rooms. Realm events are now 50% of the mix.
- **Rift Weather** (`WEATHER`): rotates every 10–15 game minutes, with the next one shown in the sidebar. Some are global and some are limited to certain chains. Lanes get a tint, particles, fog and lightning, plus a **day/night cycle** (`DAY_LENGTH`, visual only).
- **Beasts** (after the first Collapse, kept for good in `persist.beasts`): one pack animal (potion carry, loot, walk speed; it trails the company on the lane) and one war beast per company. A war beast is a permanent summon that scales with the company's level and keeps its wounds between fights. Tame and train them in the Camp's Beast Pen, and assign them from the lane's Beasts button.
- **Tactics** (Battle Plans project, after the first boss): up to 5 if-then rules per adventurer (`TACTIC_WHEN`/`TACTIC_DO` in combat.js). They're checked before the normal AI scoring, and focus rules retarget the chosen skill.
- **Achievements & Stats tab**: 30 achievements (each +1% loot forever), lifetime counters in `persist.life`, and a gold-per-hour SVG chart (one sample per game minute) with a table view.
- **Boss title cards**: a `bossIntro` fx slides in a band with the boss sprite, name and phase count.
- **Camp works** (`CAMP_SECTIONS`): each station gets gravel → floors → walls (+5% job speed per step, Bunks +8% rest recovery). They're drawn in the camp scene and reset with a collapse.
- **QoL**: Forge recipe tiers can be collapsed, the Tavern sits below Adventurers, and you can enchant/reroll/inscribe from the Roster gear picker. On touch, tooltips are pinned to the tapped element for 6 s: info chips show on tap, buttons on press-and-hold.

## Collapse tree: the Rift Scar (Dec 2026)
`COLLAPSE_UPGRADES` is now a radial tree drawn as an SVG in the Collapse tab. Old upgrade keys are unchanged, so saves carry over.
- **Branches**: one per chain, radiating from the Breach. Ring 1 is open from the first collapse, ring 2 needs its ring 1 parent. The Unraveling branch wakes once the Kingdom boss is slain.
- **Keystones** (ring 3, ◆): rule-changers with a downside, opened by slaying that chain's boss in any run (bestiary). The Frontier has no boss, so it opens at Wild Frontiers mastery 10. Only one keystone is attuned at a time (`persist.keystone`), and you can switch once per run (`s.keystoneSwapped`) so a keystone can't be dropped right before its downside bites.
- **Bridges**: one between each pair of neighbouring branches, needing a ring 2 node from each side.
- **Resonance**: each branch with all regular nodes maxed gives +3% loot and damage.
- Effects of the new nodes live in `treeMods()` in state.js and are folded into `mods()`.
- Dev tools (Settings and Collapse tab, `?dev`): unlock Collapse, +20/+100/+1000 Rift Shards, open all keystones, max tree, refund tree, reset keystone swap, force collapse.

## Collapse expansion & Sever the Anchor (Dec 2026)
Why: the whole Scar cost 996 shards and collapse value topped out around 900, so collapsing stopped paying once the tree was full. These additions raise that ceiling and add a second reset layer above it.
- **Pressure in collapse value**: each realm's depth grows 15% per Rift Pressure level it was cleared at (`realmStats.maxPressure`), shown as its own line in the value tooltip.
- **Collapse milestones** (`COLLAPSE_MILESTONES`, read from `persist.collapses`): 2 Tavern Sign, 3 keep one relic (picked in the collapse modal), 5 camp works keep gravel, 8 Quartermaster's Ledger (an auto-buy toggle in the Projects tab, `settings.ledger`), 12 start with a Forge and an Alchemy Lab, 20 two keystone switches per run (`s.keystoneSwaps`).
- **Deep nodes** (`d_*`, ring 4, hexagons): one per branch past the keystone. They need the keystone owned, have no cap, and each level costs `30 × 1.25^l`. Resonance ignores them. `d_chaos` raises collapse value, `d_void_pact` raises the Time Shard cap, and the rest live in `treeMods()`.
- **Rift Challenges** (`CHALLENGES`): you enter one by collapsing, even with 0 shard gain. `s.challenge` holds the run's restriction. Slaying the goal chain's boss calls `completeChallenge`, which lifts the restriction and records `persist.challenges[k]`, whose reward lasts forever. Restrictions and rewards both go through `metaMods()` in state.js. Lone Banner also caps `maxParties`, and Closed Market blocks `sell`/`buy` and the merchant.
- **Sever the Anchor** (second layer): it unlocks after the Unraveling boss and ≥600 shards earned since the last sever (`persist.anchorShards`). Older saves count all lifetime shards toward it.
  - Pays `3 × √(shards ÷ 100)` Anchor Echoes.
  - Wipes the Scar, shards, best value and keystones, then starts a new run through `rebuildRun()`, which it shares with collapse. Keeps milestones, challenges, mastery, bestiary, beasts, achievements and Time Shards.
  - **Anchor Sites** (`ANCHOR_SITES`): every sever drops the anchor in a conquered chain other than the current one. The site gives a boon everywhere, and +50% loot and mastery XP in its realms. The site you leave becomes an **Old Anchorage** (`persist.sites`) with a small permanent bonus, so rotating sites pays.
  - **Keepsake**: one regular or bridge node survives at its level. **Freefall**: the next 3 collapses pay double shards. The **Anchor Chronicle** logs past severs.
  - **Echo upgrades** (`ANCHOR_UPGRADES`, `persist.anchor`): Shard Echo, Innate Tactics, Scar Memory, Rift Depths (max tier 15 → 30 through `S.maxTier`), Echo Veterans (+1 kept adventurer, Tier 2 class kept), Anchor Resonance, Twin Keystone (`persist.keystone2`), Fourth Company, and Self-Collapsing Rift (auto-collapse in `main.js` when value beats best by a set %, never during a challenge).
- Achievements: Self-Imposed, No Excuses, Cut Loose, Driftwalker.
- Dev (Collapse tab): +10 Deep levels, +5 collapses, complete the active challenge, unlock Sever, +5 echoes.
- Untuned: echo prices, site boons and challenge goals are first guesses, and the bot doesn't use any of these systems yet. Sever keeps the bestiary on purpose (decided Dec 2026), so keystones reopen at once and the re-climb goes fast. It also keeps realm mastery. That hasn't been decided yet, and mastery is the lever to pull if Sever feels too soft.

## Known rough edges
- Combat balance has only been checked by the bot. Boss realms (Treant, Colossus) wall the bot for a while, which may be too harsh or just right. The bot doesn't use the expansion systems (beasts, tactics, contracts, rerolls) yet.
- Late-game gold now has sinks, but their prices are first guesses.
- Only one opportunity per run.
- Multiple alchemists can race for the same potion (harmless overshoot).
- The UI re-renders non-lane tabs every 400 ms, so hovering a tooltip can flicker in rare cases.
- Some fallback worn sprites are loose matches: orb/focus implements use a lantern, banners use a drum, and four book/bead implements draw nothing. Boots and trinkets are never drawn on characters.

## Backlog / expansion ideas
**Maybe later** (deferred, Nov 2026)
- Mutators as per-party toggles (Blood Moon: +50% enemy damage, +50% rare loot).
- Synergies (friend/rival bonuses) from Rifthold's social system, built up by being in the same party.
- Mastery pool checkpoints (Melvor): spend pooled mastery XP for realm-wide bonuses.
- A larger "watch" view: click a lane to open a 2× fullscreen diorama with the full combat log.

**Decided against**
- Walking animation frames: the current single-frame bob reads fine.

**Other ideas**
- More than one opportunity per run at higher tiers.
- Potion thresholds as tactics ("drink below 50%").
- Teach the balance bot to use beasts, tactics, contracts and rerolls.

## Audio (`js/sound.js`)
A port of Riftbreakers' sound manager (which itself follows Rifthold's), using the same `audio/` files (copied from Riftbreakers).
- **Music:** each realm's `expedition_<realm>` track plays for the most visible company. A track change is held back about 3.5 s so scrolling doesn't thrash between tracks. With nobody out, a season theme rotates every 20 game minutes. All tracks crossfade over 2 s, and the music bus is trimmed by −10 dB.
- **SFX:** effect names and gains follow Riftbreakers' `sound-manifest.js`, plus idle cues (coins, glint, build, project, rare_find). Each sound gets a random pitch spread, a 200 ms cooldown per name and an 8-voice cap.
  - Battle sounds (mapped like Riftbreakers' `battleEventSound`) only play for lanes on screen.
  - Global moments (rare items, relics, boss kills, wipes, level-ups, promotions, new realms and projects, glints, Opportunities) play from anywhere.
- **Over `file://`,** `fetch()` is blocked, so it falls back to `<audio>` elements with the same behaviour (pitch via playbackRate).
- **Settings:** Music/SFX sliders and mute (also 🔊 in the sidebar and mobile bar).
- **Adding a sound:** add a `.ogg` and an `SFX`/`MUSIC` entry in `js/sound.js`. Missing files are skipped quietly. `battle_boss`, `battle_won` and `battle_lost` would be natural additions (Riftbreakers wires those names too).
