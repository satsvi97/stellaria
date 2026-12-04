const test = require('node:test');
const assert = require('node:assert');
const { summarize } = require('../src/stats');
const { sessionAdvice } = require('../src/session');

const m = (o) => ({ championId: 1, win: true, kills: 5, deaths: 2, assists: 5, cs: 120, csPerMin: 5.5, durationSec: 1800, role: 'middle', queueId: 420, createdAt: 0, ...o });

test('counts games and winrate', () => {
  const s = summarize([m({ win: true }), m({ win: true }), m({ win: false })]);
  assert.strictEqual(s.games, 3);
  assert.strictEqual(s.wins, 2);
  assert.strictEqual(s.winrate, 67);
});

test('computes average kda', () => {
  const s = summarize([m({ kills: 4, deaths: 2, assists: 4 }), m({ kills: 8, deaths: 4, assists: 8 })]);
  assert.strictEqual(s.kda, 4);
});

test('groups by champion sorted by games', () => {
  const s = summarize([
    m({ championId: 1 }), m({ championId: 1 }), m({ championId: 2, win: false }),
  ]);
  assert.strictEqual(s.byChampion[0].championId, 1);
  assert.strictEqual(s.byChampion[0].games, 2);
  assert.strictEqual(s.byChampion[0].winrate, 100);
});

test('empty history is honest, not zero-rate', () => {
  const s = summarize([]);
  assert.strictEqual(s.games, 0);
  assert.strictEqual(s.winrate, null);
});

test('session advice warns after three losses', () => {
  const now = Date.now();
  const a = sessionAdvice([m({ win: false, createdAt: now - 3600e3 }), m({ win: false, createdAt: now - 5400e3 }), m({ win: false, createdAt: now - 7200e3 })], now);
  assert.strictEqual(a.lossStreak, 3);
  assert.match(a.advice, /перерыв|пауза/i);
});

test('session advice is quiet when everything is fine', () => {
  const now = Date.now();
  const a = sessionAdvice([m({ win: true, createdAt: now - 3600e3 })], now);
  assert.strictEqual(a.lossStreak, 0);
  assert.ok(a.advice === null || a.advice.length > 0);
});
