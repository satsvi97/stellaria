const MIN_WIDGET = 10;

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

function isLayout(value) {
  return Boolean(value) && typeof value === 'object'
    && Number.isFinite(value.w) && Number.isFinite(value.h) && Array.isArray(value.widgets);
}

// Миграция один раз при старте: старая семантика — флаг false прячет блок.
// stats отвечал и за статы, и за предметы; clock есть всегда.
function migrateLayout(cfg) {
  const config = cfg || {};
  if (isLayout(config.overlayLayout)) {
    const saved = config.overlayLayout;
    const widgets = saved.widgets
      .filter((w) => w && w.id !== undefined)
      .map((w) => clampWidget(w, saved));
    return { w: saved.w, h: saved.h, widgets };
  }
  const timers = config.overlayTimers !== false;
  const stats = config.overlayStats !== false;
  const widgets = DEFAULT_LAYOUT.widgets
    .filter((w) => (w.id === 'timers' ? timers : w.id === 'stats' || w.id === 'items' ? stats : true))
    .map((w) => ({ ...w }));
  return { w: DEFAULT_LAYOUT.w, h: DEFAULT_LAYOUT.h, widgets };
}

function upsertWidget(layout, widget) {
  const next = clampWidget(widget, layout);
  const widgets = layout.widgets.slice();
  const index = widgets.findIndex((w) => w.id === next.id);
  if (index === -1) widgets.push(next);
  else widgets[index] = next;
  return { ...layout, widgets };
}

function removeWidget(layout, id) {
  return { ...layout, widgets: layout.widgets.filter((w) => w.id !== id) };
}

module.exports = { DEFAULT_LAYOUT, migrateLayout, clampWidget, upsertWidget, removeWidget };
