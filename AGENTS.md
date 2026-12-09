# Notes for coding agents

A browser chess app: React 19 + TypeScript (strict) + Vite, chess.js for rules, Stockfish in a Web Worker, Firebase (Anonymous Auth + Firestore) for online play. Static site on GitHub Pages. Read [CONTRIBUTING.md](CONTRIBUTING.md) for the full rules; this file is the short version plus things agents tend to get wrong.

## Commands

```sh
npm ci
npm run build        # tsc --noEmit + vite build. The required CI check. Run it before you call a change done.
npm run dev          # http://localhost:5173 ; add ?emulator to use local Firebase emulators
npx firebase-tools emulators:start --only auth,firestore --project demo-chess
```

There's no test suite and no linter. Verify behaviour in a real browser (headless is fine) and check the console for errors. Say what you didn't verify.

## Where things are

The README's **Files** table maps every source file. The main ones:

- `src/store.ts` holds all game, engine, review, settings and online state as one mutable store. Components subscribe through `useSyncExternalStore` and re-render on `emit()`. Put new state here, not in component `useState`, unless it's purely local UI (hover, open/closed).
- `src/online-db.ts` is the only file that imports Firebase. It's code-split; don't import it statically from anything else.
- `docs/look-and-feel.md` is the agreed visual direction. Read it before changing any effect, light, particle or animation.
- `src/settings.ts` defines every look-and-feel switch. New visual effects get a setting, respect the Full / Lite / Minimal presets, and go through `mo()` so reduced motion turns them off.
- `firestore.rules` is security-critical. Never loosen it to make a feature work without saying so explicitly in the PR.

## Rules

- **Work on a branch and open a PR into `main`.** `main` is protected: no direct pushes, no force-pushes, and the `typecheck-build` check must pass. Every merge deploys to production.
- **One change per PR.** Don't mix refactors or formatting into a fix.
- **Match the surrounding style:** 2 spaces, single quotes, semicolons, compact code, comments that explain why. Don't reformat lines you didn't change.
- **No new dependencies** without a clear reason given in the PR.
- **Don't edit** `public/stockfish.asm.js` (vendored GPLv3 build), `package-lock.json` by hand, or `src/firebase-config.ts` (it points at the live project).
- **Don't deploy** Firestore rules or touch the live Firebase project. Use the emulators.
- **Keep the README current** when you add files, features, settings, shortcuts or pack formats.
- **Commit messages:** an imperative sentence, no `feat:`-style prefix, no trailing period. Example: `Show net material difference instead of a growing capture list`.
- **PR descriptions:** what changed and why, then a **Testing** section listing what you checked and what you didn't. Follow `.github/pull_request_template.md`.

## Writing style for docs and UI text

Plain, short sentences. Name the exact UI path in bold (**Menu → Issues**, **Settings › Motion**). No marketing language.
