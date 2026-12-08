const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { THEME_COLORS, normalizeAppearance, validateTheme, slugFromName, readThemes, writeTheme, deleteTheme } = require('../src/themes');

const theme = (patch = {}) => ({
  name: 'Ночь',
  colors: {
    bg: '#0b0712', panel: '#161022', 'panel-2': '#1d1430', line: '#3a2450',
    pink: '#ff7bc6', teal: '#5ce1e6', gold: '#e8c396', text: '#ece6f7', muted: '#9d8fb8',
  },
  background: [],
  ...patch,
});

test('девять имён цветов темы', () => {
  assert.deepStrictEqual(THEME_COLORS, ['bg', 'panel', 'panel-2', 'line', 'pink', 'teal', 'gold', 'text', 'muted']);
});

test('принимает полную тему и нормализует #rgb', () => {
  const r = validateTheme({ name: 'Ночь', colors: { bg: '#fff', panel: '#161022', 'panel-2': '#1d1430', line: '#3a2450', pink: '#ff7bc6', teal: '#5ce1e6', gold: '#e8c396', text: '#ece6f7', muted: '#9d8fb8' } });
  assert.strictEqual(r.ok, true);
  assert.strictEqual(r.theme.colors.bg, '#ffffff');
});

test('верхний регистр цвета приводится к нижнему', () => {
  const r = validateTheme(theme({ colors: { ...theme().colors, gold: '#E8C396' } }));
  assert.strictEqual(r.ok, true);
  assert.strictEqual(r.theme.colors.gold, '#e8c396');
});

test('отклоняет тему с битым цветом и без имени', () => {
  assert.strictEqual(validateTheme({ name: '', colors: {} }).ok, false);
  assert.strictEqual(validateTheme({ name: 'x', colors: { bg: 'red' } }).ok, false);
});

test('отклоняет тему, где не хватает хотя бы одного цвета', () => {
  const colors = { ...theme().colors };
  delete colors.muted;
  const r = validateTheme(theme({ colors }));
  assert.strictEqual(r.ok, false);
  assert.match(r.error, /muted/);
});

test('отклоняет не-объект и кривой background', () => {
  assert.strictEqual(validateTheme(null).ok, false);
  assert.strictEqual(validateTheme('тема').ok, false);
  assert.strictEqual(validateTheme(theme({ background: 'gradient' })).ok, false);
});

test('в background остаются только градиенты и цвета', () => {
  const r = validateTheme(theme({ background: ['#123456', 'linear-gradient(#000, #fff)', 'javascript:alert(1)', 'url(x.png)', 'radial-gradient(red, blue)'] }));
  assert.strictEqual(r.ok, true);
  assert.deepStrictEqual(r.theme.background, ['#123456', 'linear-gradient(#000, #fff)', 'radial-gradient(red, blue)']);
});

test('не принимает цвета с хвостом: только целый слой', () => {
  const r = validateTheme(theme({ background: ['#12345', '#fff;not-css', '#123456', 'linear-gradient(#000, #fff)'] }));
  assert.strictEqual(r.ok, true);
  assert.deepStrictEqual(r.theme.background, ['#123456', 'linear-gradient(#000, #fff)']);
});

test('возвращает только известные цвета, лишние ключи выбрасывает', () => {
  const r = validateTheme(theme({ colors: { ...theme().colors, evil: '#ffffff' }, extra: true }));
  assert.deepStrictEqual(Object.keys(r.theme.colors).sort(), [...THEME_COLORS].sort());
  assert.strictEqual(r.theme.extra, undefined);
});

test('slugFromName делает slug из латиницы', () => {
  assert.strictEqual(slugFromName('Moonlit Tavern'), 'moonlit-tavern');
  assert.strictEqual(slugFromName('  Moonlit  Tavern!! '), 'moonlit-tavern');
  assert.strictEqual(slugFromName('a/b\\c'), 'a-b-c');
});

test('slugFromName даёт theme-hash для кириллицы и детерминирован', () => {
  const a = slugFromName('Ночь');
  assert.match(a, /^theme-[a-z0-9]+$/);
  assert.strictEqual(a, slugFromName('Ночь'));
  assert.notStrictEqual(a, slugFromName('День'));
});

