# Moment animations, PR 1: plain moves and captures

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Every live move leaves a small trace and every capture breaks the victim into the mood's own debris with a ring of floor light, without ever delaying play.

**Architecture:** A new pure `src/moments.ts` classifies a chess.js `Move`, plans what to emit per motion level, and runs the "newest wins, shed the small stuff" budget. `fx.ts` gains one hook that flashes floor cells for a short time. `particles.ts` and `air.ts` gain per-mood debris kinds that are launched outward from a ring around a square. `store.ts` makes one call per live move and starts effects when the piece lands.

**Tech Stack:** TypeScript (strict), React 19, Vite, chess.js 1.4, PixiJS 8. No new dependencies.

**Spec:** `docs/superpowers/specs/2026-12-09-moment-animations-design.md` (this is PR 1 of its four; the others get their own plans after this lands, because they build on the hook shapes made here). Also read `docs/look-and-feel.md` and `docs/superpowers/specs/2026-12-09-ambiance-design.md`.

## Global Constraints

- Work on a branch from `main` (suggested: `moment-moves-captures`) and open a PR into `main`. One change per PR. Don't mix refactors into it, except the small `animateMove` extraction in Task 6.
- No new dependencies. Don't edit `public/stockfish.asm.js`, `package-lock.json` or `src/firebase-config.ts`. Don't touch `firestore.rules` or Firebase.
- Match the surrounding style: 2 spaces, single quotes, semicolons, compact code, comments that explain why. Don't reformat lines you didn't change.
- Every particle is a glyph, and all glyphs and kinds live in `src/particles.ts` and nowhere else.
- Every effect has a setting, respects Full / Lite / Minimal, and goes through `mo()` so reduced motion turns it off. Minimal and reduced motion never download the effects layer.
- Particles draw under the DOM pieces. Nothing in this PR changes that, and nothing hides a piece, legal-move marker, capture bracket, highlight or coordinate.
- Effects never delay a move, a clock or a dialog. They start when the piece lands.
- Animation styles and the pack format (`src/packs.ts`) are untouched.
- Commit messages: an imperative sentence, no `feat:` prefix, no trailing period. End them with the co-author line your session requires.
- Keep the README current. Writing style: plain, short sentences; UI paths in bold (**Settings › Motion**).
- There is no test suite and no linter, and none is added. "Checks" below are throwaway scripts kept **outside the repo** (for example in `$TMPDIR`), run with `npx --yes tsx <script>` after `npm ci`. They are not committed. The required CI check is `npm run build`.

## Review Focus

Inputs the spec implies but a straight read would miss, most likely first. Each has a check in the task that owns it.

1. **En passant:** the victim is not on the landing square. Debris must come from the victim's square (Task 2 check).
2. **Fast play:** a new move arrives before the old move's effects have started or finished. The old landing timer must be cancelled and its flashes cut, and the budget must shed the smallest first (Task 3 check, Task 6 manual).
3. **Moves that are not live:** review stepping, the animation-style picker's replay, taking a move back, and a resync of a finished online game must play nothing (Task 6 manual).
4. **Flipped board** (Pass & play auto-flip, or playing Black): rings and debris appear on the right squares, and a ring still running when the board turns follows its squares (Task 5 and 6 manual).
5. **Effects layer off, or lighting off:** with **Stepped lighting** off but drifting air on, debris plays and floor flashes don't; with the layer not running nothing plays and nothing throws (Task 6 manual).

## File structure

- Create `src/moments.ts`: pure TypeScript, no Pixi, no DOM. Classification, the per-level plan, `ring`, `flashLevel` and the budget.
- Modify `src/settings.ts`: the `momentfx` switch.
- Modify `src/particles.ts` and `src/air.ts`: burst kinds, per-mood `debris`, and the `radial` launch.
- Modify `src/fx.ts`: the `flash` hook, burst scaling and gating by adaptive quality.
- Modify `src/store.ts`: the call sites, timers, wrappers.
- Modify `README.md`, `docs/look-and-feel.md`.

---

### Task 1: The `momentfx` switch

