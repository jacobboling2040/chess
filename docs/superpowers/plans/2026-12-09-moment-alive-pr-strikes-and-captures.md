# Stronger moments: strikes and captures Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Make moves and captures feel alive, as validated in the concept lab:
- A glyph strike for each attacker, and a bishop snipe.
- Size set by the bigger of the two pieces.
- Three capture beats: impact, surge and settle.
- The board tips and recoils, and nearby pieces flinch.
- The taken piece shatters.
- Pieces move their own way through a new default style.
- Plain moves leave a trail of motes.

**Architecture:**
- `moments.ts` stays the pure brain. It works out each moment's size and plan for each tier.
- A new pure `strikes.ts` turns a strike into placed glyphs in board coordinates.
- `air.ts` and `fx.ts` learn to place delayed glyphs, rest debris on the floor and dim squares for a moment.
- A new `jolts.ts` holds the DOM-side effects: flinch, board tip and recoil, and the shatter.
- `store.ts` wires it all to live moves, as PR #37 does.
- The by-piece movement is a new built-in style in `packs.ts`.

**Tech Stack:** React 19, TypeScript strict, Vite, chess.js 1.4, PixiJS 8, Web Animations API.

**Spec:** `docs/superpowers/specs/2026-12-09-moment-alive-design.md`. Read its **Revisions after the concept lab** section first; it wins over the rest. The validated reference is the concept lab, `src/prototype-lab.ts` on branch `moment-alive-concepts` (commit 04bb26e). Port its look and numbers, not its DOM-glyph shortcuts.

## Global Constraints

- **Branch:** `moment-strikes` from `moment-alive`, which sits on PR #37. One PR into `main`, stacked on #37.
- **No new dependencies.** Don't touch `firestore.rules`, `public/stockfish.asm.js`, `package-lock.json` or `src/firebase-config.ts`.
- **Gating:** every effect is gated by `mo('momentfx')`. Minimal and reduced motion play nothing. No new setting.
- **Glyphs:** every particle and strike glyph is a character from `particles.ts` GLYPHS: ASCII plus `° · ≈ ˙ ×`. New strike glyphs: `/ \ | - # = * +`.
- **Nothing hides a marker:** strikes and particles draw under the pieces (the effects canvas). Chips from the shatter are DOM pieces inside the square, like the existing ghosts.
- **Dragging:** no board tip or recoil while `dragging` (`store.ts`) is true. A dragged piece never flinches.
- **Effects never delay a move.** The newest move wins, as in PR #37's budget.
- **Ladder by size** (size = max(rank of attacker, rank of piece taken); p 2, n 3, b 3, r 4, q 5, k 5; a snipe is at least 4):

  | size | debris | launch speed ×vk | lingers | rings | tip | recoil |
  |---|---|---|---|---|---|---|
  | 2 | 12 | 1.1 | 2 s | 2 | 2.5° | 4 px |
  | 3 | 16 | 1.9 | 2.5 s | 2 | 3.5° | 6 px |
  | 4 | 22 | 2.8 | 3 s | 3 | 5° | 9 px |
  | 5 | 28 | 3.7 | 3.5 s | 4, plus a gust | 6.5° | 12 px |

- **Plain move:** a 1° tip and no recoil.
- **Surge:** ring 0 and ring 1 flash at BRIGHT. Ring 2 is DIM, and rings 3 and 4 are FAINT. Each ring starts `r × 120 ms` after the first, and ring r lasts `900 − r × 80 ms` (ring 0 lasts 750 ms).
- **Flinch:** pieces within 2 squares, excluding the attacker and the target, move 3.5 px at distance 1 and half that at distance 2. The spring lasts 280 ms.
- **Tip and recoil spring:** keyframe multipliers `[0, 1, −.38, .16, −.05, 0]` at offsets `[0, .14, .4, .64, .84, 1]`.
  - The tip lasts `520 + size × 60 ms` and the recoil `380 + size × 30 ms`.
  - The hit point is the square's position from the board centre (−1..1), plus 0.4 × the attack direction, clamped to length 1.
  - The tip is `rotateX(−ny·deg) rotateY(nx·deg)`, added on `.tilt`. The recoil is `translate`, added on `#board`.
