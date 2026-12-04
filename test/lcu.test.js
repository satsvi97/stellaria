const test = require('node:test');
const assert = require('node:assert');
const { parseLockfile } = require('../src/lcu');

test('parses riot lockfile', () => {
  const lock = parseLockfile('LeagueClient:16512:50578:jrjkINVtoYsoh_4K8vmgMw:https');
  assert.deepStrictEqual(lock, {
    processName: 'LeagueClient',
    pid: 16512,
    port: 50578,
    password: 'jrjkINVtoYsoh_4K8vmgMw',
    protocol: 'https',
  });
});

test('rejects malformed lockfile', () => {
  assert.throws(() => parseLockfile('garbage'), /lockfile/);
});