test('writeTheme, readThemes и deleteTheme работают по кругу', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'stellaria-themes-'));
  writeTheme(dir, theme(), 'noch.json');
  const list = readThemes(dir);
  assert.strictEqual(list.length, 1);
  assert.strictEqual(list[0].file, 'noch.json');
  assert.strictEqual(list[0].name, 'Ночь');
  assert.strictEqual(list[0].broken, undefined);
  deleteTheme(dir, 'noch.json');
  assert.deepStrictEqual(readThemes(dir), []);
  deleteTheme(dir, 'noch.json'); // повторное удаление не падает
  fs.rmSync(dir, { recursive: true, force: true });
});

test('readThemes читает папку тем и помечает битые файлы', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'stellaria-themes-'));
  writeTheme(dir, theme(), 'good.json');
  fs.writeFileSync(path.join(dir, 'garbage.json'), '{ не json', 'utf8');
  fs.writeFileSync(path.join(dir, 'wrong.json'), JSON.stringify({ name: 'x', colors: { bg: 'red' } }), 'utf8');
  fs.writeFileSync(path.join(dir, 'notes.txt'), 'не тема', 'utf8');
  const list = readThemes(dir);
  const byFile = Object.fromEntries(list.map((t) => [t.file, t]));
  assert.deepStrictEqual(Object.keys(byFile).sort(), ['garbage.json', 'good.json', 'wrong.json']);
  assert.strictEqual(byFile['good.json'].broken, undefined);
  assert.strictEqual(byFile['garbage.json'].broken, true);
  assert.strictEqual(byFile['wrong.json'].broken, true);
  fs.rmSync(dir, { recursive: true, force: true });
});

test('readThemes на отсутствующей папке возвращает пусто', () => {
  assert.deepStrictEqual(readThemes(path.join(os.tmpdir(), 'stellaria-no-such-dir-' + Date.now())), []);
});

test('writeTheme не даёт выйти за пределы папки тем', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'stellaria-themes-'));
  assert.throws(() => writeTheme(dir, theme(), '../escape.json'), /недопустим/);
  assert.throws(() => writeTheme(dir, theme(), 'a/b.json'), /недопустим/);
  fs.rmSync(dir, { recursive: true, force: true });
});

test('имя файла без .json получает расширение и остаётся в списке тем', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'stellaria-themes-'));
  writeTheme(dir, theme(), 'noch');
  const list = readThemes(dir);
  assert.strictEqual(list.length, 1);
  assert.strictEqual(list[0].file, 'noch.json');
  assert.strictEqual(list[0].name, 'Ночь');
  deleteTheme(dir, 'noch');
  assert.deepStrictEqual(readThemes(dir), []);
  fs.rmSync(dir, { recursive: true, force: true });
});

test('CSS темы сохраняется и обрезается до 50k', () => {
  const ok = validateTheme(theme({ css: '.card { color: red; }' }));
  assert.strictEqual(ok.ok, true);
  assert.strictEqual(ok.theme.css, '.card { color: red; }');
  const long = validateTheme(theme({ css: 'a'.repeat(60000) }));
  assert.strictEqual(long.theme.css.length, 50000);
});

test('внешний вид темы: дефолты и зажим значений', () => {
  const empty = normalizeAppearance(undefined);
  assert.strictEqual(empty.radius, 12);
  assert.strictEqual(empty.fontScale, 1);
  assert.strictEqual(empty.density, 'normal');
  assert.deepStrictEqual(empty.motion, { particles: true, chat: true, glow: true });

  const wild = normalizeAppearance({ radius: 999, fontScale: 5, density: 'huge', bgDim: -3, bgBlur: 100, motion: { chat: false } });
  assert.strictEqual(wild.radius, 24);
  assert.strictEqual(wild.fontScale, 1.25);
  assert.strictEqual(wild.density, 'normal');
  assert.strictEqual(wild.bgDim, 0);
  assert.strictEqual(wild.bgBlur, 24);
  assert.strictEqual(wild.motion.chat, false);
  assert.strictEqual(wild.motion.glow, true);
});

test('validateTheme сохраняет внешний вид и не ломает старые темы', () => {
  const old = validateTheme(theme());
  assert.strictEqual(old.ok, true);
  assert.strictEqual(old.theme.appearance.radius, 12);
  const next = validateTheme(theme({ appearance: { radius: 4, density: 'compact', motion: { particles: false } } }));
  assert.strictEqual(next.theme.appearance.radius, 4);
  assert.strictEqual(next.theme.appearance.density, 'compact');
  assert.strictEqual(next.theme.appearance.motion.particles, false);
});
