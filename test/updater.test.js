const test = require('node:test');
const assert = require('node:assert');
const { releaseCommit, checkForUpdate, helperScript } = require('../src/updater');

test('releaseCommit достаёт коммит из заметок релиза', () => {
  assert.strictEqual(releaseCommit('Свежая сборка. Коммит abc1234def. Может быть нестабильной.'), 'abc1234def');
  assert.strictEqual(releaseCommit('без коммита'), '');
  assert.strictEqual(releaseCommit(null), '');
});

test('checkForUpdate сравнивает коммиты и отдаёт ассет', async () => {
  const fetchFn = async () => ({
    ok: true,
    json: async () => ({
      body: 'Коммит fedcba9876543210',
      assets: [{ name: 'Stellaria-win32-x64.zip', browser_download_url: 'https://example/zip', digest: 'sha256:abc', updated_at: '2026-12-07T00:00:00Z', size: 123 }],
    }),
  });
  const same = await checkForUpdate({ localCommit: 'fedcba9876543210', fetchFn });
  assert.strictEqual(same.ok, true);
  assert.strictEqual(same.available, false);
  const diff = await checkForUpdate({ localCommit: '0000000', fetchFn });
  assert.strictEqual(diff.available, true);
  assert.strictEqual(diff.url, 'https://example/zip');
  assert.strictEqual(diff.digest, 'sha256:abc');
});

test('checkForUpdate не падает без локальной сборки', async () => {
  const res = await checkForUpdate({ localCommit: 'dev', fetchFn: async () => ({ ok: true, json: async () => ({}) }) });
  assert.strictEqual(res.ok, false);
});

test('helper ждёт процесс и копирует файлы', () => {
  const script = helperScript();
  assert.match(script, /Wait-Process/);
  assert.match(script, /robocopy/);
  assert.match(script, /Start-Process/);
});
