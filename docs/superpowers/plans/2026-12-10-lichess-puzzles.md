# Lichess Puzzles Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A Puzzles mode: the Lichess daily puzzle and random Lichess puzzles, solved on this app's board, with results sent to Lichess when connected.

**Architecture:** Requests stay in `src/lichess.ts` (it owns the queue, rate limit and token). Pure puzzle rules go in a new `src/puzzles.ts`. The store gets mode `'puzzle'` and `S.pz`; the UI is a new `src/Puzzles.tsx`.

**Tech Stack:** React 19, TypeScript strict, chess.js, `node --test` for the pure modules.

**Spec:** `docs/superpowers/specs/2026-12-10-lichess-puzzles-design.md`

## Global Constraints

- No new dependency. Don't touch `firestore.rules`, `src/firebase-config.ts`, `public/stockfish.asm.js`.
- `src/lichess.ts` and `src/puzzles.ts` must load in Node 26 directly: type-only local imports, runtime imports from packages only.
- Puzzle requests carry the token only when it has `puzzle:read` (an old `board:play` token would be refused).
- No new visual effect; no eval bar, Stockfish hint, take back or premoves in puzzle mode.
- Style: 2 spaces, single quotes, semicolons, compact, comments say why. UI text plain.

## Review Focus

- A token with only `board:play`: puzzles still load (sent without the token) and the pane says **Reconnect**.
- Castling in a solution written `e1g1` vs chess.js `from/to`: compared as UCI after chess.js normalises; a mate by another move counts as right.
- Promotion in a solution (`e7e8q`): the player's promotion choice must match.
- Switching mode or pressing **Next puzzle** while the opponent's reply is pending: the timer must not play onto the new board.
- Reload mid-puzzle after a result was sent: not sent again (remember the last reported ID).

---

### Task 1: Lichess side — permission check and puzzle requests

**Files:** Modify `src/lichess.ts`, `scripts/fake-lichess.mjs`, `scripts/lichess.test.mjs`

**Produces (in `src/lichess.ts`):**
- `LiPuzzle = { game: { id: string; pgn: string }; puzzle: { id: string; rating: number; plays: number; initialPly: number; solution: string[]; themes: string[] } }`
- `scopes(): Promise<string[]>` — `POST /api/token/test` with the token as body, no auth; `[]` with no session or an unknown token. Cached per token in memory.
- `puzzleDaily(): Promise<LiPuzzle>`, `puzzleById(id: string): Promise<LiPuzzle>`, `puzzleNext(o: { angle?: string; difficulty?: string; auth: boolean }): Promise<LiPuzzle>`
- `puzzleReport(r: { id: string; win: boolean; rated: boolean }): Promise<number | null>` — `POST /api/puzzle/batch/mix` JSON `{ solutions: [r] }`, returns `rounds[0].ratingDiff ?? null`.
- Sign-in scope becomes `'board:play puzzle:read puzzle:write'`.
- `send`/`request` take `anon` to leave the token off; daily, byId and next-with-`auth:false` use it. `asked()` names puzzle paths ("the puzzle", "the puzzle result").

- [ ] Fake: puzzle routes before the auth check (`/api/puzzle/daily`, `/api/puzzle/next`, `/api/puzzle/<id>`, `POST /api/token/test`), `POST /api/puzzle/batch/mix` after it (needs `puzzle:write`; logs the body; answers `{ rounds: [{ id, win, ratingDiff: win ? 9 : -9 }] }`). One fixed puzzle: mate in 2 from a short PGN. `/_fake/old-token` makes token/test answer `board:play` only.
- [ ] Tests: `scopes` lists `puzzle:write` after sign-in, `[]` without; `puzzleNext({auth:false})` sends no Authorization (fake logs it); `puzzleReport` returns 9 for a win and the fake saw `{"solutions":[{"id":…,"win":true,"rated":true}]}`.
- [ ] Run `node --test scripts/lichess.test.mjs` → all pass. `npx tsc --noEmit` → clean.
- [ ] Commit: `Ask Lichess for puzzles and puzzle permission`

### Task 2: Puzzle rules

