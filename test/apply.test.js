const test = require('node:test');
const assert = require('node:assert');
const { pickPageToUpdate, buildPagePayload, applyRunes } = require('../src/apply');

test('reuses own page with exact champion name', () => {
  const pages = [{ id: 1, name: 'Blitz: Тристана' }, { id: 2, name: 'stellaria: Тристана' }];
  assert.strictEqual(pickPageToUpdate(pages, 'Тристана').id, 2);
});

test('reuses any stellaria page when exact name missing', () => {
  const pages = [{ id: 3, name: 'stellaria: Гарен' }];
  assert.strictEqual(pickPageToUpdate(pages, 'Тристана').id, 3);
});

test('returns null when no own page', () => {
  assert.strictEqual(pickPageToUpdate([{ id: 4, name: 'Blitz: X' }], 'Тристана'), null);
});

test('builds payload with nine perk ids', () => {
  const runes = { primaryStyleId: 8000, subStyleId: 8400, selectedPerkIds: [8008, 9111, 9104, 8017, 8473, 8451, 5005, 5008, 5011] };
  const p = buildPagePayload('Тристана', runes);
  assert.strictEqual(p.name, 'stellaria: Тристана');
  assert.strictEqual(p.selectedPerkIds.length, 9);
});

test('applyRunes updates existing page and activates it', async () => {
  const calls = [];
  const fakeLcu = {
    get: async (path) => (path === '/lol-perks/v1/pages' ? [{ id: 7, name: 'stellaria: Тристана' }] : null),
    put: async (path, body) => { calls.push(['PUT', path, body]); return { id: 7 }; },
    post: async (path, body) => { calls.push(['POST', path, body]); return { id: 7 }; },
  };
  const runes = { primaryStyleId: 8000, subStyleId: 8400, selectedPerkIds: [8008, 9111, 9104, 8017, 8473, 8451, 5005, 5008, 5011] };
  const r = await applyRunes(fakeLcu, 'Тристана', runes);
  assert.strictEqual(r.created, false);
  assert.strictEqual(calls[0][1], '/lol-perks/v1/pages/7');
  assert.deepStrictEqual(calls[1], ['PUT', '/lol-perks/v1/currentpage', 7]);
});
