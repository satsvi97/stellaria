const BUILTIN_RAIL = [
  { id: 'profile', title: 'Профиль' },
  { id: 'pick', title: 'Кем играешь' },
  { id: 'session', title: 'Сессия' },
];

function widgetId(owner, id) {
  return owner + ':' + id;
}

// Сохранённый порядок может ссылаться на удалённые виджеты: неизвестные выбрасываем,
// новые дописываем в конец, чтобы они не пропали из рельса.
function mergeRail(order, available) {
  const known = new Set(available);
  const result = [];
  const seen = new Set();
  for (const id of Array.isArray(order) ? order : []) {
    if (known.has(id) && !seen.has(id)) {
      seen.add(id);
      result.push(id);
    }
  }
  for (const id of available) {
    if (!seen.has(id)) {
      seen.add(id);
      result.push(id);
    }
  }
  return result;
}

module.exports = { BUILTIN_RAIL, mergeRail, widgetId };
