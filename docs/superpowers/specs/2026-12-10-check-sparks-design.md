# Check sparks

## Why

The check mark was a soft red radial glow that pulsed on the king's square. It looked like a standard UI highlight, not part of an ASCII scene: no glyphs, a smooth gradient, and a colour from outside the mood. See `docs/look-and-feel.md` (every particle is a glyph, light is stepped, no soft blobs).

## Decided with the owner

- Spark glyphs circle the king instead of the glow. The colour is the mood's light pushed hot, not red.
- A single spark hovers over each piece giving check. There is no ray between them.
- A flare when check lands, then a slow, quiet orbit until check ends.
- The sparks light the floor one band, like the other glowing particles.
- Minimal and reduced motion (no particle layer) get still spark glyphs on the king's corners and over the checking piece.
- From a concept lab with four variants (four slow, five wide, three tight, six hot), the owner picked the six-spark hot one: radius 0.58 squares, about 1.1 rad/s, 75% of the way from the mood accent to white-hot, a flare 1.5× with 18 burst sparks.

## Approaches

1. **The particle layer (picked).** A `checkspark` kind in `particles.ts` that orbits a point (`air.ts orbit`, `fx.ts orbit`), started and stopped by `store.ts syncCheck`. The floor light, quality steps and Lite come for free, and it is drawn like every other particle.
2. **CSS glyphs on the square.** Works without WebGL, but it can't light the floor, and moving transforms put elements on their own layers, which upsets the blended piece lights. It would be a second particle system.

Approach 2 is still used for the fallback, with no motion.

## Behaviour

- Lively: six sparks; Gentle: four and a smaller flare. Lite drops the floor light (Glowing particles light the floor is off there).
- The flare plays only for a check that just appeared in the live game, after the checking piece lands (300 ms). Flipping the board or changing mood redraws the sparks without a flare.
- **Settings › Motion › Sparks circle a king in check** (the old `pulse` key, so saved settings carry over) and **Move, capture and check effects** both need to be on for the sparks; otherwise the still glyphs show.
