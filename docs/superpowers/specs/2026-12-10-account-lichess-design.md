# Sign in, and keep Lichess connected

## Why

The Lichess connection lives in one browser. A new device, another browser or cleared site data means connecting again. Players should sign in once and have Lichess ready.

## Goals

- **Sign in with Google** in **New game → Online**.
- After signing in, a connected Lichess account works on every device where the player signs in.
- Signing in keeps the current nickname and rating.
- Playing without signing in works as it does now.

## Not doing

- Passwords, email sign-in or any other provider.
- A server or the paid Firebase plan.
- "Sign in with Lichess".
- Merging the ratings or games of two players.
- Deleting an account from the app.

## Must not happen

- One player reading another's Lichess permission through the app.
- An existing player losing their nickname or rating just by updating.
- Sign-in being needed to open the app, play Stockfish or play on Lichess.

## Approaches

| Approach | Trade-off |
|----------|-----------|
| **A (picked)** Google sign-in, Lichess permission saved to the account | Free, no server. The permission is stored in our database. |
| B "Sign in with Lichess" as the login | Nothing stored, but needs a server, and each new device still goes through lichess.org. |
| Google sign-in, permission stays in the browser | Doesn't solve the problem. |

Picked by the project owner. It replaces the "Keeping the token in Firestore" paragraph in `2026-12-10-lichess-play-design.md`. That reasoning held for anonymous sign-in, which can't follow a player to another device.

## What the player sees

Not signed in. The button also shows above the nickname form, so a returning player doesn't have to invent a new nickname first.

```
[ Sign in with Google ]
Keeps your rating and Lichess connection on all your devices.

Playing as Rook · rating 1200   Rename
```

Signed in:

```
Signed in with Google   Sign out
Playing as Rook · rating 1200   Rename
```

Neither button is offered during a live game or a search.

## Accounts

- **First sign-in with a Google account:** it's linked to this browser's anonymous player. Same ID, so nickname, rating and games stay.
- **A Google account that already has a player:** the app switches to that player. The nickname and rating this browser had are left behind. So the device that signs in first decides which rating is kept.
- **Sign out:** removes the Lichess connection from this device and returns it to a new anonymous player. The account keeps its copy. Nothing is revoked on Lichess.
- Signing in or out reloads the page and reopens **New game → Online**. An unfinished Stockfish or pass-and-play game gets the usual warning first.

## The Lichess permission

Stored at `lichess/{uid}`: the token, Lichess ID and username. The browser keeps its own copy in `localStorage`, as today, and the Lichess code keeps reading that.

| When | What happens |
|------|--------------|
| Sign in, account has a permission | It replaces whatever this device had |
| Sign in, account has none, device has one | The device's is saved to the account |
| Connect Lichess while signed in | The new one is saved to the account |
| Open **Online** while signed in | The account's is copied to the device |
| **Disconnect** while signed in | Revoked on Lichess and removed from the account |
| Lichess rejects it (revoked or expired) | Removed from the device, and from the account if it's the same one, so it doesn't come back |

If the account can't be read or written, Lichess still works on this device and a short message says it wasn't saved.

## Constraints

- **Don't create an anonymous player over a signed-in one.** `online-db.ts` calls `signInAnonymously` on every connect. It must first wait for the saved sign-in to load, and sign in anonymously only if there is none.
- Use a pop-up, not a redirect. Redirect sign-in fails when the site and Firebase are on different addresses. The button stays disabled until Firebase has loaded, or the browser blocks the pop-up.
- Firebase stays code-split. Only `online-db.ts` imports it.
- After a return from lichess.org, the new permission must win over the account's older one.

## Database rules

One new block for `lichess/{uid}`. Read, write and delete only by that player, and only when signed in with Google. Writes carry exactly the three fields, as strings with length limits. No existing rule changes.

## Security

- The project owner, and anything holding the project's service account key (the `sync-reports` GitHub Action has it), can read every stored permission.
- Someone who gets into a player's Google account can play Lichess games as that player. The permission is still only `board:play`.
- Any script on the same web address can still read the browser's copy, as before.

This goes in the PR description.

## Owner's steps, before merging

Merging deploys the site, so do these first:

1. Firebase console, **Authentication → Sign-in method**: enable **Google**.
2. **Authentication → Settings → Authorized domains**: check `jacobboling2040.github.io` is listed.
3. **Firestore → Rules**: publish the new `firestore.rules`.

## Testing

- `npm run build`.
- Rules, against the emulators: owner allowed; another player, an anonymous player and a signed-out visitor refused.
- In a browser, with the emulators and the fake Lichess: each row of the table above, keeping a rating on first sign-in, switching to an existing player, sign out. Ask the owner before launching a browser.
- Needs a person: real Google sign-in and a real Lichess connection, on laptop and phone.

The README gets the sign-in step, the new setup steps and what is stored.

## Left to the builder

File layout, wording of error messages, and how the account copy is watched or fetched.
