# Play Lichess players: Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A **Play on Lichess** button in **New game → Online** that finds a Lichess opponent and plays the game on this app's board.

**Architecture:** `src/lichess.ts` talks to Lichess (formats, sign-in, streams, requests) and knows nothing about the store. `src/store.ts` gains a `'lichess'` mode and `S.li` state. `src/Lichess.tsx` holds the New game block, game card and clocks. A local fake Lichess server stands in for lichess.org in tests.

**Tech Stack:** React 19, TypeScript strict, chess.js, `fetch` with streamed ndjson, `node:test` (Node 26 runs `.ts` directly). No new dependencies.

**Spec:** `docs/superpowers/specs/2026-12-10-lichess-play-design.md`

## Global Constraints

- No new dependency. No change to `src/online-db.ts`, `src/firebase-config.ts` or `firestore.rules`.
- A Lichess game never offers **Hint**, **Take back**, the eval bar or any engine help.
- Playing on our own database never needs a Lichess account.
- Lichess decides results. chess.js never ends a Lichess game.
- OAuth with PKCE, scope `board:play` only. Token in `localStorage`.
- Time choices `10+0`, `10+5`, `15+10`, `30+0`, `30+20`. Default `10+0`, not rated.
- One non-stream request at a time. After HTTP 429, send nothing for 60 s.
- 2 spaces, single quotes, semicolons, comments explain why. UI text is plain and short.
- Commit messages: imperative sentence, no prefix, no period, ending `Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>`.
- Browser testing always uses `?emulator`, so the live Firebase project is never touched.

## Review Focus

1. The connection goes silent (phone sleeps, wifi changes): the app reconnects and the board and clocks match Lichess. (Task 2)
2. Lichess sends a state without your move while that move is still being sent (a draw offer, say): your piece doesn't jump back. (Task 4)
3. **Cancel** pressed just as an opponent is found: the game isn't silently lost while its clock runs. (Task 4)
4. Play, Cancel, Play pressed quickly: one search at a time, never two games. (Task 4)
5. Access revoked on lichess.org while the app is open: one "connect again" message, no retry loop. (Tasks 2 and 4)

## Files

| File | Change |
|---|---|
| `src/lichess.ts` | New: formats, pure helpers, sign-in, streams, requests |
| `src/Lichess.tsx` | New: New game block, game card, clocks |
| `src/store.ts`, `src/types.ts` | `'lichess'` mode, `S.li`, the game flow |
| `src/Dialogs.tsx`, `src/Menu.tsx`, `src/Board.tsx`, `src/style.css` | Place the new components |
| `scripts/fake-lichess.mjs`, `scripts/lichess.test.mjs` | New: local stand-in and tests |
| `README.md` | Feature, files, how to test |

---

### Task 1: Lichess formats and pure helpers

**Files:** Create `src/lichess.ts`, `scripts/lichess.test.mjs`

**Interfaces (Produces):**

```ts
export type LiColor = 'white' | 'black';
export interface LiPlayer { id?: string; name?: string; title?: string | null; rating?: number; provisional?: boolean; aiLevel?: number }
export interface LiState { moves: string; wtime: number; btime: number; status: string; winner?: LiColor; wdraw?: boolean; bdraw?: boolean; wtakeback?: boolean; btakeback?: boolean }
export interface LiGameFull { type: 'gameFull'; id: string; rated: boolean; clock?: { initial: number; increment: number }; white: LiPlayer; black: LiPlayer; state: LiState }
export type LiGameEvent = LiGameFull | (LiState & { type: 'gameState' }) | { type: 'opponentGone'; gone: boolean; claimWinInSeconds?: number } | { type: 'chatLine' };
export interface LiGameInfo { gameId: string; color: LiColor; speed: string; variant: { key: string }; compat?: { board?: boolean }; ratingDiff?: number }
export type LiEvent = { type: 'gameStart' | 'gameFinish'; game: LiGameInfo } | { type: 'challenge' | 'challengeCanceled' | 'challengeDeclined' };
export const TIME_CHOICES = ['10+0', '10+5', '15+10', '30+0', '30+20'] as const;
export type TimeChoice = typeof TIME_CHOICES[number];
export function seekBody(time: TimeChoice, rated: boolean): URLSearchParams;
export function playable(g: LiGameInfo): boolean;
export function replay(moves: string, fen?: string): { game: Chess; ucis: string[] };
export function clockMs(s: LiState, c: Color, receivedAt: number, now: number): number;
export function fmtClock(ms: number): string;
export function resultOf(s: LiState, game: Chess): { result: Result; reason: string } | null;
```

