# Look and feel

What the board should look and feel like, and what it should never do. Read this before changing any visual effect, light, particle or animation. When this file and a setting's current behaviour disagree, this file wins; change the code or change this file, not neither.

## In one line

A readable chess board drawn as ASCII art in a lit, quiet place: flat glyphs on a dim floor, light pooling around the pieces in hard steps, a little life always moving.

Reference: the Steam roguelike **Rangedrifter**, for its balance of ASCII characters as the art with a real, lit scene around them. We take its mood and lighting ideas, not its assets or layout.

## Priorities

When two of these conflict, the earlier one wins.

1. **Readable chess.** Every square, piece, highlight and coordinate is readable at a glance, on a phone, in every mood.
2. **ASCII in a lit space.** Characters are the art. Light, depth and particles are what make them feel like a place. Neither side takes over: no glossy 3D, and no dead flat text.
3. **Calm by default.** The board is a place to think. Motion is ambient; it never pulls the eye away from the position.

## Pieces

- Pieces are **flat glyphs on a top-down board.** No tilted 3D camera, no extruded or embossed pieces, no tokens or plinths. They are characters on a map, like a classic roguelike.
- Pieces get their presence from three things, not from shape:
  - **Lit by the light.** A piece's brightness follows the light it stands in: brighter in a bright band, a little dimmer near the edge of the dark. It noticeably takes on the colour of the light falling on it, so a piece standing in the other side's light visibly picks up that colour. Never dimmed or tinted below easy reading: White and Black pieces must still be told apart at a glance.
  - **Parallax.** When the board leans toward the pointer (or the phone tilts), pieces drift a little more than the floor, so they read as a layer above the ground.
  - **Idle life.** Every piece breathes gently: a very slow, small swell, each piece out of step with the others, so the board never looks like a still image. Gentle at both motion levels. Turned off with motion off.
- **No soft blob shadows under pieces.** We tried contact and cast shadows; they looked heavy and fake on flat glyphs.
- Custom piece sets and animation styles (`src/packs.ts`) must keep working. Effects go around pieces, not into their artwork.

## Light

- **Stepped, not smooth.** Each piece lights the squares around it in hard bands (bright, dim, faint, dark) that follow the grid, like a roguelike's field of view. No round gradients across squares.
- **Pieces block light.** Light stops at the first piece in its way, and the squares behind it are in shadow.
- **Colour: per side, subtle.** Both sides' light leans toward the mood's light colour, with only a slight tint toward each side's own colour. You can still tell whose light is whose where they meet, but the board reads as one place, not two teams of lamps.
- **Flicker is slow and shallow.** A waver you notice only if you look. Never a strobe, never a pulse across the whole floor.
- **Bloom is restrained.** A soft glow close around each light source. It must not wash out the back ranks or the coordinates.

## Darkness and shadow

- **Dim but even.** The whole board is readable at a glance. Light adds warmth and contrast near the pieces; atmosphere is a layer on top, not the main event. No near-black squares.
- **Shadows are drawn as ASCII, not as black.** Darker squares are shown by the **ground glyphs getting denser**, a density ramp from sparse marks in the light to heavy characters in the dark, rather than by laying a black overlay on the square.
  - Lit: sparse, light marks (`.` `'`)
  - Faint: a few more (`,` `:`)
  - Dim: denser (`;` `*`)
  - Shadow (light blocked by a piece): heaviest (`#` `%` `@`), with a cooler tint than plain dark squares, so the side of a piece away from the light reads as cold shade
  - Each mood keeps its own characters at the light end (Forest's grass marks, Snowfield's flakes); the ramp darkens from there.
- Any extra dimming on top of the glyph ramp stays mild. Square colours stay recognisable as light and dark squares.

## Motion

Two levels, picked with one setting. **Lively** is the default.

- **Gentle:** slow flicker, a steady trickle of embers, pieces breathing slowly, ground glyphs that occasionally shimmer. Ambient, never distracting.
- **Lively** (default): visible flicker, more particles, glyph shimmer and pieces reacting a little to the pointer. A busier, more atmospheric scene. Piece breathing stays gentle.

