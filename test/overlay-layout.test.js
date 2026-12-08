const test = require('node:test');
const assert = require('node:assert');
const { DEFAULT_LAYOUT, migrateLayout, clampCanvasSize, clampWidget, upsertWidget, removeWidget } = require('../src/overlay-layout');

test('старый конфиг без раскладки не теряет таймеры', () => {
  const l = migrateLayout({ overlayTimers: true, overlayStats: true });
  assert.deepStrictEqual(l.widgets.map((w) => w.id), ['clock', 'stats', 'items', 'timers']);
});

test('выключенные статы не попадают в раскладку', () => {
  assert.ok(!migrateLayout({ overlayTimers: true, overlayStats: false }).widgets.some((w) => w.id === 'stats'));
});

test('координаты клампятся в холст', () => {
  const l = { w: 640, h: 480, widgets: [] };
  assert.deepStrictEqual(clampWidget({ id: 'x', x: 700, y: -20, w: 100, h: 40 }, l), { id: 'x', x: 540, y: 0, w: 100, h: 40 });
});

test('выключенный stats уносит и items, а выключенные таймеры — только timers', () => {
  const noStats = migrateLayout({ overlayTimers: true, overlayStats: false });
  assert.deepStrictEqual(noStats.widgets.map((w) => w.id), ['clock', 'timers']);
  const noTimers = migrateLayout({ overlayTimers: false, overlayStats: true });
  assert.deepStrictEqual(noTimers.widgets.map((w) => w.id), ['clock', 'stats', 'items']);
});

test('пустой конфиг даёт дефолтную раскладку', () => {
  assert.deepStrictEqual(migrateLayout({}), {
    w: DEFAULT_LAYOUT.w,
    h: DEFAULT_LAYOUT.h,
    widgets: DEFAULT_LAYOUT.widgets,
  });
  assert.deepStrictEqual(migrateLayout(undefined).widgets.map((w) => w.id), ['clock', 'stats', 'items', 'timers']);
});

test('сохранённая раскладка не пересобирается из флагов', () => {
  const saved = {
    w: 800,
    h: 600,
    widgets: [{ id: 'clock', x: 10, y: 10, w: 120, h: 48 }, { id: 'nord:notes', x: 20, y: 80, w: 200, h: 60 }],
  };
  assert.deepStrictEqual(migrateLayout({ overlayLayout: saved, overlayTimers: false, overlayStats: false }), saved);
});

test('сохранённая раскладка клампится при загрузке', () => {
  const saved = { w: 640, h: 480, widgets: [{ id: 'clock', x: 900, y: -50, w: 120, h: 48 }] };
  assert.deepStrictEqual(migrateLayout({ overlayLayout: saved }).widgets, [
    { id: 'clock', x: 520, y: 0, w: 120, h: 48 },
  ]);
});

test('частичный виджет в сохранённой раскладке получает минимальные размеры и нулевые координаты', () => {
  const saved = { w: 640, h: 480, widgets: [{ id: 'broken' }] };
  assert.deepStrictEqual(migrateLayout({ overlayLayout: saved }).widgets, [
    { id: 'broken', x: 0, y: 0, w: 10, h: 10 },
  ]);
});

test('оба флага выключены — остаётся только часы', () => {
  const l = migrateLayout({ overlayTimers: false, overlayStats: false });
  assert.deepStrictEqual(l.widgets.map((w) => w.id), ['clock']);
});

test('виджет не меньше 10×10 и не вылезает за холст, если он больше холста', () => {
  const l = { w: 300, h: 300, widgets: [] };
  assert.deepStrictEqual(clampWidget({ id: 'x', x: 5, y: 5, w: 4, h: 4 }, l), { id: 'x', x: 5, y: 5, w: 10, h: 10 });
  assert.deepStrictEqual(clampWidget({ id: 'x', x: 50, y: 50, w: 400, h: 400 }, l), { id: 'x', x: 0, y: 0, w: 400, h: 400 });
});

test('upsert добавляет и заменяет без дублей, не трогая исходную раскладку', () => {
  const base = { w: 640, h: 480, widgets: [{ id: 'clock', x: 16, y: 16, w: 120, h: 48 }] };
  const added = upsertWidget(base, { id: 'timers', x: 700, y: 700, w: 280, h: 180 });
  assert.deepStrictEqual(added.widgets.map((w) => w.id), ['clock', 'timers']);
  assert.deepStrictEqual(added.widgets[1], { id: 'timers', x: 360, y: 300, w: 280, h: 180 });
  const moved = upsertWidget(added, { id: 'clock', x: 40, y: 40, w: 120, h: 48 });
  assert.deepStrictEqual(moved.widgets.map((w) => w.id), ['clock', 'timers']);
  assert.strictEqual(moved.widgets[0].x, 40);
  assert.strictEqual(base.widgets.length, 1);
  assert.strictEqual(base.widgets[0].x, 16);
});

