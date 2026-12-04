const test = require('node:test');
const assert = require('node:assert');
const { buildReview } = require('../src/review');

const m = (o) => ({
  championId: 1, win: true, kills: 5, deaths: 2, assists: 5, cs: 100, csPerMin: 6,
  goldPerMin: 400, vision: 20, damage: 15000, teamKills: 20, role: 'middle',
  durationSec: 1800, items: [1055, 3006], queueId: 420, createdAt: Date.now(), ...o,
});

test('roles ignore non-rift queues like ARAM', () => {
  const r = buildReview([m({ queueId: 2400 }), m({ queueId: 2400 })]);
  assert.strictEqual(r.byRole.length, 0);
});

test('empty history gives empty review, not zeros', () => {
  const r = buildReview([]);
  assert.strictEqual(r.overall, null);
  assert.deepStrictEqual(r.findings, []);
});

test('overall metrics count games and winrate', () => {
  const r = buildReview([m({ win: true }), m({ win: false })]);
  assert.strictEqual(r.overall.games, 2);
  assert.strictEqual(r.overall.winrate, 50);
});

test('groups roles with at least two games', () => {
  const r = buildReview([m({ role: 'middle' }), m({ role: 'middle' }), m({ role: 'top' })]);
  assert.strictEqual(r.byRole.length, 1);
  assert.strictEqual(r.byRole[0].role, 'middle');
});

test('flags many deaths', () => {
  const r = buildReview([m({ deaths: 9 }), m({ deaths: 8 })]);
  assert.ok(r.findings.some((f) => /смертей/i.test(f.title) && f.tone === 'bad'));
});

test('flags low vision in losses when wins have more', () => {
  const r = buildReview([
    m({ win: true, vision: 40 }), m({ win: true, vision: 40 }), m({ win: true, vision: 40 }),
    m({ win: false, vision: 10 }), m({ win: false, vision: 10 }), m({ win: false, vision: 10 }),
  ]);
  assert.ok(r.findings.some((f) => /Обзор/i.test(f.title)));
});

test('counts top items by how often they appear', () => {
  const r = buildReview([m({ items: [1, 2] }), m({ items: [1, 3] })]);
  assert.strictEqual(r.topItems[0].id, 1);
  assert.strictEqual(r.topItems[0].count, 2);
});
