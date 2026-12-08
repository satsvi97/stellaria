// Тир-лист: берём винрейт и букву тира со страницы чемпиона на lolalytics и группируем
// по этим буквам. Один запрос на чемпиона — свои тиры не считаем, чтобы порядок совпадал с сайтом.

// буква тира в число: так в список попадают и S-, и D-, которых нет в захардкоженном перечне
function tierScore(tier) {
  const m = /^([SABCDE])([+-])?$/.exec(String(tier || ''));
  if (!m) return null;
  const base = { S: 5, A: 4, B: 3, C: 2, D: 1, E: 0 }[m[1]];
  // шаг 3, чтобы S- (15) не сравнивался с A+ (14): иначе порядок тиров плывёт
  return base * 3 + (m[2] === '+' ? 2 : m[2] === '-' ? 0 : 1);
}
const TIER_ORDER = ['S+', 'S', 'S-', 'A+', 'A', 'A-', 'B+', 'B', 'B-', 'C+', 'C', 'C-', 'D'];

// что реально принимает lolalytics в query: rank -> tier=, region -> region=, lane -> lane=
const TIER_RANKS = {
  all: 'all',
  gold: 'gold_plus',
  platinum: 'platinum_plus',
  emerald: 'emerald_plus',
  diamond: 'diamond_plus',
  master: 'master_plus',
  grandmaster: 'grandmaster',
  challenger: 'challenger',
};

const TIER_REGIONS = {
  world: '',
  na: 'na',
  euw: 'euw',
  eune: 'eune',
  kr: 'kr',
  br: 'br',
  jp: 'jp',
  lan: 'lan',
  las: 'las',
  oce: 'oce',
  tr: 'tr',
  ru: 'ru',
  vn: 'vn',
  tw: 'tw',
  sg: 'sg',
};

const TIER_LANES = { all: 'all', top: 'top', jungle: 'jungle', middle: 'middle', bottom: 'bottom', support: 'support' };

// Всё, что пришло из UI/IPC, прогоняем через белые списки: непонятное значение — это дефолт,
// а не подстановка в URL.
function normalizeTierFilters(input, fallbackLane = 'all') {
  const src = input && typeof input === 'object' ? input : {};
  const lane = TIER_LANES[src.lane] ? src.lane : (TIER_LANES[fallbackLane] ? fallbackLane : 'all');
  const rank = TIER_RANKS[src.rank] ? src.rank : 'emerald';
  const region = TIER_REGIONS[src.region] !== undefined ? src.region : 'world';
  return { lane, rank, region, key: `${lane}-${rank}-${region}` };
}

// query для страницы чемпиона: lane обязателен, остальное только когда выбрано
function championQuery(filters) {
  const { lane, rank, region } = normalizeTierFilters(filters);
  const params = new URLSearchParams({ lane: TIER_LANES[lane] });
  if (rank !== 'emerald') params.set('tier', TIER_RANKS[rank]);
  if (TIER_REGIONS[region]) params.set('region', TIER_REGIONS[region]);
  return params.toString();
}

function groupByLolTier(entries) {
  const groups = new Map();
  for (const e of entries || []) {
    if (!e || typeof e.winrate !== 'number') continue;
    const score = tierScore(e.tier);
    // без буквы тира (lolalytics отдаёт «?» на мусорной выборке) чемпион в список не идёт
    if (score === null) continue;
    if (!groups.has(e.tier)) groups.set(e.tier, []);
    groups.get(e.tier).push(e);
  }
  return [...groups.entries()]
    .map(([tier, champions]) => ({
      tier,
      score: tierScore(tier),
      champions: champions.sort((a, b) => b.winrate - a.winrate),
    }))
    .sort((a, b) => b.score - a.score);
}

// старый расчёт по винрейту: остался для билда и тестов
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
    .sort((a, b) => names.indexOf(a.tier) - names.indexOf(b.tier));
}

module.exports = {
  TIER_ORDER,
  TIER_RANKS,
  TIER_REGIONS,
  TIER_LANES,
  normalizeTierFilters,
  championQuery,
  groupByLolTier,
  groupByTier,
  winnerTier,
};
