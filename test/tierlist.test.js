const test = require('node:test');
const assert = require('node:assert');
const { groupByTier, winnerTier } = require('../src/tierlist');

test('uses page tier when present and falls back to winrate', () => {
  const g = groupByTier([
    { alias: 'a', tier: 'S', winrate: 53 },
    { alias: 'b', tier: null, winrate: 55 },
    { alias: 'c', tier: null, winrate: 47 },
  ]);
  assert.ok(g.find((x) => x.tier === 'S').champions.length === 2);
  assert.strictEqual(g.find((x) => x.tier === 'D').champions[0].alias, 'c');
});

test('sorts tiers S..D', () => {
  const g = groupByTier([{ alias: 'x', tier: 'B', winrate: 51 }, { alias: 'y', tier: 'S', winrate: 54 }]);
  assert.strictEqual(g[0].tier, 'S');
});

test('winrate fallback thresholds', () => {
  assert.strictEqual(winnerTier(55), 'S');
  assert.strictEqual(winnerTier(53), 'A');
  assert.strictEqual(winnerTier(47), 'D');
  assert.strictEqual(winnerTier(null), '?');
});
