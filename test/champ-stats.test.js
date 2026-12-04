const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const { parseChampionStats } = require('../src/stats-source');

const html = fs.readFileSync('test/fixtures/lolalytics-lux.html', 'utf8');

test('reads world win rate, pick rate and tier', () => {
  const s = parseChampionStats(html);
  assert.ok(s.winrate !== null && s.winrate > 0 && s.winrate < 100, 'винрейт');
  assert.ok(s.pickrate !== null && s.pickrate > 0, 'пикрейт');
  assert.ok(typeof s.tier === 'string' && s.tier.length > 0, 'тир');
});

test('missing page gives nulls, not zeros', () => {
  const s = parseChampionStats('<html></html>');
  assert.strictEqual(s.winrate, null);
  assert.strictEqual(s.tier, null);
});
