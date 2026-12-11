# Settings Follow the Account Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** A signed-in player's style and game choices follow them; sizes, effects and layout stay per device.

**Architecture:** `settings.ts` says which settings sync (pure, testable). `store.ts` notices changes in `save()`, and copies them to and from `settings/{uid}`.

**Spec:** `docs/superpowers/specs/2026-12-10-account-settings-design.md`

## Global Constraints

- No new dependencies. Only `src/online-db.ts` imports Firebase, and it stays code-split.
- Players who aren't signed in load nothing extra.
- No existing Firestore rule changes. No browser without asking.

## Review Focus

- Pressing a preset must not change a synced setting.
- Values from the account must never change a device-only setting.
- A pulled value must not be undone by an already-open New game dialog.
- A Stockfish game in progress keeps its strength.
- A change made while the first read is in flight must not be lost.

---

### Task 1: What syncs

**Files:** `src/settings.ts`, `scripts/settings.test.mjs`

**Interfaces:** `SYNC_FLAGS`, `isSynced(k)`, `styleCfg(cfg): Partial<Cfg>`, `mergeStyle(device: Cfg, account: unknown): Cfg`, `styleAction(accountHas, changedHere): 'push' | 'pull'`

- [ ] Test, watch it fail, implement, watch it pass: `node --test scripts/settings.test.mjs`

### Task 2: Rule

**Files:** `firestore.rules`, `scripts/test-rules.mjs`

- [ ] Add `settings/{uid}` checks, watch them fail, add the rule (one string `data`, 8000 max), watch them pass.
- [ ] Publish with the Firebase CLI after confirming the live rules match `main`.

### Task 3: Syncing

**Files:** `src/store.ts`, `README.md`

- [ ] `save()` and the Lichess choices notice a synced change; push after a short pause.
- [ ] Signed-in devices connect at startup and pull or push once.
- [ ] Presets and the highlighted preset ignore synced switches.
- [ ] `npm run build`, all tests, commit, open the PR.
