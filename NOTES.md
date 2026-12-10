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
| `scripts/check-goals.js` | `node scripts/check-goals.js`: fuzzes random states to check every project's `need()` hint agrees with its `trigger()` |
| `scripts/delve.js` | `node scripts/delve.js [level]`: a 3-person company at that level dives the Deep Delve twice and prints floors, marks and seconds per floor |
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
- Terrain edge dithering (renderer.js `_generateDitherMasks` / `_getDitherTile` / `_drawTerrainDither`), in `render.js` `terrainLayer`:
  - Where a camp tile borders a different terrain (grass/dirt), the neighbour's sprite bleeds over the seam through a 4×4 Bayer mask, about half the pixels at the edge, fading out 30% of a tile in (Rifthold's 'normal' depth).
  - Masks are 16×16, so the dots sit on the art's own pixel grid.
  - The grid is baked once per size into an offscreen canvas and blitted at scale. Plain tiles show until the sprites load.
  - Used by the Camp tab scene and the lane's at-camp scene.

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
- A larger "watch" view: click a lane to open a 2× fullscreen diorama with the full combat log.
- Done in Dec 2026: mutators (Blood Moon, Glass Road), bonds (the synergy idea), mastery perks (the checkpoint idea, as fixed milestones rather than a spendable pool).

**Decided against**
- Walking animation frames: the current single-frame bob reads fine.

**Other ideas**
- Teach the balance bot to use beasts, tactics, contracts, rerolls, builds, the Delve and bounties. `scripts/delve.js` covers Delve pacing for now.
- Show the top Next steps goal in the mobile top bar (on phones the card is only visible with the sidebar open).
- Bot runs of the same code vary a lot (lifetime gold at 3 h ranged 1.2M–9M in Dec 2026 checks). Compare several runs before trusting a balance change.
- Done in Dec 2026: two Opportunities per run (mastery 50), potion thresholds (company Supplies).

## New-player guidance (Dec 2026)
- **Next steps card** (sidebar, `goalsHtml` in ui.js, `goals(s)` in sim.js). It shows up to three suggestions in this order:
  1. a defeated company that won't resume by itself (no Field Medic yet)
  2. up to two things you can do now (an affordable project, or a first building)
  3. the next realm to discover
  4. things you're saving up for, with the scarcest resource shown, e.g. "11/15 Wood"
  5. buildings and projects still to discover

  Clicking one opens its tab. The card turns itself off after the first collapse, and `settings.goals` (true / false / unset) can override that from Settings or the ✕ button.
- **Project hints** (`PROJECT_HINTS` in data.js): each project has a `hint` and a `need(s)` returning `[current, target]`. They feed the card and the Projects tab's **On the horizon** teasers (`projectTeasers`, in PROJECTS order, one per distinct hint). `need` repeats the `trigger` logic, so run `node scripts/check-goals.js` after changing either.
- `buildingRevealed(s, k)` in sim.js is now the one place that decides whether the Camp lists a building.
- **Event log:** keeps 300 entries (was 60). It has filter chips (All / Story / Finds / Projects / Danger / Notices, saved in `settings.logFilter`) and a full view (⤢ or L) with game-time ages.
  - *Notices* are the last 100 toasts. They're kept in memory only, not saved, and left out of All so routine confirmations don't bury the story.
- **Keyboard** (`onKey` in ui.js):
  - 1–9 and 0 switch to the visible tabs in order
  - G grabs the current glint
  - L opens the log
  - Esc closes any window that has a Close button (so not the class picker)
  - ? lists the shortcuts

  Keys do nothing while typing in a field or while a window is open.
- **Codex glossary** (folded by default): stats, currencies, encounter types and terms. It's built from the same strings as the tooltips (`STAT_HELP`, `NODE_TIP`, `RES_DESC`, `SHARD_DESC`, …). Rift Shards, Anchor Echoes and Rift Pressure only appear once reached.
- **Wording:** the class picker now explains Time Shards up front. Lane buttons read "📊 Forecast" and "✦ Relics n/m". Player-facing "Riftbreakers" mentions are gone (code comments keep them).
- Not done yet: on phones the card lives in the slide-out sidebar, so it's only visible with the menu open.

## Builds, mastery perks and the mastery collapse term (Dec 2026)
- **Build choice.** Every class has two named builds (from Riftbreakers). The Roster card has a Build dropdown per class the adventurer holds, base and promoted.
  - The pick is stored in `c.build[job]`. `K.buildOf` falls back to the first build.
  - Changing it calls `K.respec`, which refunds every skill point and re-spends them along the new plan.
  - It's free below Lv 10, then costs `25 × Lv^1.6` gold (`D.respecCost`), which also gives late gold a use.
  - Kept adventurers keep their picks through a collapse (`rebuildRun` respecs them).
  - The old `delete c.builds` migration in `hydrate` is for an older, unrelated field and is left alone.
