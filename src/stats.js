function round(x, digits = 0) {
  const f = 10 ** digits;
  return Math.round(x * f) / f;
}

function summarize(matches) {
  const list = (matches || []).filter(Boolean);
  const games = list.length;
  if (!games) return { games: 0, wins: 0, winrate: null, kda: null, csPerMin: null, byChampion: [], byRole: [] };

  const wins = list.filter((m) => m.win).length;
  const kills = list.reduce((a, m) => a + m.kills, 0);
  const deaths = list.reduce((a, m) => a + m.deaths, 0);
  const assists = list.reduce((a, m) => a + m.assists, 0);
  const cspm = list.reduce((a, m) => a + (m.csPerMin || 0), 0);

  const group = (key) => {
    const map = new Map();
    for (const m of list) {
      const k = m[key];
      if (k === null || k === undefined) continue;
      const g = map.get(k) || { games: 0, wins: 0, kills: 0, deaths: 0, assists: 0 };
      g.games += 1;
      g.wins += m.win ? 1 : 0;
      g.kills += m.kills;
      g.deaths += m.deaths;
      g.assists += m.assists;
      map.set(k, g);
    }
    return [...map.entries()]
      .map(([k, g]) => ({
        [key]: k,
        games: g.games,
        wins: g.wins,
        winrate: round((g.wins / g.games) * 100),
        kda: g.deaths ? round((g.kills + g.assists) / g.deaths, 1) : round(g.kills + g.assists, 1),
      }))
      .sort((a, b) => b.games - a.games);
  };

  return {
    games,
    wins,
    losses: games - wins,
    winrate: round((wins / games) * 100),
    kda: deaths ? round((kills + assists) / deaths, 1) : round(kills + assists, 1),
    csPerMin: round(cspm / games, 1),
    byChampion: group('championId'),
    byRole: group('role'),
  };
}

module.exports = { summarize };
