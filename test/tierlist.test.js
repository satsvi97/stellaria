const test = require('node:test');
const assert = require('node:assert');
const { groupByTier, winnerTier } = require('../src/tierlist');

test('groups champions into percentile tiers', () => {
  const entries = Array.from({ length: 100 }, (_, i) => ({ alias: 'c' + i, winrate: 60 - i * 0.1 }));
  const g = groupByTier(entries);
  assert.strictEqual(g[0].tier, 'S+');
  assert.ok(g[0].champions.length <= 5);
  assert.strictEqual(g[g.length - 1].tier, 'D');
  assert.strictEqual(g.reduce((s, x) => s + x.champions.length, 0), 100);
});

test('sorts tiers S..D', () => {
  const g = groupByTier([{ alias: 'x', winrate: 50 }, { alias: 'y', winrate: 54.6 }]);
  assert.strictEqual(g[0].tier, 'S+');
});

test('winrate fallback thresholds', () => {
  assert.strictEqual(winnerTier(55), 'S+');
  assert.strictEqual(winnerTier(53), 'A+');
  assert.strictEqual(winnerTier(47), 'D');
  assert.strictEqual(winnerTier(null), '?');
});
