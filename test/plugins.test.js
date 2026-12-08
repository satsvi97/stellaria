const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { parseGithubUrl, validateManifest, resolvePluginRoot, scanPlugins, mergePluginConfig } = require('../src/plugins');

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

test('validateManifest сохраняет interactive у overlay-виджета', () => {
  const r = validateManifest(manifest({
    overlay: [{ id: 'camps', title: 'Лагеря', entry: 'overlay/camps.html', interactive: true }],
  }), files);
  assert.strictEqual(r.ok, true);
  assert.strictEqual(r.manifest.overlay[0].interactive, true);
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
  assert.strictEqual(resolvePluginRoot(['a/b/plugin.json']), null);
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
  assert.strictEqual(resolvePluginRoot(['repo-main/nord/plugin.json', 'repo-main/nord/rail/x.html']), null);
});

test('resolvePluginRoot не принимает пример плагина глубоко в чужом репозитории', () => {
  assert.strictEqual(resolvePluginRoot(['README.md', 'src/index.js', 'examples/plugin-hello/plugin.json']), null);
  assert.strictEqual(resolvePluginRoot(['examples/plugin-hello/plugin.json']), null);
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

const tempDir = () => fs.mkdtempSync(path.join(os.tmpdir(), 'stellaria-plugins-'));

function put(root, rel, content) {
  const file = path.join(root, rel);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, typeof content === 'string' ? content : JSON.stringify(content), 'utf8');
}

function scan(root) {
  return Object.fromEntries(scanPlugins(root).map((p) => [p.id, p]));
}

test('scanPlugins читает валидный плагин, пропускает папку без манифеста и ловит битый JSON', () => {
  const dir = tempDir();
  put(dir, 'nord/plugin.json', manifest());
  put(dir, 'nord/rail/notes.html', '<p>заметки</p>');
  put(dir, 'nord/overlay/camps.html', '<p>лагеря</p>');
  put(dir, 'readme/readme.md', 'не плагин');
  put(dir, 'junk/plugin.json', '{ не json');
  put(dir, 'notes.txt', 'файл в корне — не папка плагина');

  const list = scan(dir);
  assert.deepStrictEqual(Object.keys(list).sort(), ['junk', 'nord']);
  assert.strictEqual(list.nord.dir, path.join(dir, 'nord'));
  assert.strictEqual(list.nord.manifest.name, 'Nord');
  assert.strictEqual(list.nord.manifest.rail[0].entry, 'rail/notes.html');
  assert.strictEqual(list.nord.broken, undefined);
  assert.strictEqual(typeof list.junk.broken, 'string');
  assert.match(list.junk.broken, /JSON/);
  fs.rmSync(dir, { recursive: true, force: true });
});

test('scanPlugins проверяет entry по реальным файлам папки и помечает битый манифест', () => {
  const dir = tempDir();
  put(dir, 'nofile/plugin.json', manifest());
  put(dir, 'nofile/rail/notes.html', '<p>заметки</p>');
  put(dir, 'badid/plugin.json', manifest({ id: 'NORD' }));
  put(dir, 'badid/rail/notes.html', '<p>заметки</p>');
  put(dir, 'badid/overlay/camps.html', '<p>лагеря</p>');
  put(dir, 'escape/plugin.json', manifest({ rail: [{ id: 'notes', title: 'Заметки', entry: '../secret.html' }] }));

  const list = scan(dir);
  assert.deepStrictEqual(Object.keys(list).sort(), ['badid', 'escape', 'nofile']);
  assert.match(list.nofile.broken, /не найден/);
  assert.match(list.badid.broken, /id/);
  assert.strictEqual(list.escape.broken !== undefined, true);
  assert.strictEqual(list.nofile.manifest, null);
  fs.rmSync(dir, { recursive: true, force: true });
});

test('scanPlugins на отсутствующей папке возвращает пусто', () => {
  assert.deepStrictEqual(scanPlugins(path.join(os.tmpdir(), 'stellaria-no-such-plugins-' + Date.now())), []);
});

test('scanPlugins возвращает null, когда папка есть, но не читается', () => {
  const dir = tempDir();
  const file = path.join(dir, 'не-папка');
  fs.writeFileSync(file, 'x', 'utf8');
  // файл вместо папки — readdirSync падает не с ENOENT, а с ENOTDIR
  assert.strictEqual(scanPlugins(file), null);
  fs.rmSync(dir, { recursive: true, force: true });
});

test('scanPlugins помечает нечитаемую папку плагина битой, а не теряет её', () => {
  const dir = tempDir();
  put(dir, 'nord/plugin.json', manifest());
  const real = fs.readdirSync;
  fs.readdirSync = (target, opts) => {
    if (path.basename(target) === 'nord') {
      const err = new Error('EACCES: permission denied');
      err.code = 'EACCES';
      throw err;
    }
    return real(target, opts);
  };
  try {
    const list = scan(dir);
    assert.deepStrictEqual(Object.keys(list), ['nord']);
    assert.match(list.nord.broken, /не читается/);
    assert.strictEqual(list.nord.manifest, null);
    assert.strictEqual(list.nord.dir, path.join(dir, 'nord'));
  } finally {
    fs.readdirSync = real;
  }
  fs.rmSync(dir, { recursive: true, force: true });
});

test('scanPlugins отдаёт id папке-тёзке, а копию с тем же id помечает битой', () => {
  const dir = tempDir();
  for (const name of ['copy', 'nord']) {
    put(dir, name + '/plugin.json', manifest());
    put(dir, name + '/rail/notes.html', '');
    put(dir, name + '/overlay/camps.html', '');
  }
  const list = scan(dir);
  assert.deepStrictEqual(Object.keys(list).sort(), ['copy', 'nord']);
  assert.strictEqual(list.nord.broken, undefined);
  assert.strictEqual(list.nord.manifest.id, 'nord');
  assert.strictEqual(list.copy.manifest.id, 'nord');
  assert.match(list.copy.broken, /занят/);

  // и битая копия не затирает живую запись в конфиге
  const merged = mergePluginConfig([list.copy, list.nord], { nord: { enabled: false, source: 'nord/notes' } });
  assert.deepStrictEqual(merged.nord, { enabled: false, source: 'nord/notes' });
  fs.rmSync(dir, { recursive: true, force: true });
});

test('scanPlugins не ломает цепочку из трёх плагинов с пересекающимися id', () => {
  const dir = tempDir();
  // aa и bb спорят за id «shared»; проигравший bb переименовывается в «bb»,
  // а у cc свой законный id «bb» — он не должен стать битым из-за этого.
  put(dir, 'aa/plugin.json', manifest({ id: 'shared' }));
  put(dir, 'bb/plugin.json', manifest({ id: 'shared' }));
  put(dir, 'cc/plugin.json', manifest({ id: 'bb' }));
  for (const name of ['aa', 'bb', 'cc']) {
    put(dir, name + '/rail/notes.html', '');
    put(dir, name + '/overlay/camps.html', '');
  }

  const list = scanPlugins(dir);
  const byDir = (name) => list.find((p) => path.basename(p.dir) === name);
  assert.strictEqual(byDir('aa').broken, undefined);
  assert.match(byDir('bb').broken, /занят/);
  assert.strictEqual(byDir('cc').broken, undefined);
  assert.strictEqual(byDir('cc').manifest.id, 'bb');
  fs.rmSync(dir, { recursive: true, force: true });
});

test('mergePluginConfig добавляет новые, хранит выключенные и выбрасывает удалённые', () => {
  const scanned = [
    { id: 'nord', manifest: { id: 'nord' }, dir: 'C:/p/nord' },
    { id: 'mino', manifest: { id: 'mino' }, dir: 'C:/p/mino' },
    { id: 'junk', manifest: null, dir: 'C:/p/junk', broken: 'битый JSON' },
  ];
  const cfg = {
    nord: { enabled: false, source: 'nord/notes', version: '1.0.0' },
    junk: { enabled: true, source: 'junk/x' },
    gone: { enabled: true, source: 'old/repo' },
  };

  const merged = mergePluginConfig(scanned, cfg);
  assert.deepStrictEqual(Object.keys(merged).sort(), ['junk', 'mino', 'nord']);
  assert.deepStrictEqual(merged.mino, { enabled: true });
  assert.deepStrictEqual(merged.nord, { enabled: false, source: 'nord/notes', version: '1.0.0' });
  assert.deepStrictEqual(merged.junk, { enabled: true, source: 'junk/x', broken: 'битый JSON' });
  assert.strictEqual(merged.gone, undefined);
});

test('mergePluginConfig снимает пометку, когда плагин починили', () => {
  const merged = mergePluginConfig(
    [{ id: 'junk', manifest: { id: 'junk' }, dir: 'C:/p/junk' }],
    { junk: { enabled: true, broken: 'битый JSON' } },
  );
  assert.deepStrictEqual(merged.junk, { enabled: true });
});

test('mergePluginConfig мирится с пустым конфигом и мусором', () => {
  const scanned = [{ id: 'nord', manifest: { id: 'nord' }, dir: 'C:/p/nord' }];
  assert.deepStrictEqual(mergePluginConfig(scanned, null), { nord: { enabled: true } });
  assert.deepStrictEqual(mergePluginConfig(scanned, 'nope'), { nord: { enabled: true } });
  assert.deepStrictEqual(mergePluginConfig(null, { gone: { enabled: true } }), { gone: { enabled: true } });
});

test('dashboard: принимает w 1–4 и зажимает границы', () => {
  const base = manifest({ dashboard: [{ id: 'dash', title: 'Дашборд', entry: 'rail/notes.html', w: 3, h: 200 }] });
  const ok = validateManifest(base, files);
  assert.strictEqual(ok.ok, true);
  assert.strictEqual(ok.manifest.dashboard.length, 1);
  assert.strictEqual(ok.manifest.dashboard[0].w, 3);
  const clamped = validateManifest(manifest({ dashboard: [{ id: 'dash', title: 'Дашборд', entry: 'rail/notes.html', w: 9, h: 200 }] }), files);
  assert.strictEqual(clamped.manifest.dashboard[0].w, 4);
});

test('floating: панель с иконкой и ссылка проходят проверку', () => {
  const filesWithIcon = files.concat(['floating/wand.svg']);
  const panel = validateManifest(manifest({ floating: [{ id: 'notes', title: 'Заметки', icon: 'floating/wand.svg', entry: 'rail/notes.html', w: 320, h: 240 }] }), filesWithIcon);
  assert.strictEqual(panel.ok, true);
  assert.strictEqual(panel.manifest.floating[0].action, 'panel');
  const link = validateManifest(manifest({ floating: [{ id: 'site', title: 'Сайт', icon: '✦', url: 'https://example.com' }] }), filesWithIcon);
  assert.strictEqual(link.ok, true);
  assert.strictEqual(link.manifest.floating[0].action, 'link');
});

test('floating: битая иконка или не-http ссылка отклоняются', () => {
  const filesWithIcon = files.concat(['floating/wand.svg']);
  const badIcon = validateManifest(manifest({ floating: [{ id: 'x', title: 'X', icon: 'floating/nope.svg', entry: 'rail/notes.html' }] }), filesWithIcon);
  assert.strictEqual(badIcon.ok, false);
  const badUrl = validateManifest(manifest({ floating: [{ id: 'x', title: 'X', icon: '✦', url: 'javascript:alert(1)' }] }), filesWithIcon);
  assert.strictEqual(badUrl.ok, false);
});
