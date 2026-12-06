const test = require('node:test');
const assert = require('node:assert');
const { parseGithubUrl, validateManifest, resolvePluginRoot } = require('../src/plugins');

const manifest = (patch = {}) => ({
  id: 'nord',
  name: 'Nord',
  version: '1.0.0',
  api: 1,
  rail: [{ id: 'notes', title: 'Заметки', entry: 'rail/notes.html', h: 240 }],
  overlay: [{ id: 'camps', title: 'Лагеря', entry: 'overlay/camps.html', w: 260, h: 90 }],
  ...patch,
});

const files = ['plugin.json', 'rail/notes.html', 'overlay/camps.html'];

test('parseGithubUrl понимает owner/repo', () => {
  assert.deepStrictEqual(parseGithubUrl('nord/notes'), { owner: 'nord', repo: 'notes' });
  assert.deepStrictEqual(parseGithubUrl('  nord/notes  '), { owner: 'nord', repo: 'notes' });
});

test('parseGithubUrl понимает полную ссылку, слэш на конце и .git', () => {
  assert.deepStrictEqual(parseGithubUrl('https://github.com/nord/notes'), { owner: 'nord', repo: 'notes' });
  assert.deepStrictEqual(parseGithubUrl('https://github.com/nord/notes/'), { owner: 'nord', repo: 'notes' });
  assert.deepStrictEqual(parseGithubUrl('https://github.com/nord/notes.git'), { owner: 'nord', repo: 'notes' });
  assert.deepStrictEqual(parseGithubUrl('https://github.com/nord/notes.git/'), { owner: 'nord', repo: 'notes' });
  assert.deepStrictEqual(parseGithubUrl('https://www.github.com/nord/notes'), { owner: 'nord', repo: 'notes' });
});

test('parseGithubUrl вытаскивает ветку и подпапку из /tree/', () => {
  assert.deepStrictEqual(parseGithubUrl('https://github.com/nord/notes/tree/main'), { owner: 'nord', repo: 'notes', branch: 'main' });
  assert.deepStrictEqual(parseGithubUrl('https://github.com/nord/notes/tree/main/plugins/nord'), { owner: 'nord', repo: 'notes', branch: 'main', subdir: 'plugins/nord' });
  assert.deepStrictEqual(parseGithubUrl('https://github.com/nord/notes/tree/main/plugins/nord/'), { owner: 'nord', repo: 'notes', branch: 'main', subdir: 'plugins/nord' });
});

test('parseGithubUrl отклоняет мусор и чужие хосты', () => {
  assert.strictEqual(parseGithubUrl(''), null);
  assert.strictEqual(parseGithubUrl('   '), null);
  assert.strictEqual(parseGithubUrl(null), null);
  assert.strictEqual(parseGithubUrl(42), null);
  assert.strictEqual(parseGithubUrl('nord'), null);
  assert.strictEqual(parseGithubUrl('nord/'), null);
  assert.strictEqual(parseGithubUrl('/nord/notes'), null);
  assert.strictEqual(parseGithubUrl('nord/notes/extra'), null);
  assert.strictEqual(parseGithubUrl('https://github.com/'), null);
  assert.strictEqual(parseGithubUrl('https://github.com/nord'), null);
  assert.strictEqual(parseGithubUrl('https://github.com/nord/notes/tree/'), null);
  assert.strictEqual(parseGithubUrl('https://gitlab.com/nord/notes'), null);
  assert.strictEqual(parseGithubUrl('javascript:alert(1)'), null);
  assert.strictEqual(parseGithubUrl('https://github.com/../notes'), null);
  assert.strictEqual(parseGithubUrl('https://github.com/nord/notes/tree/..'), null);
  assert.strictEqual(parseGithubUrl('https://github.com/nord/notes/tree/main/../secret'), null);
  assert.strictEqual(parseGithubUrl('https://github.com/nord/notes/tree/main/a\\b'), null);
  assert.strictEqual(parseGithubUrl('https://github.com/nord/notes/tree/main/C:'), null);
  assert.strictEqual(parseGithubUrl('https://github.com/nord/notes/tree/main/plugins/~nord'), null);
  assert.strictEqual(parseGithubUrl('https://github.com/nord/notes/tree/main/plugins/\u0007nord'), null);
});

