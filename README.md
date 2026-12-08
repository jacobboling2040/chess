<img src="assets/icon.svg" width="64" height="64" alt="">

# Chess

Play chess in the browser: against Stockfish, with two players on one device, or online (quick play, ranked games with Elo ratings, and lobbies). It's a static site: GitHub Pages hosts it and Firebase (Anonymous Auth and Cloud Firestore) handles online play.

## Files

| Path | What it is |
|---|---|
| `index.html` | The page |
| `css/style.css` | Styles |
| `js/app.js` | The game: board, engine, review, themes and the online module |
| `js/online-db.js` | A thin Firestore and Anonymous Auth adapter, loaded only when someone picks Online in the New game dialog |
| `js/firebase-config.js` | Your Firebase web config (**fill this in**) |
| `vendor/chess.js` | chess.js 0.10.3, the rules library (BSD-2) |
| `vendor/stockfish.asm.js` | Stockfish 10, the asm.js build. It runs in a Web Worker (GPLv3, see `vendor/stockfish.COPYING`) |
| `firestore.rules` | Firestore security rules |
| `firebase.json` | Firebase CLI config for deploying the rules and running the local emulator |

vs Stockfish and Pass & play work with no setup. Online play needs a Firebase project.

## Using it

- **The mode button** (top right, also the **N** key) opens **New game**: pick Stockfish, Pass & play or Online and its options. Nothing changes until you press **Start game**, and it asks before throwing away a game in progress. Quick play and Ranked start straight from the dialog's Online pane.
- **☰** opens the menu: what you're playing, Take back / Hint, the move list, and (when online) your games, lobbies and the leaderboard. It hides again when you move or tap beside the board.
- **⚙ in the menu** opens Settings: mood and per-colour overrides, plus a switch (and often a slider) for every effect — coordinates, glyphs, fog, lights, grain, vignette, lean, animations and more. **Full / Lite / Minimal** set them all at once.
- **Ctrl/⌘ K** opens the command palette.

## 1. Set up Firebase (free Spark plan)

1. Go to <https://console.firebase.google.com>, choose **Add project**, and create a project. You can skip Analytics.
2. Under **Build → Authentication**, choose **Get started**. On the **Sign-in method** tab, enable **Anonymous**.
3. Under **Build → Firestore Database**, choose **Create database**, then choose a location and **production mode**.
4. Under **Project settings → General → Your apps**, add a **Web app** (`</>`). You don't need Firebase Hosting. Copy the `firebaseConfig` values into `js/firebase-config.js`.
5. Deploy the security rules. Either paste `firestore.rules` into **Firestore → Rules** and choose **Publish**, or use the CLI:
   ```sh
   npx firebase-tools login
   npx firebase-tools deploy --only firestore:rules --project YOUR_PROJECT_ID
   ```
6. After the site is live, add your Pages domain (for example `yourname.github.io`) under **Authentication → Settings → Authorized domains**. Optionally, in the Google Cloud console, restrict the API key to that domain as well.

The config values in `firebase-config.js` aren't secret. Access is controlled by the rules.

## 2. Host on GitHub Pages

```sh
git add -A && git commit -m "Chess web app"
gh repo create chess --public --source . --push      # or add a remote and push yourself
```

Then go to **Settings → Pages**, choose **Deploy from a branch**, and select your branch and `/ (root)`. The site appears at `https://<user>.github.io/chess/`.

## Run locally

Any static server works. Opening the file directly won't work, because the Stockfish worker needs http.

```sh
python3 -m http.server 8000      # then open http://localhost:8000
```

For live reload while editing (the page reloads on HTML/JS changes and swaps CSS in place):

```sh
npx browser-sync start --server --files "index.html,css/**/*.css,js/**/*.js" --port 5500 --no-open --no-ghost-mode
```

Online play against the real project fails on localhost unless `localhost` is an authorized domain (step 6) and the API key allows it.

### Test online play without a real project

```sh
npx firebase-tools emulators:start --only auth,firestore --project demo-chess
```

Open `http://localhost:8000/?emulator` in two browsers (for example one normal window and one incognito window). With `?emulator`, the page uses the local emulators and a demo config. The emulator also enforces `firestore.rules`.

## Notes and known limits

- **Ratings are client-trusted.** The rules stop players from editing other players' ratings, but a determined player could inflate their own. Server-side checks need Cloud Functions, which require the paid Blaze plan.
- Old queue entries and abandoned lobbies stay in Firestore. The app ignores queue entries older than 5 minutes and lobbies older than 3 hours. To delete them automatically, add a Firestore TTL policy on `created` or a scheduled function.
- Ideas for later: chess clocks, a rematch button, and server-side move validation.
