const test = require('node:test');
const assert = require('node:assert');
const { BUILTIN_RAIL, mergeRail, mergeRailOrder, widgetId } = require('../src/rail');

test('неизвестные id выпадают, новые встраиваются в конец', () => {
  assert.deepStrictEqual(mergeRail(['profile', 'nord:notes', 'gone:x'], ['profile', 'pick', 'session']), ['profile', 'pick', 'session']);
  assert.deepStrictEqual(mergeRail(undefined, ['profile', 'pick']), ['profile', 'pick']);
  assert.deepStrictEqual(mergeRail(['pick', 'profile'], ['profile', 'pick', 'session']), ['pick', 'profile', 'session']);
});

// перетаскивание присылает только видимые id: выключенный виджет должен остаться на своём месте
test('mergeRailOrder: выключенный id между видимыми не съезжает', () => {
  const available = ['profile', 'off:one', 'pick', 'session'];
  assert.deepStrictEqual(
    mergeRailOrder(['session', 'profile', 'pick'], ['profile', 'off:one', 'pick'], available),
    ['session', 'off:one', 'profile', 'pick']
  );
});

test('mergeRailOrder: неизвестный id ничего не дублирует и не теряет', () => {
  const available = ['profile', 'pick', 'session'];
  assert.deepStrictEqual(
    mergeRailOrder(['pick', 'ghost:x', 'profile', 'pick'], ['profile', 'pick'], available),
    ['pick', 'profile', 'session']
  );
});

test('mergeRailOrder: пустой incoming оставляет базовый порядок', () => {
  const available = ['profile', 'pick', 'session'];
  assert.deepStrictEqual(mergeRailOrder([], ['session', 'profile'], available), ['session', 'profile', 'pick']);
  assert.deepStrictEqual(mergeRailOrder(undefined, [], available), ['profile', 'pick', 'session']);
});

test('widgetId склеивает владельца и id', () => {  assert.strictEqual(widgetId('nord', 'notes'), 'nord:notes');
});

test('встроенный рельс — профиль, кем играешь, сессия', () => {
  assert.deepStrictEqual(BUILTIN_RAIL, [
    { id: 'profile', title: 'Профиль' },
    { id: 'pick', title: 'Кем играешь' },
    { id: 'session', title: 'Сессия' },
  ]);
});
