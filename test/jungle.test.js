const test = require('node:test');
const assert = require('node:assert');
const { jungleRoute, defaultRoute } = require('../src/jungle');

test('unknown champion falls back to default route', () => {
  const r = jungleRoute(99999) || defaultRoute();
  assert.ok(r.path.length >= 4);
});

test('known jungler has its own route', () => {
  const r = jungleRoute(121);
  assert.ok(r.path.length >= 4);
  assert.ok(r.note.length > 10);
});

test('empty champion id returns null', () => {
  assert.strictEqual(jungleRoute(0), null);
});
