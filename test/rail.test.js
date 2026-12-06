const test = require('node:test');
const assert = require('node:assert');
const { BUILTIN_RAIL, mergeRail, widgetId } = require('../src/rail');

test('неизвестные id выпадают, новые встраиваются в конец', () => {
  assert.deepStrictEqual(mergeRail(['profile', 'nord:notes', 'gone:x'], ['profile', 'pick', 'session']), ['profile', 'pick', 'session']);
  assert.deepStrictEqual(mergeRail(undefined, ['profile', 'pick']), ['profile', 'pick']);
  assert.deepStrictEqual(mergeRail(['pick', 'profile'], ['profile', 'pick', 'session']), ['pick', 'profile', 'session']);
});

test('widgetId склеивает владельца и id', () => {
  assert.strictEqual(widgetId('nord', 'notes'), 'nord:notes');
});

test('встроенный рельс — профиль, кем играешь, сессия', () => {
  assert.deepStrictEqual(BUILTIN_RAIL, [
    { id: 'profile', title: 'Профиль' },
    { id: 'pick', title: 'Кем играешь' },
    { id: 'session', title: 'Сессия' },
  ]);
});