Only `chess.js` is imported at runtime; other imports are `import type`. Use only erasable TypeScript, so Node can load the file.

- [ ] **Step 1: Write the failing tests** in `scripts/lichess.test.mjs` (`node:test`, `node:assert/strict`, import `../src/lichess.ts`):

```js
test('seekBody sends minutes, seconds and rated', () => {
  const b = seekBody('15+10', true);
  assert.deepEqual([b.get('time'), b.get('increment'), b.get('rated')], ['15', '10', 'true']);
});
test('playable: standard real-time games Lichess lets us play', () => {
  const g = { gameId: 'a', color: 'white', speed: 'rapid', variant: { key: 'standard' } };
  assert.equal(playable(g), true);
  assert.equal(playable({ ...g, speed: 'correspondence', compat: { board: true } }), false);
  assert.equal(playable({ ...g, variant: { key: 'chess960' } }), false);
  assert.equal(playable({ ...g, speed: 'blitz' }), false);
  assert.equal(playable({ ...g, speed: 'blitz', compat: { board: true } }), true);
  assert.equal(playable({ ...g, compat: { board: false } }), false);
});
test('replay reads both castling notations and leaves rook moves alone', () => {
  const open = 'e2e4 e7e5 g1f3 g8f6 f1c4 f8c5';
  assert.equal(replay(open + ' e1h1').ucis.at(-1), 'e1g1');
  assert.equal(replay(open + ' e1g1 e8h8').ucis.at(-1), 'e8g8');
  assert.deepEqual(replay('e1h1', '4k3/8/8/8/8/8/4K3/4R3 w - - 0 1').ucis, ['e1h1']);
  assert.deepEqual(replay('e2e4 e2e4 e7e5').ucis, ['e2e4']);   // stops at the first illegal move
  assert.deepEqual(replay('').ucis, []);
});
test('clocks run only after both sides have moved and while the game is on', () => {
  const s = { moves: 'e2e4 e7e5', wtime: 600000, btime: 600000, status: 'started' };
  assert.equal(clockMs(s, 'w', 1000, 6000), 595000);
  assert.equal(clockMs(s, 'b', 1000, 6000), 600000);
  assert.equal(clockMs({ ...s, moves: 'e2e4' }, 'b', 1000, 6000), 600000);
  assert.equal(clockMs({ ...s, status: 'resign' }, 'w', 1000, 6000), 600000);
  assert.equal(clockMs({ ...s, wtime: 2000 }, 'w', 1000, 60000), 0);
});
test('fmtClock', () => {
  assert.deepEqual([600000, 61000, 10000, 9400, 0, 3723000].map(fmtClock), ['10:00', '1:01', '0:10', '0:09.4', '0:00.0', '1:02:03']);
});
test('resultOf follows Lichess', () => {
  const s = { moves: '', wtime: 0, btime: 0, status: 'started' }, g = replay('').game;
  const r = (status, winner) => resultOf({ ...s, status, winner }, g);
  assert.equal(r('started'), null);
  assert.equal(r('created'), null);
  assert.deepEqual(r('mate', 'black'), { result: '0-1', reason: 'checkmate' });
  assert.deepEqual(r('resign', 'white'), { result: '1-0', reason: 'resignation' });
  assert.deepEqual(r('outoftime'), { result: '1/2-1/2', reason: 'time' });
  assert.deepEqual(r('timeout', 'white'), { result: '1-0', reason: 'abandonment' });
  assert.deepEqual(r('draw'), { result: '1/2-1/2', reason: 'agreement' });
  assert.equal(r('aborted').result, 'aborted');
  assert.equal(r('noStart').result, 'aborted');
});
test('threefold repetition does not end a Lichess game', () => {
  const m = 'g1f3 g8f6 f3g1 f6g8 g1f3 g8f6 f3g1 f6g8', { game } = replay(m);
  assert.equal(game.isThreefoldRepetition(), true);
  assert.equal(resultOf({ moves: m, wtime: 1, btime: 1, status: 'started' }, game), null);
  assert.equal(resultOf({ moves: m, wtime: 1, btime: 1, status: 'draw' }, game).reason, 'repetition');
});
```