- **Snipe:** a bishop capture from 3 or more squares away. The tracer runs the line in 170 ms. Every square off the line dims one step for 420 ms, and the line squares flash DIM for 500 ms.
- **Settle:** a third of the debris (rounded) rests on the floor. Its life is the "lingers" time, scaled by 0.45–1.
- **Shatter:** 7 wedge chips. Each flies out along its wedge with 0.35 × the attack direction, drops 0.25 of a square, and turns up to ±45°. It fades over 520–680 ms with easing `cubic-bezier(.15,.7,.4,1)`.

**Tiers:**

| | Lively | Gentle | Lite |
|---|---|---|---|
| Strike | all | all | stab, stomp and slash; a snipe draws its tracer without the dimming |
| Debris | ×1 | ×½ | ×⅓ |
| Settle | yes | ½ | no |
| Flinch | yes | half distance | yes |
| Tip and recoil | yes | tip at ½, no recoil | no |
| Surge | full | 2 rings at most | none |
| Gust | size 5 | no | no |
| Trail, puff (6) and 1° tip on plain moves | yes | no | no |

## Review Focus

1. **Flipped board:** strikes point the right way and the tip presses the right corner. Line glyphs are the same under a 180° turn, and velocities are turned in `fx.ts`. Task 2 pins this in a test.
2. **Fast play:** 14 moves 150 ms apart. Tips don't stack into a big lean, because a new tip cancels the running one. Settled debris survives. Moves apply at once. Tasks 1 and 5 pin this.
3. **En passant and promotion captures:** the strike, shatter, debris and surge are on the captured pawn's square for en passant. A promotion capture uses the pawn's stab. Task 1 pins this in a test.
4. **Moves with no slide:** premoves, online moves and **Animate moves** off all have `ms = 0`. The victim shatters at once and nothing waits. Task 6 is checked in the browser.
5. **Styles that have their own capture part** (Slide, Hop, Snap, Blink, custom): their ghost still plays and there's no shatter. Only a style with no capture part shatters. Task 6 is checked in the browser.

---

### Task 1: Size and plans in `moments.ts`

**Files:**
- Modify: `src/moments.ts`
- Test: `<scratchpad>/moments2.check.ts`, a tsx script with `node_modules` symlinked, as in PR #37

**Interfaces:**
- Produces:
  - `type Strike = 'stab' | 'stomp' | 'cut' | 'snipe' | 'ram' | 'slash' | 'crush'`
  - `Moment` gains `attacker: PieceSymbol` and `size: number`, where 1 means a plain move. `rank` becomes equal to `size`, so the budget ranks by size.
  - `Moment` gains `strike?: Strike`.
  - `Plan` becomes:
    ```ts
    {
      debris: { sq: Square; n: number; vk: number } | null;
      settle: { sq: Square; n: number; linger: number } | null;
      strike: { kind: Strike; from: Square; to: Square } | null;
      flashes: FlashCell-like[];
      dim: { sqs: Square[]; ms: number } | null;
      tip: { deg: number; px: number } | null;
      flinch: { px: number } | null;
      trail: { n: number } | null;
      puff: { sq: Square; n: number } | null;
      dust: { sq: Square; n: number } | null;
      gust: ...;
      ms: number;
    }
    ```
  - `planFor(m, tier)` builds that plan from the tables in Global Constraints.
  - `snipeLine(from, to): Square[]`.

