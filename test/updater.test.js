const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { releaseCommit, checkForUpdate, helperScript, downloadZip, downloadChecked, launchHelper } = require('../src/updater');

// поток из кусков: то, что отдал бы fetch
function bodyOf(chunks) {
  return new ReadableStream({
    start(controller) {
      for (const c of chunks) controller.enqueue(new Uint8Array(c));
      controller.close();
    },
  });
}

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

test('downloadZip сообщает прогресс и пишет файл', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'stellaria-dl-'));
  const dest = path.join(dir, 'a.bin');
  const seen = [];
  const fetchFn = async () => ({
    ok: true,
    body: bodyOf([[1, 2, 3], [4, 5]]),
    headers: { get: () => '10' },
  });
  await downloadZip({ url: 'https://example/x', dest, fetchFn, onProgress: (r, t) => seen.push([r, t]) });
  assert.strictEqual(fs.readFileSync(dest).length, 5);
  assert.deepStrictEqual(seen[seen.length - 1], [5, 10]);
  fs.rmSync(dir, { recursive: true, force: true });
});

test('downloadZip рвёт зависшую загрузку', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'stellaria-dl-'));
  const dest = path.join(dir, 'a.bin');
  // тело, которое никогда не присылает данных: ровно случай «качает и молчит»
  const stuck = new ReadableStream({ start() {} });
  const fetchFn = async () => ({ ok: true, body: stuck, headers: { get: () => '10' } });
  await assert.rejects(() => downloadZip({ url: 'https://example/x', dest, fetchFn, stallMs: 60 }), /встала|stalled/);
  fs.rmSync(dir, { recursive: true, force: true });
});

test('downloadChecked перекачивает при несовпадении суммы', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'stellaria-dl-'));
  const dest = path.join(dir, 'a.bin');
  const crypto = require('node:crypto');
  const good = Buffer.from('hello');
  const digest = 'sha256:' + crypto.createHash('sha256').update(good).digest('hex');
  let calls = 0;
  const fetchFn = async () => {
    calls += 1;
    // первый раз CDN отдал старый файл, второй — правильный
    const body = calls === 1 ? Buffer.from('stale') : good;
    return { ok: true, body: bodyOf([body]), headers: { get: () => String(body.length) } };
  };
  await downloadChecked({ url: 'https://example/x', dest, digest, fetchFn });
  assert.strictEqual(calls, 2);
  assert.strictEqual(fs.readFileSync(dest).toString(), 'hello');
  fs.rmSync(dir, { recursive: true, force: true });
});

test('launchHelper стартует helper отдельным процессом через cmd start', () => {
  let called = null;
  launchHelper({
    helper: 'h.ps1', stage: 's', dest: 'd', exe: 'e.exe', pid: 5,
    spawnFn: (cmd, args) => { called = { cmd, args }; return { unref() {} }; },
  });
  assert.strictEqual(called.cmd, 'cmd.exe');
  assert.deepStrictEqual(called.args.slice(0, 4), ['/c', 'start', '', 'powershell.exe']);
  assert.ok(called.args.includes('Hidden'), 'окно helper не должно висеть на экране');
});

test('helper ждёт процесс и копирует файлы', () => {
  const script = helperScript();
  assert.match(script, /Wait-Process/);
  assert.match(script, /robocopy/);
  assert.match(script, /Start-Process/);
});
