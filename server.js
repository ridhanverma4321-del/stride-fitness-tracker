const express = require('express');
const Database = require('better-sqlite3');
const path = require('path');

const PORT = process.env.PORT || 3000;
const db = new Database(process.env.DB_PATH || path.join(__dirname, 'stride.db'));
db.pragma('journal_mode = WAL');
db.exec(`
  CREATE TABLE IF NOT EXISTS workouts (
    id   INTEGER PRIMARY KEY AUTOINCREMENT,
    type TEXT NOT NULL,
    mins INTEGER NOT NULL,
    cal  REAL NOT NULL,
    date TEXT NOT NULL
  );
  CREATE TABLE IF NOT EXISTS weights (
    date TEXT PRIMARY KEY,
    kg   REAL NOT NULL
  );
  CREATE TABLE IF NOT EXISTS settings (
    key   TEXT PRIMARY KEY,
    value TEXT NOT NULL
  );
`);

// MET values: how many times more energy an activity burns than resting
const MET = { Running: 9.8, Walking: 3.5, Cycling: 7.5, Strength: 5, Yoga: 2.5, Swimming: 8, HIIT: 8.5 };
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

const q = {
  allWorkouts: db.prepare('SELECT id, type, mins, cal, date FROM workouts ORDER BY date, id'),
  addWorkout: db.prepare('INSERT INTO workouts (type, mins, cal, date) VALUES (?, ?, ?, ?)'),
  oneWorkout: db.prepare('SELECT id, type, mins, cal, date FROM workouts WHERE id = ?'),
  delWorkout: db.prepare('DELETE FROM workouts WHERE id = ?'),
  allWeights: db.prepare('SELECT date, kg FROM weights ORDER BY date'),
  latestWeight: db.prepare('SELECT kg FROM weights ORDER BY date DESC LIMIT 1'),
  upsertWeight: db.prepare('INSERT INTO weights (date, kg) VALUES (?, ?) ON CONFLICT(date) DO UPDATE SET kg = excluded.kg'),
  getSetting: db.prepare('SELECT value FROM settings WHERE key = ?'),
  setSetting: db.prepare('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value'),
};

function readSettings() {
  const goal = q.getSetting.get('goal');
  const height = q.getSetting.get('height');
  return { goal: goal ? Number(goal.value) : 150, height: height ? height.value : '' };
}

function bad(res, message) {
  return res.status(400).json({ error: message });
}

const app = express();
app.use(express.json());
app.use(express.static(path.join(__dirname, 'public'), { setHeaders: res => res.set('Cache-Control', 'no-cache') }));

// Everything the page needs on load, in one request
app.get('/api/state', (req, res) => {
  res.json({ workouts: q.allWorkouts.all(), weights: q.allWeights.all(), ...readSettings() });
});

app.post('/api/workouts', (req, res) => {
  const { type, date } = req.body || {};
  const mins = Number(req.body && req.body.mins);
  if (!MET[type]) return bad(res, 'Pick one of: ' + Object.keys(MET).join(', ') + '.');
  if (!Number.isInteger(mins) || mins < 1 || mins > 600) return bad(res, 'Minutes must be a whole number from 1 to 600.');
  if (!DATE_RE.test(date || '')) return bad(res, 'Date must look like 2026-12-19.');

  let cal = req.body.cal;
  if (cal === undefined || cal === null || cal === '') {
    const w = q.latestWeight.get();
    cal = MET[type] * (w ? w.kg : 60) * (mins / 60); // estimate
  } else {
    cal = Number(cal);
    if (!Number.isFinite(cal) || cal < 0 || cal > 10000) return bad(res, 'Calories must be between 0 and 10000.');
  }
  const info = q.addWorkout.run(type, mins, cal, date);
  res.status(201).json(q.oneWorkout.get(info.lastInsertRowid));
});