- [ ] **Step 1: Write failing checks:**
  - `momentOf(Bxf6 from b2)` gives size 4, strike `'snipe'`.
  - `exd5` taking a queen gives size 5, strike `'stab'`.
  - `Qxd5` taking a pawn gives size 5, strike `'slash'`.
  - A plain move gives size 1.
  - For en passant, `at` is the captured pawn's square, and the plan's debris, settle and strike are all on `at`.
  - A promotion capture gives strike `'stab'`.
  - Lively size 5: debris n is 28 and vk is 3.7, settle n is 9 and linger is 3.5, tip is `{ deg: 6.5, px: 12 }`, there are 4 rings, and there's a gust.
  - Gentle size 5: debris n is 14, tip is `{ deg: 3.25, px: 0 }`, at most 2 rings, and no gust.
  - Lite: no settle, no tip, no flashes, and strike kind `'snipe'` has `dim: null`.
  - Plain move on Lively: trail n is 6, puff n is 6, tip is `{ deg: 1, px: 0 }`. On Gentle the plan is empty.
  - The budget admits a size-5 moment over three size-1 moments, dropping them.
  - `snipeLine('b2', 'f6')` is `['b2', 'c3', 'd4', 'e5', 'f6']`.
- [ ] **Step 2: Run** `npx tsx <scratchpad>/moments2.check.ts` and expect it to fail.
- [ ] **Step 3: Implement.** Keep `ring`, `flashLevel` and `createBudget` as they are. Replace `DEBRIS` and `SHARE` with the size ladder.
- [ ] **Step 4: Run** the check and expect PASS.
- [ ] **Step 5: Commit:** "Size moments by the bigger piece and plan the three capture beats".

### Task 2: Strike shapes in `strikes.ts`

**Files:**
- Create: `src/strikes.ts`, pure and with no DOM
- Test: `<scratchpad>/strikes.check.ts`

**Interfaces:**
- Consumes: `Strike` from Task 1.
- Produces:
  - `interface StrikeGlyph { ch: string; f: number; r: number; delay: number; life: number; vf?: number; vr?: number; alpha?: number }`. Board coordinates are as in `FxScene.emit`, where a1's centre is (.5, .5). The units are ms, and squares per second for `vf`/`vr`.
  - `strikeGlyphs(kind: Strike, from: Square, to: Square): StrikeGlyph[]`
  - `lineCh(df: number, dr: number): '-' | '/' | '|' | '\\'`
- **Shapes:** port each shape from the lab's `strike()`, with its counts, radii, delays and lives. The lab works in screen pixels; this file works in squares, with r pointing up.
- [ ] **Step 1: Write failing checks:**
  - `lineCh(1, 0)` is `'-'`, `lineCh(0, 1)` is `'|'`, `lineCh(1, 1)` is `'/'`, and `lineCh(1, -1)` is `'\\'`.
  - Turning a move round (swapping from and to and negating) gives the same chars, so the glyphs hold on a flipped board.
  - The stab has 7 line glyphs plus 7 pop glyphs.
  - The slash has 22 glyphs, and all of them are within 1 square of the target centre.
  - The snipe's last glyph is `'*'` at the target centre, with delay 170.
  - Every `ch` is in `ALL_GLYPHS`. Do this after Task 3 adds the `strike` glyph set; until then, assert against the literal set `/\|-#=*+·`.
- [ ] **Step 2: Run** the check and expect it to fail.
- [ ] **Step 3: Implement** `strikeGlyphs`.
- [ ] **Step 4: Run** the check and expect PASS.
- [ ] **Step 5: Commit:** "Describe each attacker's strike as placed glyphs".

### Task 3: Placed glyphs, settling debris and dimming in the effects layer

**Files:**
- Modify: `src/particles.ts`, `src/air.ts`, `src/fx.ts`
- Test: `<scratchpad>/air2.check.ts` (air only; fx is checked in the browser)

**Interfaces:**
- **`particles.ts`:**
  - Add the GLYPHS entry `strike: '/\\|-#=*+'`.
  - Add the kind `strike`: glyphs `strike`, colours `lw`, life .3, speed 0, alpha .95, light .5, no drag, no gravity.
  - Add `ParticleKind.hold?: boolean`. With it, the fade is in over the first 10% of the life, held, then out over the last 40%.
  - Add five settle kinds, one per mood: `emberSettle`, `wispSettle`, `flakeSettle`, `sandSettle` and `bubbleSettle`.
    - Each uses the mood debris glyphs, `radial: .4`, speed .5–1.3, `drag: .97`, `hold: true` and `lit: true`. `emberSettle` also gets `light: .3`.
    - Crypt gets gravity .05, so it sinks; sunken gets −.08, so it rises; the others get 0.
  - Add `MoodMix.settle: KindId`.
