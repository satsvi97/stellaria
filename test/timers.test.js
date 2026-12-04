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
  assert.strictEqual(t.find((x) => x.key === 'dragon').spawnAt, 1960);
});

test('timer before first dragon shows upcoming spawn time', () => {
  const t = computeTimers({ gameTime: 120, events: [] });
  const d = t.find((x) => x.key === 'dragon');
  assert.strictEqual(d.state, 'upcoming');
  assert.strictEqual(d.spawnAt, 300);
});

test('first baron spawns at 20:00', () => {
  const t = computeTimers({ gameTime: 1000, events: [] });
  const b = t.find((x) => x.key === 'baron');
  assert.strictEqual(b.spawnAt, 1200);
  assert.strictEqual(b.state, 'upcoming');
});

test('herald does not respawn after being killed', () => {
  const t = computeTimers({ gameTime: 1000, events: [{ EventName: 'HeraldKill', EventTime: 900 }] });
  const h = t.find((x) => x.key === 'herald');
  assert.strictEqual(h.state, 'dead');
  assert.strictEqual(h.spawnAt, null);
});

test('elder dragon respawns in six minutes, not five', () => {
  const t = computeTimers({ gameTime: 1700, events: [{ EventName: 'DragonKill', EventTime: 1600, DragonType: 'Elder' }] });
  assert.strictEqual(t.find((x) => x.key === 'dragon').spawnAt, 1960);
});

test('timerText shows remaining time, not absolute spawn time', () => {
  const { timerText } = require('../src/timers');
  assert.strictEqual(timerText({ state: 'upcoming', spawnAt: 300 }, 120), '3:00');
  assert.strictEqual(timerText({ state: 'alive', spawnAt: 300 }, 900), 'жив');
  assert.strictEqual(timerText({ state: 'dead', spawnAt: 610 }, 360), '4:10');
});
