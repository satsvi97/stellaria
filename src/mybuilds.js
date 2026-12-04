// Варианты сборок по собственным матчам: считаем, с какими первыми предметами игрок выигрывает.
function myBuilds(matches, championId, limit = 4) {
  const list = (matches || []).filter((m) => m && (!championId || m.championId === Number(championId)));
  const groups = new Map();

  for (const m of list) {
    const items = (m.items || []).filter(Boolean).slice(0, 2);
    if (items.length < 2) continue;
    const key = items.join('-');
    const row = groups.get(key) || { items, games: 0, wins: 0 };
    row.games += 1;
    row.wins += m.win ? 1 : 0;
    groups.set(key, row);
  }

  return [...groups.values()]
    .filter((g) => g.games >= 2)
    .map((g) => ({ items: g.items, games: g.games, wins: g.wins, winrate: Math.round((g.wins / g.games) * 100) }))
    .sort((a, b) => b.games - a.games)
    .slice(0, limit);
}

module.exports = { myBuilds };
