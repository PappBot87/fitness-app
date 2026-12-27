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
- Escape every stored string with `ctx.esc`. No `alert`/`confirm`, no inline handlers, no network calls (only `src/photo-ai.js` may, for photo estimates, and `src/food-lookup.js`, for a barcode number you choose to look up).
- `render()` rebuilds the page and drops unsaved form text, so only call it after an action. `<details data-key="unique">` stay open.
- Keep the maths in pure, exported functions in their own file so `node --test` can check them.

## Look (V3, approved mockups)
Tokens and classes live in `styles.css`; shared HTML pieces in `src/ui/parts.js` (`appHeader`, `backHeader`, `segmented`, `picker`, `progressBar`,
`metricRow`, `lineChart`), icons in `src/ui/icons.js` (`icon(name, size)`, Lucide only, no emoji), bottom sheets in `src/ui/sheet.js`.
Classes: `.c` card, `.r` row, `.s` quiet text, `.why` warning text, `.go` main button (one per card), `.ghost` outlined, `.link`, `label.f` form row,
`.chips`/`.seg` choices, `.item` list row, `.meal`, `.stats`, `.big`, `.badge` (`.flat`, `.down`), `.gauge`, `.macro`, `.faces`, `.chart`.
44 px touch targets, plain short words, "Not enough data yet" instead of empty charts. Never invent or pre-fill numbers. Label estimates.

## Screens
`ctx.addView(name, fn)` registers a screen; `ctx.go(name)` or `data-do="go:name"` opens it and adds a back step. Main tabs: today, train, food, progress, health.
`ctx.openSheet(() => html)` opens a bottom sheet that is redrawn after each render; `ctx.closeSheet()`, `data-do="sheet.close"`.
`ctx.noticeSources.push(() => [[title, text, action]])` adds to the bell. Pages for `addCard`: today, week (Train), food, progress, health, settings, workout.

## Added in database version 4
- `weighins` `{id, date, at, lb, note, source, sourceId}`: every weigh-in. `at` is null for weights saved before version 4. `body.weight` is the day's value,
  the average of that day's weigh-ins, and stays what trends and calorie maths read. Write both together. Synced rows use `id: '<source>-<sourceId>'`, so a repeat sync replaces, never duplicates.
- `body` rows may also have `chest, arm, thigh` (inches) and `bodyFat` (percent) with `bodyFatSource`.
- `goalItems` `{id, kind, target, start, unit, exId, targetDate, setAt, archived, history:[{at, target}]}`. `kv.goals` (weight, waist, date) still works.
- `changes` `{id, at, area, what, why, evidence, expect, review, status:'proposed'|'accepted'|'declined'|'reversed'}`: every change to the plan.
- `food` may also have `meal` ('breakfast'|'lunch'|'dinner'|'snack'), `carbs`, `fat`, `fibre`, `source`, `servings`, `uncertain`. Missing means unknown, never 0.
- `daily` may also have `energy, mood, fatigue, soreness, shoulder` (1 to 5, or 0 to 3 for shoulder), `waterMl`.
- `health` may also have `steps, stepsHourly[24], distanceKm, sleep {awake, rem, light, deep (minutes), stages:[{stage, start, end}]}, bodyBattery {low, high},
  activeKcal, restingKcal, intensityMinutes, vo2max, floors, respiration, spo2, syncedAt`.
- `sessions` may also have `step, extra, notes, pain {exId: {level 0-3}}, warmups, pausedAt, pausedMs, restTotal`. `sets.rir` may be null.
- `kv.profile` may also have `name, bodyUnit 'lb'|'kg', weighReminder 'HH:MM', sound, haptic`. Weights are always stored in lb (`src/units.js` converts).
- `cardio` may also have `speed` (mph), `incline` (%), `rpe` (1-10), `maxHr`. `profile.speedUnit` is 'kmh' (default) or 'mph'. `daily.pain` is 0 to 3.
- `kv.garmin` last import. Payload for `window.fitappGarminImport`: `{app:'fitapp-garmin', v:1, device, syncedAt, days:[health rows]}` (`src/garmin.js`).
- `kv.barcodes` `{code: food per serving}`, `kv.portionMemory` `{name: {servings}}`. `food.uncertain` is text.
- `profile.objective`, `objective2`: keys of OBJECTIVES in `src/coach.js`.

## Plan changes
`src/adapt.js` sets the weekly rules, `src/coach.js` turns them into `changes` rows. Steps up are `proposed` and do nothing until accepted; protective steps
start as `accepted` with `auto: true`. `changes` rows also hold `key, planId, weekIndex, decidedAt` and for swaps and rep ranges `from, to, untilWeek`.
`plans.rules` and `plans.settings` are what the week was built from, so an answer rebuilds the same week; `plans.versions` keeps each replaced version. `plans.focus` is the block.
- `src/performance.js` holds ranges, bests, plateaus and goal progress. Views `goals`, `report`. Saved reports: `reports` rows `report-<kind>-<start>` `{kind, start, end, date, signature, report, seen}`.
