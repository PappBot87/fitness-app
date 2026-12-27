# Fitness

An offline workout app (installable web app). It builds each week's plan on the phone from your
settings and logged sets. No account: **your data stays on the phone** and must never
be committed here. The one exception is optional and off by default: food photos you choose to
estimate go through your own small backend to an AI service (see `backend/`). Backup files are ignored by git.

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
Font: Figtree, SIL Open Font License. Icons: Lucide, ISC (`assets/icons/LICENSE-lucide.txt`). Photos: Unsplash (`assets/photo/CREDITS.md`).