- **Mastery perks** (`D.MASTERY_PERKS`, per realm, kept forever with mastery):

  | Mastery | Perk | Effect |
  |---|---|---|
  | 10 | Trailwise | +1 chest |
  | 25 | Hunting Grounds | at least one elite per run |
  | 50 | Second Sight | up to 2 Opportunities |
  | 75 | Old Haunts | −25% stamina cost |
  | 99 | Realm Master | +25% loot |

  `buildNodes` takes the perks as an argument, and `masteryPerk(s, realm, key)` is the check. Reaching one logs a ★ story line, and that includes buying it with Realm Lore tomes. The Codex shows a ★n count, and its tooltip lists every perk.
- **Collapse value** now adds 0.25 per realm mastery level above 1, summed over all realms (`MASTERY_VALUE`). Mastery survives collapses, so collapse value keeps growing slowly instead of capping out once every realm is at its tier limit.
  - The Collapse tab shows how far the value is from your best.
  - Bot check: about 150 shards' worth by 3 h, vs 124 before.

## The Deep Delve, empowered relics and relic sets (Dec 2026)
Why: collapse value and most rewards had a ceiling. The Delve is endless, and its deepest floor feeds collapse value.
- **Unlock:** after the first collapse. A company's ⛏ Delve button sets `p.mode = 'delve'`. Only one company may delve at a time, and it dives again after resting, like a realm loop.
- **A dive is a normal run with `run.delve = { floor }`:**
  - `startRun(s, p, cost, over)` takes the realm, tier and nodes for the floor.
  - At the end of a floor's nodes, `nextFloor` banks the loot (so a reload loses nothing), heals 10% (+10% per Bedroll Camps level, and knocked-out members get up) and builds the next floor.
  - `wipe` and Retreat call `endDelve`, which keeps all loot and sends the company to rest. It doesn't count as defeated.
  - Dives skip `completeRun`, so they never add realm clears or mastery.
- **Floors:**
  - Floor F uses a realm cleared *this run* (`delvePool`), moving on every 5 floors. Every 10th floor is a boss realm's lair.
  - `delveTier` picks a fractional tier so enemy HP is `0.5 × 1.12^(F−1)` whatever the realm.
  - A floor is combat, then a chest (or a 15% Opportunity), then combat, or an elite on every 5th floor. There's no Rift Pressure in the Delve.
  - Pacing from `scripts/delve.js`: about 17 s a floor (31 s on boss floors). Lv 20 / 30 / 45 companies reach about floor 18 / 27 / 31.
- **Delve Marks** (`persist.delve`, never reset):
  - Reaching a floor for the first time ever pays `1 + floor(F/10)`.
  - Marks buy upgrades (`DELVE_UPGRADES`: Lantern loot, Bedroll heal, Pitons start depth, Satchel potion carry) and caches (a rare or legendary item at your current act).
  - They also pay for empowering relics.
- **Collapse value** adds 2 per deepest floor (`DELVE.value`).
- **Empowered relics** (`persist.relicLv`, kept forever, 0–3):
  - Stat, XP, gold and discount bonuses grow +50% per level, and helpful battle-start statuses last a turn longer.
  - Downsides don't grow.
  - 11 trigger-only or passive relics can't be empowered (`relicEmpowerable`).
  - It's all applied in `relicInfo` and `discount`.
- **Relic sets** (`RELIC_SETS`, every relic is in exactly one): Warpath, Bulwark, Fortune, Lifeblood and Arcana. Carrying 2 or 3 of a set on a company adds its bonus in `relicInfo`. The relic modal shows each relic's set and the active bonuses, and the Delve tab lists every set.
- Achievements: Into the Deep (floor 10), Abyssal Diver (floor 50), Polished to a Shine (a relic at level 3), Matched Set (3 of one set).
- Untuned: mark prices and set bonus sizes are first guesses. The balance bot doesn't delve, so use `scripts/delve.js`.

## Depth and polish pass (Dec 2026)
- **Bounty Board** (project `p_bounty_board`, after 30 runs; shown in the Market):
  - It offers 3 bounties built by `makeBounty`:
    - hunt N foes in a realm
    - clear a realm 3 times at a tier, sometimes one above your best
    - slay a realm's boss
    - clear without drinking a potion
    - reach a Delve floor
  - Progress hooks sit in `onEnemyDeath`, `completeRun` and `nextFloor`. Rewards are paid at once: gold (minutes of current income) and Bounty Seals.
  - The board refreshes every 30 game minutes, or sooner for 3 minutes of income.
  - Seals (`s.seals`, reset by a collapse) buy a crate for a chosen gear slot, 2 tomes, or elixirs.
