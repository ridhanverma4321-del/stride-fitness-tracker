// Run with: npm test  (uses a temporary in-memory database)
process.env.DB_PATH = ':memory:';
const test = require('node:test');
const assert = require('node:assert');
const app = require('./server');

let server, base;
test.before(() => new Promise(resolve => {
  server = app.listen(0, () => { base = 'http://localhost:' + server.address().port; resolve(); });
}));
test.after(() => server.close());

const call = (method, url, body) => fetch(base + url, {
  method, headers: { 'Content-Type': 'application/json' }, body: body ? JSON.stringify(body) : undefined,
}).then(async r => ({ status: r.status, data: await r.json() }));

test('starts empty with default goal', async () => {
  const { data } = await call('GET', '/api/state');
  assert.deepStrictEqual(data.workouts, []);
  assert.strictEqual(data.goal, 150);
});

test('adds a workout and estimates calories from the default 60 kg', async () => {
  const { status, data } = await call('POST', '/api/workouts', { type: 'Running', mins: 30, date: '2026-12-19' });
  assert.strictEqual(status, 201);
  assert.ok(Math.abs(data.cal - 9.8 * 60 * 0.5) < 0.01);
});

test('uses the latest logged weight for the estimate', async () => {
  await call('POST', '/api/weights', { date: '2026-12-19', kg: 80 });
  const { data } = await call('POST', '/api/workouts', { type: 'Walking', mins: 60, date: '2026-12-19' });
  assert.ok(Math.abs(data.cal - 3.5 * 80) < 0.01);
});

test('rejects bad input', async () => {
  assert.strictEqual((await call('POST', '/api/workouts', { type: 'Flying', mins: 30, date: '2026-12-19' })).status, 400);
  assert.strictEqual((await call('POST', '/api/workouts', { type: 'Yoga', mins: 0, date: '2026-12-19' })).status, 400);
  assert.strictEqual((await call('POST', '/api/workouts', { type: 'Yoga', mins: 20, date: 'tomorrow' })).status, 400);
  assert.strictEqual((await call('POST', '/api/weights', { date: '2026-12-19', kg: 5 })).status, 400);
});

test('weight is one entry per day', async () => {
  await call('POST', '/api/weights', { date: '2026-12-19', kg: 79 });
  const { data } = await call('GET', '/api/state');
  assert.strictEqual(data.weights.length, 1);
  assert.strictEqual(data.weights[0].kg, 79);
});

test('deletes a workout and 404s on a missing one', async () => {
  const { data: state } = await call('GET', '/api/state');
  const id = state.workouts[0].id;
  assert.strictEqual((await call('DELETE', '/api/workouts/' + id)).status, 200);
  assert.strictEqual((await call('DELETE', '/api/workouts/' + id)).status, 404);
});

test('saves settings', async () => {
  const { data } = await call('PUT', '/api/settings', { goal: 200, height: '172' });
  assert.deepStrictEqual(data, { goal: 200, height: '172' });
  assert.strictEqual((await call('PUT', '/api/settings', { goal: 3 })).status, 400);
});

test('meal calories come from macros', async () => {
  const { status, data } = await call('POST', '/api/meals', { date: '2026-12-19', meal: 'Lunch', name: 'Dal rice', protein: 20, carbs: 80, fat: 10 });
  assert.strictEqual(status, 201);
  assert.strictEqual(data.kcal, 20 * 4 + 80 * 4 + 10 * 9);
  assert.strictEqual((await call('POST', '/api/meals', { date: '2026-12-19', meal: 'Brunch', name: 'x', protein: 1, carbs: 1, fat: 1 })).status, 400);
  assert.strictEqual((await call('GET', '/api/meals?date=2026-12-19')).data.length, 1);
});

test('targets and weekly split save', async () => {
  const t = await call('PUT', '/api/targets', { kcal: 2400, protein: 140, carbs: 290, fat: 70 });
  assert.strictEqual(t.data.kcal, 2400);
  assert.strictEqual((await call('PUT', '/api/targets', { kcal: 5, protein: 1, carbs: 1, fat: 1 })).status, 400);
  await call('PUT', '/api/split', { days: ['Push', 'Pull', 'Legs', 'Rest', 'Push', 'Pull', 'Legs'] });
  assert.strictEqual((await call('GET', '/api/split')).data[2], 'Legs');
});

test('gym sets and personal records', async () => {
  await call('POST', '/api/sets', { date: '2026-12-19', exercise: 'Bench Press', reps: 8, kg: 60 });
  await call('POST', '/api/sets', { date: '2026-12-19', exercise: 'Bench Press', reps: 5, kg: 70 });
  const { data } = await call('GET', '/api/sets?date=2026-12-19');
  assert.strictEqual(data.sets.length, 2);
  assert.strictEqual(data.prs[0].kg, 70);
  assert.strictEqual((await call('POST', '/api/sets', { date: '2026-12-19', exercise: 'Squat', reps: 0, kg: 50 })).status, 400);
});