- **`air.ts`:**
  - `burst(kind, x, y, n, col?, vk?)` gains `vk`, which scales the launch speed.
  - New: `place(kind: KindId, ch: string, x: number, y: number, o: { delay: number; life: number; vx?: number; vy?: number; col?: string; alpha?: number }): void`.
    - It places one particle showing that exact glyph.
    - It starts with `age = −delay/1000`. While the age is below 0 it doesn't move and its alpha is 0.
    - It counts as a burst particle, not an ambient one.
- **`fx.ts`:**
  - `FxLayer.burst` gains `vk?`.
  - New `FxLayer.strike(glyphs: StrikeGlyph[], col: string): void`.
    - It converts `f, r` with `ptSq`. On a flipped board it negates `vf`/`vr` and maps them to screen space (vx = ±vf, vy = ∓vr).
    - It scales by the quality step's `p` and plays nothing at step 3.
  - New `FxLayer.dim(sqs: Square[], ms: number): { end(): void }`. For `ms`, the listed cells drop one band, eased like the flashes, without going below 0. It's skipped when lighting is off or `!step().light`.
- [ ] **Step 1: Write failing checks:**
  - `air.place` with delay 200: after a 0.1 s step the alpha is 0; after another 0.15 s it's above 0.
  - A settle particle burst at speed 1: after 1 s of steps its speed is below 0.05.
  - `burst(..., vk = 3)`: the mean starting speed is about 3× the speed with vk 1, within ±20% over 200 particles with a seeded `rand`.
  - A `hold` kind at 50% of its life has alpha equal to `p.a` (times the light and calm).
- [ ] **Step 2: Run** the check and expect it to fail.
- [ ] **Step 3: Implement** in `particles.ts`, `air.ts` and `fx.ts`.
- [ ] **Step 4: Run** the check and expect PASS. Then run `npm run build` and expect it to pass.
- [ ] **Step 5: Commit:** "Let the effects layer place strike glyphs, rest debris and dim squares".

### Task 4: The by-piece movement as the default style

**Files:**
- Modify: `src/packs.ts`, `src/settings.ts`
- Test: `<scratchpad>/style.check.ts`

**Interfaces:**
- Produces a built-in `AnimStyle`:
  - id `'piece'`, name `'By piece'`, about `'Each piece moves its own way'`, `light: 'follow'`, `durationScale: 1`.
  - `move` is a `PartFn` that reads `el.dataset.p[1]`. It uses the lab's `ALIVE` keyframes for each piece type (p, n, b, r, q, k) and its easings.
  - `capture: null` and `intro` the same as Slide's.
  - Insert it at index 1 of `ANIMS`. Slide stays at index 0, because custom styles borrow from `ANIMS[0]`.
- **Defaults:**
  - `defaultCfg().anim` becomes `'piece'`.
  - **One-time move for saved settings:** if a saved config has no `animV`, it gets `animV: 1`, and its `anim` changes from `'slide'` to `'piece'`. Slide was the old default, so it's treated as never picked. Add `animV?: number` to `Cfg` and save it.
- [ ] **Step 1: Write failing checks:**
  - Call the move part with a stub element: `{ dataset: { p: 'wn' }, animate: (k, o) => capture }`. The knight's keyframes lift the piece (the middle frame's y is below `dy`) and end on `'none'`.
  - Every type ends on `'none'` and starts at `translate({dx}px,{dy}px)`.
  - The style's `capture` is null.
  - Loading a saved config `{ anim: 'slide' }` gives `'piece'`. Loading `{ anim: 'slide', animV: 1 }` keeps `'slide'`. Loading `{ anim: 'hop' }` keeps `'hop'`.
- [ ] **Step 2: Run** the check and expect it to fail.
- [ ] **Step 3: Implement** the style and the config move.
- [ ] **Step 4: Run** the check and expect PASS.
- [ ] **Step 5: Commit:** "Add a By piece movement style and make it the default".