Both levels: motion stops when the tab is hidden, and reduced motion (the OS setting) turns all of it off.

Moment effects (`src/moments.ts`) follow the same level. Every move leaves a trace and a capture breaks the taken piece into the mood's own debris with a ring of floor light; check, checkmate, castling, promotion, en passant and the new-game intro follow (design: `docs/superpowers/specs/2026-12-09-moment-animations-design.md`). Gentle drops the plain-move trace and gusts and halves the debris; Lite also drops the floor light. Effects never make a move wait: the newest move wins and the smallest effects are shed first.

**Exception to the light caps, for moment effects only:** during a moment effect, squares at the event (a ring, a ray, a climb, a flare on the king, victim or old square) may step up to bright for under half a second, in the event's colour, then fall back in steps. Never the whole board, and never for plain moves (a plain move's pulse stays within dim).

## Particles

- **Every particle is a glyph**: a character, in the same text look as the ground and the pieces. Embers, sparks, dust, snow, motes and bubbles are all drawn as characters. No soft round dots, no blurry sprites.
- Particles are drawn above the floor but below the pieces. They brighten as they pass through light.
- **A particle that gives off light (an ember, a firefly) lights the floor it is over.** The square under it steps up one light band while it's there and takes the particle's colour, the way a piece's light does. It never lights a square above the brightness of a piece's own light. Particles that only catch light (snow, dust) light nothing. This is a first try: judge it by eye, and on a phone for speed.
- Each mood has its own set, defined in `src/particles.ts` (Forest: embers and fireflies; Snowfield: snow; and so on). Sparks and motes from arrows and move dots are glyphs too. New effects pick particles from there by name rather than defining their own.
- Never enough to hide a square or a piece.

## Always on top

Darkness, shadow, glyph texture and particles never cover these:

- the selected square, the last move, legal-move markers and capture brackets
- check and hint highlights
- coordinates
- arrows, circles and premoves (`src/Plan.tsx`)

## Never

- Black overlays that make squares hard to read, or any square that looks empty when it isn't
- Soft, blurry blob shadows under pieces
- Glossy, shiny, glassy or plastic-looking effects
- Particles that aren't glyphs: soft dots, sprites or halos
- Flicker or pulses fast enough to notice from across the room
- Effects that move the board or pieces while the player is dragging
- Effects that only work on a fast desktop: everything needs a cheaper path (Lite) and an off switch (Minimal)

## Settings and performance

Every effect has a switch, most have a slider, and all respect **Full / Lite / Minimal** and reduced motion (see `src/settings.ts`). Minimal and reduced motion never download the effects layer. The target is newer, reasonably modern phones as well as desktop: density capped at 2×, the loop paused when nothing moves, and quality stepping down by itself if frames run slow.

## Feedback so far

- 2026-12-08: flicker was too strong; made slower and shallower.
- 2026-12-08: wanted more shadows and pieces that sit on the board; blob contact and cast shadows were tried and felt too heavy and wrong for the style. Direction since: keep pieces flat, give them presence through light, parallax and idle life, and draw shadow as glyph density.
- 2026-12-08: decided **Lively** is the default motion level; every piece breathes gently; pieces noticeably take on the light colour; shadowed squares get a cooler tint.

- 2026-12-09: decided **every particle is a glyph** (the embers, sparks and motes built so far are soft dots and need redrawing as characters), and that a glowing particle lights the floor under it by one band. Chosen over a plain glyph and over a glyph with a fading trail.
- 2026-12-09: each mood's air takes both sets of ideas put to the owner: the core particles at every motion level, the weather extras (gusts, drips, rare glowing ones) only when Lively. On a phone, Lite keeps the glyphs and drops the floor light first.

- 2026-12-09: moment effects decided: every move leaves a trace (a plain move small, a capture bigger by what it takes, mate the one big moment); a capture breaks the victim into the mood's own debris; check draws a ray of light to the king and mate lets the dark fall; castling, promotion and en passant get a signature each; the new game builds the scene; newest move wins and the smallest effects are shed; Gentle drops decoration and Lite drops the floor light; event squares may flare to bright for under half a second. Plain moves and captures are built first.

## Open questions

- The exact glyph ramp for each mood.
