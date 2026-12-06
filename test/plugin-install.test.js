const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const {
  zipTopDir,
  isInside,
  sizeError,
  targetDir,
  foreignEntries,
  listZipEntries,
  downloadZip,
  extractZip,
  installPlugin,
  MAX_ARCHIVE,
  MAX_FILE,
} = require('../src/plugin-install');

test('zipTopDir находит единственную корневую папку архива', () => {
  assert.strictEqual(zipTopDir(['nord-main/plugin.json', 'nord-main/rail/notes.html']), 'nord-main');
  assert.strictEqual(zipTopDir(['nord-main/', 'nord-main/plugin.json']), 'nord-main');
  assert.strictEqual(zipTopDir(['nord-main\\plugin.json', 'nord-main\\rail\\notes.html']), 'nord-main');
  assert.strictEqual(zipTopDir(['./nord-main/plugin.json']), 'nord-main');
});

test('zipTopDir отказывает, когда корня нет или он не один', () => {
  assert.strictEqual(zipTopDir([]), null);
  assert.strictEqual(zipTopDir(null), null);
  assert.strictEqual(zipTopDir(['plugin.json']), null);
  assert.strictEqual(zipTopDir(['a/plugin.json', 'b/plugin.json']), null);
  assert.strictEqual(zipTopDir(['../evil/plugin.json']), null);
  assert.strictEqual(zipTopDir(['/abs/plugin.json']), null);
  assert.strictEqual(zipTopDir(['C:/evil/plugin.json']), null);
  assert.strictEqual(zipTopDir(['a/../b/plugin.json']), null);
  assert.strictEqual(zipTopDir(['a//b/plugin.json']), null);
  assert.strictEqual(zipTopDir([42]), null);
});

test('isInside пускает только настоящих детей папки', () => {
  const root = path.join(os.tmpdir(), 'stellaria-unpack');
  assert.strictEqual(isInside(root, path.join(root, 'nord', 'plugin.json')), true);
  assert.strictEqual(isInside(root, path.join(root, 'plugin.json')), true);
  assert.strictEqual(isInside(root, root), false);
  assert.strictEqual(isInside(root, path.join(root, '..', 'evil.txt')), false);
  // сосед с общим префиксом имени — не ребёнок
  const sibling = path.join(os.tmpdir(), 'stellaria-unpack2', 'x');
  assert.strictEqual(isInside(root, sibling), false);
});

test('sizeError знает лимиты архива и файла', () => {
  assert.strictEqual(MAX_ARCHIVE, 30 * 1024 * 1024);
  assert.strictEqual(MAX_FILE, 5 * 1024 * 1024);
  assert.strictEqual(sizeError(MAX_ARCHIVE, MAX_ARCHIVE, 'архив'), null);
  assert.strictEqual(sizeError(0, MAX_ARCHIVE, 'архив'), null);
  assert.match(sizeError(MAX_ARCHIVE + 1, MAX_ARCHIVE, 'архив'), /30 МБ/);
  assert.match(sizeError(MAX_FILE + 1, MAX_FILE, 'файл'), /5 МБ/);
});

test('targetDir собирает папку установки только из безопасного id', () => {
  assert.strictEqual(targetDir(path.join('/tmp', 'plugins'), 'nord'), path.join('/tmp', 'plugins', 'nord'));
  assert.strictEqual(targetDir('/tmp/plugins', '../evil'), null);
  assert.strictEqual(targetDir('/tmp/plugins', 'nord/../x'), null);
  assert.strictEqual(targetDir('/tmp/plugins', 'NORD'), null);
  assert.strictEqual(targetDir('/tmp/plugins', 'a'), null);
  assert.strictEqual(targetDir('/tmp/plugins', null), null);
});

// --- настоящие zip-файлы (store-only, без зависимостей) ---

const CRC_TABLE = (() => {
  const table = new Int32Array(256);
  for (let i = 0; i < 256; i++) {
    let c = i;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[i] = c;
  }
  return table;
})();

