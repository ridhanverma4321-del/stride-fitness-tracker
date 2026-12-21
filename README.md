# Stride – Fitness Tracker
**Live demo:** https://stride-fitness-tracker.onrender.com 

A full-stack fitness tracker. Log workouts, track body weight, and watch progress toward a weekly activity goal.

**Stack:** HTML/CSS/vanilla JavaScript frontend · Node.js + Express REST API · SQLite (via `better-sqlite3`)

> Add a screenshot here: `![Stride dashboard](docs/screenshot.png)`

## Features

- Log workouts by activity, duration and date. Calories are estimated from the activity's MET value and your latest logged weight, or you can enter them yourself.
- Weekly Mon–Sun chart, progress bar toward a weekly minutes goal, and a day streak.
- Body weight log (one entry per day) with a trend chart, plus BMI from your height.
- **Diet tracker:** log foods with protein, carbs and fat; calories are calculated from the macros (4/4/9 kcal per gram). Daily progress bars against your targets.
- **Macro calculator:** daily calories from the Mifflin-St Jeor formula, activity level and goal; protein at 2 g/kg, fat at 25% of calories, carbs fill the rest.
- **Gym tracker:** set up a weekly split (Push/Pull/Legs etc.), log every set with reps and weight, see daily volume and personal records per exercise.
- Server-side validation on every input, with clear error messages shown in the UI.
- Export workouts to CSV. Responsive layout, light/dark mode, keyboard accessible.
- Automated API tests using Node's built-in test runner.

## Getting started

Requires Node.js 18 or newer.

```bash
git clone <your-repo-url>
cd stride-fitness-tracker
npm install
npm start
```

Open http://localhost:3000. Data is stored in `stride.db` (created on first run).

```bash
npm test      # runs the API tests against an in-memory database
```

Environment variables: `PORT` (default 3000), `DB_PATH` (default `./stride.db`).

## API

| Method | Endpoint | Description |
|--------|----------|-------------|
| GET | `/api/state` | Workouts, weights and settings in one response |
| POST | `/api/workouts` | Add a workout: `{type, mins, date, cal?}` |
| DELETE | `/api/workouts/:id` | Delete a workout |
| POST | `/api/weights` | Save a weight for a date: `{date, kg}` (overwrites that day) |
| PUT | `/api/settings` | Update `{goal?, height?}` |
| GET / POST / DELETE | `/api/meals` | Foods for a date (`?date=`), add `{date, meal, name, protein, carbs, fat}`, delete by id |
| GET / PUT | `/api/targets` | Daily calorie and macro targets |
| GET / PUT | `/api/split` | Weekly workout split (7 day names) |
| GET / POST / DELETE | `/api/sets` | Gym sets for a date (with personal records), add `{date, exercise, reps, kg}`, delete by id |
| DELETE | `/api/data` | Delete all data |

Invalid input returns `400` with `{ "error": "..." }`.

## Project structure

```
server.js        Express app, SQLite schema, validation, routes
test.js          API tests
public/index.html  Frontend (dashboard UI, charts)
public/extra.js    Diet and Gym tabs
```

## Design decisions

- **SQLite** keeps setup to zero config while still being a real SQL database with a schema, constraints and upserts.
- **Prepared statements** are used for every query, so user input never gets concatenated into SQL.
- **Validation lives on the server**, so the API stays correct no matter what client calls it.
- **Calorie estimate** is `MET × weight (kg) × hours`, a standard approximation.
- **Charts are hand-drawn SVG and DOM elements**, with no chart library, to keep the bundle at zero dependencies.

## Limitations and next steps

- Single user: there is no login yet. Next step is user accounts (password hashing with bcrypt, sessions or JWT) and a `user_id` column on each table.
- Edit existing workouts, and add monthly/yearly views.
- Deploy to a host such as Render or Railway with a persistent disk for the database.
