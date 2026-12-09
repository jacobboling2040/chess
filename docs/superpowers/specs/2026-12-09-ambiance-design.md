# Ambiance: a glyph particle system and five mood atmospheres

Design for piece 2 of 3 of the Rangedrifter-inspired look. Written 2026-12-09 from a planning conversation with the owner. Status: **draft, awaiting the owner's approval**. Nothing here is built.

Read first: [look-and-feel.md](../../look-and-feel.md). It records the agreed look, and this design stays inside it. On this branch it also carries one change this conversation made: every particle is a glyph, and glowing ones light the floor (commit `47f17c4`).

## Intent

Each of the five moods in `src/themes.ts` (Forest, Crypt, Snowfield, Desert ruins, Sunken temple) gets its own living air: small things that drift through the board and make it feel like a place. It stays a basic, readable chess game, and it must run well on newer, reasonably modern phones as well as desktop.

The owner's rule for the look: **every single particle is a glyph**, a character in the same text look as the ground and the pieces. There are no soft dots, sprites or halos anywhere.

The owner also asked for a **proper particle system with every glyph defined in one place**, so later looks (new moods, and the move and capture effects of piece 3) pick particles by name and never define their own.

## Where it fits

1. Foundation (PR #33, merged): `src/lighting.ts`, the PixiJS effects layer `src/fx.ts`, adaptive quality, the Full / Lite / Minimal presets.
2. Shader-pack effects (PR #35, merged): drifting fog, glints on lit squares, colour grading. They sit under this work. The fog already gives the low mist, so no mood needs a separate mist particle.
3. **This piece:** the particle system and the five mood sets.
4. Piece 3: moment animations (moves, captures, check, checkmate, the opening drop-in). Out of scope here. Only its hooks are built (see Hooks).

The builder should start from `main` after #33, #34 and #35, and re-read `src/fx.ts` first. It has changed since the foundation.

## Goals

- A data file that defines every glyph set, every particle kind and every mood's mix, and a simulation that turns it into moving particles.
- Five mood atmospheres, all built, using the same registry.
- Particles that glow (embers, fireflies) light the floor under them by one band.
- Gentle and Lively, Lite and Minimal, reduced motion and adaptive quality all work with it.
- Three hooks for piece 3: `calm`, `gust`, `burst`.
- The embers, sparks and motes from the foundation are redrawn as glyphs and moved into the registry.

## Non-goals

- No sound.
- No visible reaction to the game in this piece. Only the hooks are built, and nothing calls `calm` or `gust` yet.
- No second canvas in front of the pieces. Particles always draw behind them.
- No player-made moods or particle packs. The registry is code-level; its data shape should be simple enough that a pack format could be added later without redesign.
- No change to the arrows and circles (their lit-pixel art stays), the glints, the fog or the colour grading. They aren't particles. The sparks and motes arrows shed are particles, so they become glyphs.
- No change to `lighting.ts`'s model of piece lights.

## Anti-goals (a failure even if it technically works)

- Anything that looks like a soft dot, a blur or a halo.
- A particle that hides a piece, a legal-move dot, a capture bracket, a highlight or a coordinate.
- A particle that can be mistaken for a legal-move dot. Those are small filled squares in the light colour at about 85% opacity. A `·` or `°` in the light colour could look like one, so particles are dimmer than the dots (peak alpha about 70%), always moving, and the dots stay on top. Check this by eye in screenshots.
- Particles that blend into the ground glyphs. The ground uses `. , ' : ; * # %` at low opacity. Particle glyphs are 1.2 to 2 times the ground glyphs' size, brighter, and always moving.
- A busy board. Gentle must read as a quiet place to think.
- Flicker or pulses fast enough to notice from across the room (the doc's rule, which applies to glowing particles too).

## Constraints

- **Phones.** The loop already runs at about 30 fps for ambient motion, caps density at 1.5×, pauses when nothing moves or the tab is hidden, and steps its quality down when frames run slow. Particle counts here are starting guesses to be measured on a phone (see Performance).
- **The foundation's API.** Particles are drawn by `fx.ts` in one `ParticleContainer` with additive blending, under the DOM pieces. `FxLayer` has `scene`, `opts`, `burst`, `lean`, `destroy`. `ParticleKind` and `FxLayer.burst` are the extension points; the foundation's comment says mood and move effects add their own kinds.
- **Settings.** Every new effect gets a setting in `src/settings.ts`, respects Full / Lite / Minimal, and goes through `mo()` so reduced motion turns it off. Minimal and reduced motion never download the effects layer.
- **Saved settings.** The key `embers` and slider `emberAmt` already exist in people's saved settings. Keep the keys and change only the labels, so saves keep working.
- **Glyph coverage.** Use only characters the app already relies on (the ground sets already use `· ≈ ~ " \``) or plain ASCII plus `°`. No emoji-range symbols such as ❄ or ✦: phones substitute fonts for them.
- **Fonts.** Draw the glyph sheet from the same font as the ground glyphs (`--fb`, IBM Plex Mono, with the monospace fallback), after `document.fonts.ready`.
- **`firestore.rules`, Firebase, dependencies:** untouched. No new dependency.
- **README and docs** must be updated (see the end).

## Approaches considered

- **A. Glyph sheet in the existing PixiJS layer, logic in its own pure file. Chosen.** `fx.ts` draws every glyph once onto a small texture sheet. Each particle is a tinted sprite cut from it, drawn by the single draw call that carries the particles today. Spawning, drifting, wind, `calm`, `gust` and floor-lighting live in a new Pixi-free `src/air.ts`. It is the cheapest route on a phone, matches the ground glyphs' font exactly, and gives piece 3 a plain TypeScript API.
- **B. Same drawing, logic inside `fx.ts`.** A smaller change now, but `fx.ts` is already about 380 lines and piece 3 will add more. Hard to find and share. Rejected.
- **C. Glyphs as real text elements in a layer between the ground and the pieces, animated with CSS.** Works without WebGL, but about 40 animated elements cost layout and paint on a phone, they can't brighten smoothly through light, floor-lighting would need a separate path, and it would mean a second particle system beside PixiJS. Rejected.

The owner chose **A**.

## Design

### Files

- `src/particles.ts` (new): data only, written like `themes.ts`. No Pixi, no DOM.
- `src/air.ts` (new): the simulation. Pure TypeScript. Takes the registry, the mood, the motion level and the light map; returns what to draw. Like `lighting.ts`, it is easy to read and reuse.
- `src/fx.ts`: draws the glyph sheet and the particles `air.ts` returns, applies the floor-light, and exposes the hooks.
- `src/themes.ts`: each `Theme` gets an `air` id that names its mood set in `particles.ts`.
- `src/settings.ts`, `src/store.ts`: settings, presets, and passing the mood and hooks through.

File and function names are the builder's call. The split (data / simulation / drawing) is the decision.

### The registry (`particles.ts`)

Three tables.

1. **Glyph sets**: named lists of characters, for example flake `* + ·`, ember `° · ˙`, bubble `o ° .`, wisp `~ ≈ -`, dust `. , ~`, leaf `, ' "`, spark `' \` + ×`, mote `· .`, streak `- / _`. All glyphs are defined here and nowhere else.
2. **Particle kinds**: each names its glyph set and describes how it lives. Fields come from the foundation's `ParticleKind` (life, size, peak alpha, speed, direction and spread, gravity, drag, wobble, `lit`) plus:
   - `colors`: theme tokens (`lw`, `lb`, `acc`, `gl`, `ink`) or hex, so the mood and the player's colour overrides still apply.
   - `wind`: how much the shared wind pushes it (0 to 1).
   - `light`: if present, the kind glows and lights the floor (see below), with its colour and how strongly.
   - `blink` or `flicker`: slow on/off (fireflies) or a slow waver (candle sparks). Slow and shallow, per the doc.
   - `then`: an optional follow-up kind, for the drip that splashes into `.`.
3. **Mood sets**: for each mood, a list of `{ kind, weight, tier: 'core' | 'extra' }`, a wind profile (base strength and how often gusts come), and the total counts for Lively, Gentle and Lite.

The built-in `EMBERS`, `SPARK` and `MOTE` move into this registry as glyph kinds. Nothing in `fx.ts` or `store.ts` defines a kind inline after this piece.

### Drawing

- One sheet, drawn once after fonts are ready, holding every glyph in the registry (a few dozen characters) in white, at one size. Each particle is a sprite cut from the sheet, tinted per particle.
- **Verify first:** Pixi's `ParticleContainer` needs particles to share one texture source, and per-particle texture frames may need the `uvs` dynamic property switched on (or one container per glyph set). Settle this with a small spike before building on it.
- Particles stay under the DOM pieces, markers, highlights and coordinates, as the foundation already has it. That is what guarantees they can't hide them.
- Glyph height is about 0.3 to 0.5 of a square (the ground glyphs are about 0.27). Pieces are about 0.83.

### Light and particles

- Particles are **lit by the ground light**: brighter in lit squares and dimmer in dark ones (the foundation's `lit` behaviour, kept).
- Particles **cast no shadow** and **aren't blocked by pieces**. They pass over everything, behind the pieces.
- **Glowing particles light the floor.** A kind with `light` raises the square under it by one band, tinted with its colour, only while it's there. The rules, from the doc: never above the brightness of a piece's own light (so a boost is at most one band and no higher than the dim band, which is the top band on any square but a piece's own), and nothing on a square that has a piece (it is bright already). Snow, dust, bubbles and the like only catch light and light nothing.
- **Cost, and the one route to decide.** The cheap route is to raise the canvas's per-square light quad, computed from the live glowing particles each frame (at most 64 squares and a few dozen particles). Do not recompute the light map or re-render React per particle. The preview the owner saw also showed the ground marks thinning under the ember. The ground marks are DOM text, so that needs a direct DOM write limited to the squares whose lifted tier changes, and must not fight React's rendering. Build the cheap route first (the quad lifts and tints; the marks fade a step through CSS), measure, and only swap the mark characters if it looks right and stays cheap. If the glyph swap proves to be what makes this expensive, say so to the owner; the ladder below was agreed on the assumption that floor-lighting is what a phone drops first.

### Wind

A shared slow wind vector in `air.ts`, per mood: strong in Desert ruins and Snowfield, weak in Forest, Crypt and Sunken temple. Gusts thicken and thin it over time. Kinds with `wind > 0` drift with it. The `gust` hook adds to it for a while.

### Hooks (for piece 3; built, not used)

Exposed on `FxLayer` and through small wrappers in `store.ts`, next to `fxBurst`. They do nothing when the layer isn't loaded (Minimal, reduced motion).

```
calm(level 0..1, ms?)           slows, dims and stops spawning as level falls; 1 is normal
gust(from, dir, strength, ms?)  a push through the air from a square or point, fading out
burst(kind, at, n, color?)      a quick burst of one defined particle at a square
```

`burst` takes a **kind name** from the registry. The existing callers (`fxBurst` for arrows, circles and move-dot hover) keep working with `'spark'` and `'mote'` as names.

### Motion levels and quality (the ladder the owner agreed)

| | Particles on the board | Kinds | Glowing ones light the floor | Wind and gusts |
|---|---|---|---|---|
| **Lively** (default) | about 40 | core and extras | yes | yes |
| **Gentle** | about 20 | core only | yes, fewer | calm |
| **Lite** (preset) | about 12 | core only | no (glyphs only) | no |
| **Auto step-down** | if frames run slow it goes one rung down: halve the count, then drop the floor-light, then stop | | | |
| **Minimal / reduced motion** | none; the effects layer is never downloaded | | | |

Counts are starting guesses (the foundation's soft dots used 90 ambient embers at Full and 30 at Lite). The existing Gentle rule (half of Lively) and the preset rule (Lite turns `lively` and `hiq` off) already shape this; add the floor-light to the auto step-down in `STEPS`.

### Settings

- Relabel **Drifting embers** to something like **Drifting air**, with the **Amount** slider scaling the count. Keep the keys `embers` and `emberAmt`.
- Add one switch, `airlight` (**Glowing particles light the floor**, default on). Lite and Minimal turn it off in `PRESETS`. It goes through `mo()`.
- Lively / Gentle is the existing **Lively motion** switch. No other new switch.

## The five moods

All five get everything from both sets that were put to the owner ("all of the moods"). The split into core and extras is the builder's to tune; this is the starting point. Glowing kinds are marked **(glow)**. Colours are theme tokens, so the mood and the player's overrides apply.

| Mood | Core (Gentle and up) | Extras (Lively only) | Wind |
|---|---|---|---|
| **Forest** | `°` `·` embers rising, warm **(glow)**; `*` fireflies wandering and blinking, yellow-green **(glow)** | `,` `'` leaves that fall and sway; `·` pollen | weak |
| **Crypt** | `~` cold wisps drifting slowly; `·` dust hanging almost still | `°` a rare pale soul-spark rising **(glow)**; `'` drips that fall and splash into `.`; `*` candle sparks that flicker **(glow)** | none |
| **Snowfield** | `* + ·` snow falling slowly, slanted | snow that thickens and thins in gusts; `-` `/` wind streaks during gusts | strong, gusty |
| **Desert ruins** | `. , ~` dust blown sideways | `-` `_` sand streaks crossing the board in gusts; `~` heat wavering upward; `°` a rare windblown ember **(glow)** | strong, gusty |
| **Sunken temple** | `o` `°` bubbles rising and wobbling; `·` plankton drifting **(glow)** | `.` silt sinking slowly; `≈` a drifting current | weak |

Notes and calls:

- Which mood each kind belongs to, and how rare the rare ones are, is a first guess. Tune by eye.
- Crypt's "low mist" idea from the second set is covered by the fog from #35, so there is no separate mist kind.
- The icy `+` in Snowfield is a flake glyph. The glints from #35 stay as they are.
- Snowfield's ground set already contains `*` and `.`. Its particles must stand out by size, brightness and motion (see Anti-goals).

## Constraints from the doc this design relies on

- Dim but even: no particle or its light may make a square unreadable, and none may darken one.
- Calm by default: Gentle is the calm level. Lively is the default but its piece breathing and flicker rules still apply.
- Always on top: the selected square, last move, legal-move markers and capture brackets, check and hint highlights, coordinates, arrows, circles and premoves are all DOM above the canvas, so they stay over particles.

## What's left to the builder

- Settle the `ParticleContainer` question (shared texture source, `uvs`, or one container per glyph set) before anything else.
- The exact glyphs, counts, speeds, lifetimes and colours. All are starting points to tune by eye in a real browser, per mood, at Gentle and Lively. The owner asked to be asked before visual tuning, so bring screenshots of any change that isn't a faithful reading of this doc.
- How the floor-light is drawn, within the cost rules above, and the final auto step-down order.
- File and function names, and where the wind state lives.
- Whether to split the work into two PRs: the system and the redrawn foundation particles first, then the five mood sets. One change per PR is the project rule, so splitting is welcome if the diff is large.

## How to check it

There is no test suite. `npm run build` must pass. Then check in a real browser (headless is fine) with the console open:

- Every mood, at about 390×844 (phone) and 1280×900, at Lively, Gentle and Lite. Screenshot each.
- Minimal and the OS reduced-motion setting: the effects layer is not downloaded and nothing moves.
- Legal-move dots, capture brackets, the selected square, the last move, check highlights and coordinates all read clearly with particles around them. Particles don't look like move dots.
- Speed on a phone profile: the foundation and #35 were measured at DPR 3 with 4× CPU throttle. Do the same, and compare Gentle, Lively and Lite.
- Hide the tab: the loop stops. Lose and restore the WebGL context: it recovers.
- Call each hook from the console and confirm what it does.
- Say in the PR what you didn't verify, such as a real phone or other browsers.

## Docs to update when this is built

- **README**: the Files table (`src/particles.ts`, `src/air.ts`), the **Lighting** and **Settings › Motion** text, and the renamed and new switches.
- **`docs/look-and-feel.md`**: replace "Each mood gets its own set … planned work, not done yet" with what exists, and add the owner's feedback to the log.
- **`src/fx.ts` header comment** and the `ParticleKind` comment that says effects 2 and 3 add their own kinds.
- Writing style: plain, short sentences; name UI paths in bold (**Settings › Light**).
