// Привязка в редакторе оверлея: линии холста (края и середина) и края/центры
// других виджетов. Чистые функции, чтобы можно было проверить без DOM.

// Куда можно прилипнуть: края и центр холста + края и центры всех виджетов, кроме двигаемых.
// excludeId — один id или массив id (групповое перетаскивание).
function snapTargets(layout, excludeId) {
  const exclude = new Set(Array.isArray(excludeId) ? excludeId : [excludeId]);
  const xs = [0, layout.w / 2, layout.w];
  const ys = [0, layout.h / 2, layout.h];
  for (const w of layout.widgets || []) {
    if (!w || exclude.has(w.id)) continue;
    xs.push(w.x, w.x + w.w / 2, w.x + w.w);
    ys.push(w.y, w.y + w.h / 2, w.y + w.h);
  }
  return { xs, ys };
}

// Ближайшая линия к любому из краёв (лево/центр/право). Возвращает сдвиг и саму линию,
// чтобы редактор мог нарисовать подсказку.
function nearestSnap(edges, targets, threshold) {
  let best = null;
  for (const edge of edges) {
    for (const target of targets) {
      const delta = target - edge;
      if (Math.abs(delta) > threshold) continue;
      if (!best || Math.abs(delta) < Math.abs(best.delta)) best = { delta, line: target };
    }
  }
  return best;
}

module.exports = { snapTargets, nearestSnap };
