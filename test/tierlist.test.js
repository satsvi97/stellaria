const test = require('node:test');
const assert = require('node:assert');
const { groupByTier, winnerTier } = require('../src/tierlist');

test('groups by winrate with one scale', () => {
  const g = groupByTier([
    { alias: 'a', tier: 'S', winrate: 53 },
    { alias: 'b', tier: null, winrate: 55 },
    { alias: 'c', tier: null, winrate: 47 },
  ]);
  assert.strictEqual(g.find((x) => x.tier === 'S+').champions[0].alias, 'b');
  assert.strictEqual(g.find((x) => x.champions.some((c) => c.alias === 'c')).tier, 'D');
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
