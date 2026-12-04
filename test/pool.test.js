const test = require('node:test');
const assert = require('node:assert');
const { poolByRole } = require('../src/pool');

const m = (o) => ({ championId: 1, win: true, kills: 5, deaths: 2, assists: 5, cs: 100, role: 'middle', queueId: 420, ...o });

test('groups champions by role with winrate', () => {
  const out = poolByRole([m({ championId: 18, win: true }), m({ championId: 18, win: false })], []);
  const mid = out.find((r) => r.role === 'middle');
  assert.strictEqual(mid.champions[0].championId, 18);
  assert.strictEqual(mid.champions[0].games, 2);
  assert.strictEqual(mid.champions[0].winrate, 50);
});

test('attaches mastery level and points', () => {
  const out = poolByRole([m({ championId: 18 })], [{ championId: 18, championLevel: 12, championPoints: 40000 }]);
  assert.strictEqual(out[0].champions[0].masteryLevel, 12);
  assert.strictEqual(out[0].champions[0].masteryPoints, 40000);
});

test('matches without a rift role land in the aram bucket', () => {
  const out = poolByRole([m({ role: null })], []);
  assert.strictEqual(out.length, 1);
  assert.strictEqual(out[0].role, 'aram');
});

test('sorts by games then mastery', () => {
  const out = poolByRole(
    [m({ championId: 1 }), m({ championId: 2 }), m({ championId: 2 })],
    [{ championId: 1, championLevel: 9, championPoints: 30000 }]
  );
  assert.strictEqual(out[0].champions[0].championId, 2);
});
