<img src="assets/icon.svg" width="64" height="64" alt="">

# Chess

Play chess in the browser: against Stockfish, with two players on one device, or online (quick play, ranked games with Elo ratings, lobbies, and games against Lichess players). Solve Lichess puzzles too. It's a static site: GitHub Pages hosts it, Firebase (Auth and Cloud Firestore) handles online play, and Lichess games talk to lichess.org straight from the browser.

## Files

React and TypeScript, built with [Vite](https://vite.dev). Dependencies come from npm.

| Path | What it is |
|---|---|
| `index.html` | The page (Vite entry) |
| `src/main.tsx` | Entry: mounts the React app |
| `src/store.ts` | The game state and logic: board, engine, review, themes, settings, command palette and the online module. Components read it and re-render when it changes |
| `src/App.tsx` | The page: board, corner buttons, menu and dialogs |
| `src/Board.tsx` | The board, player plates and eval bar, with click and drag input |
| `src/Menu.tsx` | The menu drawer: the game view (moves, review) and the settings view |
| `src/Dialogs.tsx` | The New game dialog, the command palette, and the promotion / game-over dialog |
| `src/Online.tsx` | The online panels: your game, nickname, games, lobbies and leaderboard |
| `src/Plan.tsx` | The planning overlay over the board: arrows, circles, the aiming cursor and premove boxes and queue tags, with their stepped animations |
| `src/lighting.ts` | The light model: which squares each piece lights (stepped bands), which squares are in a piece's shadow, and each light's flicker. Plain TypeScript, no rendering |
| `src/particles.ts` | Every particle: the glyphs they're drawn with, each kind (how it moves, fades and glows) and each mood's mix. Data only; new effects pick particles from here by name |
| `src/moments.ts` | The move and capture effects: what each live move gets (sized by the bigger of the attacker and the piece taken, and by the motion level) and the budget that keeps fast play from piling effects up. Plain TypeScript, no rendering |
| `src/strikes.ts` | The strike each attacking piece draws on its target (stab, stomp, cut, snipe, ram, slash, crush), as glyphs placed on the board. Plain TypeScript, no rendering |
| `src/jolts.ts` | The DOM side of the capture effects: the board tipping and recoiling, nearby pieces flinching, and the taken piece shattering |
| `src/air.ts` | The particle simulation: spawning, wind and gusts, the `calm` and `gust` hooks, and which squares glowing particles light. Plain TypeScript, no rendering |
| `src/fx.ts` | The effects layer: draws the lighting, source glows and the particles (as glyphs from one texture sheet) with PixiJS on a WebGL canvas under the pieces. Code-split and loaded only when **Stepped lighting**, **Drifting air**, fog or glints are on |
| `src/premove.ts` | Premove targets (from piece geometry) and the board with queued premoves played on it |
| `src/engine.ts` | Starts Stockfish in a Web Worker, with a small built-in engine as the fallback |
| `src/online-db.ts` | A thin Firestore and Auth adapter (anonymous, plus an optional Google sign-in), code-split and loaded only when someone picks Online in the New game dialog |
| `src/firebase-config.ts` | Your Firebase web config |
| `src/lichess.ts` | Everything that talks to Lichess: sign-in, matchmaking, game streams, moves, clocks and results |
| `src/Lichess.tsx` | The Lichess section of New game, the game panel in the menu, and the clocks |
| `src/puzzles.ts` | The rules for solving a Lichess puzzle: the starting position, which moves count as right, themes and difficulties. Plain TypeScript; the requests are in `src/lichess.ts` |
| `src/Puzzles.tsx` | New game › Puzzles and the puzzle card in the menu |
| `scripts/fake-lichess.mjs`, `scripts/lichess.test.mjs`, `scripts/puzzles.test.mjs` | A local stand-in for lichess.org (with one puzzle), and the checks for `src/lichess.ts` and `src/puzzles.ts` |
| `src/settings.ts` | The look-and-feel settings (every switch and slider), presets and colour overrides |
| `src/packs.ts` | Piece sets and animation styles: the built-ins, checks for custom ones, JSON packs, image import, and how styles play |
| `src/Packs.tsx` | Settings › Pieces, and the animation style picker and editor in Settings › Motion |
| `src/tint.ts` | Recolours a drawn piece set's artwork with the mood's piece colours |
| `public/pieces/` | Artwork for the drawn piece sets, with authors and licences in [CREDITS.md](public/pieces/CREDITS.md) |
| `src/levels.ts`, `src/themes.ts`, `src/types.ts`, `src/icons.tsx`, `src/controllers.ts` | Strength presets, mood presets, Firestore document types, icons, ui-sdk controllers |
| `src/style.css` | Styles |
| `public/stockfish.asm.js` | Stockfish 10, the asm.js build. It runs in a Web Worker (GPLv3, see `public/stockfish.COPYING`) |
| `firestore.rules` | Firestore security rules |
| `scripts/test-sign-in.mjs`, `scripts/test-rules.mjs` | Checks for the saved sign-in and the rules on stored Lichess connections and settings, run against the emulators |
| `scripts/settings.test.mjs` | Checks for which settings follow a signed-in player (`node --test scripts/settings.test.mjs`) |
| `firebase.json` | Firebase CLI config for deploying the rules and running the local emulator |
| `.github/workflows/deploy.yml` | Builds the site and deploys it to GitHub Pages on every push to `main` |
| `.github/workflows/ci.yml` | Typechecks and builds every pull request (the required `typecheck-build` check) |
| `.github/rulesets/main.json` | The branch ruleset protecting `main` |
| `docs/look-and-feel.md` | How the board should look and feel: pieces, light, shadow, motion and what effects must never do |
| `CONTRIBUTING.md`, `SECURITY.md`, `AGENTS.md` | How to contribute, how to report security problems, and notes for coding agents |

Libraries: [chess.js](https://github.com/jhlywa/chess.js) (rules), [PixiJS](https://pixijs.com) (lighting and particles, loaded only when those effects are on), [firebase](https://www.npmjs.com/package/firebase) (online play), [React](https://react.dev), [@ui-sdk/react](https://ui-sdk.dev) (menu, dialogs, tabs, command palette).

vs Stockfish, Pass & play and puzzles work with no setup. Quick play, Ranked and lobbies need a Firebase project. Lichess play needs only a Lichess account.

## Using it

- **The mode button** (top right, also the **N** key) opens **New game**: pick Stockfish, Pass & play or Online and its options. Nothing changes until you press **Start game**, and it asks before throwing away a game in progress. Quick play and Ranked start straight from the dialog's Online pane.
- **Sign in with Google** (**New game → Online**) is optional. It keeps your nickname, rating, Lichess connection and style on every device where you sign in.
  - **Follows you:** mood and colors, piece set and animation style, coordinates, legal moves, last move, evaluation bar, name plates, captured pieces, Stockfish strength, side and delay, board flipping, **Ask before abandoning a game**, and the Lichess time control and **Rated**.
  - **Stays on each device:** sizes, the **Light** and **Motion** effects, ground glyphs, fog, menu and button layout, piece sets you added yourself, and the puzzle theme, difficulty and **Rated**.
  - The first signed-in device to open the game sets the account's style. After that, a device takes the account's when it's opened.
  - The first sign-in with a Google account keeps this browser's nickname and rating. Signing in on another device switches it to that player, and what that device had is left behind. So sign in first where the rating you want to keep is.
  - **Sign out** removes Lichess from that device only. Your account stays connected.
  - Signing in or out reloads the page.
- **Play on Lichess** (**New game → Online**): a game against a Lichess player, on this app's board. Choose 10+0, 10+5, 15+10, 30+0 or 30+20, and whether it's **Rated**.
  - The first time, **Connect Lichess to play** takes you to lichess.org to approve the app. Quick play, Ranked and lobbies never need a Lichess account.
  - These are real Lichess games on your account: they appear in your history, rated ones change your rating, and Lichess's rules apply. There's no **Hint** or **Take back**, and takeback requests are declined.
  - Once connected, the pane shows your Lichess **Rapid** and **Classical** ratings, with the one the chosen time control plays for in bold. A `?` means Lichess still counts it as provisional.
  - After a rated game, the result shows your rating before and after, and the change: `1500 → 1508 (+8)`.
  - The plates show both clocks. The menu has **Offer draw**, **Resign** (or **Abort** before both sides have moved), **Claim win** if your opponent leaves, and **View on lichess.org**. There's no chat.
  - Reloading returns you to the game. Your clock keeps running while you're away.
  - **Disconnect** (same section) removes the app's access, and removes it from your account if you're signed in.
  - The Lichess connection only allows playing games and solving puzzles. It's kept in this browser's `localStorage`. If you sign in with Google, a copy is also kept in the project's database: the rules let only you read it, but whoever runs the project can see it.
- **Puzzles** (**New game → Puzzles**): the Lichess **Daily puzzle**, or **Start puzzles** for random ones. Pick a **Theme** (fork, pin, mate in 2, endgame…) and a **Difficulty** first if you like.
  - The opponent's last move plays, then it's your turn. Your side is at the bottom. Right moves get the opponent's reply. A wrong move is taken back, and the puzzle counts as failed, but you can keep trying. Any move that mates counts as right.
  - The menu has **Hint** (lights the piece to move), **View solution**, **Next puzzle** and **View on lichess.org**. Hint and View solution also count as failed, as on Lichess. There's no take back, Stockfish hint or eval bar.
  - Without a Lichess account, nothing is saved to Lichess. The app remembers the last 200 puzzles on this device and tries not to repeat them.
  - With Lichess connected, each finished puzzle goes to your Lichess puzzle history, and **Next puzzle** skips ones you've seen. **Rated** (on by default) decides whether it changes your puzzle rating. A connection made before puzzles was only for games: **Reconnect Lichess to save puzzle results** asks Lichess again.
  - Theme, difficulty and Rated stay on each device. Reloading restarts the puzzle you were on. A puzzle's result is sent once: a failure as soon as it happens, a win when you solve it without help.
- **☰** opens the menu: what you're playing, Take back / Hint, the move list, and (when online) your games, lobbies and the leaderboard. It hides again when you move or tap beside the board.
- **⚙ in the menu** opens Settings: mood and per-colour overrides, plus a switch (and often a slider) for every effect — coordinates, glyphs, fog, lighting, drifting air, lights, grain, vignette, lean, animations and more. **Full / Lite / Minimal** set the effect and layout switches at once, and leave the ones that follow your account as they are.
- **Lighting** (**Settings › Light**): each piece lights the squares around it in hard steps (bright on its own square, then dim, then faint), the way a roguelike lights its map. Pieces block light, so a rook's light stops at the pawn in front of it and leaves a shadow behind. Darkness and shadow show in the ground glyphs: darker squares fill in with denser, heavier marks, and squares in a piece's shadow turn a cool blue. Unlit squares are dimmed only a little, never hidden; **Darkness** sets how much. Each side's light leans toward the mood's colour, and a piece standing in the other side's light takes on that colour. **Pieces cast shadows**, **Flickering lights**, **Bloom** (a soft glow around each light) and **Drifting air** each have a switch. **Piece lights › Brightness** and **Light radius** also set the brightness and reach of the stepped lights. The agreed direction is in [docs/look-and-feel.md](docs/look-and-feel.md).
  - **Drifting air**: each mood has its own particles, all drawn as characters. Forest: rising embers `^`, blinking fireflies `*`, falling leaves and pollen. Crypt: cold wisps `~`, hanging dust, drips that splash, candle sparks and a rare soul-spark. Snowfield: snow `* +` that thickens in gusts, with wind streaks. Desert ruins: blown dust, sand streaks in gusts, heat wavering up and a rare windblown ember. Sunken temple: bubbles `o O`, glowing plankton, sinking silt and a drifting current. Moonlit garden: falling petals, pale moths `v w` and a few glowing motes. Starfall: twinkling stars `+ *`, drifting star dust and a meteor `\` now and then in gusts. Autumn hollow: falling leaves that blow across the board in gusts, and drifting seeds. Crystal cavern: blinking crystal glints `+ ×`, hanging dust, glowing motes and drips. Rain-soaked city: slanted rain `| \` that splashes, heavier in gusts, and neon-tinted mist. **Gentle** runs only each mood's main particles; **Lively** adds the rest and the gusts. **Amount** sets how many. **Glowing particles light the floor**: embers, fireflies, candle sparks, plankton, stars, meteors, crystal glints and moon motes light the empty square under them one step brighter as they pass.
  - Arrows and circles give off light in their own colour, flicker with the lights, shed sparks along their trail, and puff when drawn or cleared. Selecting a piece lights the squares it can reach a step brighter; the move dots appear outward from the piece, pulse in steps, and flare with sparks when you hover them (capture brackets go red-hot). **Settings › Motion › Animate move dots** turns the dot animations off.
  - Shader-pack touches, each with a switch in **Settings › Light**: **Drifting fog over the board** (a slow, blocky haze, thicker over dark squares; **Thickness** sets how much), **Glints on lit squares** (small pixel sparkles that catch the light as the board leans, and twinkle now and then when it's still), and **Colour grading** (a tone curve over the board: warm light from the top left, cool shade toward the far corner; **Strength** sets how much). **Lite** turns the fog off; **Minimal** turns all three off.
  - **Settings › Motion**: **Lively motion** (on by default) gives more flicker, more particles and gusts, glyph shimmer and parallax; off is Gentle. **Pieces breathe** gives every piece a slow, small swell, out of step with the others.
  - **Settings › Motion › Move, capture and check effects** (`src/moments.ts`, `src/strikes.ts`, `src/jolts.ts`):
    - **Strikes:** a capture is struck by the attacking piece in lit glyphs. A pawn stabs, a knight stomps, a bishop cuts, a rook rams, the queen slashes and the king crushes. A bishop taking from 3 or more squares away snipes: a line of light races down the diagonal ahead of it and the rest of the board dims for a moment.
    - **Size:** the bigger of the attacker and the piece taken sets how big the moment is. That's how much of the mood's debris is thrown and how far, how long it lingers, how far the light spreads (up to 4 squares), and how hard the board takes the blow.
    - **The blow:** the board tips toward the hit and recoils along the attack. Nearby pieces flinch and spring back. A third of the debris settles on the floor and fades the mood's own way.
    - **The taken piece:** with the **By piece** style, it shatters into chips. Other styles keep their own capture animation.
    - **Check:** sparks circle the king in check, and one hovers over each piece giving check. They flare when check lands, then settle. **Settings › Motion › Sparks circle a king in check** turns the circling off; the sparks then sit still on the king's corners, as they do on **Minimal** and with reduced motion.
    - **Plain moves (Lively only):** a trail of motes, a puff where the piece lands and a slight tip of the board.
    - **Levels:** **Gentle** keeps the strikes with half the debris, a softer tip, no recoil and at most 2 rings of light. **Lite** keeps the strikes (a snipe without the dimming), the debris and the flinch.
    - **Timing:** effects never make a move wait. A new move cuts the last move's light short, and in fast play the smallest effects are skipped. They play for live moves only, not when stepping through a game, and never move the board while you drag a piece.
    - **Needs:** the floor light needs **Stepped lighting**. The glyphs need the effects layer to be running.
  - The lighting, particles, fog and glints are drawn with WebGL (`src/fx.ts`), which is downloaded only when one of them is on. Colour grading is plain CSS and works without it. It's never loaded on **Minimal** or when your system asks for reduced motion. Without WebGL, the older CSS piece lights are used instead.
  - It draws only while something moves, at 30 frames a second for flicker and particles (full rate while a move animates), pauses when the tab is hidden, and uses at most 1.5× pixel density. If frames run slow, it halves the particles (and the capture debris), then turns off the capture rings and gusts, the floor light from glowing particles and bloom and drops to 1× density, then stops the particles. **High-quality effects** off (as in **Lite**) starts it with fewer particles, no wind and 1× density; **Lite** also turns off **Glowing particles light the floor**.
- **Settings › Pieces** picks the piece set: Glyphs (the default), Letters, one of nine drawn sets (Cburnett, Merida, Fantasy, Chessnut, MPChess, Celtic, Spatial, RhosGFX, Pixel) or your own. **Tint to mood** (on by default) colours the drawn sets with the mood's piece colours and lets them take on nearby light; off shows their original colours. **Settings › Motion** picks the animation style: **By piece** (the default, where each piece moves its own way: a pawn steps, a knight hops, a bishop glides, a rook shoves, the queen sweeps and the king walks), Slide, Hop, Snap, Blink, or your own. Both are in the command palette too.
- **Ctrl/⌘ K** opens the command palette.
- **Premoves** (vs Stockfish and online): on the opponent's turn, move your pieces as usual to queue moves. Each piece waits on its square as a ghost in dashed lantern light, with a number for its place in the queue, and they play one per turn when your turn comes. To set up a recapture, move a piece onto another of your own: it takes back if the opponent captures there. A queued move that turns out to be illegal cancels the rest of the queue, and pawns that reach the last rank become queens. **Right-click** the board or press **Esc** to cancel them.
- **Arrows and circles** for planning: **right-click** a square for a circle (corner brackets), or right-click and drag for an arrow (a trail of lit pixels). Marks cast a soft shadow and lean with the pieces; where a new mark crosses an older one, the older one dims on the squares they share. They take the mood's light; hold **Shift** for green, **Ctrl/⌘** for red or **Alt** for blue. Their stepped, roguelike animations (`src/Plan.tsx`) can be turned off in Settings › Motion. Drawing the same mark again removes it. A left-click on the board or any move clears them. On touch screens, the **↗** button by the menu turns on draw mode, where taps and drags draw instead of moving.

## Custom piece sets and animations

Anything added from Settings is kept in this browser (`localStorage`). Custom piece sets have a **↓** button that downloads them as a `.json` pack you can share; that file can be imported on any other browser.

### Piece sets

In **Settings › Pieces › Add your own piece set**:

- **Image files.** Pick 12 images whose names say the piece: `wK.svg`, `bN.png`, `white-knight.png`, `black_queen.webp`, or Wikimedia's `Chess_klt45.svg`. Six colourless images (`king.svg`, `queen.svg`…) make one set that's tinted with the mood's piece colours. Tick **Colour the pieces with the mood** to tint any one-colour silhouettes. SVGs are stored as they are (300 KB max each); other images are scaled down to 160 px.
- **A URL pattern**, such as `https://example.com/pieces/{c}{P}.svg`. `{c}` becomes `w`/`b`, `{P}` becomes `K Q R B N P`, `{p}` is the same in lower case, `{color}` becomes `white`/`black`, and `{piece}` becomes `king`, `queen`… Tinted URL sets need the server to send CORS headers, because CSS masks load in CORS mode.
- **A `.json` pack:**

```json
{ "type": "pieces", "name": "My set", "tint": false, "scale": 1,
  "pieces": { "wK": "https://…/wK.svg", "wQ": "…", "…": "…", "bP": "…" } }
```

`pieces` can also have the six colourless keys `K Q R B N P`, which turns on `tint`. Instead of `pieces`, a pack can give `"url": "<pattern>"`, or `"chars": {"k": "K", "q": "Q", …}` with an optional `"font"` for a set drawn from text. `scale` (0.3 to 1.6) sizes the pieces within their squares.

### Animation styles

**Settings › Motion › Make your own animation** opens an editor with a copy of the selected style. Change it, then press **Save style**. Saving again under the same name overwrites it. A style has up to four parts, and each part is a list of [Web Animations keyframes](https://developer.mozilla.org/docs/Web/API/Web_Animations_API/Keyframe_Formats) with an optional `easing` and `duration` (ms):

| Part | Plays on | |
|---|---|---|
| `move` | the moved piece, on its new square | it starts `{dx}`,`{dy}` px away, so the first keyframe usually translates by that |
| `leave` | a copy of the piece on the square it left | for vanish-and-reappear styles |
| `capture` | the piece that was taken | |
| `intro` | every piece, when a new game starts | staggered automatically |

String values can use the tokens `{dx}` `{dy}` (start offset, px), `{sq}` (square size, px), `{dist}` (squares travelled) and `{lift}` (a hop height, px). Combine them with `calc()`, for example `"translate(calc({dx}px * .5), calc({dy}px * .5 - {lift}px))"`. Allowed keyframe keys: `offset`, `easing`, `composite`, `transform`, `opacity`, `filter`, `scale`, `rotate`, `translate`.

```json
{ "type": "animation", "name": "Wobble", "about": "Spins in", "durationScale": 1.5, "light": "follow",
  "move": { "easing": "ease-out", "frames": [
    { "transform": "translate({dx}px,{dy}px) rotate(-180deg) scale(.5)" }, { "transform": "none" } ] } }
```

`durationScale` stretches the move time, which still follows the Speed slider. `light` says what the piece's light does: `follow` (slides with the piece), `fade` (fades in where it lands) or `none`. Any part you leave out (other than `leave`) uses Slide's. The Animate moves, Capture effect and Pieces drop in switches still turn the parts off. The move and capture effects (**Move, capture and check effects**) play on top of any style, timed to when the piece lands, and are not part of the pack format. A style with no `capture` part lets the taken piece shatter. By piece is built in code and can't be exported; a copy of it starts from Slide's parts.

### From code

The app exposes `window.chessApp`. Anything registered this way lasts for the page load only, so register it on every load:

```js
chessApp.addPieceSet({ name: 'Mine', url: '/pieces/{c}{P}.svg' });          // returns the new id
chessApp.addAnimation({ id: 'spin', name: 'Spin',                            // a part can be a function returning an Animation
  move: (el, { dx, dy, ms }) => el.animate([{ transform: `translate(${dx}px,${dy}px) rotate(-1turn)` }, { transform: 'none' }], { duration: ms }) });
chessApp.addPack([...]);  chessApp.usePieceSet('spin');  chessApp.useAnimation('spin');
chessApp.pieceSets; chessApp.animations;                                     // what's registered
```

Or set `window.chessPacks = [ … ]` before the app script runs. A saved choice that refers to a set registered from code is remembered, and applies once that set is registered.

## 1. Set up Firebase (free Spark plan)

1. Go to <https://console.firebase.google.com>, choose **Add project**, and create a project. You can skip Analytics.
2. Under **Build → Authentication**, choose **Get started**. On the **Sign-in method** tab, enable **Anonymous**, and **Google** if you want players to be able to sign in.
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

## 3. In-app bug reports → GitHub issues

Players report bugs and suggest features from **Menu → Issues** (or "Report a bug" in the command palette); no GitHub account needed. Each report is saved to the Firestore `reports` collection (create-only for players; see `firestore.rules`), and `.github/workflows/sync-reports.yml` runs every 15 minutes to turn new reports into issues labelled `bug` or `enhancement`.

1. Deploy the updated rules: `firebase deploy --only firestore:rules`.
2. In the Firebase console, open **Project settings → Service accounts → Generate new private key**.
3. In GitHub, add the whole JSON file as the repository secret `FIREBASE_SERVICE_ACCOUNT` (**Settings → Secrets and variables → Actions**).
4. Run the workflow once from the **Actions** tab to check it.

Without the secret, the workflow exits quietly and reports wait in Firestore until it's added.

## Run locally

```sh
npm install
npm run dev          # dev server with hot reload, http://localhost:5173
npm run typecheck    # tsc --noEmit
npm run build        # typecheck + production build into dist/
npm run preview      # serve dist/
```

Online play against the real project fails on localhost unless `localhost` is an authorized domain (step 6) and the API key allows it.

### Test online play without a real project

```sh
npx firebase-tools emulators:start --only auth,firestore --project demo-chess
```

Run `npm run dev`, then open `http://localhost:5173/?emulator` in two browsers (for example one normal window and one incognito window). With `?emulator`, the page uses the local emulators and a demo config. The emulator also enforces `firestore.rules`.

With the same emulators, two checks cover sign-in and the database rules:

```sh
npx firebase-tools emulators:exec --only auth,firestore --project demo-chess "node scripts/test-sign-in.mjs && node scripts/test-sign-in.mjs new && node scripts/test-rules.mjs"
```

### Test Lichess play without a Lichess account

```sh
node scripts/fake-lichess.mjs                              # a stand-in on port 8765
VITE_LICHESS_HOST=http://127.0.0.1:8765 npm run dev        # the app talks to it instead of lichess.org
node --test scripts/lichess.test.mjs                       # checks for src/lichess.ts (Node 22.18 or later)
```

The fake pairs you with an opponent that plays the first legal move. `POST http://127.0.0.1:8765/_fake/<name>` drives the awkward cases (a draw offer, a dropped connection, a revoked sign-in); the names are in the script. `VITE_LICHESS_HOST` is read when the app is built, so never set it for a real build.

## Notes and known limits

- **Ratings are client-trusted.** The rules stop players from editing other players' ratings, but a determined player could inflate their own. Server-side checks need Cloud Functions, which require the paid Blaze plan.
- Old queue entries and abandoned lobbies stay in Firestore. The app ignores queue entries older than 5 minutes and lobbies older than 3 hours. To delete them automatically, add a Firestore TTL policy on `created` or a scheduled function.
- Ideas for later: chess clocks, a rematch button, and server-side move validation.

## Contributing

Bug reports, ideas and pull requests are welcome. See [CONTRIBUTING.md](CONTRIBUTING.md) for setup, the rules on `main` and how to check a change, and [SECURITY.md](SECURITY.md) to report a security problem privately.

## License

[GNU GPL v3 or later](LICENSE). The bundled Stockfish is also GPLv3 (`public/stockfish.COPYING`). The drawn piece sets keep their own licences, listed in [public/pieces/CREDITS.md](public/pieces/CREDITS.md).