test('validateManifest принимает валидный манифест и заполняет пустые списки', () => {
  const r = validateManifest({ id: 'nord', name: 'Nord', version: '1.0.0', api: 1 }, files);
  assert.strictEqual(r.ok, true);
  assert.strictEqual(r.manifest.id, 'nord');
  assert.deepStrictEqual(r.manifest.rail, []);
  assert.deepStrictEqual(r.manifest.overlay, []);
});

test('validateManifest заполняет размеры по умолчанию', () => {
  const r = validateManifest(manifest({
    rail: [{ id: 'notes', title: 'Заметки', entry: 'rail/notes.html' }],
    overlay: [{ id: 'camps', title: 'Лагеря', entry: 'overlay/camps.html' }],
  }), files);
  assert.strictEqual(r.ok, true);
  assert.strictEqual(r.manifest.rail[0].h, 220);
  assert.strictEqual(r.manifest.overlay[0].w, 240);
  assert.strictEqual(r.manifest.overlay[0].h, 90);
});

test('validateManifest нормализует ./ в entry', () => {
  const r = validateManifest(manifest({
    rail: [{ id: 'notes', title: 'Заметки', entry: './rail/notes.html' }],
  }), files);
  assert.strictEqual(r.ok, true);
  assert.strictEqual(r.manifest.rail[0].entry, 'rail/notes.html');
});

test('validateManifest отклоняет id не по шаблону', () => {
  for (const id of ['NORD', 'n', 'a'.repeat(33), 'nord notes', 'nord/notes', '', undefined, 7]) {
    const r = validateManifest(manifest({ id }), files);
    assert.strictEqual(r.ok, false, `id=${String(id)}`);
  }
});

test('validateManifest отклоняет чужой api как несовместимый', () => {
  for (const api of [0, 2, 1.5, '1', undefined, null]) {
    const r = validateManifest(manifest({ api }), files);
    assert.strictEqual(r.ok, false, `api=${String(api)}`);
    assert.match(r.error, /несовместим/);
  }
});

test('validateManifest отклоняет не-объект и пустое имя', () => {
  assert.strictEqual(validateManifest(null, files).ok, false);
  assert.strictEqual(validateManifest([], files).ok, false);
  assert.strictEqual(validateManifest('nord', files).ok, false);
  assert.strictEqual(validateManifest(manifest({ name: '  ' }), files).ok, false);
});

test('validateManifest отклоняет entry за пределы папки плагина', () => {
  const evil = [
    '../secret.html',
    '../../secret.html',
    'rail/../../secret.html',
    'rail/../../../etc/passwd',
    '/etc/passwd',
    'C:/Windows/win.ini',
    'C:\\Windows\\win.ini',
    'rail\\notes.html',
    '~/secret.html',
    '~root/secret.html',
    '//server/share/x.html',
    'rail/./notes.html',
    'rail//notes.html',
    'rail/',
    'rail/notes.html\0.png',
    ' rail/notes.html',
    '',
    '   ',
    42,
  ];
  for (const entry of evil) {
    const r = validateManifest(manifest({ rail: [{ id: 'notes', title: 'Заметки', entry }] }), files);
    assert.strictEqual(r.ok, false, `entry=${JSON.stringify(entry)}`);
  }
});

test('validateManifest отклоняет entry, которого нет в папке плагина', () => {
  const r = validateManifest(manifest({ rail: [{ id: 'notes', title: 'Заметки', entry: 'rail/missing.html' }] }), files);
  assert.strictEqual(r.ok, false);
  assert.match(r.error, /не найден/);
});

