# Contributing

Thanks for helping. Bug reports, ideas and pull requests are all welcome.

## Reporting bugs and ideas

- **In the app:** **Menu → Issues**, or "Report a bug" in the command palette. No GitHub account needed. Reports become GitHub issues within about 15 minutes.
- **On GitHub:** open an issue with the **Bug report** or **Feature request** form.
- **Security problems** (for example a hole in `firestore.rules`): don't open a public issue. See [SECURITY.md](SECURITY.md).

Look through the open issues first, in case someone already reported it.

## Setting up

You need Node 22 (the version CI uses) and npm.

```sh
npm install
npm run dev          # http://localhost:5173
npm run build        # typecheck + production build; this is what CI runs
```

vs Stockfish and Pass & play work with no setup. To work on online play, run the Firebase emulators instead of using the real project:

```sh
npx firebase-tools emulators:start --only auth,firestore --project demo-chess
```

Then open `http://localhost:5173/?emulator` in two browsers (for example a normal window and an incognito one). The emulator enforces `firestore.rules`, so rule changes can be checked locally too.

The [README](README.md) has a table of what each file does.

## Making a change

1. **Talk first for big changes.** For a new feature or a large refactor, open an issue (or comment on one) before you write a lot of code, so we can agree on the approach.
2. **Branch from `main`.** Use a short, descriptive name like `fix-castling-premove` or `chess-clocks`. Fork the repo if you don't have write access.
3. **Keep the PR to one thing.** A bug fix and an unrelated cleanup are two PRs.
4. **Open a pull request into `main`** and fill in the template.

### Rules on `main`

`main` is protected by a [repository ruleset](.github/rulesets/main.json):

- Every change goes through a pull request. Nobody pushes to `main` directly.
- The **typecheck-build** check (`.github/workflows/ci.yml`, which runs `npm run build`) must pass before merging.
- `main` can't be force-pushed or deleted.

Every merge to `main` deploys to GitHub Pages straight away, so `main` should always be playable.

## Checking your change

There's no automated test suite yet, so:

- `npm run build` must pass with no TypeScript errors.
- Play through what you changed in the browser, and check the browser console for errors.
- Try it on a narrow (phone-sized) window if it touches layout or input. Input changes should work with mouse, touch and keyboard.
- If it touches online play or `firestore.rules`, test it against the emulators with two browsers.
- Try it with **Settings → Minimal** and with your OS's reduced-motion setting on if it adds an effect or animation.

Say in the PR what you tested and what you didn't.

## Code style

Match the code around you. In short:

- TypeScript in strict mode. Avoid `any` and non-null `!` unless there's no reasonable alternative.
- 2-space indents, single quotes, semicolons.
- Game, engine and online state live in the store (`src/store.ts`). Components read it and re-render on `emit()`; don't add a second source of truth in component state for things the store owns.
- Keep effects behind a setting in `src/settings.ts` so Lite and Minimal can turn them off, and respect reduced motion (`mo()` in the store).
- Don't add a dependency without a good reason. Firebase code stays in `src/online-db.ts`, which is loaded only when someone picks Online.
- Comments say *why*, not *what*.

### Commit messages and PR titles

Write the summary as a plain sentence in the imperative, with no prefix and no trailing period. For example: `Show net material difference instead of a growing capture list`. Add a body when the reason for the change isn't obvious.

### Docs

If you add a file, a feature, a setting or a keyboard shortcut, update the [README](README.md): the Files table, the **Using it** section, or the custom pieces and animations formats.

## Firestore rules

`firestore.rules` is the only thing standing between players and each other's data, so changes there get extra review:

- Explain in the PR what each rule change allows that wasn't allowed before.
- Test both what should now work and what should still be refused, against the emulator.
- Merging doesn't deploy rules. The maintainer deploys them by hand after merging.

## License

This project is licensed under the [GNU GPL v3 or later](LICENSE). By sending a contribution, you agree that it's licensed the same way. The bundled Stockfish (`public/stockfish.asm.js`) is also GPLv3; see `public/stockfish.COPYING`.
