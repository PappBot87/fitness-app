# Fitness

An offline workout app (installable web app). It builds each week's plan on the phone from your
settings and logged sets. No account, no server: **your data never leaves the phone** and must never
be committed here. Backup files are ignored by git.

- `src/generator.js` builds the weeks, `src/progression.js` picks the next weights.
- `src/db.js` holds the database. To change the schema, add a new entry to `MIGRATIONS`.

## Changing the app
1. Bump `src/version.js`.
2. `npm run workouts` is only for the paper backup of week one.
3. `node scripts/build-sw.js` (rebuilds the offline file list).
4. `npm test` and `npm run e2e`.

## Credits
Exercise illustrations: [Everkinetic](https://github.com/everkinetic/data) by Greg Priday,
[CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/), unchanged (`assets/ex/`).
Fonts: Righteous and Figtree, SIL Open Font License.
