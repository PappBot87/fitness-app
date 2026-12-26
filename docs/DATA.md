# Data and module contract

Everything is stored on the phone (IndexedDB). Dates are local `YYYY-MM-DD` strings, weights are lb.
Nothing personal goes in this repository, including examples and tests: use obviously made-up values.

## Stores
| Store | Row |
|---|---|
| `kv` | `{key, value}`. Keys: `profile`, `weight:<exId>`, `nutrition`, `goals`, `favourites`, `groceries` |
| `plans` | a generated week: `{id:'week-0', weekIndex, startDate, days:[...]}` (see `src/generator.js`) |
| `sessions` | a workout: `{id, planId, dayIndex, date, title, day, status:'active'\|'done', startedAt, finishedAt, checks}` |
| `sets` | `{id:'<session>\|<exId>\|<n>', sessionId, exId, n, weight, reps, rir, at}` |
| `body` | `{id:<date>, date, weight, waist}`; weight and waist may be null; one row a day |
| `food` | `{id, date, at, name, kcal, protein, photo}`; photo is a small JPEG data URL or null |
| `cardio` | `{id, date, at, kind, minutes, effort:'easy'\|'moderate'\|'hard', distance, avgHr, sessionId}`; last three may be null |
| `daily` | `{id:<date>, date, creatine:bool, shake:bool, sleep:1-5\|null, feel:1-5\|null, sore:bool}`; always merge with the existing row |
| `photos` | `{id, date, at, image}`; image is a small JPEG data URL |
| `health` | `{id:<date>, date, source, sleepHours, hrv, restingHr, stress}`; one row a day from the watch; ms, bpm, 0-100; any value may be null. Workout heart rate goes in `cardio.avgHr` |
| `reports` | `{id:'checkin-<weekStart>', date, ...answers}` |

`kv.nutrition` = `{sex, birthYear, heightIn, activity, pace, kcalOverride, proteinOverride}`
plus `adjust` (accepted change to maintenance), `reviewedOn`, `dislikes` (list)
`kv.goals` = `{targetDate, targetWeight, targetWaist, reason, setAt}` or null
`kv.favourites` = `[{id, name, kcal, protein}]`; `kv.groceries` = `{lunches, dinners, people, picks, items}`
Also: `profile.place` 'home'|'gym'; `daily.mode` 'planned'|'lighter'; `sessions.place`, `sessions.lighter`; `plans.adapt`, `plans.baseSets`, `plans.walks` `[{date, minutes}]`

## Watch data
Whoever fetches it only writes `health` rows (and `cardio.avgHr`). `src/health.js` compares the last 7 days with the
person's own 28 days before that; `src/adapt.js` uses the result. Nothing changes until there are about 5 weeks of rows.
Strain can always reduce work. Good numbers can only make the workout walk a little brisker, never past 60% of heart rate reserve.

## Spotify
`src/spotify.js` is the only file that talks to the network. Its tokens and the Client ID are in localStorage, never in backups or git. An Android app can replace that one file.

## Modules
Each `src/features/<name>.js` default-exports `setup(ctx)`, called once before data loads.
- `ctx.S.<store>` current rows (read inside functions, never cache). `ctx.kv(key)`, `ctx.profile()`, `ctx.active()`, `ctx.currentPlan()`.
- `ctx.put(store,row)`, `ctx.del(store,id)`, `ctx.setKv(key,value)`: save and refresh `ctx.S`. Then call `ctx.render()`.
- `ctx.notify(text)` before render shows a message (use `ctx.render(true)` so it is in view).
- `ctx.addCard(page, order, () => html)`; pages: today, week, food, progress, settings, workout.
- `ctx.addActions({'food.add': async (arg) => {}})` runs from `data-do="food.add:arg"` on a button.
- `ctx.addChanges({'food.photo': async (arg, input) => {}})` runs from `data-change="food.photo:arg"`.
- Arguments are split on `:`. Prefix every action and element id with the module's area.
- Escape every stored string with `ctx.esc`. No `alert`/`confirm`, no inline handlers, no network calls (only `src/photo-ai.js` may, for photo estimates).
- `render()` rebuilds the page and drops unsaved form text, so only call it after an action. `<details data-key="unique">` stay open.
- Keep the maths in pure, exported functions in their own file so `node --test` can check them.

## Look
Reuse the classes in `styles.css`: `.c` card, `.r` row, `.s` quiet text, `.why` hint, `.ok`, `.go` main
button (one per card), `.link`, `label.f` form row, `.chips` with `button.on`, `.bar`, `.num`.
44 px touch targets, plain short words, "Not enough data yet" instead of empty charts.
