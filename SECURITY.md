# Security

## Reporting a vulnerability

Please report security problems privately, not in a public issue or the in-app report form (those reports become public issues).

Use **[Report a vulnerability](https://github.com/jacobboling2040/chess/security/advisories/new)** on the repository's **Security** tab. Include what someone could do, the steps to reproduce it, and which part is affected (for example `firestore.rules` or the report sync script).

You should hear back within a week. Once it's fixed, the advisory can be published with credit to you if you'd like.

## Scope

Things worth reporting:

- Firestore rules that let a player read or change data they shouldn't: another player's games, profile, rating or queue entries, or the `reports` collection.
- Ways to run script in someone else's browser, for example through a nickname, lobby name, shared piece pack or animation style.
- Problems in the GitHub Actions workflows or `scripts/sync-reports.mjs` that could leak secrets or let someone write to the repository.

Known limits, already documented in the README, that don't need a report:

- **Ratings are client-trusted.** A determined player can inflate their own rating. Fixing this needs server-side code (Cloud Functions on the paid plan).
- The Firebase web config in `src/firebase-config.ts` is public on purpose. Access is controlled by the rules.
- Custom piece sets and animations added by a player only affect that player's own browser.
