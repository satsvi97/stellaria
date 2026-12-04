function buildItemSet(championId, name, blocks) {
  return {
    title: name,
    type: 'custom',
    map: 'any',
    mode: 'any',
    associatedChampions: [championId],
    associatedMaps: [11],
    blocks: blocks.map((b) => ({
      type: b.type,
      items: b.items.map((it) => ({ id: String(it.id), count: it.count || 1 })),
    })),
  };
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
  await lcu.post(path, set);
  return { setId: name, replaced: false };
}

module.exports = { buildItemSet, applyItemSet };