**Files:**
- Modify: `src/settings.ts` (the `SETTINGS` list near `capfx`, and `PRESETS.minimal`)

**Interfaces:**
- Produces: setting key `momentfx` (a flag, default on), read in the store as `mo('momentfx')`. Also a `FlagKey`.

- [ ] **Step 1: Add the setting** `{ sec: 'motion', k: 'momentfx', t: 'Move, capture and check effects', d: true }` after the `capfx` line, with a comment saying it covers the debris and floor flashes of `src/moments.ts` and that the other switches keep their meaning.
- [ ] **Step 2: Add `momentfx: false` to `PRESETS.minimal`.** Don't add it to `lite`: Lite follows the motion level instead (Task 2).
- [ ] **Step 3: Verify.** Run `npm run build` (expect no errors). Run `npm run dev`, open **Settings › Motion**, confirm the new switch is listed and on, press **Minimal**, confirm it turns off, press **Full**, confirm it turns on. An old saved setting must still load (reload the page).
- [ ] **Step 4: Commit** `Add a switch for the move, capture and check effects`.

### Task 2: Classifying a move and planning its effects

**Files:**
- Create: `src/moments.ts`
- Check script (not committed): `$TMPDIR/check-moments.ts`

**Interfaces:**
- Consumes: `Level`, `BRIGHT`, `DIM` and `FILES` from `src/lighting.ts`; chess.js `Move`, `Square`, `Color`, `PieceSymbol` (types only).
- Produces, all exported from `src/moments.ts`:
  - `type Tier = 'lively' | 'gentle' | 'lite'`
  - `tierOf(o: { lively: boolean; lite: boolean }): Tier` (lite wins over lively, as in `air.ts`)
  - `interface Moment { id: number; kind: 'move' | 'capture'; rank: number; color: Color; from: Square; to: Square; at: Square; victim?: PieceSymbol }` where `at` is where the victim stood (equals `to`, except en passant)
  - `momentOf(m: Move): Moment`
  - `ring(sq: Square, r: number): Square[]`: on-board squares at king distance exactly `r`
  - `interface Plan { dust: { sq: Square; n: number } | null; puff: { sq: Square; n: number } | null; debris: { sq: Square; n: number } | null; flashes: { sq: Square; peak: Level; delay: number; ms: number }[]; gust: { sq: Square; strength: number; ms: number } | null; ms: number }`. `ms` is when its last effect ends, counted from landing.
  - `planFor(m: Moment, tier: Tier): Plan`

- [ ] **Step 1: Write the failing check** `check-moments.ts` with these assertions (use chess.js to build real moves; helper `play(...sans)` returns the last `Move`):
  - `momentOf(play('e4'))` has `kind: 'move'`, `rank: 1`, `at` equal to `to`.
  - After `1.e4 a6 2.e5 d5 3.exd6`: the move is en passant; `momentOf` gives `kind: 'capture'`, `victim: 'p'`, `rank: 2`, `to: 'd6'`, `at: 'd5'`.
  - After `1.d4 e5 2.dxe5 Qg5 3.Bxg5`: `victim: 'q'`, `rank: 5`. After `1.e4 e5 2.Nf3 Nc6 3.Bb5 a6 4.Bxc6`: `victim: 'n'`, `rank: 3`. After `1.a4 b5 2.axb5 Bb7 3.Rxa7 Bxg2 4.Rxa8`: `victim: 'r'`, `rank: 4`.
  - `ring('e4', 1).length === 8`, `ring('a1', 1).length === 3`, `ring('a1', 2).length === 5`, and `ring('e4', 1)` doesn't contain `'e4'`.
  - Plain move, lively: `dust` is `{ sq: from, n: 2 }`, `puff` is `{ sq: to, n: 3 }`, `flashes` is the ring of `to` at `peak: 2` (DIM, never higher), `debris` and `gust` are null. Gentle and lite: dust, puff, debris, gust null and `flashes` empty.
  - Queen capture, lively: `debris` is `{ sq: at, n: 14 }`; flashes cover ring 1 at `peak: 3` and ring 2 delayed 120 ms; `gust` is non-null. Gentle: debris `n: 7`, flashes non-empty, `gust` null. Lite: debris `n: 5`, `flashes` empty, `gust` null.
  - En passant capture: `debris.sq === 'd5'`.
  - Pawn capture, lively: debris `n: 3`, ring-1 flashes at `peak: 2`. Minor: debris `n: 6`, ring 1 at `peak: 3`. Rook: debris `n: 9`, rings 1 and 2 at `peak: 3`.
  - `plan.ms >= 1500` when there is debris, else the longest flash `delay + ms`.
