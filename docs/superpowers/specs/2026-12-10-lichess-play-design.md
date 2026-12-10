# Play Lichess players

Date: 2026-12-10. Status: waiting for approval.

## Why

The app has few users, so Quick play often finds nobody. Online play gets a second option: a game against a Lichess player.

## Goals

- A **Play on Lichess** button in **New game → Online**, with a time control and a **Rated** switch.
- The game is played on this app's board, with its pieces, moods and effects.
- Success: a signed-in player presses one button, gets an opponent, and finishes the game with correct clocks and result.

## Not in this version

Chat, challenging a named player, playing the Lichess computer from the app, watching games, variants, blitz, bullet, correspondence games, and starting a Lichess search automatically from Quick play.

## Must never happen

- Playing on our own database needs a Lichess account.
- A Lichess game offers **Hint**, **Take back**, the eval bar or any engine help. Lichess forbids outside help, and the player's account would be at risk.
- Quick play, Ranked or lobbies behave differently than before.

## Constraints

- Static site: no server and no new dependency. Browser preflight requests to the sign-in and game endpoints pass (checked 2026-12-10). No real game has been played yet.
- Firebase code, `firestore.rules` and the live project don't change.
- Lichess decides moves, clocks and results. The app shows what Lichess reports.
- Random matching through this API is Rapid or slower.
- Lichess asks apps to send one request at a time (open streams aside) and to wait a minute after a "too many requests" reply.

## Approaches

| | What it is | Trade-off |
|---|---|---|
| **A (picked)** | Lichess in its own files, sharing the board | A little overlap, such as its own Resign and Draw buttons |
| B | Convert Lichess games into our database's game format | Lichess runs clocks and results, our code does them itself: exceptions throughout |
| C | Rework online play so both plug into one design | Rewrites working code with no automated tests |

A was picked for the lowest risk to current players.

## What the player sees

### New game → Online

The Lichess block sits below our own buttons. It doesn't need our nickname or a Firebase connection.

```
Lichess
[ 10+0 | 10+5 | 15+10 | 30+0 | 30+20 ]
Rated  ( off )
[ Play on Lichess ]
Playing as name · Disconnect
```

- Defaults: 10+0, not rated. The last choice is remembered in this browser.
- Not connected: the button reads **Connect Lichess to play**.
- Searching: the dialog closes onto an empty board, and the menu card shows the time spent and a **Cancel** button, as Quick play does. Starting another mode cancels the search. If Lichess ends the search with no opponent: "No opponent found" and a way to try again.
- A game already live on the account: pressing the button returns to it instead of searching.

### Connecting

The first press goes to lichess.org to approve the app, then returns to the same pane. The player presses **Play** to search. Leaving the page loses an unfinished Stockfish or pass-and-play game, so the usual "This ends your current game" warning comes first. Saying no on Lichess returns with a short message.

**Disconnect** revokes the app's access on Lichess and forgets it here. It isn't offered during a live game.

### The game

- Plates show name, title, rating and clock. Clocks show tenths under 10 seconds and don't run before both sides have moved.
- The menu card has **Offer draw** (or **Accept** / **Decline**), **Resign** (asks twice), and **View on lichess.org**.
- Before both sides have moved, **Abort** replaces **Resign**.
- If the opponent leaves, **Claim win** appears when Lichess allows it.
- Premoves, arrows and effects work as in other online games.
- Game over uses the usual dialog: result, reason, rating change for rated games, **Play again** (same settings), **Review game**.
- Reloading returns to the game. The clock keeps running meanwhile.
- Starting another mode during a live game asks first and says the clock keeps running on Lichess.

## How it works

- `src/lichess.ts`: everything that talks to Lichess (sign-in, streams, requests). It doesn't touch the board or the store.
- `src/Lichess.tsx`: the New game block, the game card and the clocks.
- `src/store.ts`: Lichess state, and a `'lichess'` mode next to `'online'`. Every place that now asks "is this online?" must be checked, because treating Lichess as an offline game would turn on **Hint** and **Take back**.

**Sign-in.** OAuth with PKCE, no registration. One permission: `board:play`. The access token lasts about a year and is kept in `localStorage`. If Lichess rejects it, the app forgets it and asks the player to connect again.

**Finding a game.** Open the event stream, then the seek. The seek lasts only while its request stays open, so Cancel and closing the page withdraw it. Any live standard game that the account has in progress and that Lichess marks as playable here is opened. This is also how a reload resumes. Correspondence games are ignored.

**Playing.** A move shows at once and is sent to Lichess. If Lichess refuses it or the request fails, the board goes back to what Lichess reports, with a message. A dropped stream reconnects and resyncs. The app never ends a Lichess game by its own rules (chess.js would call threefold repetition a draw; Lichess doesn't until it's claimed). Castling is accepted in both notations, `e1g1` and `e1h1`.

## Security note

`localStorage` is shared by every site on the same address, including other GitHub Pages sites under the same user name. Today `chess` is the only one (checked 2026-12-10). Any script running on that address could read the token and play games as that player. It can't do more than the one permission allows. This goes in the PR description. If another Pages site is added, give this app its own address.

Keeping the token in Firestore doesn't protect it: the Firebase sign-in that would fetch it sits in the same browser storage. It would also put every player's token in one database and need a rules change.

## Testing

- `npm run build`.
- In a headless browser with a fake Lichess answering the requests: sign-in return, search and cancel, moves both ways, clocks, castling, promotion, premove, draw, resign, abort, time out, dropped stream, rejected token.
- Check that **Hint** and **Take back** are unreachable in a Lichess game: menu, command palette and keyboard.
- Check Quick play and a lobby against the Firebase emulators.
- Needs a person: connecting a real account and playing a real game. A 10+0 game against the computer, started on lichess.org, is picked up by the app and disturbs nobody.

## Calls I made

- The time choices are 10+0, 10+5, 15+10, 30+0 and 30+20.
- Takeback requests from the opponent are declined automatically.
- No opponent rating range: Lichess recommends leaving it empty.
- The Games / Lobbies / Leaderboard tab is hidden during a Lichess game.
- The README gets a section for this.

## Left to the builder

Names and layout of internal state, reconnect timing, and styling that follows the existing look. Clock ticks must not re-render the whole app.