app.delete('/api/workouts/:id', (req, res) => {
  const info = q.delWorkout.run(Number(req.params.id));
  if (!info.changes) return res.status(404).json({ error: 'Workout not found.' });
  res.json({ ok: true });
});

app.post('/api/weights', (req, res) => {
  const { date } = req.body || {};
  const kg = Number(req.body && req.body.kg);
  if (!DATE_RE.test(date || '')) return bad(res, 'Date must look like 2026-12-19.');
  if (!Number.isFinite(kg) || kg < 20 || kg > 300) return bad(res, 'Weight must be between 20 and 300 kg.');
  q.upsertWeight.run(date, kg); // one entry per day
  res.status(201).json({ date, kg });
});

app.put('/api/settings', (req, res) => {
  const { goal, height } = req.body || {};
  if (goal !== undefined) {
    const g = Number(goal);
    if (!Number.isInteger(g) || g < 10 || g > 2000) return bad(res, 'Goal must be 10 to 2000 minutes.');
    q.setSetting.run('goal', String(g));
  }
  if (height !== undefined) {
    if (height !== '') {
      const h = Number(height);
      if (!Number.isFinite(h) || h < 100 || h > 250) return bad(res, 'Height must be between 100 and 250 cm.');
    }
    q.setSetting.run('height', String(height));
  }
  res.json(readSettings());
});

app.delete('/api/data', (req, res) => {
  db.exec('DELETE FROM workouts; DELETE FROM weights; DELETE FROM settings; DELETE FROM meals; DELETE FROM split; DELETE FROM sets;');
  res.json({ ok: true });
});

// ---------- Diet and gym ----------
db.exec(`
  CREATE TABLE IF NOT EXISTS meals (
    id INTEGER PRIMARY KEY AUTOINCREMENT, date TEXT NOT NULL, meal TEXT NOT NULL, name TEXT NOT NULL,
    protein REAL NOT NULL, carbs REAL NOT NULL, fat REAL NOT NULL, kcal REAL NOT NULL
  );
  CREATE TABLE IF NOT EXISTS split (day INTEGER PRIMARY KEY, name TEXT NOT NULL);
  CREATE TABLE IF NOT EXISTS sets (
    id INTEGER PRIMARY KEY AUTOINCREMENT, date TEXT NOT NULL, exercise TEXT NOT NULL,
    reps INTEGER NOT NULL, kg REAL NOT NULL
  );
`);
const MEALS = ['Breakfast', 'Lunch', 'Dinner', 'Snack'];
const num = (v, min, max) => { v = Number(v); return Number.isFinite(v) && v >= min && v <= max ? v : null; };
const text = (v, max) => (typeof v === 'string' && v.trim().length >= 1 && v.trim().length <= max ? v.trim() : null);

app.get('/api/meals', (req, res) => {
  if (!DATE_RE.test(req.query.date || '')) return bad(res, 'Date must look like 2026-12-19.');
  res.json(db.prepare('SELECT * FROM meals WHERE date = ? ORDER BY id').all(req.query.date));
});

app.post('/api/meals', (req, res) => {
  const b = req.body || {};
  const name = text(b.name, 60), protein = num(b.protein, 0, 1000), carbs = num(b.carbs, 0, 1000), fat = num(b.fat, 0, 1000);
  if (!MEALS.includes(b.meal)) return bad(res, 'Meal must be one of: ' + MEALS.join(', ') + '.');
  if (!name) return bad(res, 'Enter a food name (up to 60 characters).');
  if (protein === null || carbs === null || fat === null) return bad(res, 'Protein, carbs and fat must be 0 to 1000 grams.');
  if (!DATE_RE.test(b.date || '')) return bad(res, 'Date must look like 2026-12-19.');
  const kcal = Math.round(protein * 4 + carbs * 4 + fat * 9); // 4 kcal/g protein and carbs, 9 kcal/g fat
  const info = db.prepare('INSERT INTO meals (date, meal, name, protein, carbs, fat, kcal) VALUES (?,?,?,?,?,?,?)')
    .run(b.date, b.meal, name, protein, carbs, fat, kcal);
  res.status(201).json(db.prepare('SELECT * FROM meals WHERE id = ?').get(info.lastInsertRowid));
});