- [ ] **Step 2: Run it to see it fail:** `npx --yes tsx $TMPDIR/check-moments.ts`. Expect an import error for `src/moments.ts`.
- [ ] **Step 3: Implement the above in `src/moments.ts`.** Constants at the top, named and commented as starting guesses to tune by eye: `DEBRIS = { p: 3, n: 6, b: 6, r: 9, q: 14 }` (Lively counts), share per tier `{ lively: 1, gentle: .5, lite: 1 / 3 }` applied with `Math.ceil`, ring flash `ms: 300`, second ring `delay: 120`, debris life `1500`, gust `{ strength: 1.2, ms: 1200 }` (queen, Lively only). Rank by what is taken: move 1, pawn 2, knight or bishop 3, rook 4, queen 5. Ring flashes: pawn (Lively and Gentle) ring 1 at DIM; minor ring 1 at BRIGHT; rook rings 1 and 2 at BRIGHT; queen the same as rook plus the gust; Lite none. Ids come from a module counter. The head comment says what the file is and that it knows nothing about Pixi or the DOM.
- [ ] **Step 4: Run the check again.** Expect it to finish with no assertion errors. Run `npm run build`.
- [ ] **Step 5: Commit** `Classify moves and plan their effects per motion level`.

### Task 3: Fading in steps and the fast-play budget

**Files:**
- Modify: `src/moments.ts`
- Check script (not committed): extend `$TMPDIR/check-moments.ts`

**Interfaces:**
- Consumes: `Moment`, `Tier` from Task 2.
- Produces:
  - `flashLevel(peak: Level, base: Level, p: number): Level`: the band of a flash at progress `p` in 0..1. First 35% at `peak`, then one band lower until 70%, then `base`. Never below `base`.
  - `interface Admit { ok: boolean; cut: Moment[]; drop: Moment[] }`
  - `createBudget(): { admit(m: Moment, tier: Tier, now: number, until: number): Admit }`. `now` and `until` are milliseconds on the caller's clock, passed in so the budget is testable. `cut` is every moment still live when the new one is admitted (the caller ends their light effects: newest wins). `drop` is live moments shed to make room (the caller ends them completely). `ok: false` means the new moment itself was shed.

- [ ] **Step 1: Write the failing checks.**
  - `flashLevel(3, 0, .1) === 3`, `(3, 0, .5) === 2`, `(3, 0, .9) === 0`, `(2, 3, .1) === 3` (never below base).
  - Budget limits are 10 Lively, 6 Gentle, 4 Lite, counted in `rank` units. Lively: admit a queen capture (rank 5) at 0 until 2000: `ok`, `cut` empty. Admit a second queen at 100: `ok`, `cut` has the first, `drop` empty (5 + 5 = 10). Admit a plain move (rank 1) at 200: `ok: false` (11 is over, and the plain move is the smallest). Admit a third queen at 300: `ok`, `drop` is exactly the oldest queen (equal rank: the older goes). At 3000 everything has ended: a plain move is admitted with `cut` empty. Lite (limit 4): admit a rook capture (rank 4) at 0: `ok`. Admit a plain move at 100: `ok: false`. A lone queen capture (rank 5, over the limit by itself) is still admitted when nothing is live.
- [ ] **Step 2: Run it and see it fail**, then **Step 3: implement** `flashLevel` and `createBudget`. The budget keeps a list of `{ m, until }`, forgets entries with `until <= now` on every call, and while `sum + m.rank > limit` sheds the lowest-rank entry among the live ones and the new one (ties shed the older); if that is the new one, return `ok: false`. A lone new moment with nothing live is always admitted.
- [ ] **Step 4: Run the check, then `npm run build`.**
- [ ] **Step 5: Commit** `Add the fast-play budget and stepped flash levels`.

