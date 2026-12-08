const test = require('node:test');
const assert = require('node:assert');
const { snapTargets, nearestSnap } = require('../src/snap');

test('цели привязки — края и центр холста плюс чужие виджеты', () => {
  const layout = {
    w: 1000,
    h: 500,
    widgets: [
      { id: 'a', x: 100, y: 50, w: 200, h: 100 },
      { id: 'b', x: 0, y: 0, w: 10, h: 20 },
    ],
  };
  const { xs, ys } = snapTargets(layout, 'a');
  assert.ok(xs.includes(0) && xs.includes(500) && xs.includes(1000), 'края и центр холста по X');
  assert.ok(ys.includes(0) && ys.includes(250) && ys.includes(500), 'края и центр холста по Y');
  assert.ok(xs.includes(10), 'правый край второго виджета');
  assert.ok(ys.includes(20));
  assert.ok(!xs.includes(300), 'двигаемый виджет в цели не попадает');
});

test('массив id исключает из целей все двигаемые виджеты', () => {
  const layout = {
    w: 1000,
    h: 500,
    widgets: [
      { id: 'a', x: 100, y: 50, w: 200, h: 100 },
      { id: 'b', x: 400, y: 50, w: 50, h: 100 },
      { id: 'c', x: 800, y: 50, w: 100, h: 100 },
    ],
  };
  const { xs } = snapTargets(layout, ['a', 'b']);
  assert.ok(!xs.includes(300), 'левый виджет группы не попадает');
  assert.ok(!xs.includes(450), 'правый виджет группы не попадает');
  assert.ok(xs.includes(900), 'чужой виджет остаётся целью');
});

test('nearestSnap берёт ближайшую линию в пределах порога', () => {
  assert.deepStrictEqual(nearestSnap([98], [0, 100, 200], 5), { delta: 2, line: 100 });
  assert.deepStrictEqual(nearestSnap([98, 105], [100], 10), { delta: 2, line: 100 });
  assert.strictEqual(nearestSnap([98], [0, 100, 200], 1), null);
  assert.strictEqual(nearestSnap([], [0, 100], 5), null);
});
