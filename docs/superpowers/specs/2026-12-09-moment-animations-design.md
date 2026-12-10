# Moment animations: effects for what happens in a game

Design for piece 3 of 3 of the Rangedrifter-inspired look. Written 2026-12-09 from a planning conversation with the owner. Status: **draft, awaiting the owner's approval**. Nothing here is built.

Read first: [look-and-feel.md](../../look-and-feel.md) (the agreed look; it wins over this file and the code) and the [ambiance design](2026-12-09-ambiance-design.md) (piece 2, which this builds on).

## Intent

The board should react to what happens in a game, the way Rangedrifter's lit ASCII scenes do: a capture breaks a piece into the mood's own debris and sends light rippling out, a check draws a line of light to the king, a checkmate lets the dark fall, and a new game builds the scene instead of dropping pieces on a blank board.

It stays a basic, readable chess game, calm by default, and it must run well on newer, reasonably modern phones as well as desktop. Most moves happen dozens of times per game, so the base effect for an ordinary move is tiny and the dramatic ones are kept for the events that earn them.

## Where it fits

1. Foundation (merged): `src/lighting.ts`, `src/fx.ts`, adaptive quality, settings and presets.
2. Ambiance (merged): `src/particles.ts` and `src/air.ts`, glyph particles and the five moods. It built the hooks this piece uses (`fxBurst`, `fxCalm`, `fxGust`) and left them uncalled.
3. **This piece:** the moment effects. It ships as four PRs (see Delivery).

## Goals

