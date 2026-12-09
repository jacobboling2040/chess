# Moment animations, stronger: make moves and captures feel alive

Design for the follow-up to PR 1 of the [moment animations](2026-12-09-moment-animations-design.md) (PR #37). Written 2026-12-09 after the owner tried PR 1 on a phone. Status: **draft, awaiting the owner's approval**. Nothing here is built.

Read first: [look-and-feel.md](../../look-and-feel.md) and the moment animations design. Where this file disagrees with either one, this file wins for moves and captures. The owner agreed to loosen the light rule, and that change is recorded below.

## Why

The owner likes the particles, but said the moments need to feel more alive. Captures are:

- **Too small:** too little debris, too close to the square.
- **Too short:** over in about 1.5 s, and nothing lingers.
- **Unreactive:** nearby pieces, the board and the light don't respond.
- **All alike:** a pawn capture and a queen capture don't feel different enough.

Plain moves need a bit more presence.

## The owner's choices

- **Big capture:** all of it. Impact first, then a surge of light, then the debris settles.
- **Jolt:** both, scaled. Pieces flinch on every capture. The board shakes only for a rook or a queen.
- **Ladder:** even. Every capture is clearly alive, and bigger pieces add a bit more on top.
- **Surge:** half the board. The wave fades out 3–4 squares from the capture.
- **Plain move:** a bit more presence, with a clearer landing puff and a short trail of motes.
- **Limits:** the light rules may loosen, so light can go wider and last longer.
- **Delivery:** PR 1 ships as it is. This is a separate PR on top of it.

## The capture, in three beats

All three beats start when the piece lands, as in PR 1.

```
0 ms      IMPACT   debris bursts outward from a ring around the square
                   pieces within 2 squares flinch away and spring back
                   rook or queen: the board shakes
0-600 ms  SURGE    light rolls outward ring by ring, one step dimmer each ring
                   rings fade back to the base floor over about 1 s
~1-3.5 s  SETTLE   part of the debris slows, rests on the floor, glows, then fades
```

### The ladder (even)

| Taken | Debris | Thrown | Lingers | Light | Jolt |
|---|---|---|---|---|---|
| Pawn | 12 | about 1 square | 2 s | 2 rings | flinch |
| Knight or bishop | 16 | about 1.5 squares | 2.5 s | 2 rings | flinch |
| Rook | 22 | about 2 squares | 3 s | 3 rings | flinch and a small shake |
| Queen | 28 | about 2.5 squares | 3.5 s | surge to 4 rings, and a gust | flinch and a shake |

"Lingers" is how long the last settled debris stays before it fades. Counts are starting guesses to measure on a phone, as in PR 1. The king isn't captured in chess. It keeps the queen's row only so the table stays total.

### Impact

- **Debris:** the same mood debris as PR 1 (embers, wisps, flakes, sand, bubbles), with more of it, thrown faster and farther. It still launches from a ring around the square, so the landed piece doesn't hide it.
- **Flinch:** each piece within 2 squares of the capture is pushed 2–4 px straight away from the square, then springs back over about 250 ms with one small overshoot. Pieces 2 squares away move half as far. The capturing piece doesn't flinch.
  - Flinch moves the piece's own element with a Web Animation that adds to its transform, so it never fights the animation style or a drag.
  - A piece being dragged, or still moving under its animation style, is skipped.
- **Shake:** the board moves a few pixels in a decaying wobble over about 200 ms. That's 2 px for a rook and 3 px for a queen.
  - The board, its canvas and its pieces all move together, so nothing slips out of line.
  - The shake adds to the flip rotation the board frame already has, and doesn't replace it.
  - Only one shake runs at a time. A new shake replaces the running one instead of stacking.

### Surge

The ring flash from PR 1 becomes a wave:

- Ring 1 at bright, ring 2 at dim, ring 3 at faint.
- For a queen, ring 4 at faint as well.
- Each ring starts about 120 ms after the one inside it.
- Each ring holds briefly, then eases back to its base level, over about 1 s in total.
- Light never drops below a square's base level. It only rises and returns.
- The wave fades out within 4 squares, so it never covers the whole board. That keeps clear of the "no pulse across the whole floor" anti-goal.
- The light colour is the mover's light, as in PR 1.

### Settle

- About a third of the debris uses a new **settling** kind per mood. It flies out with the rest, slows hard with high drag, stops, and keeps a faint glow on the floor.
- It then fades out one glyph at a time until the "Lingers" time is up.
- Its glow follows the stepped floor light, so a glyph that rests on a dark square looks dim.
- Each mood settles in its own way:
  - Forest embers glow down to ash.
  - Crypt wisps sink and thin out.
  - Snowfield flakes rest and melt.
  - Desert sand stays as a small heap and fades.
  - Sunken bubbles drift up a little and pop.

## Plain moves

- **Puff:** the landing puff grows from 3 glyphs to 6 and is thrown a little farther.
- **Trail:** a short trail of 4–6 motes follows the move's path from its start to its end, timed to the slide.
  - Each mote fades in about 600 ms.
  - A knight's trail follows a straight line. It doesn't trace the L.
  - The trail is timed to the move's own duration, so Snap and Blink, which have no path, get no trail.
- **Neighbour light:** the one-step pulse on the squares next to the landing square stays as it is.
- **Level:** plain moves stay Lively only.

## The light rule, loosened

The PR 1 exception was: "event squares may flare to bright for under 0.5 s, near the event only." It changes to this:

> A capture may send a wave of light up to 4 squares out. It rises in steps, at bright only in the first ring. The wave lasts about 1 s from start to finish and only ever rises above a square's base level, then returns to it. Plain moves stay at one step, on neighbouring squares only.

`docs/look-and-feel.md` gets this wording and a feedback log entry.

## Motion levels

| | Lively | Gentle | Lite (low quality) |
|---|---|---|---|
| Debris | full | half | a third |
| Settling debris | yes | yes, half | no |
| Flinch | yes | yes, half the distance | yes |
| Shake | rook and queen | no | no |
| Surge | full ladder | 2 rings at most | none |
| Queen gust | yes | no | no |
| Plain-move puff, trail and light | yes | no | no |

- **Flinch on Lite:** flinch is a DOM transform. It costs the GPU nothing extra, so Lite keeps it.
- **Shake on Lively only:** a shake is the effect most likely to feel rough. Gentle is the calm level, so it doesn't shake.
- **Minimal and reduced motion:** nothing plays, as before.

## Fast play

The PR 1 budget still decides what plays. Moments get longer, so `plan.ms` grows with the "Lingers" time, and limits may need raising so a quick exchange doesn't shed itself. The builder measures this.

When a newer move arrives:

- **Settling debris:** keeps going and isn't cut. It's ambient and cheap.
- **Surge:** cut short, as the ring is today.
- **Flinch and shake:** finish on their own. They are 250 ms or less.

## Calls I made (the owner can overrule any)

- **Flinch distance:** 2–4 px. More starts to look like the piece moved square.
- **Shake size:** 2–3 px. A shake that size is visible on a phone without blurring the board.
- **Surge brightness:** bright only in ring 1, then one step dimmer per ring.
- **Settling share:** a third of the debris. More would make the floor busy after a long exchange.
- **Sound:** none. The owner picked loosened light over sound.
- **Setting:** no new switch. Everything stays under **Settings › Motion › Move, capture and check effects**.

## Anti-goals

The anti-goals from the moment animations design still hold:

- Nothing hides a piece or a marker.
- The pieces stay readable.
- Nothing moves a piece while it's being dragged.

New ones for this PR:

- A shake that moves the board out of line with the pointer while a drag is in progress. Skip the shake while dragging.
- Settled debris that reads as a marker, such as a legal-move dot. Settled glyphs are small, faint, and never use the dot glyph.
- Flinch that reads as a piece moving. It must spring all the way back.

## Files

- **`src/moments.ts`:** the new ladder numbers, ring counts per tier, settling share, flinch radius and shake size in the plan. It stays pure and checkable.
- **`src/particles.ts`:** a settling debris kind per mood, and the larger puff.
- **`src/air.ts`:** support for a particle that stops and rests, if the existing drag can't do it.
- **`src/store.ts`:**
  - Runs the flinch on piece elements and the shake on the board frame.
  - Spawns the trail motes timed to the move.
  - Keeps settling debris out of the budget's cut list.
- **`fx.ts`:** probably unchanged. `flash()` already takes a peak, a delay and a duration per cell.
- **Docs:** `docs/look-and-feel.md` gets the light rule and a feedback entry, and the README's effects paragraph is updated.

## How to check

1. Capture each piece type in each mood.
   - Screenshot the impact, the surge at about 300 ms, and the settle at about 2 s.
   - Confirm the beats read as different from pawn to queen.
2. Confirm flinched pieces return exactly to their square, including on a flipped board.
3. Capture while dragging another piece. There's no shake, and the dragged piece doesn't jump.
4. In fast play, run 14 moves 150 ms apart with captures. Moves still apply quickly, and no shakes stack.
5. Check Gentle and Lite by eye, and confirm Minimal and reduced motion play nothing.
6. Check on the owner's phone.
