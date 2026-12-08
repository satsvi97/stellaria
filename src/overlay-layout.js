const MIN_WIDGET = 10;

// Холст, который окно реально умеет открыть: ноль/минус роняют BrowserWindow внутри whenReady.
const MAX_CANVAS = 8192;
const CANVAS_W = [320, 2560];
const CANVAS_H = [240, 1440];

const DEFAULT_LAYOUT = {
  w: 640,
  h: 480,
  widgets: [
    { id: 'clock', x: 16, y: 16, w: 120, h: 48 },
    { id: 'stats', x: 16, y: 72, w: 260, h: 40 },
    { id: 'items', x: 16, y: 120, w: 320, h: 40 },
    { id: 'timers', x: 16, y: 168, w: 280, h: 180 },
  ],
};

function clampCanvasSide(value, min, max, fallback) {
  const n = Math.round(Number(value));
  if (value === null || value === undefined || value === '' || !Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, n));
}

// Размер холста из настроек: целые в диапазоне окна, иначе дефолт.
function clampCanvasSize(w, h) {
  return {
    w: clampCanvasSide(w, CANVAS_W[0], CANVAS_W[1], DEFAULT_LAYOUT.w),
    h: clampCanvasSide(h, CANVAS_H[0], CANVAS_H[1], DEFAULT_LAYOUT.h),
  };
}

function clampWidget(widget, layout) {
  const w = Math.max(MIN_WIDGET, Math.round(Number(widget.w)) || MIN_WIDGET);
  const h = Math.max(MIN_WIDGET, Math.round(Number(widget.h)) || MIN_WIDGET);
  return {
    ...widget,
    x: Math.round(Math.min(Math.max(0, Number(widget.x) || 0), Math.max(0, layout.w - w))),
    y: Math.round(Math.min(Math.max(0, Number(widget.y) || 0), Math.max(0, layout.h - h))),
    w,
    h,
  };
}

// Ручная правка config.json не должна доносить до окна 0, минус или гигантский холст.
function isLayout(value) {
  return Boolean(value) && typeof value === 'object'
    && Number.isInteger(value.w) && Number.isInteger(value.h)
    && value.w > 0 && value.h > 0 && value.w <= MAX_CANVAS && value.h <= MAX_CANVAS
    && Array.isArray(value.widgets);
}

// Раскладка под другой холст: координаты и размеры виджетов масштабируются пропорционально.
function scaleLayout(layout, w, h) {
  const sx = w / (layout.w || w);
  const sy = h / (layout.h || h);
  const box = { w, h };
  return {
    w,
    h,
    widgets: (layout.widgets || []).map((wd) => clampWidget({
      ...wd,
      x: Math.round((Number(wd.x) || 0) * sx),
      y: Math.round((Number(wd.y) || 0) * sy),
      w: Math.max(MIN_WIDGET, Math.round((Number(wd.w) || 120) * sx)),
      h: Math.max(MIN_WIDGET, Math.round((Number(wd.h) || 48) * sy)),
    }, box)),
  };
}

// Миграция один раз при старте: старая семантика — флаг false прячет блок.
// stats отвечал и за статы, и за предметы; clock есть всегда.
// screen — размер экрана: без сохранённой раскладки холст сразу под него,
// а не 640×480 (иначе оверлей в игре занимает четверть экрана).
function migrateLayout(cfg, screenSize) {
  const config = cfg || {};
  const target = screenSize ? clampCanvasSize(screenSize.w, screenSize.h) : null;

  if (isLayout(config.overlayLayout)) {
    const saved = config.overlayLayout;
    const size = clampCanvasSize(saved.w, saved.h);
    const layout = {
      w: size.w,
      h: size.h,
      widgets: saved.widgets
        .filter((w) => w && w.id !== undefined)
        .map((w) => clampWidget(w, size)),
    };
    // Дефолтные 640×480 — это «ещё не настраивали»: разворачиваем под экран целиком.
    if (target && saved.w === DEFAULT_LAYOUT.w && saved.h === DEFAULT_LAYOUT.h) {
      return scaleLayout(layout, target.w, target.h);
    }
    return layout;
  }

  // Руками сломанный холст: вписываем сохранённые блоки в экран.
  const broken = config.overlayLayout;
  if (broken && typeof broken === 'object' && Array.isArray(broken.widgets)) {
    const layout = target || { w: DEFAULT_LAYOUT.w, h: DEFAULT_LAYOUT.h };
    const widgets = broken.widgets
      .filter((w) => w && w.id !== undefined)
      .map((w) => clampWidget(w, layout));
    return { ...layout, widgets };
  }

  const timers = config.overlayTimers !== false;
  const stats = config.overlayStats !== false;
  const widgets = DEFAULT_LAYOUT.widgets
    .filter((w) => (w.id === 'timers' ? timers : w.id === 'stats' || w.id === 'items' ? stats : true))
    .map((w) => ({ ...w }));
  const base = { w: DEFAULT_LAYOUT.w, h: DEFAULT_LAYOUT.h, widgets };
  return target ? scaleLayout(base, target.w, target.h) : base;
}

function upsertWidget(layout, widget) {
  const existing = (layout.widgets || []).find((w) => w && w.id === widget.id);
  const next = clampWidget({ ...existing, ...widget }, layout);
  const widgets = layout.widgets.slice();
  const index = widgets.findIndex((w) => w.id === next.id);
  if (index === -1) widgets.push(next);
  else widgets[index] = next;
  return { ...layout, widgets };
}

function removeWidget(layout, id) {
  return { ...layout, widgets: layout.widgets.filter((w) => w.id !== id) };
}

module.exports = { DEFAULT_LAYOUT, CANVAS_W, CANVAS_H, migrateLayout, clampCanvasSize, clampWidget, scaleLayout, upsertWidget, removeWidget };
