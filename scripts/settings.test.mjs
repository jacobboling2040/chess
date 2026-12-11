// Checks for which settings follow a signed-in player (src/settings.ts). Run: node --test scripts/settings.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { PRESETS, SYNC_FLAGS, defaultCfg, isSynced, mergeStyle, styleAction, styleCfg } from '../src/settings.ts';

test('board helpers follow the player; effects, sizes and layout stay', () => {
  for (const k of ['coords', 'targets', 'lastmv', 'evalbar', 'plates', 'caps', 'confirm']) assert.equal(isSynced(k), true, k);
  for (const k of ['gx', 'fog', 'lighting', 'tilt', 'slide', 'uianim', 'chip', 'autohide', 'push']) assert.equal(isSynced(k), false, k);
});
test('no preset turns a synced switch off', () => {
  for (const [name, off] of Object.entries(PRESETS)) for (const k of Object.keys(off)) assert.ok(!SYNC_FLAGS.includes(k), name + ' ' + k);
});
test('what is saved to the account', () => {
  const s = styleCfg({ ...defaultCfg(), pieces: 'x', colors: { acc: '#ff0000' }, sfDelay: 20, bsize: 60, lighting: false });
  assert.equal(s.pieces, 'x');
  assert.deepEqual(s.colors, { acc: '#ff0000' });
  assert.equal(s.sfDelay, 20);
  assert.equal(s.coords, true);
  assert.equal('bsize' in s, false);
  assert.equal('lighting' in s, false);
});
test('the account changes only what follows the player', () => {
  const device = { ...defaultCfg(), bsize: 60, lighting: false };
  const got = mergeStyle(device, { coords: false, pieces: 'x', colors: {}, bsize: 90, lighting: true });
  assert.equal(got.coords, false);
  assert.equal(got.pieces, 'x');
  assert.equal(got.bsize, 60);
  assert.equal(got.lighting, false);
});
test('values of the wrong kind from the account are ignored', () => {
  const device = { ...defaultCfg(), coords: false, sfDelay: 30 };
  for (const bad of [null, 'nonsense', { coords: 'yes', sfDelay: 'slow', pieces: 7 }]) assert.deepEqual(mergeStyle(device, bad), device);
});
test('the account wins, unless it has nothing or this device changed something', () => {
  assert.equal(styleAction(true, false), 'pull');
  assert.equal(styleAction(false, false), 'push');
  assert.equal(styleAction(true, true), 'push');
});
