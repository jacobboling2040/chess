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
- **Drawn sets are options, and Glyphs stays the default.** The owner wants classic silhouettes from established, well-drawn sets. Hand-drawn concept sets were rejected.
- **Tinting keeps the detail and stays sharp.** A drawn set is tinted by swapping the colours inside its own vector art (`src/tint.ts`), never by flattening it to a one-colour mask (loses the detail) or filtering it (looks soft). The original colours stay available. Where a set's shades are too close to read once tinted (RhosGFX), they're spread by hand.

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

**Exception to the light caps, for moment effects only** (loosened 2026-12-09): a capture may send a wave of light up to 4 squares out. It rises in steps, and only the first ring goes bright. The wave lasts about 1 s and only ever rises above a square's base level, then returns to it. A bishop snipe may dim the rest of the board one step for about 300 ms. Checkmate may brighten the whole board once, then fades it to dark for good. A plain move's pulse stays at one step, on neighbouring squares only.

**Stronger moments** (design: `docs/superpowers/specs/2026-12-09-moment-alive-design.md`):

- **Strikes are glyphs.** Each attacking piece has its own strike, drawn in lit line glyphs on the target square: a pawn stabs, a knight stomps, a bishop cuts (or snipes from 3+ squares), a rook rams, the queen slashes (the sword), the king crushes. Never a picture of a sword, gun or plane.
- **Size is the bigger of the two pieces.** A pawn taking a queen and a queen taking a pawn are both big moments.
- **A capture has three beats:** impact, a surge of light, then part of the debris settles on the floor and fades the mood's own way.
- **The taken piece shatters.** It breaks into chips of itself that fly out with the debris. It doesn't fade, blink or flicker out.
- **The board takes the blow.** On a capture the board tips in 3D, pressing down where the hit lands, and recoils along the attack, then springs back. Bold: clearly felt on a rook or queen capture, a little on smaller ones, and the most on checkmate. A plain move tips it about 1°. Never while a piece is being dragged.
- **Pieces move their own way.** The default movement is by piece: a pawn steps, a knight hops in an arc, a bishop glides, a rook shoves heavy and straight, the queen sweeps fast, the king walks. The old styles stay pickable.
- **Nearby pieces flinch** away from a capture and spring all the way back.
- **Checkmate stays on the board.** The strike falls on the king, a blast fills the board, then the dark falls. Nothing covers the whole screen.

**Check is marked with sparks, not a red glow** (design: `docs/superpowers/specs/2026-12-10-check-sparks-design.md`):

- Six spark glyphs (`*` `+` `'`) circle the king in check, each a little out of step. Gentle has four.
- They're the mood's light pushed toward white-hot, not red, so they belong to each mood. They light the floor under them one band (Lite drops that).
- One spark hovers over each piece giving check.
- When check lands the sparks flare wide and fast with a burst and a bright flash on the king's square, then settle to a slow orbit with a shallow flicker until check ends.
- Without the effects layer (Minimal, reduced motion) or with the check switch off, the same glyphs sit still on the king's corners and over the checking piece.

## Never

- Black overlays that make squares hard to read, or any square that looks empty when it isn't
- Soft, blurry blob shadows under pieces
- Glossy, shiny, glassy or plastic-looking effects
- Particles that aren't glyphs: soft dots, sprites or halos
- Flicker or pulses fast enough to notice from across the room
- Effects that move the board or pieces while the player is dragging
- A captured piece that blinks, flickers or fades out: it shatters
- Whole-screen effects: moments stay inside the board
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

- 2026-12-09: after trying moves and captures on a phone: the particles are liked, but moments need to feel more alive. Decided: a strike per attacking piece drawn in glyphs (from issues #3 and #7), size from the bigger of the two pieces, three capture beats (impact, light surge, settle), wider and longer light (up to 4 squares, about 1 s), a board-only checkmate (issue #4) and a restyled game-end card with wording per ending (issue #17). Issue #5 (a king surrendering) is out.
- 2026-12-09: after the concept lab: all the strike concepts look great. The board must move and tilt more: it tips toward the impact and recoils along the attack, bold. The taken piece flickering out is not good; it shatters into chips instead. The plain slide is boring; each piece now moves its own way, as the new default style, and a plain move tips the board slightly.
- 2026-12-09: on a phone, the move dots took too long to appear after tapping a piece and it read as input delay. The outward ripple stays, but quick: 18 ms per square and a 0.12 s grow, so the farthest dot is up within about a quarter of a second.

- 2026-12-10: the red check glow didn't fit the look. After a concept lab of four spark variants the owner picked the hottest: six sparks orbiting the king in the mood light pushed hot, a single spark over the checking piece, a flare when check lands then a calm orbit, and still glyphs where there's no particle layer.

## Open questions

- The exact glyph ramp for each mood.
