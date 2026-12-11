# Account and Lichess Sign-in Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A player signs in with Google and their Lichess connection follows them to other devices.

**Architecture:** `online-db.ts` gains Google sign-in on top of the anonymous one. The Lichess token is copied to `lichess/{uid}` in Firestore; `localStorage` stays the copy that `lichess.ts` reads. `store.ts` decides when to copy which way.

**Tech Stack:** React 19, TypeScript, Firebase Auth and Firestore (already dependencies).

**Spec:** `docs/superpowers/specs/2026-12-10-account-lichess-design.md`

## Global Constraints

- No new dependencies. Only `src/online-db.ts` imports Firebase, and it stays code-split.
- Free Spark plan. No server code.
- Pop-up sign-in, never redirect.
- Playing without signing in works as before. No existing Firestore rule changes.
- Button text: **Sign in with Google**, **Sign out**. Hint under the first: "Keeps your rating and Lichess connection on all your devices."
- Never launch a browser without asking the owner.

## Review Focus

- A page reload while signed in must not replace the account with a new anonymous player.
- Signing out must not leave the old player's saved online game or Lichess token on the device.
- A pop-up that is closed or blocked leaves the player as they were, with a message for blocked.
- A dead token must not come back from the account after Lichess rejects it.
- A new Lichess connection must not be overwritten by the account's older one.

---

### Task 1: Database rule

**Files:** Modify `firestore.rules`. Create `scripts/test-rules.mjs`.

**Interfaces:** Produces collection `lichess/{uid}` with exactly `{ token: string; id: string; name: string }`.

- [x] **Step 1: Test.** `scripts/test-rules.mjs` makes emulator users over REST (two Google, one anonymous) and asserts status codes: owner may write, read and delete; another Google player, an anonymous player and a signed-out visitor get 403 for each; a write with an extra field, a missing field, a non-string or a token over 256 characters gets 403.
- [x] **Step 2: Run it, see it fail** (owner gets 403). Run: `npx firebase-tools emulators:exec --only auth,firestore --project demo-chess "node scripts/test-rules.mjs"`
- [x] **Step 3: Add the rule.** Owner only, and `'google.com' in request.auth.token.firebase.identities`. Limits: token 256, id 64, name 64. `get`, `create`, `update`, `delete`; no `list`.
- [x] **Step 4: Run it, all pass.**
- [x] **Step 5: Commit** `Let a signed-in player store their Lichess connection`

### Task 2: Turn it on in Firebase (live project `chess-eaef2`, owner asked for this)

- [x] **Step 1:** Confirm the live rules equal `firestore.rules` on `main`. If they differ, stop and show the owner.
- [x] **Step 2:** `firebase deploy --only firestore:rules --project chess-eaef2`
- [ ] **Step 3:** Enable Google sign-in with `firebase deploy --only auth` and a config file kept outside the repo (it holds the support email, which players see).
- [ ] **Step 4:** Confirm `jacobboling2040.github.io` is an authorized domain and Google is enabled.

### Task 3: Sign in and out

**Files:** Modify `src/online-db.ts`, `src/store.ts`, `src/types.ts`, `src/Online.tsx`, `src/style.css`.

**Interfaces:** Produces `connect()` → `{ uid, db, google: boolean }`; `signInGoogle(): Promise<void>`; `signOutAccount(): Promise<void>`; store `net.google`, `accountSignIn()`, `accountSignOut()`; `sessionStorage['sf-chess-account'] = 'signin'` across the reload.

- [ ] **Step 1: `connect()`** awaits `auth.authStateReady()` and calls `signInAnonymously` only when `auth.currentUser` is null.
- [ ] **Step 2: `signInGoogle()`** uses `linkWithPopup`; on `auth/credential-already-in-use` it uses `signInWithCredential` with `GoogleAuthProvider.credentialFromError`. Then `getIdToken(true)`.
- [ ] **Step 3: Store.** Keep the imported module from `netInit` so the pop-up opens straight from the click. `accountSignIn` runs inside `guard('signin', …)`, then sets the flag and reloads. `accountSignOut` runs inside `guard('signout', …)`, clears the Lichess token and `sf-chess-game`, signs out and reloads. On boot, the flag reopens **New game → Online**. `auth/popup-closed-by-user` is silent.
- [ ] **Step 4: UI.** One `AccountRow` at the top of `NewGameOnline`, shown once connected, above the nickname form too. No buttons during a live game or a search.
- [ ] **Step 5:** `npm run build` passes. **Commit** `Add Google sign-in to Online`

### Task 4: Keep Lichess with the account

**Files:** Modify `src/lichess.ts`, `src/store.ts`, `src/types.ts`, `README.md`. Test in `scripts/lichess.test.mjs`.

**Interfaces:** Produces in `lichess.ts`: `type SyncWhy = 'signin' | 'connected' | 'open'`; `syncAction(why: SyncWhy, device: Session | null, account: Session | null): 'pull' | 'push' | 'none'`; `adopt(s: Session): void`; `forgetHere(): void`; `onRejected(fn: (token: string) => void): void`.

- [ ] **Step 1: Test** `syncAction`:

```js
assert.equal(syncAction('signin', a, b), 'pull');
assert.equal(syncAction('signin', a, null), 'push');
assert.equal(syncAction('signin', null, null), 'none');
assert.equal(syncAction('connected', a, b), 'push');
assert.equal(syncAction('open', a, b), 'pull');
assert.equal(syncAction('open', a, null), 'none');
assert.equal(syncAction('open', a, a), 'none');
```

- [ ] **Step 2: Run it, see it fail:** `node --test scripts/lichess.test.mjs`
- [ ] **Step 3: Implement** the five names. `send()` calls the `onRejected` hook where it forgets a token after 401.
- [ ] **Step 4: Run it, all pass.**
- [ ] **Step 5: Store.** After `netInit`, when `net.google`, sync once. `liBoot` with `ok` sets the flag to `connected`. `liDisconnect` also deletes the account copy. The rejected hook deletes the account copy only when its token matches. A failed read or write shows "Lichess is connected here but wasn't saved to your account."
- [ ] **Step 6: README:** the sign-in, what is stored and who can read it, the Google provider setup step, both test commands.
- [ ] **Step 7:** `npm run build` passes. **Commit** `Keep the Lichess connection with the account`
- [ ] **Step 8:** Ask the owner before any browser check. Then open a PR with the spec's Security section in it.
