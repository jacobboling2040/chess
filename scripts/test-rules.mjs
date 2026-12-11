// Checks the Firestore rules for lichess/{uid} and settings/{uid} against the local emulators:
//   npx firebase-tools emulators:exec --only auth,firestore --project demo-chess "node scripts/test-rules.mjs"
import assert from 'node:assert/strict';

const AUTH = 'http://127.0.0.1:9099/identitytoolkit.googleapis.com/v1/accounts:';
const DOCS = 'http://127.0.0.1:8080/v1/projects/demo-chess/databases/(default)/documents/';

async function signUp(path, body) {
  const res = await fetch(AUTH + path + '?key=demo', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ returnSecureToken: true, ...body }) });
  assert.ok(res.ok, 'the auth emulator refused a test user: ' + res.status);
  const { idToken, localId } = await res.json();
  return { idToken, uid: localId };
}
// the emulator accepts an unsigned stand-in for what Google would send
const google = sub => signUp('signInWithIdp', {
  requestUri: 'http://localhost', returnIdpCredential: true,
  postBody: 'providerId=google.com&id_token=' + encodeURIComponent(JSON.stringify({ sub, email: sub + '@example.com', email_verified: true })),
});

const str = v => ({ stringValue: v });
const good = { token: str('lio_abc'), id: str('rook'), name: str('Rook') };
async function call(method, uid, user, fields, col = 'lichess') {
  const res = await fetch(DOCS + col + '/' + uid, {
    method,
    headers: { 'Content-Type': 'application/json', ...(user && { Authorization: 'Bearer ' + user.idToken }) },
    body: fields && JSON.stringify({ fields }),
  });
  await res.arrayBuffer();
  return res.status;
}

const owner = await google('owner'), other = await google('other'), anon = await signUp('signUp', {});

assert.equal(await call('PATCH', owner.uid, owner, good), 200, 'owner writes');
assert.equal(await call('GET', owner.uid, owner), 200, 'owner reads');

for (const [who, user] of [['another player', other], ['an anonymous player', anon], ['a signed-out visitor', null]]) {
  assert.equal(await call('GET', owner.uid, user), 403, who + ' reads');
  assert.equal(await call('PATCH', owner.uid, user, good), 403, who + ' writes');
  assert.equal(await call('DELETE', owner.uid, user), 403, who + ' deletes');
}
// an anonymous player has nothing to keep here, even under their own ID
assert.equal(await call('PATCH', anon.uid, anon, good), 403, 'anonymous writes their own');

for (const [what, fields] of [
  ['an extra field', { ...good, more: str('x') }],
  ['a missing field', { token: good.token, id: good.id }],
  ['a number for a token', { ...good, token: { integerValue: '1' } }],
  ['a very long token', { ...good, token: str('x'.repeat(257)) }],
  ['a very long name', { ...good, name: str('x'.repeat(65)) }],
]) assert.equal(await call('PATCH', owner.uid, owner, fields), 403, 'write with ' + what);

const list = await fetch(DOCS + 'lichess', { headers: { Authorization: 'Bearer ' + owner.idToken } });
assert.equal(list.status, 403, 'nobody lists the collection');

assert.equal(await call('DELETE', owner.uid, owner), 200, 'owner deletes');
const style = { data: str('{"theme":1}') };
const settings = (method, user, fields) => call(method, owner.uid, user, fields, 'settings');
assert.equal(await settings('PATCH', owner, style), 200, 'owner saves settings');
assert.equal(await settings('GET', owner), 200, 'owner reads settings');
for (const [who, user] of [['another player', other], ['an anonymous player', anon], ['a signed-out visitor', null]]) {
  assert.equal(await settings('GET', user), 403, who + ' reads settings');
  assert.equal(await settings('PATCH', user, style), 403, who + ' writes settings');
  assert.equal(await settings('DELETE', user), 403, who + ' deletes settings');
}
assert.equal(await call('PATCH', anon.uid, anon, style, 'settings'), 403, 'anonymous saves their own settings');
for (const [what, fields] of [
  ['an extra field', { ...style, more: str('x') }],
  ['no data', {}],
  ['a number', { data: { integerValue: '1' } }],
  ['too much', { data: str('x'.repeat(8001)) }],
]) assert.equal(await settings('PATCH', owner, fields), 403, 'settings write with ' + what);
console.log('rules ok');