- [ ] **Step 2: Run** `node --test scripts/lichess.test.mjs`. Expected: FAIL, cannot find `src/lichess.ts`.
- [ ] **Step 3: Implement** the interfaces. Reasons for the other statuses: `stalemate` → `stalemate`, `insufficientMaterialClaim` → `insufficient material`, `cheat` → `cheat detection`, anything else → `game over`. A `draw` is `insufficient material`, `repetition` or `50-move rule` when the position says so, else `agreement`. `replay` rewrites king-takes-own-rook (`e1h1`→`e1g1`, `e1a1`→`e1c1`, same for rank 8) only when the piece on the from-square is a king.
- [ ] **Step 4: Run** `node --test scripts/lichess.test.mjs && npm run build`. Expected: all tests pass, build succeeds.
- [ ] **Step 5: Commit** `Read Lichess games, clocks and results`

### Task 2: Requests, streams, sign-in and the fake server

**Files:** Modify `src/lichess.ts`, `scripts/lichess.test.mjs`. Create `scripts/fake-lichess.mjs`

**Interfaces (Consumes):** Task 1 types. **(Produces):**

```ts
export function useHost(host: string | undefined): void;   // default https://lichess.org
export interface Session { token: string; id: string; name: string }
export function session(): Session | null;                 // localStorage 'sf-chess-li-session'
export class LiError extends Error { status: number }
export interface StreamOpts<T> { signal: AbortSignal; onEvent?: (e: T) => void; onOpen?: () => void; idleMs?: number }
export function eventStream(o: StreamOpts<LiEvent>): Promise<void>;
export function gameStream(id: string, o: StreamOpts<LiGameEvent>): Promise<void>;
export function seek(time: TimeChoice, rated: boolean, signal: AbortSignal): Promise<void>;
export function playing(): Promise<LiGameInfo[]>;          // GET /api/account/playing
export function move(id: string, uci: string): Promise<void>;
export function resign(id: string): Promise<void>;
export function abort(id: string): Promise<void>;
export function draw(id: string, yes: boolean): Promise<void>;
export function declineTakeback(id: string): Promise<void>;
export function claimVictory(id: string): Promise<void>;
export function beginSignIn(): Promise<void>;              // throws if browser storage is blocked
export function finishSignIn(): Promise<'none' | 'ok' | 'denied' | 'failed'>;
export function disconnect(): Promise<void>;               // DELETE /api/token, then forget
```

Rules:
- Streams resolve when the server closes them or `signal` aborts. They reject with `LiError` on an HTTP error, and with a plain `Error` on network failure or after `idleMs` with no bytes. `eventStream` and `gameStream` default to `idleMs` 20000 (Lichess sends an empty line every 7 s). `seek` has no idle limit.
- Other requests run one at a time, each with a 10 s timeout. 429 starts a 60 s period in which requests throw `LiError(429)` without being sent. 401 anywhere forgets the session and throws `LiError(401)`.
- Paths: `/api/stream/event`, `/api/board/seek`, `/api/board/game/stream/{id}`, `/api/board/game/{id}/` + `move/{uci}` | `resign` | `abort` | `draw/yes` | `draw/no` | `takeback/no` | `claim-victory`.
- Sign-in: authorize at `{host}/oauth` with `response_type=code`, `client_id=jacobboling2040.github.io/chess`, `scope=board:play`, `code_challenge_method=S256`, `state`, `code_challenge`. `redirect_uri` is `location.origin + location.pathname`, plus `?emulator` if present. Keep `state`, verifier and `redirect_uri` in `sessionStorage` `sf-chess-li-oauth`. `finishSignIn` returns `none` without that entry; otherwise it checks `state`, exchanges the code at `POST /api/token`, reads `GET /api/account` for `id` and `username`, saves the session, and removes `code`/`state`/`error` from the address bar.