**Files:** Create `src/puzzles.ts`, `scripts/puzzles.test.mjs`

**Produces:**
- `startOf(p: LiPuzzle): { fen: string; last: { from: string; to: string; promotion?: string }; solver: Color }` — replay `game.pgn` SAN for `initialPly` plies → `fen`; ply `initialPly` is `last`; solver is the side to move after it.
- `isRight(fen: string, uci: string, want: string): boolean` — equal UCI, or the move mates.
- `THEMES: { key: string; name: string }[]` (`mix` "Any" first, ~15 more), `DIFFICULTIES = ['easiest','easier','normal','harder','hardest']`.
- `seenAdd(list: string[], id: string): string[]` keeps the last 200.

- [ ] Tests: `startOf` on the fake's puzzle gives the right FEN, last move and solver; `isRight` true for the solution, true for another mating move, false for a legal non-mate, false for the wrong promotion piece; `seenAdd` caps at 200 and doesn't duplicate.
- [ ] Run `node --test scripts/puzzles.test.mjs` → pass.
- [ ] Commit: `Add the rules for solving a Lichess puzzle`

### Task 3: Puzzle mode in the store

**Files:** Modify `src/types.ts` (`Mode` gains `'puzzle'`), `src/store.ts`

**Produces:** `S.pz: { p: LiPuzzle | null; solution: string[]; step: number; my: Color; state: 'loading' | 'solving' | 'wrong' | 'done' | 'error'; failed: boolean; won: boolean; diff: number | null; msg: string; angle: string; difficulty: string; rated: boolean; perm: 'none' | 'old' | 'ok'; daily: boolean }` and exports `pzDaily()`, `pzNext()`, `pzHint()`, `pzSolution()`, `pzRetry()`, `pzSetAngle(k)`, `pzSetDifficulty(k)`, `pzSetRated(v)`, `pzConnect()` (= `liConnect`).

- [ ] Load: stop the pending reply timer, fetch, `S.game = new Chess(fen)`, `S.flipped = solver === 'b'` (no turn animation), then after ~300 ms play `last` with `after()` animation. Save the puzzle ID in `sf-chess-pz`; reload uses `puzzleById`.
- [ ] `after()` puzzle branch: player's move checked with `isRight`; right → step on, opponent replies after 500 ms, or done when the line ends; wrong → failed, undo after 600 ms, msg "That's not the move. Try again."
- [ ] Done → report once (skip if this ID was last reported), when `perm === 'ok'`, with `rated`; show diff. No game-over dialog.
- [ ] `canMove`, `statusText`, `plateName` ("You" / "Lichess puzzle"), `modeLabel` ("Puzzle · daily" / "Puzzle · 1847"), `remote()`-style exclusions: hint/undo/premoves off; `inProgress()` false.
- [ ] Permission: on entering the mode and after connect, `perm = !session ? 'none' : scopes has puzzle:write ? 'ok' : 'old'`.
- [ ] `npx tsc --noEmit` clean. Commit: `Add a puzzle mode to the store`

### Task 4: Puzzle UI

**Files:** Create `src/Puzzles.tsx`; modify `src/Dialogs.tsx` (fourth segment "Puzzles · From Lichess", pane, no Start button), `src/Menu.tsx` (card; hide Take back/Hint), `src/Board.tsx` (eval bar already only in `ai`), `src/store.ts` palette (`mode:puzzle`, `asMode`), `src/style.css` if needed.

- [ ] New game pane and menu card as in the spec's sketch. Hint lights the from-square via `S.hintMove = from + from`.
- [ ] `npm run build` passes. Commit: `Show Lichess puzzles in New game and the menu`

### Task 5: Docs and check

- [ ] README: Files table (`src/puzzles.ts`, `src/Puzzles.tsx`, `scripts/puzzles.test.mjs`), a **Puzzles** bullet, note that Lichess now asks for puzzle permission and puzzle settings stay on the device.
- [ ] `npm run build`, both test files. Browser check against the fake only with the user's OK (no headless Chrome without asking).
- [ ] Commit: `Describe Lichess puzzles in the README`
