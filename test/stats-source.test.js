const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const { parseBuild, resolveRunes } = require('../src/stats-source');

const html = fs.readFileSync('test/fixtures/lolalytics-tristana.html', 'utf8');

test('extracts selected runes only (greyscale ones are unselected)', () => {
  const b = parseBuild(html);
  assert.deepStrictEqual(b.perkIds, [8005, 9111, 9103, 8017, 8321, 8313]);
});

test('extracts three stat mods', () => {
  const b = parseBuild(html);
  assert.strictEqual(b.statMods.length, 3);
});

test('extracts item groups by their labels', () => {
  const b = parseBuild(html);
  assert.ok(b.groups.some((g) => /Starting Items/.test(g.label) && g.ids.includes('1086')));
  assert.ok(b.groups.some((g) => /Core Build/.test(g.label) && g.ids.length > 0));
});

test('item ids are not duplicated by srcset', () => {
  const b = parseBuild(html);
  for (const g of b.groups) {
    assert.strictEqual(new Set(g.ids).size, g.ids.length, `дубли в группе ${g.label}`);
  }
});

test('extracts skill order without passive and ultimate', () => {
  const b = parseBuild(html);
  assert.deepStrictEqual(b.skills, ['q', 'w', 'e']);
});

test('extracts skill order rows with level numbers', () => {
  const b = parseBuild(html);
  assert.ok(b.skillRows.length >= 4);
  const bySkill = Object.fromEntries(b.skillRows.map((r) => [r.skill, r.points]));
  assert.deepStrictEqual(bySkill.Q, [3, 8, 10, 11, 13]);
  assert.deepStrictEqual(bySkill.R, [6, 12]);
});

test('extracts summoner spells', () => {
  const b = parseBuild(html);
  assert.deepStrictEqual(b.summoners.map((s) => s.id), [4, 14]);
  assert.deepStrictEqual(b.summoners.map((s) => s.name), ['Flash', 'Ignite']);
});

test('resolveRunes picks primary tree by frequency and appends stat mods', () => {
  const trees = { 8005: 8000, 9111: 8000, 9103: 8000, 8017: 8000, 8321: 8300, 8313: 8300 };
  const r = resolveRunes([8005, 9111, 9103, 8017, 8321, 8313], [5005, 5008, 5001], trees);
  assert.strictEqual(r.primaryStyleId, 8000);
  assert.strictEqual(r.subStyleId, 8300);
  assert.strictEqual(r.selectedPerkIds.length, 9);
  assert.deepStrictEqual(r.selectedPerkIds.slice(6), [5005, 5008, 5001]);
});

test('resolveRunes returns nulls when a perk is unknown', () => {
  const r = resolveRunes([12345], [], {});
  assert.strictEqual(r.primaryStyleId, null);
  assert.strictEqual(r.subStyleId, null);
});

test('rejects a page without runes or items instead of caching a blank build', () => {
  const { validateBuild } = require('../src/stats-source');
  assert.throws(() => validateBuild({ perkIds: [], groups: [], skills: [] }), /нет данных/i);
});

test('accepts a complete parsed build', () => {
  const { validateBuild } = require('../src/stats-source');
  const b = parseBuild(html);
  assert.strictEqual(validateBuild(b), true);
});
