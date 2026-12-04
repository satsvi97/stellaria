// Тир-лист считаем сами: берём статистику каждой страницы чемпиона и раскладываем по тирам.
const TIER_ORDER = ['S+', 'S', 'A+', 'A', 'B+', 'B', 'C', 'D'];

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
  const list = (entries || []).filter((e) => e && typeof e.winrate === 'number');
  if (!list.length) return [];
  const sorted = [...list].sort((a, b) => b.winrate - a.winrate);

  // Тиры по доле списка, как в обычных тир-листах: иначе при разбросе винрейта
  // в 3 % весь список сваливается в одну категорию.
  const cuts = [0.03, 0.15, 0.30, 0.50, 0.70, 0.85, 0.95];
  const names = ['S+', 'S', 'A+', 'A', 'B+', 'B', 'C', 'D'];
  const tierOf = (index) => {
    const share = index / sorted.length;
    for (let i = 0; i < cuts.length; i++) if (share < cuts[i]) return names[i];
    return 'D';
  };

  const groups = new Map();
  sorted.forEach((e, i) => {
    const tier = tierOf(i);
    if (!groups.has(tier)) groups.set(tier, []);
    groups.get(tier).push(e);
  });

  return [...groups.entries()]
    .map(([tier, champions]) => ({ tier, champions }))
    .sort((a, b) => TIER_ORDER.indexOf(a.tier) - TIER_ORDER.indexOf(b.tier));
}

module.exports = { groupByTier, winnerTier };
