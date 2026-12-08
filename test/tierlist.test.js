const test = require('node:test');
const assert = require('node:assert');
const { groupByTier, winnerTier, normalizeTierFilters, championQuery, groupByLolTier } = require('../src/tierlist');

test('filters fall back to defaults on junk input', () => {
  assert.deepStrictEqual(normalizeTierFilters({ lane: 'mid', rank: '../../etc', region: 'ph' }), {
    lane: 'all', rank: 'emerald', region: 'world', key: 'all-emerald-world',
  });
  assert.strictEqual(normalizeTierFilters({ lane: 'top', rank: 'master', region: 'kr' }).key, 'top-master-kr');
  assert.strictEqual(normalizeTierFilters('middle').lane, 'all');
});

test('champion query keeps only non-default filters', () => {
  assert.strictEqual(championQuery({ lane: 'all' }), 'lane=all');
  assert.strictEqual(championQuery({ lane: 'middle', rank: 'master', region: 'kr' }), 'lane=middle&tier=master_plus&region=kr');
});

test('groups by lolalytics tier letters, minus tiers in order', () => {
  const g = groupByLolTier([
    { alias: 'a', tier: 'S-', winrate: 53.1 },
    { alias: 'b', tier: 'S+', winrate: 55 },
    { alias: 'c', tier: 'S', winrate: 53.5 },
    { alias: 'd', tier: 'D-', winrate: 47 },
    { alias: 'f', tier: 'A+', winrate: 52 },
    { alias: 'e', tier: '?', winrate: 50 },
  ]);
  assert.deepStrictEqual(g.map((x) => x.tier), ['S+', 'S', 'S-', 'A+', 'D-']);
  assert.deepStrictEqual(g[4].champions.map((c) => c.alias), ['d']);
});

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
