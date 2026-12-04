const test = require('node:test');
const assert = require('node:assert');
const { aramStats } = require('../src/aram');

const m = (o) => ({ championId: 1, win: true, kills: 8, deaths: 6, assists: 12, damage: 25000, damageTaken: 20000, durationSec: 1200, items: [3031], queueId: 2400, ...o });

test('no ARAM games gives null, not zeros', () => {
  assert.strictEqual(aramStats([{ queueId: 420 }]), null);
});

test('counts games and winrate', () => {
  const s = aramStats([m({}), m({ win: false })]);
  assert.strictEqual(s.games, 2);
  assert.strictEqual(s.winrate, 50);
});

test('averages damage and duration', () => {
  const s = aramStats([m({ damage: 20000, durationSec: 1200 }), m({ damage: 30000, durationSec: 1800 })]);
  assert.strictEqual(s.damage, 25000);
  assert.strictEqual(s.durationMin, 25);
});

test('ranks champions by games', () => {
  const s = aramStats([m({ championId: 1 }), m({ championId: 2 }), m({ championId: 2 })]);
  assert.strictEqual(s.champions[0].championId, 2);
  assert.strictEqual(s.champions[0].games, 2);
});

test('top items by frequency', () => {
  const s = aramStats([m({ items: [1, 2] }), m({ items: [1] })]);
  assert.strictEqual(s.items[0].id, 1);
  assert.strictEqual(s.items[0].share, 100);
});
