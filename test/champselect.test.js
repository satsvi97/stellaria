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

test('maps lcu utility position to support', () => {
  const s = parseSession({ myTeam: [{ championId: 0, assignedPosition: 'utility' }], theirTeam: [], localPlayerCellId: 0 });
  assert.strictEqual(s.myRole, 'support');
});

test('finds the local player by cell id, not the first assigned teammate', () => {
  const s = parseSession({
    localPlayerCellId: 1,
    myTeam: [{ championId: 0, assignedPosition: 'top' }, { championId: 18, assignedPosition: 'middle' }],
    theirTeam: [],
  });
  assert.strictEqual(s.myRole, 'middle');
  assert.strictEqual(s.myChampionId, 18);
});

test('unknown position does not pick a role', () => {
  const s = parseSession({ myTeam: [{ championId: 0, assignedPosition: 'fill' }], theirTeam: [] });
  assert.strictEqual(s.myRole, null);
});