### Task 4: Per-mood debris and the launch from a ring

**Files:**
- Modify: `src/particles.ts` (`ParticleKind`, `KINDS`, `MoodMix`, `MOODS`)
- Modify: `src/air.ts` (`spawn`)
- Check script (not committed): `$TMPDIR/check-air.ts`

**Interfaces:**
- Consumes: the registry types as they are today.
- Produces:
  - `ParticleKind.radial?: number`: if set, a particle is born on a ring of this radius (in squares) around the burst point, moving away from the centre (direction = its angle on the ring ± `spread`).
  - New burst kinds, in the registry's `KINDS`: `scuff` (glyphs `dust`, tiny, short life), `puff` (glyphs `splash`, short life), and one debris kind per mood: `emberDebris` (glyphs `ember`), `flakeDebris` (`flake`), `wispDebris` (`wisp`), `sandDebris` (`dust`), `bubbleDebris` (`bubble`). Debris: `radial: .4`, `spread: .35`, life 0.7 to 1.5 s, speed 0.5 to 1.3, alpha .7, drag .8, `lit: true`, no `light` (they must not light the floor), colours copied from that mood's main ambient kind, gravity rising for embers, wisps and bubbles (negative) and falling for flakes and sand (positive). Values are starting guesses.
  - `MoodMix.debris: KindId`, required, set for all five moods: forest `emberDebris`, snowfield `flakeDebris`, crypt `wispDebris`, desert `sandDebris`, sunken `bubbleDebris`.

- [ ] **Step 1: Write the failing check.** With `createAir(seeded rand)`: `air.burst('emberDebris', 3, 3, 20)`, then `air.step(0.016, 0, () => 1)`; assert every particle in `air.particles` lies at distance `.4` (±0.02) from `(3, 3)` and its velocity has a positive dot product with the vector from `(3, 3)` to it. Assert `Object.values(MOODS).every(m => m.debris in KINDS)`. Assert `scuff`, `puff` and every debris kind use a glyph set that exists in `GLYPHS`.
- [ ] **Step 2: Run it and see it fail**, then **Step 3: implement.** In `spawn`, when `k.radial` is set, pick the ring angle first, offset `x`, `y` by `cos`/`sin` times the radius, and use that angle for `dir`. The doc comment in `particles.ts` says why: particles draw under pieces, so debris must start outside the piece's footprint (about 0.83 of a square). Update the comment that says "piece 3's effects add theirs here".
- [ ] **Step 4: Run the check, then `npm run build`.**
- [ ] **Step 5: Commit** `Add per-mood debris kinds that launch from a ring`.

### Task 5: A flash hook in the effects layer

**Files:**
- Modify: `src/fx.ts` (`FxLayer`, `lift`, the loop, `burst`, `gust`)

**Interfaces:**
- Consumes: `flashLevel` and `Level` (Task 3, `lighting.ts`).
- Produces, on `FxLayer`:
  - `interface FlashCell { sq: Square; peak: Level; col: string; delay: number; ms: number }` (`col` is `#rrggbb`; `delay` and `ms` in milliseconds from the call)
  - `flash(cells: FlashCell[]): { end(): void }`. `end()` removes those flashes at once (cells ease back by themselves).

- [ ] **Step 1: Implement `flash`.** Keep a list of active flashes with start time. In `lift(t)`, after the glowing-particle lift, apply each flash whose time has come: progress `p`, band `flashLevel(peak, cell.lvl, p)`; where that band is above the cell's base band, set the cell's `tDark`, `tLight` to `bandDark(band, 0)`, `bandLight(band, 0)` and `tCol` to `mix(cell.bCol, colour, .6)`. A flash applies on occupied cells too (the king, victim and old squares in later PRs hold pieces). Drop a flash when `p >= 1`. Cells are found with `at(sq)` each frame so a ring follows the board if it flips mid-flash. Count a running flash as `moving` so the loop draws every frame while it runs (under half a second).
- [ ] **Step 2: Gate it with the layer's own state.** `flash` returns a handle that does nothing when `!o.lighting` or when the current quality step has `light: false` (the adaptive step that drops floor light, as agreed in piece 2). `gust` does nothing from quality step 2 on. `burst` scales `n` by the step's `p` (so "halve the debris" is the first step-down) and rounds.
- [ ] **Step 3: Update the `FxLayer` comment** that says other effects use the hooks, and the `STEPS` comment (there is a duplicated comment line there, remove the stale one).
- [ ] **Step 4: Verify** with `npm run build`, then `npm run dev` and in the browser console call the hook through the store wrapper added in Task 6 (this task has no caller yet, so verify together with Task 6 Step 5 and note it in the PR).
- [ ] **Step 5: Commit** `Add a hook that flashes floor cells for a short time`.

