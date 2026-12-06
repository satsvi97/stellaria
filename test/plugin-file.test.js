const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { pluginFilePath } = require('../src/plugin-file');

function makeRoot() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'stellaria-plugin-file-'));
  const root = path.join(dir, 'plugins');
  fs.mkdirSync(path.join(root, 'demo', 'rail'), { recursive: true });
  fs.writeFileSync(path.join(root, 'demo', 'rail', 'hello.html'), '<b>hi</b>', 'utf8');
  fs.writeFileSync(path.join(dir, 'secret.txt'), 'secret', 'utf8');
  return { dir, root };
}

test('pluginFilePath отдаёт файл внутри папки плагина', () => {
  const { dir, root } = makeRoot();
  const res = pluginFilePath(root, 'plugin-file://demo/rail/hello.html');
  assert.strictEqual(res.status, 200);
  assert.strictEqual(fs.readFileSync(res.path, 'utf8'), '<b>hi</b>');
  assert.match(res.mime, /^text\/html/);
  fs.rmSync(dir, { recursive: true, force: true });
});

test('pluginFilePath декодирует путь', () => {
  const { dir, root } = makeRoot();
  const res = pluginFilePath(root, 'plugin-file://demo/rail%2Fhello.html');
  assert.strictEqual(res.status, 200);
  fs.rmSync(dir, { recursive: true, force: true });
});

test('pluginFilePath не пускает за папку плагина', () => {
  const { dir, root } = makeRoot();
  for (const url of [
    'plugin-file://demo/rail%2F..%2F..%2Fsecret.txt',
    'plugin-file://demo/..%5Csecret.txt',
  ]) {
    assert.strictEqual(pluginFilePath(root, url).status, 403, url);
  }
  // URL нормализует «..» до проверки — путь остаётся внутри папки плагина, файла там нет
  assert.strictEqual(pluginFilePath(root, 'plugin-file://demo/../secret.txt').status, 404);
  fs.rmSync(dir, { recursive: true, force: true });
});

test('pluginFilePath отклоняет чужую схему и неверный id', () => {
  const { dir, root } = makeRoot();
  for (const url of [
    'file://demo/rail/hello.html',
    'https://demo/rail/hello.html',
    'plugin-file:///rail/hello.html',
    'plugin-file://DEMO/rail/hello.html',
    'plugin-file://d/rail/hello.html',
    'plugin-file://demo/',
  ]) {
    assert.strictEqual(pluginFilePath(root, url).status, 403, url);
  }
  fs.rmSync(dir, { recursive: true, force: true });
});

test('pluginFilePath отдаёт 404 на отсутствующий файл и папку', () => {
  const { dir, root } = makeRoot();
  assert.strictEqual(pluginFilePath(root, 'plugin-file://demo/nope.html').status, 404);
  assert.strictEqual(pluginFilePath(root, 'plugin-file://demo/rail').status, 404);
  assert.strictEqual(pluginFilePath(root, 'plugin-file://other/hello.html').status, 404);
  fs.rmSync(dir, { recursive: true, force: true });
});

test('pluginFilePath не пускает симлинк наружу', (t) => {
  const { dir, root } = makeRoot();
  const link = path.join(root, 'demo', 'rail', 'out.txt');
  try {
    fs.symlinkSync(path.join(dir, 'secret.txt'), link);
  } catch {
    t.skip('симлинки недоступны');
    fs.rmSync(dir, { recursive: true, force: true });
    return;
  }
  assert.strictEqual(pluginFilePath(root, 'plugin-file://demo/rail/out.txt').status, 403);
  fs.rmSync(dir, { recursive: true, force: true });
});