test('нулевой или отрицательный холст не доходит до окна — падаем в дефолт', () => {
  for (const bad of [{ w: 0, h: 480 }, { w: 640, h: 0 }, { w: -100, h: 480 }, { w: 640, h: -1 }]) {
    const l = migrateLayout({ overlayLayout: { ...bad, widgets: [{ id: 'clock', x: 9, y: 9, w: 120, h: 48 }] } });
    assert.strictEqual(l.w, DEFAULT_LAYOUT.w);
    assert.strictEqual(l.h, DEFAULT_LAYOUT.h);
    assert.deepStrictEqual(l.widgets.map((w) => w.id), ['clock']);
  }
});

test('гигантский холст не доходит до окна — падаем в дефолт', () => {
  for (const bad of [{ w: 9000, h: 480 }, { w: 640, h: 9000 }, { w: 8193, h: 480 }]) {
    const l = migrateLayout({ overlayLayout: { ...bad, widgets: [] } });
    assert.strictEqual(l.w, DEFAULT_LAYOUT.w);
    assert.strictEqual(l.h, DEFAULT_LAYOUT.h);
  }
});

test('дробный размер холста не считается раскладкой', () => {
  const l = migrateLayout({ overlayLayout: { w: 640.5, h: 480, widgets: [] } });
  assert.strictEqual(l.w, DEFAULT_LAYOUT.w);
});

test('migrateLayout никогда не отдаёт нулевой или отрицательный холст', () => {
  const layouts = [{ w: 0, h: 0 }, { w: -5, h: -5 }, { w: 99999, h: 99999 }, { w: 800, h: 600 }, undefined];
  for (const overlayLayout of layouts) {
    const l = migrateLayout({ overlayLayout });
    assert.ok(l.w > 0 && l.h > 0, JSON.stringify(overlayLayout));
    assert.ok(l.w <= 2560 && l.h <= 1440);
  }
});

test('размер холста из настроек клампится в диапазон окна', () => {
  assert.deepStrictEqual(clampCanvasSize(500, 400), { w: 500, h: 400 });
  assert.deepStrictEqual(clampCanvasSize(100, 100), { w: 320, h: 240 });
  assert.deepStrictEqual(clampCanvasSize(9999, 9999), { w: 2560, h: 1440 });
  assert.deepStrictEqual(clampCanvasSize('x', null), { w: DEFAULT_LAYOUT.w, h: DEFAULT_LAYOUT.h });
});

test('remove убирает только указанный виджет', () => {
  const base = migrateLayout({});
  const next = removeWidget(base, 'stats');
  assert.deepStrictEqual(next.widgets.map((w) => w.id), ['clock', 'items', 'timers']);
  assert.deepStrictEqual(base.widgets.map((w) => w.id), ['clock', 'stats', 'items', 'timers']);
  assert.deepStrictEqual(removeWidget(base, 'nope'), base);
});

test('дефолтный холст 640×480 разворачивается под экран', () => {
  const cfg = { overlayLayout: { w: 640, h: 480, widgets: [
    { id: 'clock', x: 16, y: 12, w: 120, h: 48 },
    { id: 'timers', x: 172, y: 244, w: 280, h: 180 },
  ] } };
  const layout = migrateLayout(cfg, { w: 1920, h: 1080 });
  assert.strictEqual(layout.w, 1920);
  assert.strictEqual(layout.h, 1080);
  assert.strictEqual(layout.widgets[0].x, 48);
  assert.strictEqual(layout.widgets[1].w, 840);
});

test('свой размер холста экран не перебивает', () => {
  const cfg = { overlayLayout: { w: 1600, h: 900, widgets: [
    { id: 'clock', x: 20, y: 20, w: 200, h: 60 },
  ] } };
  const layout = migrateLayout(cfg, { w: 1920, h: 1080 });
  assert.strictEqual(layout.w, 1600);
  assert.strictEqual(layout.widgets[0].x, 20);
});

test('без сохранённой раскладки холст сразу по экрану', () => {
  const layout = migrateLayout({}, { w: 1920, h: 1080 });
  assert.strictEqual(layout.w, 1920);
  assert.strictEqual(layout.h, 1080);
  assert.strictEqual(layout.widgets.length, 4);
  assert.ok(layout.widgets[0].w > 120);
});

test('upsertWidget сохраняет прозрачность при смене размера', () => {
  const layout = { w: 640, h: 480, widgets: [{ id: 'clock', x: 10, y: 10, w: 100, h: 40, opacity: 0.5 }] };
  const next = upsertWidget(layout, { id: 'clock', x: 10, y: 10, w: 200, h: 60 });
  assert.strictEqual(next.widgets[0].opacity, 0.5);
  assert.strictEqual(next.widgets[0].w, 200);
});