### Task 5: Board, piece and victim effects in `jolts.ts`

**Files:**
- Create: `src/jolts.ts` (DOM, Web Animations)

**Interfaces:**
- Consumes: `dom`, `sqEl`, `dragging`, `curSet` from `store.ts`, imported as functions so there's no import cycle at load; `pieceEl` from `packs.ts`.
- Produces:
  - `boardHit(at: Square, dir: { x: number; y: number }, tip: { deg: number; px: number }): void`
    - `dir` is the attack direction in screen space; use `S.flipped` to turn the board direction.
    - It does nothing while `dragging`.
    - It cancels any running tip and recoil before starting new ones.
  - `flinch(at: Square, skip: Square[], px: number): void`. It skips a `.pc` that is being dragged, and any piece with a move animation still running.
  - `holdVictim(at: Square, c: Color, t: PieceSymbol): { shatter(dir: { x: number; y: number }): void; drop(): void }`.
    - It shows a still copy of the taken piece in the square, using `pieceEl` with class `ghost`, until `shatter` or `drop`.
    - `drop()` removes it with no chips, for when a newer move cuts this one.
- [ ] **Step 1:** Implement, porting the lab's `boardHit`, `flinch` and `holdVictim` with the numbers in Global Constraints.
- [ ] **Step 2:** Run `npm run build` and expect it to pass. Behaviour is checked in the browser in Task 6.
- [ ] **Step 3: Commit:** "Add the board tip, flinch and shatter effects".

### Task 6: Play it on live moves

**Files:**
- Modify: `src/store.ts` (`animateMove`, `noteMove`, `stopMoment`)

**Interfaces:**
- Consumes everything above.
- **The taken piece:** in `animateMove`, if the move captured, `S.cfg.capfx` is on, `mo('momentfx')` is on and the style has no capture part, call `holdVictim` on `at` instead of the ghost. Keep the handle for `noteMove`, the same way `landMs` is passed.
- **`noteMove`:**
  1. A snipe starts at once. It plays the tracer through `fx.strike`, the `dim`, and the line flashes. At 170 ms it shatters the victim and runs the beats on `at`.
  2. Otherwise, everything starts at `ms` (the landing):
     - The victim shatters.
     - `fx.strike` plays.
     - After the strike's delay (stab 130, stomp 0, cut 80, ram 60, slash 150, crush 220 ms), the beats play: debris with `vk`, settle, `flinch`, `boardHit`, surge flashes and the gust.
  3. A plain move plays its trail motes at `i/(n+1)` of `ms` along the path, then the puff, the dim neighbour pulse and the 1° tip at `ms`.
- **Cutting:** a cut moment keeps its settle particles, ends its flashes and dim, and calls `drop()` on a victim that hasn't shattered yet.
- [ ] **Step 1:** Implement.
- [ ] **Step 2:** Run `npm run build` and expect it to pass.
- [ ] **Step 3: Check in a headless browser** on the GPU (the same flags as PR #37), with no console errors:
  - Each attacker's capture, including a snipe, en passant and a promotion capture.
  - A flipped board.
  - Hop and Slide: the ghost plays and there's no shatter.
  - **Animate moves** off: the victim shatters at once.
  - 14 moves 150 ms apart.
  - Lighting off: no surge or dim, but the strike and debris still play.
  - Minimal: nothing plays.
  - Screenshot the strike, the surge and the settle.
- [ ] **Step 4: Commit:** "Play strikes, the three capture beats and trails on live moves".

### Task 7: Docs

**Files:**
- Modify: `README.md`, and `docs/look-and-feel.md` only if something built differs from it

- [ ] **Step 1:** README:
  - Add `src/strikes.ts` and `src/jolts.ts` to the Files table.
  - Rewrite the **Settings › Motion › Move, capture and check effects** paragraph for strikes, the beats, the shatter and the board tip.
  - Add **By piece** to the animation styles list as the default.
- [ ] **Step 2:** Run `npm run build` and expect it to pass.
- [ ] **Step 3: Commit:** "Document strikes, capture beats and the By piece style".
