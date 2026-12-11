// Checks that connecting keeps a Google player signed in (src/online-db.ts), against the local emulators:
//   npx firebase-tools emulators:exec --only auth,firestore --project demo-chess "node scripts/test-sign-in.mjs"
import assert from 'node:assert/strict';
import { initializeApp } from 'firebase/app';
import { getAuth, connectAuthEmulator, signInWithCredential, GoogleAuthProvider } from 'firebase/auth';
import { connect } from '../src/online-db.ts';

globalThis.location = { search: '?emulator' };
const config = { apiKey: 'demo-key', projectId: 'demo-chess', authDomain: 'localhost' };

// stands in for the sign-in a browser would have saved from last time
const auth = getAuth(initializeApp(config));
connectAuthEmulator(auth, 'http://127.0.0.1:9099', { disableWarnings: true });
const { user } = await signInWithCredential(auth, GoogleAuthProvider.credential(JSON.stringify({ sub: 'returning', email: 'returning@example.com', email_verified: true })));

const got = await connect(config);
await new Promise(r => setTimeout(r, 1500));   // an anonymous sign-in started by connect would land by now
assert.equal(auth.currentUser?.uid, user.uid, 'connecting replaced the signed-in player');
assert.equal(got.uid, user.uid, 'connect reports the signed-in player');
assert.equal(got.google, true, 'the Google player is reported as one');
console.log('sign-in ok');
process.exit(0);
