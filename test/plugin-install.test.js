const test = require('node:test');
const assert = require('node:assert');
const os = require('node:os');
const path = require('node:path');
const { zipTopDir, isInside, sizeError, targetDir, MAX_ARCHIVE, MAX_FILE } = require('../src/plugin-install');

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
