# Moment animations, stronger: strikes, surges and a real ending

Design for the follow-up to PR 1 of the [moment animations](2026-12-09-moment-animations-design.md) (PR #37). Written 2026-12-09 after the owner tried PR 1 on a phone and read through the open GitHub ideas. Status: **draft, awaiting the owner's approval**. Nothing here is built.

Read first: [look-and-feel.md](../../look-and-feel.md) and the moment animations design. Where this file disagrees with either one, this file wins. The owner agreed to loosen the light rule and to give each attacking piece its own strike. Those changes are recorded below.

## Why

The owner likes the particles, but said the moments need to feel more alive. Captures are:

- **Too small:** too little debris, too close to the square.
- **Too short:** over in about 1.5 s, and nothing lingers.
- **Unreactive:** nearby pieces, the board and the light don't respond.
- **All alike:** a pawn capture and a queen capture don't feel different enough.

Plain moves need a bit more presence.

The open issues point the same way: bigger, more playful, and specific to the piece. All three issues below have a title and no body.

- **#7:** a sword swung on every capture.
- **#3:** a bishop sniping from 3 or more squares away.
- **#4:** a strike on the king at checkmate, then the winner.
- **#17:** a better game-end dialogue.

## The owner's choices

- **Tone:** the issue ideas, drawn in glyphs and stepped light. No sprites, no cartoon art, no swords or rifles drawn as pictures. The calm glyph look stays.
- **Per attacker:** each attacking piece has its own strike.
- **Size:** set by the bigger of the attacker and the piece taken. A queen strike or a queen taken both make a big moment.
- **Snipe:** bishop only, when it captures from 3 or more squares away.
- **Checkmate:** board only. The strike falls, then the dark falls, then the result shows. Nothing covers the whole screen.
- **Game-end card (#17):** restyled to match the scene, with wording written for each way a game can end. It still opens at the same time.
- **Capture beats:** a capture has three beats: impact, a surge of light, then the debris settles.
- **Jolt:** pieces flinch on every capture. The board shakes only for a big one.
- **Ladder:** even. Every capture is clearly alive, and bigger ones add a bit more on top.
- **Surge:** half the board. The wave fades out 3–4 squares from the capture.
- **Plain move:** a bigger landing puff and a short trail of motes.
- **Light rules:** they may loosen, so light can go wider and last longer.
- **Left out:** #5 (a 5% chance that a king surrenders) isn't in this design.
- **Delivery:** PR 1 ships as it is. This work comes after it.

## Revisions after the concept lab (2026-12-09)

The owner tried every concept on the real board in the concept lab (`src/prototype-lab.ts`, on the `moment-alive-concepts` branch). The strikes, beats, checkmate and end card all looked great. These changes win over anything below that disagrees:

- **The board moves and tilts more (bold).** It replaces the small sideways shake.
  - **Tip:** the board tips in 3D, pressing down where the hit lands, then springs back with one or two wobbles. The tip is 2.5° at size 2, 3.5° at 3, 5° at 4, 6.5° at 5 and 9° on checkmate, over about 0.6–0.9 s.
  - **Recoil:** the board shoves along the attack direction and springs back: 4, 6, 9 and 12 px by size, and 15 px on checkmate.
  - **Where it runs:** both are added on top of the board's own lean toward the pointer, and neither runs while a piece is being dragged.
  - **Plain moves:** a plain move tips the board about 1° where the piece lands.
- **The taken piece shatters.** The style's capture fade made the taken piece flicker out, and the owner didn't like it.
  - The taken piece stays put until the attacker lands.
  - It then breaks into about 7 wedge-shaped chips of itself. The chips fly out along their wedges, pushed on by the attack, tumble, drop and fade in about 0.5–0.7 s, along with the mood's debris.
  - **Snipe:** the target shatters when the tracer hits.
- **Pieces move their own way.** The plain slide was boring.
  - A new default animation style moves each piece by type:
    - **Pawn:** a small step up and a squash on landing.
    - **Knight:** a hop in an arc that leans into the jump, with a squash and rebound on landing.
    - **Bishop:** a smooth glide that leans with the move.
    - **Rook:** a wind-up back, a heavy shove, a small overshoot and a thud.
    - **Queen:** a fast sweep that grows a little and overshoots.
    - **King:** a slow walk with two small bobs.
  - **No capture part:** the style has none, because the shatter replaces it.
  - **Other styles:** Slide, Hop, Snap, Blink and custom styles stay pickable in **Settings**.
- **Settled in the lab:** the plain-move trail, the strikes, the snipe, the settle and the checkmate stay as designed.

## Size: the bigger of the two

Every capture gets a **size** from 2 to 5:

```
size = max(rank of attacker, rank of piece taken)
rank:  pawn 2   knight 3   bishop 3   rook 4   queen 5   king 5
```

- A pawn taking a pawn is 2. A pawn taking a queen is 5. A queen taking a pawn is 5.
- A bishop snipe is at least 4, whatever it takes.
- The size sets the debris, the surge, the shake and how long the debris lingers.
- **The strike's shape comes from the attacker. The debris always comes from the mood.**
- **Budget:** the fast-play budget uses the size as the moment's rank, so a big strike sheds smaller effects first.

| Size | Debris | Thrown | Lingers | Light | Jolt |
|---|---|---|---|---|---|
| 2 | 12 | about 1 square | 2 s | 2 rings | flinch |
| 3 | 16 | about 1.5 squares | 2.5 s | 2 rings | flinch |
| 4 | 22 | about 2 squares | 3 s | 3 rings | flinch, board tip 5° and recoil 9 px |
| 5 | 28 | about 2.5 squares | 3.5 s | a surge of 4 rings, and a gust | flinch, board tip 6.5° and recoil 12 px |

Sizes 2 and 3 also tip the board (2.5° and 3.5°) and recoil it (4 and 6 px). See Revisions above.

These counts are starting guesses to measure on a phone.

## The strikes

A strike is a short shape drawn in lit glyphs on the target square as the attacker lands. It takes 150–300 ms, then the impact beat follows.

- **Glyphs:** each strike uses a small set of line glyphs (`/ \ | - ─ · * +`) placed on points along a path. They light up in order and fade in 200–300 ms.
- **Colour:** they glow in the attacker's light colour.
- **Drawing:** strikes use the same glyph sprites as particles, so they add no new draw calls and stay under the pieces like everything else.
- **Placement:** each strike is sized to reach past the piece's footprint, so the piece that just landed doesn't hide it.
- **Direction:** strikes that follow the line of the move are mirrored on a flipped board along with it.

```
pawn: STAB                knight: STOMP              bishop: CUT (short)
a quick thrust along      a ring of glyphs bursts    a thin diagonal slash
the move, then a pop      out from the landing       along the move's line
                          square, like a shockwave
   . . .                    · + · + ·                    . . /
   . ↑ .                    + . ♞ . +                    . / .
   . | .                    · + · + ·                    / . .

bishop: SNIPE (3+ away)   rook: RAM                  queen: SLASH (#7)
a tracer of light runs    a wall of dust glyphs      a wide sword arc
the whole diagonal from   pushed forward from the    sweeps across the
start to target, the      target along the move's    target square, about
board dims a step for     line, like a shove         1.5 squares across
~300 ms except the line
   ♝ · · · · ✕              ♜ ─ ─ ▓ ▓ ▓                 ╲ ─ ─ ╮
   start      target           impact → dust wall          ♛  │
                                                            ╰─╯
king: CRUSH
glyphs drop from above onto the square and burst on landing
   ↓ ↓ ↓
   * ♚ *
```

- **Snipe:**
  - It starts when the bishop starts moving, not when it lands. The tracer runs ahead of the bishop and reaches the target first.
  - When the tracer hits, the target breaks. The bishop then slides in under its own animation style.
  - Every square on the line flashes one step brighter than the rest.
  - For about 300 ms the rest of the board drops one step darker, then returns. This is the issue's "briefly covers the whole screen", kept on the board.
- **Queen slash:** this is issue #7's sword. Other pieces get their own strikes, so the sword stays special.
- **En passant:** the strike plays on the captured pawn's square, as the debris already does.
- **Promotion that captures:** the pawn's stab plays, then the promotion effect from the main design.

## The capture, in three beats

After the strike, and still timed from when the piece lands:

```
0 ms      IMPACT   debris bursts out from a ring around the square
                   pieces within 2 squares flinch away and spring back
                   size 4-5: the board shakes
0-600 ms  SURGE    light rolls out ring by ring, one step dimmer each ring
                   then the rings ease back to the base floor, about 1 s in all
~1-3.5 s  SETTLE   part of the debris slows, rests on the floor, glows, fades
```

- **Debris:** the same mood debris as PR 1, with more of it, thrown faster and farther. It still launches from a ring around the square.
- **Flinch:** each piece within 2 squares is pushed 2–4 px straight away from the square, then springs back over about 250 ms with one small overshoot.
  - Pieces 2 squares away move half as far. The attacker doesn't flinch.
  - Flinch is a Web Animation added on top of the piece's own transform, so it never fights the animation style.
  - A piece that is being dragged, or is still moving, is skipped.
- **Shake:** the board frame moves in a decaying wobble over about 200 ms.
  - The board, its canvas and its pieces move together.
  - The wobble adds to the flip rotation instead of replacing it.
  - Only one shake runs at a time, and there's none while a piece is being dragged.
- **Surge:** the PR 1 ring flash becomes a wave.
  - Ring 1 flashes bright, ring 2 dim, ring 3 faint, and for size 5 ring 4 faint too.
  - Each ring starts about 120 ms after the one inside it.
  - Light only rises above a square's base level, then returns to it.
  - The wave fades out within 4 squares.
- **Settle:** about a third of the debris uses a new settling kind for each mood. It slows hard, rests, keeps a faint stepped glow, then fades one glyph at a time until the "Lingers" time is up.
  - Forest embers go to ash.
  - Crypt wisps sink and thin out.
  - Snowfield flakes melt.
  - Desert sand heaps, then fades.
  - Sunken bubbles drift up and pop.

## Plain moves

- **Puff:** the landing puff grows from 3 glyphs to 6.
- **Trail:** 4–6 motes along the path from start to end, timed to the slide. Each one fades in about 600 ms.
  - A knight's trail is a straight line.
  - Snap and Blink have no path, so they get no trail.
- **Light:** the one-step pulse on neighbouring squares stays.
- **Level:** plain moves are still Lively only.

## Checkmate: the strike, then the dark

This replaces the mate in the main design: the light ray first, then the dark falls.

```
0.0 s   glyphs fall onto the mated king from above, in the mover's light colour
0.6 s   impact: a flash at bright on the king's square and its ring
0.8 s   a blast of glyphs fills the board in the mood's colour, then thins out
        the board shakes (Lively), every piece flinches once
2.0 s   the dark falls: the floor drains outward from the king to unlit,
        the air stops, the king's own light goes out. The king glyph stays.
~2.6 s  the result card opens (below)
```

- **Board only:** the blast stays inside the board frame. It's mostly glyphs and a short stepped brightening, then it thins out.
  - This one effect may light the whole board, once, as a one-way fade rather than a pulse. It's an agreed exception to the "no pulse across the whole floor" anti-goal.
- **The king stays:** the king glyph stays on the board, so the final position can be read and reviewed.
- **Gentle:** a shorter fall, a blast at half the glyphs, no shake, then the dark.
- **Lite:** the fall and the dark only.
- **Timing:** the card waits for the effect, as the main design already planned. That's the only effect that delays anything, and the game is already over.

## Game-end card (issue #17)

The game-over dialog keeps its buttons (**Play again** or **Back to menu**, **Review game**, **View board**) and its timing:

- After a checkmate it opens when the mate effect ends.
- After any other ending it opens 600 ms after the game ends, as it does today.

What changes:

- **Look:** a glyph frame drawn in the board's own line glyphs. The title glows in the winner's light colour, or the mood's colour for a draw. A thin row of the mood's debris glyphs drifts along the top edge, and it stops when motion is reduced.
- **Words:** each ending gets its own title and line, written plainly:

| Ending | Title | Line |
|---|---|---|
| Checkmate, you win | You win | Checkmate in N moves. |
| Checkmate, you lose | Stockfish wins | Checkmated in N moves. |
| Checkmate, local | White wins / Black wins | Checkmate in N moves. |
| Resignation | White wins / You win | Black resigned after N moves. |
| Time | You win / You lost | Out of time after N moves. |
| Stalemate | Draw | Stalemate. No legal moves, but no check. |
| Threefold repetition | Draw | The same position came up three times. |
| Insufficient material | Draw | Neither side can checkmate. |
| 50-move rule | Draw | 50 moves with no capture or pawn move. |
| Agreed draw | Draw | Both players agreed to a draw. |

- **Online:** online games keep "You win / You lost" and the rating change.
- **Not shown:** level and material on the card, since the owner didn't pick them.
- **Wording check:** the builder confirms which of the endings above the app actually produces. Only those get rows.

## The light rule, loosened

PR 1's exception was "event squares may flare to bright for under 0.5 s, near the event only". It becomes:

> A capture may send a wave of light up to 4 squares out. It rises in steps, and only the first ring goes bright. The wave lasts about 1 s and only ever rises above a square's base level, then returns to it. A bishop snipe may dim the rest of the board one step for about 300 ms. Checkmate may brighten the whole board once, then fades it to dark for good. Plain moves stay at one step, on neighbouring squares only.

`docs/look-and-feel.md` gets this rule, the glyph strikes, and a feedback log entry.

## Motion levels

| | Lively | Gentle | Lite (low quality) |
|---|---|---|---|
| Strikes | full | full, shorter | stab, stomp and slash only, no snipe dimming |
| Debris | full | half | a third |
| Settling debris | yes | half as much | no |
| Flinch | yes | half the distance | yes |
| Shake | size 4–5 | no | no |
| Surge | full | 2 rings at most | none |
| Queen gust | yes | no | no |
| Plain-move puff, trail and light | yes | no | no |
| Checkmate | full | shorter | fall and dark only |
| End card frame | glyph frame and drifting glyphs | glyph frame and drifting glyphs | glyph frame, no drifting |

Minimal and reduced motion play none of the board effects. The card keeps its new look and words, with nothing moving.

## Fast play

PR 1's budget still decides what plays. It now ranks moments by size, and its limits may need raising because moments last longer. The builder measures this.

- **Settling debris:** never cut. It's cheap and ambient.
- **Surge and snipe dimming:** cut short when a newer move arrives.
- **Strikes, flinch and shake:** run to the end. They're 300 ms or less.
- **Checkmate:** never cut. Nothing comes after it.

## Calls I made (the owner can overrule any)

- **Strike shapes:** pawn stab, knight stomp, bishop cut or snipe, rook ram, queen slash, king crush. Each is drawn from the way the piece moves.
- **The sword is the queen's:** issue #7 asks for a sword on every capture, but the owner chose a strike for each piece, so the queen's slash carries the sword.
- **Flinch and shake sizes:** flinch is 2–4 px and shake is 2–3 px.
- **Settling share:** a third of the debris settles.
- **The mated king stays on the board.**
- **No new setting:** everything stays under **Settings › Motion › Move, capture and check effects**. The card's new look is always on.

## Anti-goals

The anti-goals from the moment animations design still hold:

- Nothing hides a piece or a marker.
- The pieces stay readable.
- Nothing moves a piece while it's being dragged.

New ones for this design:

- A strike drawn as a picture of a sword, a gun or a plane. The strikes are glyphs only.
- A whole-screen effect. Everything stays inside the board, and the card is the normal dialog.
- A flinch that reads as a piece moving. It must spring all the way back.
- Settled debris that reads as a legal-move dot.
- A shake while a piece is being dragged.

## Delivery

Two PRs, after #37:

1. **Strikes and captures:**
   - Size by the bigger of the two pieces.
   - Strikes for each attacker, including the snipe.
   - The three beats, with flinch, shake, surge and settle.
   - Plain-move trails.
   - The loosened light rule.
2. **Check, mate and the end card:** this replaces PR 2 of the main design. It covers:
   - Check, as designed: the ray and the king pulse.
   - The new checkmate.
   - The quieter endings: stalemate, draws and resignation.
   - The game-end card and its wording.

Then special moves and the intro, as in the main design.

## Files

- **`src/moments.ts`:** size, the strike for each attacker, the snipe test (a bishop capture from 3 or more squares away), the new ladder, ring counts for each level, and the settling share. It stays pure and checkable.
- **`src/particles.ts`:** a settling debris kind for each mood, and the larger puff.
- **`src/air.ts`:** a way to place glyphs on a path that light up in order, for the strikes, and a particle that comes to rest.
- **`src/fx.ts`:** the snipe's short dimming of the whole board. `flash()` probably covers the rest.
- **`src/store.ts`:** runs flinch on piece elements and the shake on the board frame, starts the snipe as the move starts, plays the trail, and in PR 2 holds the card until the mate effect is done.
- **`src/Dialogs.tsx` and the CSS:** the card's frame and look (PR 2).
- **`store.ts` `checkOver()`:** the wording for each ending (PR 2).
- **Docs:** `docs/look-and-feel.md` and the README.

## How to check

1. **Each attacker:**
   - Capture with each attacker, taking a pawn and then a queen.
   - Screenshot the strike, the surge at about 300 ms, and the settle at about 2 s.
   - The strikes look different from each other, and size follows the bigger piece.
2. **Snipe:** a bishop capture from 3 squares away snipes, and one from 2 squares away doesn't. Check on a flipped board too.
3. **Flinch:** flinched pieces return exactly to their squares, including on a flipped board.
4. **Dragging:** capture while dragging another piece. There's no shake, and the dragged piece doesn't jump.
5. **Fast play:** 14 moves 150 ms apart with captures still apply quickly, and no shakes stack.
6. **Checkmate:** the strike stays inside the board, the dark falls, the king stays, and the card opens after the effect.
7. **End card:** each ending shows its own title and line.
8. **Levels:** Gentle and Lite look right by eye, and Minimal and reduced motion play nothing.
9. **Phone:** check on the owner's phone.
