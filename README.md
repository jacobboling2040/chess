<img src="assets/icon.svg" width="64" height="64" alt="">

# Chess

Play chess in the browser: against Stockfish, with two players on one device, or online (quick play, ranked games with Elo ratings, and lobbies). It's a static site: GitHub Pages hosts it and Firebase (Anonymous Auth and Cloud Firestore) handles online play.

## Files

| Path | What it is |
|---|---|
| `index.html` | The page |
| `css/style.css` | Styles |
| `js/app.js` | The game: board, engine, review, themes and the online module |
| `js/online-db.js` | A thin Firestore and Anonymous Auth adapter, loaded only when someone opens the Online tab |
| `js/firebase-config.js` | Your Firebase web config (**fill this in**) |
| `vendor/chess.js` | chess.js 0.10.3, the rules library (BSD-2) |
| `vendor/stockfish.asm.js` | Stockfish 10, the asm.js build. It runs in a Web Worker (GPLv3, see `vendor/stockfish.COPYING`) |
| `firestore.rules` | Firestore security rules |
| `firebase.json` | Firebase CLI config for deploying the rules and running the local emulator |

vs Stockfish and Two players work with no setup. Online play needs a Firebase project.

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

### Test online play without a real project

```sh
npx firebase-tools emulators:start --only auth,firestore --project demo-chess
```

Open `http://localhost:8000/?emulator` in two browsers (for example one normal window and one incognito window). With `?emulator`, the page uses the local emulators and a demo config. The emulator also enforces `firestore.rules`.

## Notes and known limits

- **Ratings are client-trusted.** The rules stop players from editing other players' ratings, but a determined player could inflate their own. Server-side checks need Cloud Functions, which require the paid Blaze plan.
- Old queue entries and abandoned lobbies stay in Firestore. The app ignores queue entries older than 5 minutes and lobbies older than 3 hours. To delete them automatically, add a Firestore TTL policy on `created` or a scheduled function.
- Ideas for later: chess clocks, a rematch button, and server-side move validation.
