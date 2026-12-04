// Тир-лист считаем сами: берём статистику каждой страницы чемпиона и раскладываем по тирам.
const TIER_ORDER = ['S+', 'S', 'A+', 'A', 'B+', 'B', 'C+', 'C', 'D'];

function winnerTier(winrate) {
  if (winrate === null || winrate === undefined) return '?';
  if (winrate >= 54) return 'S';
  if (winrate >= 52.5) return 'A';
  if (winrate >= 51) return 'B';
  if (winrate >= 49.5) return 'C';
  return 'D';
}

function groupByTier(entries) {
  const groups = new Map();
  for (const e of entries || []) {
    const tier = e.tier && e.tier.length <= 3 ? e.tier : winnerTier(e.winrate);
    if (!groups.has(tier)) groups.set(tier, []);
    groups.get(tier).push(e);
  }
  return [...groups.entries()]
    .map(([tier, champions]) => ({
      tier,
      champions: champions.sort((a, b) => (b.winrate || 0) - (a.winrate || 0)),
    }))
    .sort((a, b) => {
      const ia = TIER_ORDER.indexOf(a.tier);
      const ib = TIER_ORDER.indexOf(b.tier);
      return (ia === -1 ? 99 : ia) - (ib === -1 ? 99 : ib);
    });
}

module.exports = { groupByTier, winnerTier };
