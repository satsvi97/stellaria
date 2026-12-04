const test = require('node:test');
const assert = require('node:assert');
const { parseSession, suggestPicks } = require('../src/champselect');
const { counterTip } = require('../src/counters');

test('reads enemies from champ select session', () => {
  const s = parseSession({
    myTeam: [{ championId: 0, assignedPosition: 'middle' }],
    theirTeam: [{ championId: 18 }, { championId: 0 }],
    actions: [],
  });
  assert.deepStrictEqual(s.enemies, [18]);
  assert.strictEqual(s.active, true);
  assert.strictEqual(s.myRole, 'middle');
});

test('broken session is inactive, not an error', () => {
  assert.strictEqual(parseSession(null).active, false);
  assert.deepStrictEqual(parseSession({}).enemies, []);
});

test('no enemies -> no suggestions', () => {
  assert.deepStrictEqual(suggestPicks([], []), []);
});

test('sorts by winrate and caps at five', () => {
  const cands = Array.from({ length: 7 }, (_, i) => ({ championId: i + 1, winrate: 50 + i }));
  const r = suggestPicks([18], cands);
  assert.strictEqual(r.length, 5);
  assert.strictEqual(r[0].championId, 7);
});

test('counter tip is found by case-insensitive name', () => {
  const tip = counterTip('ГАРЕН');
  assert.ok(tip && tip.length > 10);
  assert.strictEqual(counterTip('Несуществующий'), null);
});