test('validateManifest отклоняет rail/overlay не-массивы и кривые элементы', () => {
  assert.strictEqual(validateManifest(manifest({ rail: {} }), files).ok, false);
  assert.strictEqual(validateManifest(manifest({ overlay: 'x' }), files).ok, false);
  assert.strictEqual(validateManifest(manifest({ rail: [null] }), files).ok, false);
  assert.strictEqual(validateManifest(manifest({ rail: [{ id: 'NOTES', title: 'Заметки', entry: 'rail/notes.html' }] }), files).ok, false);
  assert.strictEqual(validateManifest(manifest({ rail: [{ id: 'notes', entry: 'rail/notes.html' }] }), files).ok, false);
  assert.strictEqual(validateManifest(manifest({ rail: [{ id: 'notes', title: 'Заметки', entry: 'rail/notes.html', h: 0 }] }), files).ok, false);
  assert.strictEqual(validateManifest(manifest({ overlay: [{ id: 'camps', title: 'Лагеря', entry: 'overlay/camps.html', w: -5 }] }), files).ok, false);
  assert.strictEqual(validateManifest(manifest({ overlay: [{ id: 'camps', title: 'Лагеря', entry: 'overlay/camps.html', w: Infinity }] }), files).ok, false);
  assert.strictEqual(validateManifest(manifest({ overlay: [{ id: 'camps', title: 'Лагеря', entry: 'overlay/camps.html', w: '240' }] }), files).ok, false);
});

test('resolvePluginRoot находит манифест в корне архива', () => {
  assert.strictEqual(resolvePluginRoot(['plugin.json', 'index.html']), '.');
});

test('resolvePluginRoot находит манифест в единственной подпапке', () => {
  assert.strictEqual(resolvePluginRoot(['nord-main/plugin.json', 'nord-main/index.html']), 'nord-main');
  assert.strictEqual(resolvePluginRoot(['nord-main\\.gitignore', 'nord-main\\plugin.json']), 'nord-main');
});

test('resolvePluginRoot возвращает null при неоднозначности или отсутствии манифеста', () => {
  assert.strictEqual(resolvePluginRoot(['a/plugin.json', 'b/plugin.json']), null);
  assert.strictEqual(resolvePluginRoot(['readme.md', 'index.html']), null);
  assert.strictEqual(resolvePluginRoot([]), null);
  assert.strictEqual(resolvePluginRoot(['a/b/plugin.json']), 'a/b');
  assert.strictEqual(resolvePluginRoot(['a/b/plugin.json', 'c/d/plugin.json']), null);
});

test('resolvePluginRoot не доверяет точкам, дискам и ~ в списке файлов', () => {
  assert.strictEqual(resolvePluginRoot(['../plugin.json']), null);
  assert.strictEqual(resolvePluginRoot(['C:/plugin.json']), null);
  assert.strictEqual(resolvePluginRoot(['plugins/../plugin.json']), null);
  assert.strictEqual(resolvePluginRoot(['~/plugin.json']), null);
  // Процентная и Unicode-формы — литералы имён папок, а не обход; декодирование и realpath — забота Task 16.
  assert.strictEqual(resolvePluginRoot(['%2e%2e/plugin.json']), '%2e%2e');
  assert.strictEqual(resolvePluginRoot(['\uff0e\uff0e/plugin.json']), '\uff0e\uff0e');
  assert.strictEqual(resolvePluginRoot(['repo-main/nord/plugin.json', 'repo-main/nord/rail/x.html']), 'repo-main/nord');
});

test('resolvePluginRoot учитывает заданную подпапку репозитория', () => {
  assert.strictEqual(
    resolvePluginRoot(['plugins/nord/plugin.json', 'plugins/nord/rail/notes.html'], 'plugins/nord'),
    'plugins/nord',
  );
  assert.strictEqual(
    resolvePluginRoot(['nord-main/plugins/nord/thing/plugin.json'], 'nord-main/plugins/nord'),
    'nord-main/plugins/nord/thing',
  );
  assert.strictEqual(resolvePluginRoot(['other/plugin.json'], 'plugins/nord'), null);
  assert.strictEqual(resolvePluginRoot(['plugins/nord/plugin.json'], '../plugins/nord'), null);
});
