// Checks for src/lichess.ts. Run: node --test scripts/lichess.test.mjs (Node 26 loads the .ts file directly)
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { adopt, onRejected, syncAction, clockMs, clockSince, eventStream, fmtClock, forgetHere, gameStream, limitText, perfs, playable, playing, puzzleById, puzzleDaily, puzzleNext, puzzleReport, replay, resign, resultOf, scopes, seek, seekBody, session, speedOf, useHost } from '../src/lichess.ts';
import { startFake } from './fake-lichess.mjs';

const store = new Map();
Object.defineProperty(globalThis, 'localStorage', {
  configurable: true,
  value: { getItem: k => store.get(k) ?? null, setItem: (k, v) => void store.set(k, String(v)), removeItem: k => void store.delete(k) },
});

test('seekBody sends minutes, seconds and rated', () => {
  const b = seekBody('15+10', true);
  assert.deepEqual([b.get('time'), b.get('increment'), b.get('rated')], ['15', '10', 'true']);
});
test('speedOf: which rating each time control plays for', () => {
  assert.deepEqual(['10+0', '10+5', '15+10', '30+0', '30+20'].map(speedOf), ['rapid', 'rapid', 'rapid', 'classical', 'classical']);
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
test('a state that repeats the same times keeps the countdown going', () => {
  const s = { moves: 'e2e4 e7e5', wtime: 600000, btime: 600000, status: 'started' };
  assert.equal(clockSince(null, 0, s, 5000), 5000);
  assert.equal(clockSince(s, 5000, { ...s, bdraw: true }, 9000), 5000);   // a draw offer, or the same game after a reconnect
  assert.equal(clockSince(s, 5000, { ...s, wtime: 596000 }, 9000), 9000);
  assert.equal(clockSince(s, 5000, { ...s, moves: s.moves + ' g1f3' }, 9000), 9000);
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

test('syncAction: which way the sign-in is copied between this device and the account', () => {
  const a = { token: 'a', id: 'a', name: 'A' }, b = { token: 'b', id: 'b', name: 'B' };
  assert.equal(syncAction('signin', a, b), 'pull');      // the account's replaces the device's
  assert.equal(syncAction('signin', a, null), 'push');
  assert.equal(syncAction('signin', null, b), 'pull');
  assert.equal(syncAction('signin', null, null), 'none');
  assert.equal(syncAction('connected', a, b), 'push');   // a new connection beats the account's older one
  assert.equal(syncAction('connected', a, null), 'push');
  assert.equal(syncAction('open', a, b), 'pull');
  assert.equal(syncAction('open', null, b), 'pull');
  assert.equal(syncAction('open', a, null), 'none');
  assert.equal(syncAction('open', a, a), 'none');
});
test('adopt takes a sign-in from the account, and nothing else that came with it', () => {
  adopt({ token: 't', id: 'rook', name: 'Rook', extra: 1 });
  assert.deepEqual(session(), { token: 't', id: 'rook', name: 'Rook' });
});

/* ---------- the client, against the local fake ---------- */
const id = 'fakegame';
let fake;
const post = path => fetch(fake.url + path, { method: 'POST' });
const log = async () => (await fetch(fake.url + '/_fake/log')).json();
const fresh = async () => {
  await post('/_fake/reset');
  store.set('sf-chess-li-session', JSON.stringify({ token: 'fake-token', id: 'tester', name: 'Tester' }));
};
const until = async (ok, ms = 4000) => {
  const end = Date.now() + ms;
  while (!ok()) { if (Date.now() > end) throw new Error('timed out'); await new Promise(r => setTimeout(r, 20)); }
};
before(async () => { fake = await startFake(0); useHost(fake.url); });
after(() => fake.close());

test('seek ends with a game on the event stream', async () => {
  await fresh();
  const stop = new AbortController(), seen = [];
  let seeking;
  const events = eventStream({ signal: stop.signal, onEvent: e => seen.push(e), onOpen: () => { seeking = seek('10+0', false, stop.signal); } });
  await until(() => seen.some(e => e.type === 'gameStart'));
  await seeking;   // Lichess closes the seek once it is taken
  assert.equal((await playing())[0].gameId, id);
  stop.abort(); await events;
});
test('a silent stream is given up after idleMs', async () => {
  await fresh();
  await seek('10+0', false, new AbortController().signal);
  await assert.rejects(gameStream(id, { signal: new AbortController().signal, idleMs: 200, onOpen: () => void post('/_fake/silent') }));
});
test('a stream the server closes resolves', async () => {
  await fresh();
  await seek('10+0', false, new AbortController().signal);
  const seen = [];
  const o = gameStream(id, { signal: new AbortController().signal, onEvent: e => seen.push(e) });
  await until(() => seen.length > 0);
  assert.equal(seen[0].type, 'gameFull');
  await post('/_fake/drop'); await o;
});
test('perfs reads the rapid and classical ratings', async () => {
  await fresh();
  assert.deepEqual(await perfs(), { rapid: { rating: 1500, prov: false }, classical: { rating: 1620, prov: true } });
});
test('a revoked token forgets the session', async () => {
  await fresh();
  await post('/_fake/revoke');
  await assert.rejects(playing(), e => e.status === 401);
  assert.equal(session(), null);
});
test('a rejected token is reported, so the account copy can go too', async () => {
  await fresh();
  const gone = [];
  onRejected(t => gone.push(t));
  await post('/_fake/revoke');
  await playing().catch(() => {});
  assert.deepEqual(gone, ['fake-token']);
  assert.equal(session(), null);
});
/* ---------- puzzles (before the 429 test, which leaves the client waiting a minute) ---------- */
const seenBy = async () => (await fetch(fake.url + '/_fake/puzzles')).json();
test('scopes: what the token may do, and nothing without one', async () => {
  await fresh();
  assert.ok((await scopes()).includes('puzzle:write'));
  forgetHere();
  assert.deepEqual(await scopes(), []);
});
test('scopes: a token from before puzzles has only board:play', async () => {
  await fresh();
  await post('/_fake/old-token');
  store.set('sf-chess-li-session', JSON.stringify({ token: 'old-token', id: 'tester', name: 'Tester' }));
  assert.deepEqual(await scopes(), ['board:play']);
});
test('puzzles load without a sign-in, and without the token when asked', async () => {
  await fresh();
  const d = await puzzleDaily();
  assert.equal(d.puzzle.initialPly, 10);
  assert.deepEqual(d.puzzle.solution, ['g2e4', 'c4e2', 'd4f3']);
  assert.equal((await puzzleById(d.puzzle.id)).puzzle.id, d.puzzle.id);
  await puzzleNext({ angle: 'fork', difficulty: 'harder', auth: false });
  await puzzleNext({ auth: true });
  const seen = await seenBy();
  assert.deepEqual(seen.map(x => [x.path, x.auth]), [
    ['/api/puzzle/daily', false], ['/api/puzzle/' + d.puzzle.id, false],
    ['/api/puzzle/next?angle=fork&difficulty=harder', false], ['/api/puzzle/next', true]]);
});
test('puzzleReport sends one result and returns the rating change', async () => {
  await fresh();
  assert.equal(await puzzleReport({ id: 'Pz001', win: true, rated: true }), 9);
  assert.equal(await puzzleReport({ id: 'Pz001', win: false, rated: false }), -9);
  const sent = (await seenBy()).filter(x => x.path.startsWith('/api/puzzle/batch'));
  assert.deepEqual(sent.map(x => [x.path, x.auth, JSON.parse(x.body)]), [
    ['/api/puzzle/batch/mix', true, { solutions: [{ id: 'Pz001', win: true, rated: true }] }],
    ['/api/puzzle/batch/mix', true, { solutions: [{ id: 'Pz001', win: false, rated: false }] }]]);
});

test('after 429 nothing more is sent', async () => {
  await fresh();
  await post('/_fake/rate-limit');
  const first = await resign(id).catch(e => e);
  assert.equal(first.status, 429);
  const n = (await log()).length;
  const second = await seek('10+0', true, new AbortController().signal).catch(e => e);
  assert.equal(second.status, 429);
  assert.equal((await log()).length, n);
  // the message names what Lichess refused (not what we held back since), its reason and the time left
  const text = limitText(second, second.until - 41500);
  assert.equal(text, 'Lichess refused your game action (too many requests). Try again in 42 seconds. Lichess said: “Too many requests”');
});
