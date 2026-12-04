const test = require('node:test');
const assert = require('node:assert');
const { myBuilds } = require('../src/mybuilds');

const m = (o) => ({ championId: 99, win: true, items: [1, 2, 3, 4, 5, 6], ...o });

test('groups by first items and counts winrate', () => {
  const r = myBuilds([m({ items: [1, 2, 3] }), m({ items: [1, 2, 4], win: false })], 99);
  assert.strictEqual(r.length, 1);
  assert.strictEqual(r[0].games, 2);
  assert.strictEqual(r[0].winrate, 50);
});

test('ignores games with fewer than two items', () => {
  assert.deepStrictEqual(myBuilds([m({ items: [1] })], 99), []);
});

test('filters by champion', () => {
  const r = myBuilds([m({ championId: 1 }), m({ championId: 2 })], 99);
  assert.deepStrictEqual(r, []);
});
