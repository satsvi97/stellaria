// Тир-лист считаем сами: берём статистику каждой страницы чемпиона и раскладываем по тирам.
const TIER_ORDER = ['S+', 'S', 'A+', 'A', 'B+', 'B', 'C+', 'C', 'D'];

// Тир считаем сами по винрейту, одной шкалой для всех — иначе половина списка
// попадает в чужую шкалу lolalytics, а половина в нашу, и порядок становится нечестным.
function winnerTier(winrate) {
  if (winrate === null || winrate === undefined) return '?';
  if (winrate >= 54.5) return 'S+';
  if (winrate >= 53.5) return 'S';
  if (winrate >= 52.5) return 'A+';
  if (winrate >= 51.5) return 'A';
  if (winrate >= 50.5) return 'B+';
  if (winrate >= 49.5) return 'B';
  if (winrate >= 48.5) return 'C+';
  if (winrate >= 47.5) return 'C';
  return 'D';
}

function groupByTier(entries) {
  const groups = new Map();
  for (const e of entries || []) {
    const tier = winnerTier(e.winrate);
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
