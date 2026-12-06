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

// Порядок приходит только по видимым карточкам: выключенного плагина нет в DOM.
// Возвращаем такие id на их прежние места, а видимые расставляем в новом порядке.
function mergeRailOrder(order, previous, available) {
  const known = new Set(available);
  const incoming = [];
  for (const id of Array.isArray(order) ? order : []) {
    if (typeof id === 'string' && known.has(id) && !incoming.includes(id)) incoming.push(id);
  }
  const visible = new Set(incoming);
  const result = [];
  let next = 0;
  for (const id of mergeRail(previous, available)) {
    if (visible.has(id) && next < incoming.length) result.push(incoming[next++]);
    else result.push(id);
  }
  while (next < incoming.length) result.push(incoming[next++]);
  return result;
}

module.exports = { BUILTIN_RAIL, mergeRail, mergeRailOrder, widgetId };
