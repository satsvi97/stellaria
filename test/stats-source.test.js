const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const { parseBuild, parseCounters, rankCounters, matchupEffect, pickItemPlan, resolveRunes, parseProBuilds } = require('../src/stats-source');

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

test('reads matchup rows from the counters table', () => {
  const row = (name, wr, base, games) =>
    `${name} ${wr.toFixed(2)} % VS Δ 1 0.5 • Δ 2 -0.5 ${base.toFixed(2)} % VS ${games} Games `;
  const page = 'Name WR vs All Champs WR Δ 1 Δ 2 Games ' + [
    row('Ahri', 50, 50, '12,000'),
    row('Lux', 56.5, 50, '9,000'),
    row('Zed', 52.1, 51, '8,000'),
    row('Fizz', 48.2, 49, '7,000'),
    row('Veigar', 51, 50, '6,000'),
    row('Kassadin', 49, 48, '5,000'),
    row('Teemo', 62.9, 44, '213'),
  ].join('');
  const rows = parseCounters(page);
  assert.deepStrictEqual(rows.map((r) => r.name), ['Ahri', 'Lux', 'Zed', 'Fizz', 'Veigar', 'Kassadin']);
  assert.deepStrictEqual(rows[1], { name: 'Lux', wr: 56.5, base: 50, games: 9000 });
});

test('log5 turns a big winrate into a negative matchup effect', () => {
  // 57% против Эзреаля выглядит победой, но база Эзреаля 55% — ожидание 58%, значит она недобирает
  assert.ok(Math.abs(matchupEffect(57, 53, 45) - -0.96) < 0.05);
  // 51% против слабого соперника — это больше, чем ожидается
  assert.ok(matchupEffect(51, 53, 53) > 0.9);
});

test('ranks counters by matchup effect, not raw winrate', () => {
  const rows = [
    { name: 'High', wr: 57, base: 55, games: 5000 },
    { name: 'Low', wr: 51, base: 47, games: 5000 },
    { name: 'A', wr: 52, base: 51, games: 5000 },
    { name: 'B', wr: 50, base: 50, games: 5000 },
    { name: 'C', wr: 49, base: 49, games: 5000 },
    { name: 'D', wr: 48, base: 52, games: 5000 },
  ];
  const c = rankCounters(rows, 53);
  assert.strictEqual(c.strong[0].name, 'Low');
  // у «High» самый высокий сырой винрейт, но эффект отрицательный — в хорошие он не попадает
  assert.ok(!c.strong.some((r) => r.name === 'High'));
  // 48% против соперника, который в среднем обыгрывает всех (52%), — худший матчап
  assert.strictEqual(c.weak[0].name, 'D');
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

test('rankCounters не показывает одного чемпиона и в хороших, и в плохих', () => {
  const c = rankCounters([
    { name: 'Good', wr: 54, base: 50, games: 5000 },
    { name: 'Bad', wr: 47, base: 50, games: 5000 },
  ], 50);
  assert.deepStrictEqual(c.strong.map((r) => r.name), ['Good']);
  assert.deepStrictEqual(c.weak.map((r) => r.name), ['Bad']);
});

test('parses pro builds from Leaguepedia cargo response', () => {
  const raw = JSON.stringify({
    cargoquery: [
      { title: { Name: 'Aitze', Team: 'Team Phantasma', Items: 'Dark Seal;Malignance;;', 'DateTime UTC': '2026-01-07 20:07:00' } },
      { title: { Name: '', Items: "Zhonya's Hourglass" } },
    ],
  });
  const builds = parseProBuilds(raw);
  assert.strictEqual(builds.length, 1);
  assert.deepStrictEqual(builds[0].items, ['Dark Seal', 'Malignance']);
  assert.strictEqual(builds[0].team, 'Team Phantasma');
  assert.strictEqual(builds[0].date, '2026-01-07 20:07:00');
});
