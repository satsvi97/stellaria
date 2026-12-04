const ARAM_QUEUES = new Set([450, 2400]);

const avg = (arr) => (arr.length ? arr.reduce((a, b) => a + b, 0) / arr.length : 0);
const r1 = (x) => Math.round(x * 10) / 10;

// ARAM: фарм и обзор тут не показатель, зато важны урон, убийства/смерти и длительность.
function aramStats(matches) {
  const list = (matches || []).filter((m) => m && ARAM_QUEUES.has(m.queueId));
  if (!list.length) return null;

  const wins = list.filter((m) => m.win).length;
  const byChampion = new Map();
  for (const m of list) {
    const row = byChampion.get(m.championId) || { championId: m.championId, games: 0, wins: 0, kills: 0, deaths: 0, assists: 0 };
    row.games += 1;
    row.wins += m.win ? 1 : 0;
    row.kills += m.kills;
    row.deaths += m.deaths;
    row.assists += m.assists;
    byChampion.set(m.championId, row);
  }

  const itemCount = new Map();
  for (const m of list) for (const id of m.items || []) itemCount.set(id, (itemCount.get(id) || 0) + 1);

  return {
    games: list.length,
    winrate: Math.round((wins / list.length) * 100),
    kda: r1((avg(list.map((m) => m.kills)) + avg(list.map((m) => m.assists))) / Math.max(0.5, avg(list.map((m) => m.deaths)))),
    deaths: r1(avg(list.map((m) => m.deaths))),
    damage: Math.round(avg(list.map((m) => m.damage || 0))),
    damageTaken: Math.round(avg(list.map((m) => m.damageTaken || 0))),
    durationMin: r1(avg(list.map((m) => (m.durationSec || 0) / 60))),
    champions: [...byChampion.values()]
      .map((c) => ({
        ...c,
        winrate: Math.round((c.wins / c.games) * 100),
        kda: c.deaths ? r1((c.kills + c.assists) / c.deaths) : c.kills + c.assists,
      }))
      .sort((a, b) => b.games - a.games || b.winrate - a.winrate),
    items: [...itemCount.entries()]
      .sort((a, b) => b[1] - a[1])
      .slice(0, 6)
      .map(([id, count]) => ({ id, count, share: Math.round((count / list.length) * 100) })),
  };
}

module.exports = { aramStats };