**Fake server** (`node scripts/fake-lichess.mjs [port]`, default 8765; also `export function startFake(port): Promise<{ url, close }>`). It sends `Access-Control-Allow-*` headers and answers preflights. `/oauth` redirects straight back with a code (`?deny` mode returns `error=access_denied`). A seek gets a game after 1 s: it emits `gameStart` and closes the seek. Moves are checked with chess.js; the opponent replies with its first legal move after 800 ms. A keep-alive empty line goes out every 7 s. `POST /_fake/{name}` drives edge cases: `drop` (close all streams), `silent` (stop sending, keep open), `gone`, `offer-draw`, `takeback`, `flag`, `reject-move`, `slow-move` (3 s), `revoke` (everything answers 401), `rate-limit`, `expire-seek`, `black` (next game you are Black), `reset`. `GET /_fake/log` returns the requests received.

- [ ] **Step 1: Write the failing tests.** Give Node an in-memory `localStorage` with `Object.defineProperty(globalThis, 'localStorage', …)`, save a session, start the fake, call `useHost(fake.url)`. The fake's game id is always `fakegame` (`const id = 'fakegame'`). Each test first posts `/_fake/reset` and saves the session again. Keep the 429 test last, since its 60 s wait stays in the module:

```js
test('seek ends with a game on the event stream', async () => {
  const stop = new AbortController(), seen = [];
  const events = eventStream({ signal: stop.signal, onEvent: e => seen.push(e), onOpen: () => void seek('10+0', false, stop.signal) });
  await until(() => seen.some(e => e.type === 'gameStart'));
  stop.abort(); await events;
});
test('a silent stream is given up after idleMs', async () => {
  const o = gameStream(id, { signal: new AbortController().signal, idleMs: 200, onOpen: () => void post('/_fake/silent') });
  await assert.rejects(o);
});
test('a revoked token forgets the session', async () => {
  await post('/_fake/revoke');
  await assert.rejects(playing(), e => e.status === 401);
  assert.equal(session(), null);
});
test('after 429 nothing more is sent', async () => {
  await post('/_fake/rate-limit');
  await assert.rejects(resign(id), e => e.status === 429);
  const n = await requestCount();
  await assert.rejects(resign(id), e => e.status === 429);
  assert.equal(await requestCount(), n);
});
```

- [ ] **Step 2: Run** `node --test scripts/lichess.test.mjs`. Expected: new tests FAIL.
- [ ] **Step 3: Implement** the client and the fake server.
- [ ] **Step 4: Run** `node --test scripts/lichess.test.mjs && npm run build`. Expected: pass.
- [ ] **Step 5: Commit** `Talk to Lichess and add a local stand-in for testing`

### Task 3: Connect and choose in New game

**Files:** Create `src/Lichess.tsx`. Modify `src/store.ts`, `src/Dialogs.tsx`, `src/style.css`

**Interfaces (Consumes):** `useHost`, `session`, `beginSignIn`, `finishSignIn`, `disconnect`, `TIME_CHOICES`. **(Produces):** `S.li` with `me: Session | null; time: TimeChoice; rated: boolean; msg: string`; `liSetTime(t)`, `liSetRated(v)`, `liConnect()`, `liDisconnect()`; component `LichessNewGame`.

