const test = require('node:test');
const assert = require('node:assert');
const { itemStats } = require('../src/itemstats');

const m = (o) => ({ championId: 1, win: true, items: [100, 200], ...o });

test('empty history gives empty result', () => {
  const r = itemStats([]);
  assert.strictEqual(r.baseline, null);
  assert.deepStrictEqual(r.items, []);
});

test('computes baseline winrate and item delta', () => {
  const r = itemStats([m({}), m({ win: false }), m({})], 1, 1);
  assert.strictEqual(r.baseline, 67);
  const item = r.items.find((i) => i.id === 100);
  assert.strictEqual(item.games, 3);
  assert.strictEqual(item.winrate, 67);
});

test('drops items below the game threshold', () => {
  const r = itemStats([m({}), m({})], 1, 3);
  assert.deepStrictEqual(r.items, []);
});

test('filters by champion', () => {
  const r = itemStats([m({ championId: 2 })], 1, 1);
  assert.deepStrictEqual(r.items, []);
});
