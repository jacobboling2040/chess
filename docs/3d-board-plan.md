# 3D board with cinematic effects: plan

Goal: big, exciting, over-the-top animation for every moment of a game, on a three.js board, while the 2D board stays as a setting and fallback.

## Decisions

| Question | Decision |
|---|---|
| Rendering | Full 3D with three.js, replacing the 2D `#board` when 3D is on |
| Choreography | A small in-house timeline (beats and actions); no animation library |
| Big moments | Every move, captures, check, checkmate, castling, promotion, game start |
| Custom effects | JSON (editable in the app) plus code plugins |
| Piece models | Both, as selectable 3D piece sets: lathe-turned pieces generated in code, and voxel pieces extruded from the Pixel set |
| Camera | Fixed three-quarter view behind your side; moves only for cinematic moments |
| 2D board | Kept, behind a 2D/3D setting; it's the fallback for slow devices, reduced motion and no WebGL |
| Delivery | Four phases, each its own playable PR |
| 2D customisation (PR #24) | Merged as the 2D base |

## Architecture

- **Game state stays as it is.** `store.ts`, chess.js, the engine and online play don't know which board is showing. Both boards read `S` and call `tryMove`.
- **`src/three/scene.ts`:** renderer, scene, fixed camera, lights from the mood palette (`--lw`/`--lb` become real point lights per piece), post-processing with bloom. Resizes with the board column; pauses rendering when nothing is moving.
- **`src/three/pieces.ts`:** 3D piece sets. *Turned*: lathe profiles plus simple parts (knight head from extruded shapes), all original. *Voxel*: the Pixel silhouettes extruded into cubes, which shatter into cubes. Materials take the mood colours, so moods and colour overrides keep working.
- **`src/three/input.ts`:** raycast click and drag on squares and pieces, with legal-move markers, the same rules as today, and `tryMove` underneath.
- **`src/three/fx/`:** the effects system:
  - **sequencer:** an effect is a list of *beats* (`anticipate`, `travel`, `impact`, `aftermath`, or any name), each running *actions* in parallel, with a global time scale for slow-motion and hit-stop.
  - **actions:** `path` (arc, line, teleport, custom curve), `burst` and `trail` (pooled GPU particles), `shockwave`, `flash` (light and bloom spike), `shake`, `camera` (punch-in, swoop, return), `slowmo`, `hitstop`, `shatter` (pre-fractured piece pieces with physics-ish falls), `tint`, `sound` (a hook for later).
  - **recipes:** events to effects: `move.p|n|b|r|q|k`, `capture`, `check`, `checkmate`, `castle`, `promotion`, `intro`. A *style* is one full recipe set.
- **Intensity slider** scales particle counts, shake, slow-motion and camera moves. Existing switches (Animate moves, Capture effect, Pieces drop in, Pulse in check) still turn things off. Reduced motion falls back to 2D or to a minimal recipe set.

## The default style

- **Pawn:** a short step with a dust puff on landing.
- **Knight:** a high leaping arc with a trail, landing with a ground ripple.
- **Bishop:** glides diagonally on a streak of light.
- **Rook:** charges straight, then a heavy thud and a small shake.
- **Queen:** a comet streak with sparks and a bright landing flash.
- **King:** a slow, heavy step with a shockwave ring.
- **Capture:** the attacker lunges, then an 80 ms hit-stop. The victim shatters into fragments, with sparks in the attacker's light colour and a shockwave. Shake scales with the captured piece's value.
- **Check:** a beam or lightning arc from the attacker to the king, a red pulse under the king, and a slight camera nudge.
- **Checkmate:** time slows to about 0.25× as the camera swoops to the king. The king cracks, topples and shatters, and the board erupts in the winner's colours. The camera settles, then the game-over dialog opens.
- **Castling:** the king and rook leap past each other in mirrored arcs.
- **Promotion:** the pawn rises spinning in a column of light, bursts, and the new piece forms from the particles.
- **Game start:** the pieces rain down in a wave across the board, each landing with a small impact.

## Custom effects

JSON grows from keyframes into beats and actions:

```json
{ "type": "fx", "name": "Thunder", "recipes": {
  "capture": [
    { "beat": "anticipate", "do": [{ "path": { "kind": "lunge" } }] },
    { "beat": "impact", "do": [{ "hitstop": 80 }, { "shatter": {} }, { "burst": { "count": 60, "color": "light" } }, { "shake": 0.4 }] },
    { "beat": "aftermath", "do": [{ "slowmo": 0.4, "for": 250 }] } ] } }
```

Missing recipes fall back to the default style. Code plugins can register new action types and whole recipes through `window.chessApp`. The in-app editor and import/export from PR #24 carry over to the new format.

## Phases

1. **3D board:** the scene, fixed camera, mood lights and bloom, both 3D piece sets, click and drag input, the 2D/3D setting with fallback, and simple moves (a straight glide). Playable and equivalent to 2D.
2. **Sequencer and FX toolkit:** beats, time scale, particles, shake, flash, shatter, and default recipes for every piece's move and for captures.
3. **Set pieces:** check, the checkmate cinematic, castling, promotion, game start.
4. **Customisation:** the beats/actions JSON, the editor, the plugin API, the Intensity slider, and README docs.

## Risks

- **Phones:** bloom and particles are costly. Mitigations: an adaptive pixel ratio, particle pools, Lite/Minimal presets that cut effects, and the 2D fallback.
- **Bundle size:** three.js adds about 150 to 200 KB gzipped. Load it only when 3D is on (code-split, like the online module).
- **Readability:** cinematic camera moves must never hide the position for long. A cinematic ends with the camera back in its home position, and moves are blocked only during the cinematic itself.
