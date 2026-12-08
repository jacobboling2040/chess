<img src="assets/icon.svg" width="64" height="64" alt="">

# Chess

Play chess in the browser: against Stockfish, with two players on one device, or online (quick play, ranked games with Elo ratings, and lobbies). It's a static site: GitHub Pages hosts it and Firebase (Anonymous Auth and Cloud Firestore) handles online play.

## Files

TypeScript, built with [Vite](https://vite.dev). Dependencies come from npm.

| Path | What it is |
|---|---|
| `index.html` | The page (Vite entry) |
| `src/main.ts` | Entry: loads the ui-sdk elements, then the app |
| `src/app.ts` | The game: board, review, themes, command palette and the online module |
| `src/engine.ts` | Starts Stockfish in a Web Worker, with a small built-in engine as the fallback |
| `src/online-db.ts` | A thin Firestore and Anonymous Auth adapter, code-split and loaded only when someone opens the Online tab |
| `src/firebase-config.ts` | Your Firebase web config |
| `src/levels.ts`, `src/themes.ts`, `src/types.ts`, `src/dom.ts` | Strength presets, mood presets, Firestore document types, DOM helpers |
| `src/style.css` | Styles |
| `public/stockfish.asm.js` | Stockfish 10, the asm.js build. It runs in a Web Worker (GPLv3, see `public/stockfish.COPYING`) |
| `firestore.rules` | Firestore security rules |
| `firebase.json` | Firebase CLI config for deploying the rules and running the local emulator |
| `.github/workflows/deploy.yml` | Builds the site and deploys it to GitHub Pages on every push to `main` |

Libraries: [chess.js](https://github.com/jhlywa/chess.js) (rules), [firebase](https://www.npmjs.com/package/firebase) (online play), [@ui-sdk/web](https://ui-sdk.dev) (menu, dialogs, tabs, command palette).

vs Stockfish and Two players work with no setup. Online play needs a Firebase project.

## 1. Set up Firebase (free Spark plan)

1. Go to <https://console.firebase.google.com>, choose **Add project**, and create a project. You can skip Analytics.
2. Under **Build → Authentication**, choose **Get started**. On the **Sign-in method** tab, enable **Anonymous**.
3. Under **Build → Firestore Database**, choose **Create database**, then choose a location and **production mode**.
4. Under **Project settings → General → Your apps**, add a **Web app** (`</>`). You don't need Firebase Hosting. Copy the `firebaseConfig` values into `src/firebase-config.ts`.
5. Deploy the security rules. Either paste `firestore.rules` into **Firestore → Rules** and choose **Publish**, or use the CLI:
   ```sh
   npx firebase-tools login
   npx firebase-tools deploy --only firestore:rules --project YOUR_PROJECT_ID
   ```
6. After the site is live, add your Pages domain (for example `yourname.github.io`) under **Authentication → Settings → Authorized domains**. Optionally, in the Google Cloud console, restrict the API key to that domain as well.

The config values in `firebase-config.ts` aren't secret. Access is controlled by the rules.

## 2. Host on GitHub Pages

The site needs a build step now, so Pages deploys from GitHub Actions:

1. Go to **Settings → Pages** and set **Source** to **GitHub Actions**.
2. Push to `main`. The workflow in `.github/workflows/deploy.yml` runs `npm run build` and publishes `dist/`. The site appears at `https://<user>.github.io/chess/`.

## Run locally

```sh
npm install
npm run dev          # dev server with hot reload, http://localhost:5173
npm run typecheck    # tsc --noEmit
npm run build        # typecheck + production build into dist/
npm run preview      # serve dist/
```

### Test online play without a real project

```sh
npx firebase-tools emulators:start --only auth,firestore --project demo-chess
```

Run `npm run dev`, then open `http://localhost:5173/?emulator` in two browsers (for example one normal window and one incognito window). With `?emulator`, the page uses the local emulators and a demo config. The emulator also enforces `firestore.rules`.

## Notes and known limits

- **Ratings are client-trusted.** The rules stop players from editing other players' ratings, but a determined player could inflate their own. Server-side checks need Cloud Functions, which require the paid Blaze plan.
- Old queue entries and abandoned lobbies stay in Firestore. The app ignores queue entries older than 5 minutes and lobbies older than 3 hours. To delete them automatically, add a Firestore TTL policy on `created` or a scheduled function.
- Ideas for later: chess clocks, a rematch button, and server-side move validation.