function crc32(buf) {
  let c = 0xffffffff;
  for (const byte of buf) c = CRC_TABLE[(c ^ byte) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function makeZip(files) {
  const locals = [];
  const centrals = [];
  let offset = 0;
  for (const file of files) {
    const name = Buffer.from(file.name, 'utf8');
    const data = Buffer.from(file.data === undefined ? '' : file.data, 'utf8');
    const crc = crc32(data);

    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(0x0800, 6); // имена в UTF-8
    local.writeUInt16LE(0, 8);
    local.writeUInt16LE(0, 10);
    local.writeUInt16LE(0, 12);
    local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(data.length, 18);
    local.writeUInt32LE(data.length, 22);
    local.writeUInt16LE(name.length, 26);
    local.writeUInt16LE(0, 28);
    locals.push(local, name, data);

    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50, 0);
    central.writeUInt16LE(20, 4);
    central.writeUInt16LE(20, 6);
    central.writeUInt16LE(0x0800, 8);
    central.writeUInt16LE(0, 10);
    central.writeUInt16LE(0, 12);
    central.writeUInt16LE(0, 14);
    central.writeUInt32LE(crc, 16);
    central.writeUInt32LE(data.length, 20);
    central.writeUInt32LE(data.length, 24);
    central.writeUInt16LE(name.length, 28);
    central.writeUInt16LE(0, 30);
    central.writeUInt16LE(0, 32);
    central.writeUInt16LE(0, 34);
    central.writeUInt16LE(0, 36);
    central.writeUInt32LE(0, 38);
    central.writeUInt32LE(offset, 42);
    centrals.push(central, name);

    offset += 30 + name.length + data.length;
  }

  const cd = Buffer.concat(centrals);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(files.length, 8);
  eocd.writeUInt16LE(files.length, 10);
  eocd.writeUInt32LE(cd.length, 12);
  eocd.writeUInt32LE(offset, 16);
  return Buffer.concat([...locals, cd, eocd]);
}

function streamBody(bytes, chunkSize) {
  let pos = 0;
  return {
    getReader() {
      return {
        async read() {
          if (pos >= bytes.length) return { done: true, value: undefined };
          const end = Math.min(pos + chunkSize, bytes.length);
          const value = new Uint8Array(bytes.subarray(pos, end));
          pos = end;
          return { done: false, value };
        },
        async cancel() {},
      };
    },
  };
}

function fakeFetch(bytes, chunkSize = 1024) {
  const calls = [];
  const fn = async (url) => {
    calls.push(url);
    return { ok: true, status: 200, headers: { get: () => null }, body: streamBody(bytes, chunkSize) };
  };
  fn.calls = calls;
  return fn;
}

const pluginJson = (patch = {}) =>
  JSON.stringify({
    id: 'hello',
    name: 'Hello',
    version: '1.0.0',
    api: 1,
    rail: [{ id: 'hi', title: 'Hi', entry: 'rail/hi.html' }],
    ...patch,
  });

const happyZip = () =>
  makeZip([
    { name: 'hello-main/plugin.json', data: pluginJson() },
    { name: 'hello-main/rail/hi.html', data: '<p>hi</p>' },
  ]);

const tempRoot = () => fs.mkdtempSync(path.join(os.tmpdir(), 'stellaria-install-'));

function cleanup(root) {
  fs.rmSync(root, { recursive: true, force: true });
}

test('listZipEntries читает имена из настоящего zip, включая кириллицу', () => {
  const root = tempRoot();
  const zipPath = path.join(root, 'a.zip');
  fs.writeFileSync(zipPath, makeZip([{ name: 'hello-main/rail/заметки.html', data: 'x' }]));
  assert.deepStrictEqual(listZipEntries(zipPath), [{ name: 'hello-main/rail/заметки.html', size: 1 }]);
  cleanup(root);
});

test('installPlugin ставит плагин из zip и убирает временную папку', async () => {
  const root = tempRoot();
  const rootDir = path.join(root, 'plugins');
  const fetchFn = fakeFetch(happyZip());
  const result = await installPlugin({
    url: 'https://github.com/nord/hello/tree/main',
    rootDir,
    tmpDir: path.join(root, 'work'),
    fetchFn,
  });

  assert.strictEqual(result.ok, true);
  assert.strictEqual(result.id, 'hello');
  assert.strictEqual(result.version, '1.0.0');
  assert.strictEqual(result.source, 'nord/hello');
  assert.strictEqual(result.replaced, false);
  assert.deepStrictEqual(fetchFn.calls, ['https://codeload.github.com/nord/hello/zip/refs/heads/main']);
  assert.strictEqual(fs.readFileSync(path.join(rootDir, 'hello', 'rail', 'hi.html'), 'utf8'), '<p>hi</p>');
  assert.strictEqual(fs.existsSync(path.join(root, 'work')), false);

  // повторная установка подменяет файлы и сообщает об этом
  const again = await installPlugin({
    url: 'https://github.com/nord/hello/tree/main',
    rootDir,
    tmpDir: path.join(root, 'work'),
    fetchFn: fakeFetch(happyZip()),
  });
  assert.strictEqual(again.ok, true);
  assert.strictEqual(again.replaced, true);
  assert.strictEqual(fs.existsSync(path.join(rootDir, 'hello.old')), false);
  assert.strictEqual(fs.existsSync(path.join(rootDir, 'hello.new')), false);
  cleanup(root);
});

test('foreignEntries находит лишнее и не трогает разрешённое', () => {
  assert.deepStrictEqual(foreignEntries([], ['unpacked'], ['unpacked']), []);
  assert.deepStrictEqual(foreignEntries(['unpacked'], ['unpacked'], ['unpacked']), []);
  assert.deepStrictEqual(foreignEntries([], ['unpacked', 'evil.txt'], ['unpacked']), ['evil.txt']);
  assert.deepStrictEqual(foreignEntries(['plugin.zip'], ['plugin.zip', 'evil'], []), ['evil']);
  assert.deepStrictEqual(foreignEntries(null, null, null), []);
});

test('побег из архива в work ловится проверкой границы', async () => {
  const root = tempRoot();
  const tmpDir = path.join(root, 'stellaria-plugin-hello-worker');
  const result = await installPlugin({
    url: 'https://github.com/nord/hello/tree/main',
    rootDir: path.join(root, 'plugins'),
    tmpDir,
    fetchFn: fakeFetch(happyZip()),
    // Изображаем распаковку, которая вылезла из unpacked на уровень work.
    extractFn: (zipPath, dest) => {
      extractZip(zipPath, dest);
      fs.writeFileSync(path.join(tmpDir, 'work', 'evil.txt'), 'побег', 'utf8');
    },
  });

  assert.strictEqual(result.ok, false);
  assert.match(result.error, /за пределы временной папки/);
  assert.strictEqual(fs.existsSync(path.join(root, 'plugins', 'hello')), false);
  assert.strictEqual(fs.existsSync(path.join(tmpDir, 'work', 'evil.txt')), false);
  assert.strictEqual(fs.existsSync(tmpDir), false);
  cleanup(root);
});

test('installPlugin ставит плагин из подпапки репозитория', async () => {
  const root = tempRoot();
  const zipBytes = makeZip([
    { name: 'repo-main/readme.md', data: 'не плагин' },
    { name: 'repo-main/plugins/hello/plugin.json', data: pluginJson() },
    { name: 'repo-main/plugins/hello/rail/hi.html', data: '<p>hi</p>' },
  ]);
  const result = await installPlugin({
    url: 'https://github.com/nord/monorepo/tree/main/plugins/hello',
    rootDir: path.join(root, 'plugins'),
    tmpDir: path.join(root, 'work'),
    fetchFn: fakeFetch(zipBytes),
  });
  assert.strictEqual(result.ok, true);
  assert.strictEqual(result.subdir, 'plugins/hello');
  assert.strictEqual(fs.existsSync(path.join(root, 'plugins', 'hello', 'plugin.json')), true);
  assert.strictEqual(fs.existsSync(path.join(root, 'plugins', 'hello', 'readme.md')), false);
  cleanup(root);
});

test('архив с «..» и с диском отклоняется до распаковки, временная папка удалена', async () => {
  for (const name of ['../evil.txt', 'hello-main/../../evil.txt', 'C:/evil.txt', '/abs/evil.txt']) {
    const root = tempRoot();
    const zipBytes = makeZip([
      { name: 'hello-main/plugin.json', data: pluginJson() },
      { name: 'hello-main/rail/hi.html', data: '<p>hi</p>' },
      { name, data: 'побег' },
    ]);
    const result = await installPlugin({
      url: 'https://github.com/nord/hello/tree/main',
      rootDir: path.join(root, 'plugins'),
      tmpDir: path.join(root, 'work'),
      fetchFn: fakeFetch(zipBytes),
    });
    assert.strictEqual(result.ok, false, name);
    assert.match(result.error, /небезопасный путь/, name);
    assert.strictEqual(fs.existsSync(path.join(root, 'evil.txt')), false, name);
    assert.strictEqual(fs.existsSync(path.join(root, 'plugins', 'hello')), false, name);
    assert.strictEqual(fs.existsSync(path.join(root, 'work')), false, name);
    cleanup(root);
  }
});

test('downloadZip рубит поток, который перерос лимит, и не пишет файл', async () => {
  const root = tempRoot();
  const chunk = new Uint8Array(1024 * 1024);
  let sent = 0;
  const body = {
    getReader: () => ({
      async read() {
        if (sent > MAX_ARCHIVE) return { done: true, value: undefined };
        sent += chunk.length;
        return { done: false, value: chunk };
      },
      async cancel() {},
    }),
  };
  const fetchFn = async () => ({ ok: true, status: 200, headers: { get: () => null }, body });
  const dest = path.join(root, 'big.zip');
  await assert.rejects(downloadZip('https://codeload.github.com/nord/hello/zip', dest, fetchFn), /30 МБ/);
  assert.strictEqual(fs.existsSync(dest), false);

  // content-length больше лимита — отказ без чтения тела
  const headers = { get: (name) => (name === 'content-length' ? String(MAX_ARCHIVE + 1) : null) };
  await assert.rejects(
    downloadZip('https://codeload.github.com/nord/hello/zip', dest, async () => ({ ok: true, status: 200, headers, body: null })),
    /30 МБ/,
  );
  cleanup(root);
});

test('сбой подмены возвращает прежнюю версию плагина', async () => {
  const root = tempRoot();
  const rootDir = path.join(root, 'plugins');
  const first = await installPlugin({
    url: 'https://github.com/nord/hello/tree/main',
    rootDir,
    tmpDir: path.join(root, 'work'),
    fetchFn: fakeFetch(happyZip()),
  });
  assert.strictEqual(first.ok, true);

  const nextZip = makeZip([
    { name: 'hello-main/plugin.json', data: pluginJson() },
    { name: 'hello-main/rail/hi.html', data: '<p>v2</p>' },
  ]);
  const realRename = fs.renameSync;
  fs.renameSync = (from, to) => {
    if (String(from).endsWith('.new')) {
      const err = new Error('EPERM: файл занят');
      err.code = 'EPERM';
      throw err;
    }
    return realRename(from, to);
  };
  let second;
  try {
    second = await installPlugin({
      url: 'https://github.com/nord/hello/tree/main',
      rootDir,
      tmpDir: path.join(root, 'work'),
      fetchFn: fakeFetch(nextZip),
    });
  } finally {
    fs.renameSync = realRename;
  }

  assert.strictEqual(second.ok, false);
  assert.match(second.error, /EPERM/);
  assert.strictEqual(fs.readFileSync(path.join(rootDir, 'hello', 'rail', 'hi.html'), 'utf8'), '<p>hi</p>');
  assert.strictEqual(fs.existsSync(path.join(rootDir, 'hello.new')), false);
  assert.strictEqual(fs.existsSync(path.join(rootDir, 'hello.old')), false);
  assert.strictEqual(fs.existsSync(path.join(root, 'work')), false);
  cleanup(root);
});

test('смена id в обновлении отклоняется, старая версия цела', async () => {
  const root = tempRoot();
  const rootDir = path.join(root, 'plugins');
  const first = await installPlugin({
    url: 'https://github.com/nord/hello/tree/main',
    rootDir,
    tmpDir: path.join(root, 'work'),
    fetchFn: fakeFetch(happyZip()),
  });
  assert.strictEqual(first.ok, true);

  const renamed = makeZip([
    { name: 'hello-main/plugin.json', data: pluginJson({ id: 'other' }) },
    { name: 'hello-main/rail/hi.html', data: '<p>v2</p>' },
  ]);
  const second = await installPlugin({
    url: 'https://github.com/nord/hello/tree/main',
    rootDir,
    tmpDir: path.join(root, 'work'),
    fetchFn: fakeFetch(renamed),
    expectedId: 'hello',
  });

  assert.strictEqual(second.ok, false);
  assert.match(second.error, /сменился/);
  assert.strictEqual(fs.existsSync(path.join(rootDir, 'other')), false);
  assert.strictEqual(fs.readFileSync(path.join(rootDir, 'hello', 'rail', 'hi.html'), 'utf8'), '<p>hi</p>');
  cleanup(root);
});