- [ ] **Step 1: Store.** Call `useHost(import.meta.env.VITE_LICHESS_HOST)` (build-time only: a URL parameter here would let a link steal the token). Persist `time` and `rated` in `localStorage` `sf-chess-li`. `liConnect` runs inside `guard('lichess', …)` because leaving the page loses an unfinished local game. On load, after `finishSignIn`: `ok` → `openNew('online')`; `denied` → msg "Lichess wasn't connected." and open; `failed` → "Could not connect to Lichess. Try again." and open.
- [ ] **Step 2: Component.** Render `LichessNewGame` under `NewGameOnline` in `NewGameDialog`, independent of Firebase and the nickname: heading **Lichess**, `SegmentedControl` of the five times, **Rated** switch (`.swrow`), then **Connect Lichess to play** or **Play on Lichess** with "Playing as *name* · Disconnect". The Play button does nothing until Task 4.
- [ ] **Step 3: Verify** with `node scripts/fake-lichess.mjs` and `VITE_LICHESS_HOST=http://127.0.0.1:8765 npm run dev`, using agent-browser at `http://localhost:5173/?emulator`. Expected: connect returns to the Online pane showing the fake name; the address bar has no `code`; time and rated survive reload; Disconnect returns the connect button and the log shows `DELETE /api/token`; deny mode shows the message; with a Stockfish game in progress, connect warns first; no console errors; 390 px wide has no horizontal scroll.
- [ ] **Step 4: Run** `npm run build`. Expected: pass.
- [ ] **Step 5: Commit** `Add a Lichess section to New game`

### Task 4: Find and play a game

**Files:** Modify `src/types.ts`, `src/store.ts`, `src/Menu.tsx`, `src/Lichess.tsx`, `src/style.css`

**Interfaces (Consumes):** Tasks 1–3. **(Produces):**

```ts
export type Mode = 'ai' | 'local' | 'online' | 'lichess';
export const remote: () => boolean;      // 'online' or 'lichess'
// added to S.li
search: { since: number } | null; gid: string | null; my: Color; full: LiGameFull | null; state: LiState | null;
stateAt: number; pending: string | null; claimAt: number | null; ratingDiff: number | null;
export function liPlay(): void; export function liCancel(): void; export function liLive(): boolean;
export function liResign(): void; export function liAbort(): void; export function liDraw(yes: boolean): void;
export function liClaim(): void; export function liPlayAgain(): void;
```

