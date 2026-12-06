const test = require('node:test');
const assert = require('node:assert');
const { buildItemSet, applyItemSet, expandComponents } = require('../src/item-set');

test('builds item set for summoners rift', () => {
  const s = buildItemSet(18, 'stellaria: Тристана', [{ type: 'Старт', items: [{ id: '1055', count: 1 }] }]);
  assert.strictEqual(s.associatedChampions[0], 18);
  assert.deepStrictEqual(s.associatedMaps, [11]);
  assert.strictEqual(s.blocks[0].items[0].id, '1055');
  assert.strictEqual(s.title, 'stellaria: Тристана');
});

test('expands a final item into its purchase path', () => {
  const items = {
    3031: { name: 'Infinity Edge', from: ['1038', '1018'] },
    1038: { name: 'B.F. Sword', from: [] },
    1018: { name: 'Cloak', from: [] },
    6672: { name: 'Kraken', from: ['1038', '1042'] },
    1042: { name: 'Dagger', from: [] },
  };
  assert.deepStrictEqual(expandComponents([3031, 6672], items), [1038, 1018, 3031, 1042, 6672]);
});

test('applyItemSet replaces set with the same title instead of duplicating', async () => {
  const calls = [];
  const fakeLcu = {
    get: async () => ({ itemSets: [{ title: 'stellaria: Тристана', blocks: [] }, { title: 'Porofessor', blocks: [] }] }),
    put: async (path, body) => { calls.push(['PUT', path, body]); return { itemSets: null }; },
    post: async (path, body) => { calls.push(['POST', path, body]); return { itemSets: null }; },
  };
  const blocks = [{ type: 'Старт', items: [{ id: '1055', count: 1 }] }];
  const r = await applyItemSet(fakeLcu, 13211605, 18, 'stellaria: Тристана', blocks);
  assert.strictEqual(r.replaced, true);
  assert.strictEqual(calls[0][0], 'PUT');
  assert.strictEqual(calls[0][2].itemSets.length, 2);
  assert.strictEqual(calls[0][2].itemSets.filter((s) => s.title === 'stellaria: Тристана').length, 1);
});

test('applyItemSet drops legacy lowercase sets when renaming', async () => {
  const calls = [];
  const fakeLcu = {
    get: async () => ({ itemSets: [{ title: 'stellaria: Тристана', blocks: [] }, { title: 'Porofessor', blocks: [] }] }),
    put: async (path, body) => { calls.push(['PUT', path, body]); return {}; },
    post: async (path, body) => { calls.push(['POST', path, body]); return {}; },
  };
  const r = await applyItemSet(fakeLcu, 1, 18, 'STELLARIA · Тристана', []);
  assert.strictEqual(r.replaced, false);
  const titles = calls[0][2].itemSets.map((s) => s.title);
  assert.deepStrictEqual(titles, ['Porofessor', 'STELLARIA · Тристана']);
});

test('applyItemSet posts when set does not exist yet', async () => {
  const calls = [];
  const fakeLcu = {
    get: async () => ({ itemSets: [] }),
    put: async (path, body) => { calls.push(['PUT', path, body]); return {}; },
    post: async (path, body) => { calls.push(['POST', path, body]); return {}; },
  };
  const r = await applyItemSet(fakeLcu, 1, 18, 'stellaria: Тристана', []);
  assert.strictEqual(r.replaced, false);
  assert.strictEqual(calls[0][0], 'POST');
  assert.strictEqual(calls[0][2].title, 'stellaria: Тристана');
});
