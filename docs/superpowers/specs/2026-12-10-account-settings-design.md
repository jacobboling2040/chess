# Your style follows your account

## Why

A signed-in player's rating and Lichess connection follow them to other devices. Their settings should too, without a phone and a laptop forcing the same effects on each other.

## Approaches

| Approach | Trade-off |
|----------|-----------|
| Everything follows | One setup everywhere, but **Lite** on a phone also makes the laptop Lite. |
| **Style follows (picked)** | Devices share taste and keep their own performance and layout. Two groups of settings to know about. |

## What follows you, and what stays

| Follows your account | Stays on each device |
|----------------------|----------------------|
| Mood and color changes | Board size, piece size |
| Piece set, piece tint, animation style | Every switch and slider under **Settings › Light** and **Motion** |
| Coordinates, legal moves, last move, evaluation bar, name plates, captured pieces | Ground glyphs and edge fog |
| Stockfish level, side and move delay, board flipping, **Ask before abandoning a game** | Mode button, corner buttons, menu hiding and pushing |
| Lichess time control and **Rated** | Which mode you were last in; piece sets and animations you added yourself |

The split of the layout switches and the game choices is my call.

## How it behaves

- **First time:** if the account has no settings yet, the first signed-in device to open the game saves its own.
- **After that:** the account's settings replace the device's when you sign in and each time you open the game.
- **Changes** on a signed-in device are saved to the account. A change made offline is saved next time, and the latest save wins.
- Another device that's already open picks changes up the next time it's opened.
- **Sign out** leaves the settings on the device.
- **Full / Lite / Minimal** change only settings that stay on the device. Today they also reset the others to default, which would undo your choices everywhere (my call).
- **Reset all** still resets everything, so it resets your style on all devices.
- If a piece set or animation you added isn't on the other device, it shows the default and your choice is kept.
- Signed-in devices load Firebase at startup. Others don't. A device signed in before this change starts syncing after you open **Online** once.

## Storage and rules

`settings/{uid}`: one text field holding the synced settings. One new rule: only that player, signed in with Google, can read or write it, with a size limit. Values from the account are checked the same way saved settings are today.

I'll publish the rule with the Firebase CLI and test it on the emulator first. Merging the pull request is still yours.

## Testing

`npm run build`; emulator checks for the new rule; tests for what is copied and when. Browser checks only if you ask.
