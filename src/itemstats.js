// Эффективность предметов по собственным матчам: с чем выигрываешь, с чем нет.
// Глобальных цифр у нас нет — Blitz считает их по миллионам матчей, мы честно считаем по своим.
function itemStats(matches, championId, minGames = 3) {
  const list = (matches || []).filter((m) => m && (!championId || m.championId === Number(championId)));
  if (!list.length) return { baseline: null, items: [] };

  const baseline = Math.round((list.filter((m) => m.win).length / list.length) * 100);
  const map = new Map();
  for (const m of list) {
    for (const id of new Set(m.items || [])) {
      const row = map.get(id) || { id, games: 0, wins: 0 };
      row.games += 1;
      row.wins += m.win ? 1 : 0;
      map.set(id, row);
    }
  }

  const items = [...map.values()]
    .filter((r) => r.games >= minGames)
    .map((r) => {
      const winrate = Math.round((r.wins / r.games) * 100);
      return { id: r.id, games: r.games, wins: r.wins, winrate, delta: winrate - baseline };
    })
    .sort((a, b) => b.games - a.games);

  return { baseline, items };
}

module.exports = { itemStats };
