// Checks for src/lichess.ts. Run: node --test scripts/lichess.test.mjs (Node 26 loads the .ts file directly)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { clockMs, fmtClock, playable, replay, resultOf, seekBody } from '../src/lichess.ts';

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