- **Bonds** (`s.bonds`, keyed `"a-b"`): every run two adventurers finish together counts, and so do 2 Delve floors.
  - Comrades (25) gives +3%, Sworn (80) +6% and Kindred (200) +10% damage and max HP while both march together, capped at +20% (`D.BONDS`).
  - Applied in `makeParty`. A collapse keeps a bond only if both adventurers are kept.
  - Shown on the Roster card.
- **Party mutators** (`D.MUTATORS`, per company, from Rift Pressure III, in the relic window):
  - Blood Moon: +50% enemy damage, +50% item and relic drops.
  - Glass Road: no potions or elixirs, +40% gold.
  - They're snapshotted into the run as `run.enemyAtk`, `run.dropMult`, `run.traitGold` and `run.noPotions`.
- **Supplies & retreat** (party window, `p.supplies`): Health and Mana Potion thresholds, which were fixed at 35% and 20% before. Auto-retreat: after a fight, if the company is below the chosen share of total HP, it leaves with *all* its loot (no clear, no mastery).
  - This is a company setting rather than a per-adventurer tactic, because potions were always drunk company-wide.
  - Not used in the Delve, where falling is free.
- **Trail finds** (`D.TRAIL_FINDS`): about one per run while walking, either realm loot, coins, a Health Potion, or a lure that brings a glint forward. Walking is also 15% faster in Act 1 realms.
  - Bot check: walking is still about 38% of party time. Finds fill it rather than shorten it.
- **Opportunities:**
  - Three event chains (`strange_map`, `injured_fox`, `smugglers_crate`). A choice with `follow` plants its `chain` follow-up 2 or 3 nodes later in the same run.
  - **Standing answers**: "Always answer … with" on any prompt, stored in `settings.oppAlways`. Matching events resolve at once without slowing the game. They're listed and can be cleared in Settings.
- **Weather Vane** (building, revealed by 5 runite): click the weather in the sidebar to shift to the next weather or hold this one longer. It costs about 4 minutes of income and has a 10-minute game-time cooldown (`D.VANE`).
- **Late glints** (after the first collapse): Relic Glint rolls a boss-grade relic. Echo Glint adds +1% collapse value for the run, stacking (`s.echoGlints`).
- **QoL:**
  - Number notation (short or scientific, `U.setNotation`) and an autosave interval in Settings.
  - Forge sort: slot, rarity, power or newest.
  - The gear picker shows stat changes against the equipped item.
  - A one-time touch hint about press-and-hold.
  - A **While you were away** summary when you come back to a tab that was hidden 3+ minutes and kept playing. It's merged into Welcome back when the gap also became Time Shards.


Text uses one composed family, `'RR'` (`css/style.css`): Pixelify Sans for letters, and **Departure Mono** for digits and `+ % − ×` through `unicode-range`. Departure Mono is monospaced, so counters don't jitter as they tick, and 5/S and 2/Z don't look alike. VT323 is gone.
- The digit face must be declared *after* the Pixelify face. When faces overlap, the browser uses the last one that covers a character.
- Commas, periods and hyphens stay in Pixelify. Taking them from the monospaced font spaced out sentence punctuation.
- Canvas text (`js/render.js`, `js/anim.js`) names `'RR'` too, so lane damage numbers match.
- Departure Mono is pixel-perfect at multiples of 11px. Both fonts are OFL, with licenses in `fonts/*-LICENSE.txt` and credits in Settings → Credits.

## Audio (`js/sound.js`)
A port of Riftbreakers' sound manager (which itself follows Rifthold's), using the same `audio/` files (copied from Riftbreakers).
- **Music:** each realm's `expedition_<realm>` track plays for the most visible company. A track change is held back about 3.5 s so scrolling doesn't thrash between tracks. With nobody out, a season theme rotates every 20 game minutes. All tracks crossfade over 2 s, and the music bus is trimmed by −10 dB.
- **SFX:** effect names and gains follow Riftbreakers' `sound-manifest.js`, plus idle cues (coins, glint, build, project, rare_find). Each sound gets a random pitch spread, a 200 ms cooldown per name and an 8-voice cap.
  - Battle sounds (mapped like Riftbreakers' `battleEventSound`) only play for lanes on screen.
  - Global moments (rare items, relics, boss kills, wipes, level-ups, promotions, new realms and projects, glints, Opportunities) play from anywhere.
- **Over `file://`,** `fetch()` is blocked, so it falls back to `<audio>` elements with the same behaviour (pitch via playbackRate).
- **Settings:** Music/SFX sliders and mute (also 🔊 in the sidebar and mobile bar).
- **Adding a sound:** add a `.ogg` and an `SFX`/`MUSIC` entry in `js/sound.js`. Missing files are skipped quietly. `battle_boss`, `battle_won` and `battle_lost` would be natural additions (Riftbreakers wires those names too).
