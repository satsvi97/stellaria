const test = require('node:test');
const assert = require('node:assert');
const logger = require('../src/logger');

test('logger хранит записи и отдаёт копию', () => {
  logger.clear();
  logger.add('info', ['hello', 1]);
  const list = logger.entries();
  assert.strictEqual(list.length, 1);
  assert.strictEqual(list[0].level, 'info');
  assert.strictEqual(list[0].text, 'hello 1');
  list.push({});
  assert.strictEqual(logger.entries().length, 1);
});

test('logger создаёт событие для подписчика и отписывает', () => {
  logger.clear();
  let seen = null;
  const off = logger.onEntry((entry) => { seen = entry; });
  logger.add('warn', ['w']);
  assert.strictEqual(seen.level, 'warn');
  off();
  logger.add('info', ['после отписки']);
  assert.strictEqual(seen.text, 'w');
});

test('logger печатает Error со стеком', () => {
  logger.clear();
  logger.add('error', [new Error('boom')]);
  assert.match(logger.entries()[0].text, /boom/);
});
