const ROLES = ['top', 'jungle', 'middle', 'bottom', 'support', 'aram'];
const SR_QUEUES = new Set([400, 420, 430, 440]);

// Пул по ролям: матчи дают винрейт и KDA, мастерство — уровень и очки чемпиона.
function poolByRole(matches, mastery) {
  const points = new Map();
  for (const m of mastery || []) points.set(m.championId, { level: m.championLevel, points: m.championPoints });

  const byRole = new Map(ROLES.map((r) => [r, new Map()]));
  for (const m of matches || []) {
    const key = SR_QUEUES.has(m.queueId) && m.role ? m.role : 'aram';
    const bucket = byRole.get(key);
    if (!bucket) continue;
    const row = bucket.get(m.championId) || { championId: m.championId, games: 0, wins: 0, kills: 0, deaths: 0, assists: 0, cs: 0 };
    row.games += 1;
    row.wins += m.win ? 1 : 0;
    row.kills += m.kills;
    row.deaths += m.deaths;
    row.assists += m.assists;
    row.cs += m.cs;
    bucket.set(m.championId, row);
  }

  const out = [];
  for (const role of ROLES) {
    const rows = [...byRole.get(role).values()]
      .map((r) => ({
        ...r,
        winrate: Math.round((r.wins / r.games) * 100),
        kda: r.deaths ? Math.round(((r.kills + r.assists) / r.deaths) * 10) / 10 : r.kills + r.assists,
        masteryLevel: (points.get(r.championId) || {}).level || 0,
        masteryPoints: (points.get(r.championId) || {}).points || 0,
      }))
      .sort((a, b) => b.games - a.games || b.masteryPoints - a.masteryPoints);
    if (rows.length) out.push({ role, games: rows.reduce((s, r) => s + r.games, 0), champions: rows });
  }
  return out;
}

module.exports = { poolByRole };