### Task 6: Calling it from the store

**Files:**
- Modify: `src/store.ts` (`animateMove`, `after`, `tryMove`, `runPremove`, the promotion dialog's `after` call, the online apply branch, the fx wrappers near `fxBurst`)

**Interfaces:**
- Consumes: Tasks 1 to 5; `lightCol(c)` and `THEMES[S.theme].air` already in `store.ts`.
- Produces: `noteMove(m: Move): void` (module-private), `fxFlash(cells: FlashCell[]): { end(): void }` (exported next to `fxBurst`, does nothing when the layer isn't running or lost).

- [ ] **Step 1: Make the landing time available.** Extract `moveMs(m: Move, dropped: boolean): number` from `animateMove` (the `dist` and `ms` lines) and have `animateMove` set a module variable `landMs` to the `ms` it used. Callers of `after()` and the online apply branch set `landMs = 0` before `render(...)`, so a review step or a style-picker replay can never leave a stale value behind.
- [ ] **Step 2: Pass the played move on.** Change `after(anim: Anim)` to `after(anim: Anim, played: Anim = anim)`. Pass the move as `played` from `tryMove` and the promotion dialog (where `anim` is `null` when the move isn't animated), and from `runPremove` (capture `play()`'s result, where `anim` stays `null`). After `render(anim)` in both branches of `after`, and in the online apply branch after `render(r)`, call `noteMove(played)` when it is not null. Do **not** call it from `render`, `goto`, `pickAnim`, undo or any resync.
- [ ] **Step 3: Implement `noteMove(m)`.**
  - Return unless `fx && !fxLost && mo('momentfx')`.
  - `const moment = momentOf(m)`, tier from `tierOf({ lively: mo('lively'), lite: !S.cfg.hiq })`, `plan = planFor(moment, tier)`. Return if the plan has nothing in it.
  - `const ms = landMs; landMs = 0`. Ask a module-level `createBudget()`: for every moment in `cut` and `drop`, end its handle and clear its pending timer (keep a `Map<number, { timer: number; handles: { end(): void }[] }>` by moment id; `drop` also stops starting effects). If `!ok`, return. The budget's `until` is `performance.now() + ms + plan.ms`.
  - After `ms` (a `setTimeout`, so it also runs after the layer's own scene update): `fx.burst(sq, 'scuff', n)` and `'puff'` for dust and puff; the mood's debris kind (`MOODS[THEMES[S.theme].air].debris`) at `plan.debris.sq`; `fxFlash` for the flashes in the capturing side's light (`lightCol(m.color)`), only when `mo('lighting')`; `fxGust(plan.gust.sq, 0, strength, ms)`. Store the flash handles in the map.
- [ ] **Step 4: Add `fxFlash`** next to `fxCalm` and `fxGust`, and change the comment above them (it says nothing calls them yet).
- [ ] **Step 5: Verify in a real browser** (`npm run dev`, console open; screenshot each at about 390×844 and 1280×900; say what you didn't check):
  - **Pass & play, Forest, Lively:** a plain move leaves dust where it left and a puff where it lands. `1.e4 e5 2.Nf3 Nc6 3.Bb5 a6 4.Bxc6`: debris of embers from c6 and one ring of floor light, in white's light. `1.d4 e5 2.dxe5 Qg5 3.Bxg5`: a dozen or so debris, two rings, a gust. `1.a4 b5 2.axb5 Bb7 3.Rxa7 Bxg2 4.Rxa8`: rook-sized effects.
  - **En passant** `1.e4 a6 2.e5 d5 3.exd6`: debris comes from d5, not d6.
  - **Each mood** shows its own debris (embers, flakes, wisps, sand, bubbles).
  - **Gentle** (turn off **Lively motion**): no plain-move trace, no gust, about half the debris, rings still on minor captures and up. **Lite:** debris only.
  - **Fast play:** play ten moves in about three seconds, queue premoves against Stockfish, and play with no Stockfish delay. Moves never wait, effects stay bounded, and an old move's effect never appears after a newer one.
  - **Not live:** step through review, pick another animation style, take a move back, and reopen a finished online game: nothing plays.
  - **Layers:** with **Stepped lighting** off and **Drifting air** on, debris plays and floor flashes don't. With both off, or on **Minimal**, nothing plays and the console is clean. Turn **Animate moves** off: effects play at once.
  - **Flipped board:** Pass & play with auto-flip, and playing Black: rings and debris are on the right squares.
  - Legal-move dots, capture brackets, the selected square and coordinates stay readable while a ring flares near them.
  - Run each style (Slide, Hop, Snap, Blink and a custom one): their motion is unchanged.
  - Speed on a phone profile (DPR 3, 4× CPU throttle) during a capture-heavy fast sequence, comparing Lively, Gentle and Lite.
- [ ] **Step 6: Run `npm run build`.**
- [ ] **Step 7: Commit** `Play move and capture effects when a live move lands`.

### Task 7: Docs

**Files:**
- Modify: `README.md`, `docs/look-and-feel.md`

- [ ] **Step 1: README.** Add `src/moments.ts` to the Files table. In **Using it** (the lighting and **Settings › Motion** text) describe the new switch and the plain-move and capture effects, and how it relates to **Animate moves**, **Capture effect** and **Pieces drop in** (those keep their meaning). In **Animation styles**, add one line that moment effects play on top of any style and don't change the pack format. Mention in the adaptive-quality line that the first step-down also halves capture debris.
- [ ] **Step 2: `docs/look-and-feel.md`.** In **Motion**, change "Move, capture, check and checkmate effects come later" to say plain moves and captures now exist and check, mate and the rest follow. Add the light-rule exception, worded as agreed: during a moment effect, squares at the event may step up to bright for under half a second, in the event's colour, then fall back in steps; never the whole board, and never for plain moves (a plain move's pulse stays within dim). Add a **Feedback so far** entry dated 2026-12-09 recording the owner's decisions for this piece (everything leaves a trace; capture is the mood's own debris; newest wins; Gentle drops decoration and Lite drops floor light).
- [ ] **Step 3: Check the docs against the code** (switch name and label, file name, the numbers you chose), then `npm run build`.
- [ ] **Step 4: Commit** `Document the move and capture effects`.
- [ ] **Step 5: Open the PR** into `main` using `.github/pull_request_template.md`. What changed and why, then a **Testing** section listing what you checked above and what you didn't (for example a real phone, other browsers).

## Self-review

- **Spec coverage for PR 1:** plain-move trace (Task 2, 6); captures with mood debris and rings by victim (2, 4, 6); queen gust (2, 6); newest-wins and the budget (3, 6); tiers Lively, Gentle, Lite (2); Minimal and reduced motion through the switch and `mo()` (1, 6); the layer not started by effects (6); no effects in review, style picker or resync (6); effects on when **Animate moves** is off (6); styles untouched (6 check); adaptive step-down of debris, rings and gusts (5); the light-rule exception written down (7). Not in this PR, by design: check, mate, game end, castling, promotion, en passant's own signature, the intro, and the never-dropped flag on the budget (added with check in PR 2).
- **Interfaces match across tasks:** `Moment`, `Plan`, `Tier`, `Admit`, `FlashCell` and `flash` are named the same where they are made and used.
- **Starting guesses** (counts, ms, budget limits 10 / 6 / 4, speeds, gravity) are named as such so the builder tunes them by eye and brings screenshots of anything that isn't a faithful reading of the spec.
