const test = require('node:test');
const assert = require('node:assert');
const { computeTimers } = require('../src/timers');

test('dragon respawns 5 minutes after kill, not on a fixed grid', () => {
  const t = computeTimers({ gameTime: 360, events: [{ EventName: 'DragonKill', EventTime: 310, KillerName: 'A' }] });
  const d = t.find((x) => x.key === 'dragon');
  assert.strictEqual(d.spawnAt, 610);
  assert.strictEqual(d.state, 'dead');
});

test('no negative timers before spawn', () => {
  const t = computeTimers({ gameTime: 10, events: [] });
  for (const x of t) assert.ok(x.spawnAt === null || x.spawnAt >= 0);
});

test('baron timer only after kill', () => {
  const t = computeTimers({ gameTime: 1600, events: [{ EventName: 'BaronKill', EventTime: 1500 }] });
  assert.strictEqual(t.find((x) => x.key === 'baron').spawnAt, 1860);
});

test('elder dragon killed later overrides the previous dragon timer', () => {
  const t = computeTimers({
    gameTime: 1700,
    events: [
      { EventName: 'DragonKill', EventTime: 600, DragonType: 'Fire' },
      { EventName: 'DragonKill', EventTime: 1600, DragonType: 'Elder' },
    ],
  });
  assert.strictEqual(t.find((x) => x.key === 'dragon').spawnAt, 1900);
});

test('timer before first dragon shows upcoming spawn time', () => {
  const t = computeTimers({ gameTime: 120, events: [] });
  const d = t.find((x) => x.key === 'dragon');
  assert.strictEqual(d.state, 'upcoming');
  assert.strictEqual(d.spawnAt, 300);
});
