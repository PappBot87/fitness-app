# Project state
Read this first, then only the files your task touches. Keep it under 80 lines.

- **Live**: 1.1.1 on `claude/project-thread-sjmwdg` (GitHub Pages). Database version 3.
- **V3 candidate**: 3.0.0 on `claude/project-thread-lhz0gc`. Database version 4. Goes live only after Steve approves it.
- **Look**: two approved mockups (Today, Workout, Demo, Food, Progress, Health). Do not redesign without his approval.
- **Running cost**: must stay $0 a month. No paid AI, no paid services.

## Where things are
| Area | Files | State |
|---|---|---|
| Shell, plan building, settings, updates | `src/app.js` | working |
| Today | `src/features/today.js`, `src/insight.js` | working |
| Workout, rest timer, swaps | `src/features/workout.js`, `src/workout-math.js`, `src/timer.js` | working |
| Demos | `src/features/demo.js`, `src/media.js`, `src/guides.js` | 5 real videos, approved 2026-12-27; every other exercise has its drawing |
| Weekly plan and rules | `src/generator.js`, `src/progression.js`, `src/adapt.js` | working |
| Suggested changes, 4-week blocks | `src/coach.js`, `src/features/coach.js` | working: steps up wait for a yes, protective steps apply and can be undone |
| Body weight, waist | `src/features/weight.js`, `src/weight-math.js` | working |
| Food | `src/features/meals.js`, `src/food-math.js`, `src/portions.js`, `src/nutrition.js` | working; barcode lookup in Open Food Facts (free, `src/food-lookup.js`); photo AI is off (it costs money) |
| Progress | `src/features/progress.js`, `src/performance.js` | working |
| Health and readiness | `src/features/recovery.js`, `src/readiness.js`, `src/health.js` | working on typed-in or imported data |
| Garmin | `src/garmin.js` | import side only; nothing fetches from Garmin yet |
| Goals and reports | `src/features/goals.js`, `src/reports.js` | working |
| Backups | `src/backup.js`, `src/autosave.js` | working: file, CSV, automatic daily copies on the phone |
| Spotify | `src/features/music.js`, `src/spotify.js` | built, never tried on a real account |

## Checks
`npm test` (rules), `npm run e2e` (phone-sized browser), `tests/e2e-release.js` (updates from 1.0.0 and 1.1.1 without data loss),
`tests/e2e-long.js` (a year of data). `node tests/shots.js <folder>` makes screenshots, `node scripts/build-preview.js <folder>` a preview with sample data.
None of these replace trying it on the real phone.

## To release V3
1. Approved by Steve on 2026-12-27, app and videos. Release after his workout at 2 PM Toronto that day.
2. Steve saves a backup file from the current app.
3. Run all checks, merge the branch into the live branch, push. Later fixes get a new number in `src/version.js`.
4. On the phone: open the app, tap "Update now". Never delete the app to update it: that deletes the data.
Going back: 1.1.1 cannot open a version 4 database, so fix forward or restore the backup file into a fresh install.

## Decided against
The 3D character, AI-made exercise clips, paid food photo estimates, a phone frame or fake status bar, emoji icons.