- [ ] **Step 1: Add the mode and close the engine-help holes first.** Go through every `S.mode` test in the repo (`grep -rn "mode ===\|mode !==" src`). `act.hint`, `act.undo`, the palette's disabled flags and the menu's buttons use `remote()`. The saved-settings loader accepts `'lichess'`. `prepNew` shows `'lichess'` as the `'online'` pane. The Online tab stays `'online'` only. `.corner[data-mode=lichess]` styles like online. `openGame` returns unless `S.mode === 'online'`, so a late Firebase reply can't overwrite a Lichess board.
- [ ] **Step 2: Search.** `liPlay`: a live game → close the dialog and show it. Otherwise inside `guard('lichess', …)`: `setMode('lichess')`, open the menu, then `playing()`; open a playable game if there is one, else open the event stream and call `seek` from its `onOpen`. Keep a generation counter: starting, cancelling or leaving bumps it, and any late async step with an old number does nothing. Seek closes with no `gameStart` within 3 s → "No opponent found." Event stream closed by the server during a search → cancel with "Search stopped: this account is searching somewhere else."
- [ ] **Step 3: Cancel and leave.** `liCancel` aborts both streams, then after 1.5 s calls `playing()`: if a playable game started, open it when still in Lichess mode, else set msg "A Lichess game started as you cancelled. Press Play on Lichess to join it." `setMode` to any other mode aborts search and streams. `setMode('lichess', true)` on page load calls `playing()` and opens a playable game.
- [ ] **Step 4: Game stream.** Reconnect after 1, 2, 4, 8, then 15 s while the game isn't over. 401 → `S.li.me = null`, stop, "Lichess disconnected. Connect again." 404 → stop with a message. Apply each state with `replay`: one new move animates and calls `noteMove`; otherwise rebuild. While `pending` is set and the server's moves equal ours minus that last move, keep our board and update only the flags. Then `checkOver`, `runPremove`. An opponent takeback flag → `declineTakeback` once. `opponentGone` sets or clears `claimAt`.
- [ ] **Step 5: Board rules.** `canMove`, `premoveSide`, `statusText`, `plateName` (title, name, rating, `?` if provisional; "Lichess computer · level N" for `aiLevel`), `modeLabel` ("Lichess · finding 10+0 game…", "Lichess · 10+0 · Casual") each get a `'lichess'` branch. `after` sends the move: set `pending`, call `move`; on failure clear it, reapply `S.li.state`, msg "Lichess didn't take that move." In `checkOver`, `'lichess'` uses only `resultOf`. The over dialog offers **Play again** (`liagain`, same settings), **Review game**, **View board**, and adds the rating change when `gameFinish` brings `ratingDiff` (update an open dialog).
- [ ] **Step 6: Leaving a live game.** `inProgress` is `liLive()` in Lichess mode. `guard` asks even with the confirm setting off, saying "Your Lichess game is still on, and your clock keeps running. Press again to leave it."
- [ ] **Step 7: Game card.** `LichessGame` in the menu where `OnlineGame` goes: msg; while searching, time spent and **Cancel**; in a game, **Offer draw** or **Accept draw** / **Decline**, **Resign** (reuse `SureButton`, exported from `Online.tsx`) or **Abort** before both have moved, **Claim win** once `claimAt` passes, **View on lichess.org** (`https://lichess.org/{gid}`, new tab); The New game block hides **Disconnect** while a game is live. Elapsed time and the claim button tick with a local interval.
- [ ] **Step 8: Verify** in the browser against the fake. Expected, one line each in your notes:
  - search, game opens, moves both ways; as Black (`black`) the board is flipped
  - premove, castling, promotion, review then return
  - offer, accept and decline draw; resign; abort; `flag`; `gone` then claim
  - `drop` and `silent`: board resyncs
  - `slow-move` then `offer-draw`: the moved piece stays put
  - `reject-move`: board goes back with the message
  - **Cancel** within the 1 s before pairing; Play, Cancel, Play quickly: the log shows no two open seeks
  - `revoke`: one message, no repeated requests in the log
  - reload mid-game resumes; Start a Stockfish game mid-game warns
  - **Hint** and **Take back** absent from the menu, disabled in Ctrl+K, and no keyboard shortcut reaches the engine
  - no console errors
- [ ] **Step 9: Run** `node --test scripts/lichess.test.mjs && npm run build`. Expected: pass.
- [ ] **Step 10: Commit** `Play Lichess opponents on the board`

### Task 5: Clocks, docs and regression check

**Files:** Modify `src/Lichess.tsx`, `src/Board.tsx`, `src/style.css`, `README.md`

**Interfaces (Consumes):** `clockMs`, `fmtClock`, `S.li.state`, `S.li.stateAt`. **(Produces):** component `Clock({ c }: { c: Color })`.

- [ ] **Step 1: Clock.** Rendered at the right end of each plate in Lichess mode. It re-renders itself on a 100 ms interval; it never calls `emit()`. `font-variant-numeric: tabular-nums`. The plate's `aria-label` is unchanged by ticks.
- [ ] **Step 2: Verify** against the fake: no ticking before move 2; the side to move counts down; increment shows after a move; tenths under 10 s; correct after the tab was hidden for 30 s; names still truncate at 390 px.
- [ ] **Step 3: README.** Add the feature under **Using it** (including **Disconnect** and that games are real Lichess games), the three new files in **Files**, "play Lichess players" in the intro, and under **Run locally** the two commands for the fake server and the test command.
- [ ] **Step 4: Regression.** With the Firebase emulators and two browser sessions: Quick play pairs and plays, and a lobby works, with no Lichess account. Also one Stockfish game with Hint and Take back. If the emulators can't run, say so in the PR.
- [ ] **Step 5: Run** `node --test scripts/lichess.test.mjs && npm run build`. Expected: pass.
- [ ] **Step 6: Commit** `Show Lichess clocks and document Lichess play`

## Before merging

A person connects a real Lichess account and plays one game (a 10+0 game against the computer started on lichess.org is picked up by the app). The PR description carries the security note from the spec and lists what wasn't tested. Pushing and opening the PR wait for the owner's go-ahead.
