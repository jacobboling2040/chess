// Checks for src/puzzles.ts. Run: node --test scripts/puzzles.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Chess } from 'chess.js';
import { DIFFICULTIES, THEMES, isRight, reportOf, seenAdd, startOf } from '../src/puzzles.ts';
import { PUZZLE } from './fake-lichess.mjs';

test('startOf: the position before the opponent sets the puzzle up, that move, and who solves', () => {
  const s = startOf(PUZZLE);
  assert.deepEqual(s.last, { from: 'h1', to: 'f1' });
  assert.equal(s.solver, 'b');
  const g = new Chess(s.fen); g.move(s.last);
  assert.equal(g.fen(), 'r1b1kbnr/pppp1Npp/8/8/2BnP3/8/PPPP1PqP/RNBQKR2 b Qkq - 1 6');
});
test('isRight: the listed move, or any move that mates', () => {
  const back = '6k1/5ppp/8/8/8/8/5PPP/R3R1K1 w - - 0 1';
  assert.equal(isRight(back, 'a1a8', 'a1a8'), true);
  assert.equal(isRight(back, 'e1e8', 'a1a8'), true);    // mates too
  assert.equal(isRight(back, 'a1a7', 'a1a8'), false);   // legal, but not it
  const promo = '8/4P1k1/8/8/8/8/6K1/8 w - - 0 1';
  assert.equal(isRight(promo, 'e7e8q', 'e7e8q'), true);
  assert.equal(isRight(promo, 'e7e8n', 'e7e8q'), false);
});
test('seenAdd keeps the last 200, once each', () => {
  let l = [];
  for (let i = 0; i < 250; i++) l = seenAdd(l, 'p' + i);
  assert.equal(l.length, 200);
  assert.equal(l.at(-1), 'p249');
  assert.equal(l[0], 'p50');
  l = seenAdd(l, 'p100');
  assert.equal(l.filter(x => x === 'p100').length, 1);
  assert.equal(l.at(-1), 'p100');
});
test('the lists start with the defaults', () => {
  assert.equal(THEMES[0].key, 'mix');
  assert.ok(THEMES.length >= 12);
  assert.deepEqual(DIFFICULTIES, ['easiest', 'easier', 'normal', 'harder', 'hardest']);
});
test('reportOf: a puzzle is sent once, a failure the moment it happens', () => {
  let r = reportOf([], 'a', false);
  assert.deepEqual(r.send, { id: 'a', win: false });
  assert.equal(reportOf(r.reported, 'a', true).send, null);      // solving it after the mistake sends nothing more
  r = reportOf(r.reported, 'b', true);
  assert.deepEqual(r.send, { id: 'b', win: true });
  r = reportOf(r.reported, 'c', true);
  assert.equal(reportOf(r.reported, 'a', true).send, null);      // still remembered after others: never sent twice
});
