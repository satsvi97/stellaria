function newUid() {
  const hex = () => Math.floor(Math.random() * 16).toString(16);
  const part = (n) => Array.from({ length: n }, hex).join('');
  return part(8) + '-' + part(4) + '-' + part(4) + '-' + part(4) + '-' + part(12);
}

// Клиент ждёт полный объект набора: без uid и полей блоков он открывает набор,
// но рисует его странно — плоским списком без заголовков групп.
function buildItemSet(championId, name, blocks) {
  return {
    title: name,
    type: 'custom',
    map: 'any',
    mode: 'any',
    uid: newUid(),
    sortrank: 10079,
    startedFrom: 'blank',
    preferredItemSlots: [],
    associatedChampions: [championId],
    associatedMaps: [11],
    blocks: blocks.map((b) => ({
      type: b.type,
      items: b.items.map((it) => ({ id: String(it.id), count: it.count || 1 })),
      showIfSummonerSpell: '',
      hideIfSummonerSpell: '',
    })),
  };
}

// Раскрывает финальные предметы в путь закупки: компоненты идут перед своим предметом.
// Без этого в магазине видно только «ядро», а промежуточных предметов нет.
function expandComponents(ids, items) {
  const out = [];
  const seen = new Set();
  const add = (id) => {
    const item = (items || {})[String(id)];
    if (!item) return;
    for (const from of item.from || []) add(from);
    if (!seen.has(String(id))) {
      seen.add(String(id));
      out.push(Number(id));
    }
  };
  for (const id of ids || []) add(id);
  return out;
}

// Запись набора заменяет весь список, а в ответе на запись клиент отдаёт `itemSets: null`,
// поэтому результат проверяется повторным GET, а не ответом на PUT/POST (см. docs/NOTES.md).
async function applyItemSet(lcu, summonerId, championId, name, blocks) {
  const path = `/lol-item-sets/v1/item-sets/${summonerId}/sets`;
  const current = await lcu.get(path);
  const sets = (current && current.itemSets) || [];
  const set = buildItemSet(championId, name, blocks);
  const index = sets.findIndex((s) => s.title === name);

  if (index >= 0) {
    const next = sets.slice();
    next[index] = set;
    await lcu.put(path, { itemSets: next });
    return { setId: name, replaced: true };
  }
  // старые наборы с прежним именем («stellaria: ...») убираем, иначе в магазине две копии
  const legacy = (s) => /^stellaria:/i.test(s.title || '');
  if (sets.some(legacy)) {
    await lcu.put(path, { itemSets: [...sets.filter((s) => !legacy(s)), set] });
    return { setId: name, replaced: false };
  }
  await lcu.post(path, set);
  return { setId: name, replaced: false };
}

module.exports = { buildItemSet, applyItemSet, expandComponents };