- A move, a capture, check, checkmate, castling, promotion, en passant, stalemate or draw, resignation and the new-game intro each get an effect, sized by how much the event matters.
- Effects use what already exists: the particle registry for debris and sparks, the floor-light code for flashes, `calm` and `gust` for the air.
- Effects never delay play. Fast play, premove chains and blitz stay snappy.
- Animation styles (Slide, Hop, Snap, Blink and the user's own) keep working exactly as they do.
- Gentle and Lively, Lite and Minimal, reduced motion and adaptive quality all apply.

## Non-goals

- No sound.
- No 3D, tokens, or change to piece artwork. Effects go around pieces, not into them.
- No change to the pack format (`move`, `leave`, `capture`, `intro`). Users can't author moment effects in this piece.
- No new moods, and no new switch per effect. One new master switch only.
- No change to arrows, circles, premove boxes (`Plan.tsx`) or the existing premove flash.
- No effect in review mode, and none when the animation style is changed.

## Anti-goals (a failure even if it technically works)

- Any effect that hides a piece, a legal-move marker, a capture bracket, the selected square, the last move or a coordinate. The canvas sits under all of these, so this holds by construction. Check it by eye anyway (see below).
- A flare that makes a legal-move dot hard to read. Dots are the light colour at about 85% opacity, and a bright floor lowers their contrast. Flares last under half a second, but check this in screenshots.
- A particle that isn't a glyph.
- A pulse across the whole floor. The mate drain is a one-way fade outward from the king, not a pulse.
- Effects that pile up in fast play, or that make a move or a clock wait.
- Anything that moves a piece while the player is dragging one.
- A busy board at Gentle. Gentle is the calm level.

## Constraints

- **Phones.** The loop runs at about 30 fps for ambient motion, caps density at 1.5×, and steps its quality down when frames run slow. Moment effects use the same particles and the same 64 floor cells, so they add no new draw calls. Counts below are starting guesses to measure on a phone.
- **Settings.** Every effect has a switch, respects Full / Lite / Minimal, and goes through `mo()` so reduced motion turns it off. Minimal and reduced motion never download the effects layer.
- **Particles under pieces.** Particles draw below the DOM pieces and nothing in this piece changes that. Debris sprayed from a capture square is partly covered by the piece that just landed there, so debris is launched from a ring around the square and travels outward, past the piece's footprint (the piece is about 0.83 of a square).
- **The packs system.** Styles own the piece's own motion. See Effects and animation styles.
- **chess.js 1.4.** `Move` carries `captured`, `promotion`, castling and en passant flags, and its `san` ends in `+` or `#`. Checking pieces can be found with `attackers` or a few lines of geometry (the builder confirms which).
- **`firestore.rules`, Firebase, dependencies:** untouched. No new dependency.

## Approaches considered

- **A. A `moments` module, layered on the styles. Chosen.** A new pure TypeScript file turns a move into a short list of moments and enforces the fast-play budget. `fx.ts` gets one new kind of hook (timed floor flashes) and a game-end state. Particle kinds go in `particles.ts`. Styles are untouched. Easy to read, easy to tune, and the budget lives in one place.
- **B. Inline in `animateMove`.** Smallest diff now. But `store.ts` is already about 1,250 lines, and the budget and event logic would be scattered through it. Rejected.
- **C. Extend the pack format with moment parts.** Users could author effects. But a part is a Web Animations keyframe list on a DOM piece, which can't drive light or particles, and it widens what users can import. Not asked for. Left open: a style could one day name a moment preset.

The owner chose **A**, and four PRs.

## Design

### Detection

Every live move passes through a few places in `store.ts`, and each has the chess.js `Move` in hand:

- `after()`, for local, Stockfish and premove moves (the premove path calls `after(null)`, so the `Move` must be passed on separately from the "animate" flag, which is `null` for premoves and some drops).
- The online apply branch (a remote move: `render(r)`).
- The promotion dialog (`after(pp.animate ? r : null)`).
- `checkOver()`, for endings that aren't a move: stalemate, draws and resignation (the online result arrives through here).
- `newGame()` and `boardMounted()`, for the intro.

One function in the store, called from those places, hands the `Move` and the position to `moments.ts`. It must **not** run for review stepping (`goto`), for the style picker's replay (`pickAnim`), or when a finished game is reloaded or resynced (`render(null)`). Effects also run when **Animate moves** is off: the piece jumps and the effect plays at once.

From the `Move` and the position after it, `moments.ts` works out: plain move, capture (victim type), en passant, castling (which side), promotion, check (and the checking squares), mate, stalemate or draw. Check and mate come from `san` and `inCheck()`. A discovered check, or a double check, is found by looking for every piece attacking the king, not only the one that moved.

### The ladder

Every move leaves a trace, and each event is a step bigger than the one before. Sizes at Lively. Counts are starting guesses.

| Event | What it adds |
|---|---|
| Plain move | A few dust glyphs where it left, a puff where it lands, and the squares around the landing square pulse one step (never above dim) |
| Capture, pawn | A little debris and the landing square's pulse |
| Capture, minor piece | More debris, and a ring of floor light around the square |
| Capture, rook | More again, and the ring spreads to a second step |
| Capture, queen | The most debris, two rings, and a gust through the air |
| Check | A light ray from the checker to the king, then the king's square stays red-lit |
| Castling, promotion, en passant | Their own signatures (below) |
| Checkmate | The ray, then the dark falls (below) |
| Stalemate, draw, resignation | Quiet endings (below) |

### Each effect

Frames are rough: each character is a square, `░ ▒ ▓` are the faint, dim and bright light steps, and `N` is a piece standing on its square.

**Capture.** The victim turns into **the mood's own debris**, starting when the capturing piece lands: embers in Forest, flakes in Snowfield, wisps in Crypt, sand in Desert ruins, bubbles in Sunken temple. Debris drifts and fades over up to about 1.5 s. The ring of floor light is in the capturer's side light.

```
lands       +300 ms     +800 ms     +1500 ms     (Forest)
░ ░ ░ ░ ░   ░ ░ ^ ░ ░   ° ░ ░ ^ ░   ░ ░ ░ ° ░
░ ░ N ░ ░   ░ ' N ' ░   ░ ░ N ░ °   ░ ░ N ░ ░
░ ░ ░ ░ ░   ░ ░ ° ░ ░   ░ ° ░ ░ ░   ░ ░ ░ ░ ░
```

The style's own capture animation (the ghost piece that vanishes) keeps playing. The debris and rings run on top of it, and start when it starts to vanish, not before.

**Check.** A step of red light travels along the attacking line from the checking piece to the king (a knight's path bends along its long side first, the way `Plan.tsx` draws arrows). A pawn or adjacent checker has no squares between, so only the king's square flares. The king's square flares to bright, the air hushes for about a second (`calm`), and the square stays one red step lit while in check. Two checkers give two rays. The ray takes at most about 450 ms in total, whatever its length.

```
lands     R ░ ░ ░ K
+100 ms   R ▓ ░ ░ K
+200 ms   R ▒ ▓ ░ K
+300 ms   R ▒ ▒ ▓ K
+400 ms   R ▒ ▒ ▒ ▓     king's square flares; air hushes
then      R ░ ░ ░ ▒     stays red-lit while in check
```

This replaces the red round-gradient pulse on the king's square. That gradient breaks the "stepped, not smooth" rule. The static red square shown whenever a viewed position is in check stays, but is drawn as a flat step, not a gradient.

**Checkmate.** The check ray, then the dark falls: the floor light drains outward from the king in steps down to the unlit look, the air stops (`calm` to 0), the king's own light goes out, and the mood's debris sheds from the king's square. The king glyph stays on the board (see Calls). The whole thing takes about 1.5 s. The game-over dialog (opened 600 ms after the move today) waits until it is done. This is the only thing in this piece that waits for an effect, and the game is already over.

```
board lit      ▓ ▓ ▓ ▓ ▓ ▓ ▒ K
+500 ms        ▓ ▓ ▓ ▓ ▓ ▒ ░ K
+800 ms        ▓ ▓ ▓ ▓ ▒ ░ ░ K     air stops
+1100 ms       ▓ ▒ ░ ░ ░ ░ ░ ^     debris sheds from K's square
+1500 ms       ▒ ░ ░ ░ ░ ░ ░ °     only debris drifts
```

The drained look is the end-of-game state. It holds while the final position is on screen, and lifts when the position changes (review, undo, new game).

**Castling.** A link of light runs along the squares between the king's and rook's old squares. Both old squares flare to bright, the link runs between them, then it settles. The rook's slide keeps its own timing (it already follows the king by 60 ms).

```
lands     ░ R K ░
+100 ms   ▓ R K ▓     old squares flare
+250 ms   ▒ ▓ ▓ ▒     light runs between them
+450 ms   ░ R K ░
```

**Promotion.** Light climbs the file toward the promotion square, then the new piece's square flares to bright and sheds the mood's debris away from the edge. This replaces the gold drop-shadow glow now on the new piece. Under-promotions get the same effect.

```
lands   +100 ms  +250 ms  +450 ms     (rank 8 at the top)
 8  Q    Q        Q ^      Q °
 7  ░    ░        ▓        ▒
 6  ░    ▓        ▒        ░
```

**En passant.** The victim is on a different square from the landing square, which people miss. Its own square flares to bright and the pawn turns to debris there. The landing square gets the plain pulse only.

```
lands   +100 ms  +300 ms  +600 ms     (pawn lands on 6, victim on 5)
 6  P    P        P        P
 5  p    ▓        ' ^ °    ░
```

**Stalemate and draws.** The air stills and the floor eases one step darker over about a second. It holds as the end-of-game state, like the mate drain.

**Resignation (online) and timeouts.** The losing king's own light goes out and debris sheds from its square. No ray and no drain.

**New-game intro: build the scene.** The board starts dark and still. A gust sweeps the air in, then each side's lights come on from the back ranks inward, with a piece dropping into each as its light arrives. About 1.3 s.

```
one file (e), rank 8 at the top
 t=0      +300 ms   +700 ms   +1300 ms
  8  ░    ░         k ▒       k ▒
  7  ░    ░         p ▒       p ▒
  2  ░    P ▒       P ▒       P ▒
  1  ░    K ▒       K ▓       K ▓
```

The pieces still drop in with the selected style's `intro` part, user-made ones included. The stagger changes from the current "index × 18 ms" to follow each rank's light, but the part itself plays unchanged. A move made during the intro cuts it to its end state (every running intro animation finishes). Against Stockfish as White, its first move waits for the intro to end (at most 1.3 s). That is the only other wait.

### Fast play: newest wins, shed the small stuff

Effects are decoration on a position that is already correct. Nothing waits for one (except the two cases above).

- Every moment has a **rank** and a **cost**. From smallest to largest: plain move, pawn capture, minor capture, rook capture, queen capture, castling, promotion, check, mate.
- When a new move lands while the previous move's effects are still running, the old move's **light effects are cut to their end state** (flashes snap to where they were going). Debris already in the air keeps drifting and fading by itself.
- A **budget** caps the cost of effects alive at once. Starting guesses: about 10 at Lively, 6 at Gentle, 4 at Lite. When a new moment would go over, the **smallest** ones are dropped first, plain-move traces then pawn and minor captures, and the new one itself is dropped if it is the smallest.
- **Check, mate and promotion are never dropped.**
- Debris is also capped by the existing particle caps (`air.ts`: 300, 120 on Lite).
- Effects start when the piece lands: the move time `animateMove` already works out (including the style's `durationScale` and the Speed slider). Premoves and moves with **Animate moves** off land at once, so their effects start at once. Whether effect durations also scale with the Speed slider is the builder's call, but it must not make effects longer than the move they decorate by more than the figures above.

### Effects and animation styles

Styles own the piece's own motion: `move`, `leave`, `capture` and `intro` play as they do now, on the DOM pieces. Moment effects are separate and layered on top, in the effects layer, and never replace or edit a style's part. So:

- Slide, Hop, Snap, Blink and custom styles all keep working, in the pack format as it is.
- The switches keep their meanings: **Animate moves** is the piece's motion, **Capture effect** is the style's capture part, **Pieces drop in** is the style's intro (and now the scene build around it), **Pulse when in check** is the king-square pulse (steps now).
- One new switch, **Settings › Motion › Move, capture and check effects**, covers the rest (debris, floor flashes, rays, the drains). On by default, off in Minimal.
- Effects start at the landing time the style gives (see above), so a slow Hop lands its effect later and a quick Snap earlier, with no change to either.

The moment effects need the effects layer, and they don't start it: they run only while the layer is already running for lighting, drifting air, fog or glints. Where the layer isn't running, only the static highlights remain, as today. (A style's own parts, and the CSS check highlight, never depended on it.)

### Hooks and files

- `src/moments.ts` (new): pure TypeScript, no Pixi, no DOM, like `lighting.ts` and `air.ts`. It holds the event detection, the ladder, the budget and the per-level tiers. The split (detection and budget here, drawing in `fx.ts`) is the decision; names are the builder's call.
- `src/fx.ts`: a hook that raises given floor cells to a given band for a given time, in a given colour, with a delay (so rays, rings and climbs are all sequences of flashes). It reuses the floor-light tween that glowing particles use, and returns something that can be cut to its end. A hook for the game-end state (drain, held until the position changes). A hook for the intro build (hold every light unlit, then release by rank, with the air at `calm` 0 and ramping up).
- `src/particles.ts`: burst kinds for the plain-move dust and puff, and one debris kind per mood, named from each `MOODS` entry (a new field there). All new glyphs and kinds live here, by the registry rule.
- `src/store.ts`: the one call from the sites above, the new switch, and the dialog wait. Update the comments that say the hooks are not called yet.
- `src/settings.ts`: the new switch, off in `PRESETS.minimal`. The saved-settings code follows the preset for a key an old save doesn't have.
- `src/style.css`: the king-in-check square drawn as a flat step.
- `src/packs.ts`: no change. If the builder finds a reason to touch it, say so in the PR.

### The light rule

`look-and-feel.md` today lets an empty square reach at most the dim step, and a glowing particle never lights a square above a piece's own light. This piece adds one exception, to be written into that file: **during a moment effect, squares at the event (a ring, a ray, a climb, a flare on the king, victim or old square) may step up to bright for under half a second, in the event's colour, then fall back in steps. Never the whole board, and never for plain moves** (a plain move's pulse stays within dim).

## Motion levels and quality

Lite already switches Lively off, so it follows the Gentle column and cuts further. The tier is worked out the way `air.ts` does it, from `lively` and `hiq`.

| | Lively (default) | Gentle | Lite (preset) | Minimal / reduced motion |
|---|---|---|---|---|
| Plain-move trace | yes | no | no | none |
| Capture debris | full | half | a third | none |
| Capture ring | yes | yes | no | none |
| Check ray | yes | yes | yes | none |
| Mate | full | full | short (king's light out, debris, no floor drain) | none |
| Castling, promotion, en passant | full | full | a flare on the squares | none |
| Gusts | yes | no | no | none |
| Intro | build the scene | build the scene | drop-in only | none |

The static red square for a king in check, the last-move highlight and the like are unchanged on every level.

Auto step-down in `fx.ts`, in this order: halve the debris, then drop the rings, plain pulses and gusts (and, as agreed in piece 2, the glowing-particle floor-light), then stop the particles. The check ray, as the one effect that tells you something, is the last to go. Only Minimal and reduced motion remove it.

## Calls I made (the owner can overrule any)

- **The mated king stays on the board.** The conversation said it "breaks into debris". I read it as debris shedding from the king's square and the king's own light going out, not the glyph vanishing, because the final position has to stay readable for the game-over view and for review (the doc's first rule is readable chess). If the owner wanted it to vanish, say so.
- **No effect in review mode, none when picking a style, and none when a finished game is reloaded or resynced.**
- **A premove gets the same effects as any move**, at the moment it is played.
- **The plain-move pulse stays within dim.** Only captures and bigger may flare to bright.
- **Moment effects don't start the effects layer** and need **Stepped lighting** on for floor effects. With lighting off but the layer running (for example only drifting air on), the debris and sparks still play and the floor effects don't.
- **The mate and draw drains hold** while the final position is on screen and lift when it changes.
- **Resignation and timeouts** get the quiet ending above. Stalemate and draws get the air-stills ending.
- **The Stockfish first-move wait** during the intro (at most 1.3 s).
- Budget numbers, debris counts, ring sizes and all timings in this file are starting points.

## Delivery: four PRs, in this order

Each ships alone and leaves `main` playable. The repo wants one change per PR.

1. **Foundation, plain moves and captures.** `moments.ts` with the detection, ladder and budget; the flash hook; the per-mood debris kinds; the new switch and its preset entries; the plain-move trace and all capture effects. The effect shows up in every live game from here, so the feel can be judged early.
2. **Check, mate and game end.** The ray, the king's flat red step (replacing the gradient), the mate drain and the dialog wait, the stalemate, draw and resignation endings.
3. **Castling, promotion, en passant.** The three signatures, replacing the gold glow.
4. **The new-game intro.** The scene build, the staggered drop-in, the Stockfish wait.

## What's left to the builder

- Settle `moments.ts`'s exact API, the flash hook's shape and the file and function names.
- Every count, speed, duration, ring size and budget number. They are starting guesses to tune by eye in a real browser, per mood and per level. The owner asked to be asked before visual tuning, so bring screenshots or a short recording of anything that is not a faithful reading of this doc.
- How the end-of-game drain is drawn and held, within the rule that squares stay readable (never below the existing unlit look).
- Whether `attackers` from chess.js does the job, or a little geometry is better.
- How the Stockfish first-move wait fits with the **Stockfish move delay** setting.
- Whether effect durations follow the Speed slider.

## How to check each PR

There is no test suite. `npm run build` must pass. Then check in a real browser (headless is fine) with the console open:

- Every mood, at about 390×844 and 1280×900, at Lively, Gentle and Lite. Screenshot each event.
- Play real sequences: a capture exchange, a check with a rook, a bishop and a knight, a discovered check, a double check, each kind of castling, a promotion (with and without capture), en passant, a Fool's mate, a stalemate, and an online resignation.
- Fast play: drag several moves in a second, queue premoves, let Stockfish play with no delay. Moves must never wait, and effects must stay bounded.
- A legal-move dot, a capture bracket, the selected square, the last-move highlight and coordinates all stay readable when a flare is on a square near them.
- Each animation style, including a custom one (Slide, Hop, Snap, Blink): nothing it does changes.
- **Minimal** and the OS reduced-motion setting: the effects layer is not downloaded and nothing moves.
- Review mode, the style picker, and reloading a finished game: no effects play.
- Speed on a phone profile, as the foundation and #35 were measured (DPR 3, 4× CPU throttle): compare Gentle, Lively and Lite during a fast sequence with captures.
- Hide the tab: the loop stops. Lose and restore the WebGL context: it recovers, including a game-end drain.
- Say in the PR what you didn't verify, such as a real phone or other browsers.

## Docs to update when this is built

- **README:** the Files table (`src/moments.ts`), **Settings › Motion** (the new switch, and how effects relate to **Animate moves**, **Capture effect**, **Pulse when in check** and **Pieces drop in**), the lighting text, and a line in **Animation styles** that moment effects play on top of any style and never change the pack format.
- **`docs/look-and-feel.md`:** change "Move, capture, check and checkmate effects come later" to what exists, add the light-rule exception above, and log the owner's decisions in **Feedback so far**.
- **Code comments** that say the hooks are not called yet: the `store.ts` note by `fxCalm` and `fxGust`, the `fx.ts` hooks comment, and the `particles.ts` comment about "piece 3's effects".
- Writing style: plain, short sentences; name UI paths in bold (**Settings › Motion**).
