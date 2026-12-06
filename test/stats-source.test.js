const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const { parseBuild, parseCounters, pickItemPlan, resolveRunes } = require('../src/stats-source');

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

test('picks one fresh item per slot and keeps the rest as alternatives', () => {
  const groups = [
    { label: 'Starting Items', ids: ['1056', '2003'] },
    { label: 'Core Build', ids: ['2503', '3020', '3100'] },
    { label: 'Item 4', ids: ['3041', '4645'] },
    { label: 'Item 5', ids: ['3041', '4645', '3157'] },
    { label: 'Item 6', ids: ['3041', '3089', '3157'] },
  ];
  const plan = pickItemPlan(groups, ['3118']);
  assert.deepStrictEqual(plan.start, ['1056', '2003']);
  assert.deepStrictEqual(plan.core, ['2503', '3020', '3100']);
  assert.deepStrictEqual(plan.later, ['3041', '4645', '3089']);
  assert.ok(plan.alternatives.includes('3157'));
  assert.ok(plan.alternatives.includes('3118'));
  assert.ok(!plan.alternatives.includes('3041'));
});

test('extracts strong and weak matchups from the counters page', () => {
  const page = `<p><a href="/lol/tristana/counters/">Tristana</a> middle on Patch 30 is the strongest counter to
    middle champions of <a href="/vs/smolder/">Smolder</a>, <a href="/vs/riven/">Riven</a> &
    <a href="/vs/kayle/">Kayle</a>. While Tristana middle is countered most by middle champions of
    <a href="/vs/vex/">Vex</a>, <a href="/vs/aurelionsol/">Aurelion Sol</a> & <a href="/vs/annie/">Annie</a>.</p>`;
  assert.deepStrictEqual(parseCounters(page), {
    strong: [{ name: 'Smolder' }, { name: 'Riven' }, { name: 'Kayle' }],
    weak: [{ name: 'Vex' }, { name: 'Aurelion Sol' }, { name: 'Annie' }],
  });
});

test('counters from the table drop small samples and sort by winrate', () => {
  const row = (name, wr, games) =>
    `${name} ${wr.toFixed(2)} % VS Δ 1 0.5 • Δ 2 -0.5 ${(100 - wr).toFixed(2)} % VS ${games} Games `;
  const page = 'Name WR vs All Champs WR Δ 1 Δ 2 Games ' + [
    row('Ahri', 50, '12,000'),
    row('Lux', 56.5, '9,000'),
    row('Zed', 52.1, '8,000'),
    row('Fizz', 48.2, '7,000'),
    row('Teemo', 62.9, '213'),
    row('Veigar', 51, '6,000'),
    row('Kassadin', 49, '5,000'),
  ].join('');
  const c = parseCounters(page);
  assert.deepStrictEqual(c.strong.map((r) => r.name), ['Lux', 'Zed', 'Veigar']);
  assert.deepStrictEqual(c.weak.map((r) => r.name), ['Fizz', 'Kassadin', 'Ahri']);
  assert.strictEqual(c.strong[0].wr, 56.5);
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
