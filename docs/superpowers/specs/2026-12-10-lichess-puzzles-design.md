# Lichess puzzles

Date: 2026-12-10. Status: approved.

## Why

The player wants to solve the Lichess daily puzzle and more Lichess puzzles in this app, on its board, with or without a Lichess account.

## Goals

- **Puzzles** is a fourth choice in **New game**, beside Stockfish, Pass & play and Online.
- **Daily puzzle** and **Next puzzle** (a random one), from lichess.org. Optional **Theme** and **Difficulty**.
- Works with no account. With Lichess connected, each finished puzzle is sent to Lichess: it changes the puzzle rating (when **Rated** is on), shows in the player's Lichess history, and **Next puzzle** skips puzzles already seen.
- Scored the Lichess way, so a rating earned here matches one earned on lichess.org.

## Not in this version

Puzzle Storm, Racer, streaks, the puzzle dashboard, replaying failed puzzles, an offline puzzle set, and puzzle settings that follow a Google sign-in.

## Must never happen

- Puzzles need a Lichess account or a Google sign-in.
- A puzzle result is sent twice, or sent for someone else's account.
- The eval bar or a Stockfish hint gives away the answer.
- Playing Lichess games, Quick play, Ranked or lobbies behave differently than before (apart from the wider Lichess permission, below).

## Constraints

- Static site, no new dependency. The puzzle endpoints send `Access-Control-Allow-Origin: *`.
- Lichess asks for one request at a time and a minute of quiet after a "too many requests" reply. `src/lichess.ts` already does both.
- `firestore.rules` and the stored Lichess connection's shape don't change.

## Approaches

| | What it is | Trade-off |
|---|---|---|
| **A (picked)** | A Puzzle mode in its own files; the one Lichess connection asks for puzzle permission too | Players connected before this reconnect once to save results |
| B | The same mode with a second Lichess connection for puzzles | No reconnect, but two tokens, two approvals and twice the token code |
| C | Puzzles inside the Stockfish mode | Mixes two sets of rules; Stockfish's replies aren't the puzzle's |

The player picked A.

## What the player sees

### New game → Puzzles

```
Theme       [ Any ▾ ]
Difficulty  [ Normal ▾ ]          (easiest … hardest)
Rated  ( on )                     only when Lichess is connected with puzzle permission
[ Daily puzzle ]  [ Start puzzles ]
Solving as name · results go to your Lichess puzzle rating
  — or —  Connect Lichess to save results   /   Reconnect Lichess to save puzzle results
```

Theme, difficulty and Rated are kept in this browser. Rated is on by default, as on Lichess.

### Solving

- The board is set to the position before the opponent's last move, with the solver's side at the bottom from the start; it never turns. The opponent's move then plays, and it's the solver's turn.
- **Right move:** after a short pause the opponent replies with the puzzle's move. Continue until the line ends: **Solved**.
- Any move that mates is right, even if it isn't the listed one (as on Lichess).
- **Wrong move:** it shows briefly, then is taken back with "That's not the move. Try again." The puzzle now counts as failed, but the player can keep trying.
- **Hint** lights the piece to move. Using it counts as failed.
- **View solution** plays the rest of the line, move by move. Counts as failed.
- **Done:** "✓ Solved" or "✗ Failed", the rating change when it counted, **Next puzzle** as the main button, and the moves can be stepped through as in review.
- No take back, no Stockfish hint, no eval bar, no premoves. Arrows and circles work.
- Menu card: puzzle rating and themes, **Hint**, **View solution**, **Next puzzle**, **View on lichess.org**.
- Lichess can't be reached: a message and **Try again**.
- Reloading reopens the same puzzle from its start. A result already sent isn't sent again.

## How it works

- `src/lichess.ts` gets the puzzle requests (`puzzleDaily`, `puzzleNext`, `puzzleById`, `puzzleReport`), since it owns the request queue and the token.
- `src/puzzles.ts` (plain TypeScript, no board or store, loadable in Node like `lichess.ts`): `startOf` (the position and the opponent's last move from the puzzle's PGN and `initialPly`), `isRight` (a move matches the solution or mates), and the theme and difficulty lists.
- `src/lichess.ts`: sign-in asks for `board:play puzzle:read puzzle:write`; `scopes()` asks `/api/token/test` which permissions the current token has, so an old token shows **Reconnect**. Requests go through its existing queue and rate-limit handling.
- Results: `POST /api/puzzle/batch/mix` with `{ solutions: [{ id, win, rated }] }`. `ratingDiff` comes back in `rounds`. Sent once per puzzle, when it ends.
- Without an account, the app remembers the last 200 puzzle IDs seen on this device and asks again (at most twice) when `next` returns one of them.
- `src/store.ts`: mode `'puzzle'`, its state under `S.pz`, moves routed through `after()` like the Lichess mode, the opponent's replies on a timer that a mode switch cancels.
- `src/Puzzles.tsx`: the New game pane and the menu card.
- `scripts/puzzles.test.mjs` checks `puzzles.ts`; `scripts/fake-lichess.mjs` gains the puzzle endpoints and `/api/token/test`.

## Left to the builder

Exact wording, the theme list (about 15 common ones), the pause before the opponent's reply (about half a second), and where the hint highlight comes from (the existing hint square style).