app.delete('/api/meals/:id', (req, res) => {
  const info = db.prepare('DELETE FROM meals WHERE id = ?').run(Number(req.params.id));
  if (!info.changes) return res.status(404).json({ error: 'Meal not found.' });
  res.json({ ok: true });
});

app.get('/api/targets', (req, res) => {
  const t = q.getSetting.get('targets');
  res.json(t ? JSON.parse(t.value) : { kcal: 2000, protein: 100, carbs: 250, fat: 65 });
});

app.put('/api/targets', (req, res) => {
  const b = req.body || {};
  const t = { kcal: num(b.kcal, 800, 8000), protein: num(b.protein, 10, 500), carbs: num(b.carbs, 0, 1000), fat: num(b.fat, 10, 500) };
  if (Object.values(t).some(v => v === null)) return bad(res, 'Targets are out of range.');
  Object.keys(t).forEach(k => (t[k] = Math.round(t[k])));
  q.setSetting.run('targets', JSON.stringify(t));
  res.json(t);
});

app.get('/api/split', (req, res) => {
  const out = ['', '', '', '', '', '', ''];
  db.prepare('SELECT day, name FROM split').all().forEach(r => (out[r.day] = r.name));
  res.json(out); // index 0 = Monday
});

app.put('/api/split', (req, res) => {
  const days = req.body && req.body.days;
  if (!Array.isArray(days) || days.length !== 7 || days.some(d => typeof d !== 'string' || d.length > 30)) {
    return bad(res, 'Send 7 day names of up to 30 characters.');
  }
  const save = db.prepare('INSERT INTO split (day, name) VALUES (?, ?) ON CONFLICT(day) DO UPDATE SET name = excluded.name');
  db.transaction(() => days.forEach((d, i) => save.run(i, d.trim())))();
  res.json(days.map(d => d.trim()));
});

app.get('/api/sets', (req, res) => {
  if (!DATE_RE.test(req.query.date || '')) return bad(res, 'Date must look like 2026-12-19.');
  const sets = db.prepare('SELECT * FROM sets WHERE date = ? ORDER BY id').all(req.query.date);
  const prs = db.prepare('SELECT exercise, MAX(kg) AS kg FROM sets GROUP BY exercise ORDER BY kg DESC LIMIT 8').all();
  res.json({ sets, prs });
});

app.post('/api/sets', (req, res) => {
  const b = req.body || {};
  const exercise = text(b.exercise, 40), kg = num(b.kg, 0, 1000), reps = num(b.reps, 1, 200);
  if (!exercise) return bad(res, 'Enter an exercise name (up to 40 characters).');
  if (reps === null || !Number.isInteger(reps)) return bad(res, 'Reps must be a whole number from 1 to 200.');
  if (kg === null) return bad(res, 'Weight must be 0 to 1000 kg.');
  if (!DATE_RE.test(b.date || '')) return bad(res, 'Date must look like 2026-12-19.');
  const info = db.prepare('INSERT INTO sets (date, exercise, reps, kg) VALUES (?,?,?,?)').run(b.date, exercise, reps, kg);
  res.status(201).json(db.prepare('SELECT * FROM sets WHERE id = ?').get(info.lastInsertRowid));
});

app.delete('/api/sets/:id', (req, res) => {
  const info = db.prepare('DELETE FROM sets WHERE id = ?').run(Number(req.params.id));
  if (!info.changes) return res.status(404).json({ error: 'Set not found.' });
  res.json({ ok: true });
});

module.exports = app;

if (require.main === module) {
  app.listen(PORT, () => console.log('Stride running at http://localhost:' + PORT));
}
