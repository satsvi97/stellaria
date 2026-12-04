function parseSession(session) {
  const s = session || {};
  const myTeam = Array.isArray(s.myTeam) ? s.myTeam : [];
  const theirTeam = Array.isArray(s.theirTeam) ? s.theirTeam : [];
  const me = myTeam.find((t) => t && t.assignedPosition) || myTeam[0] || {};
  return {
    active: Boolean(session && (myTeam.length || theirTeam.length)),
    myRole: me.assignedPosition || null,
    enemies: theirTeam.filter((t) => t && t.championId).map((t) => t.championId),
    banned: (Array.isArray(s.actions) ? s.actions : [])
      .flat()
      .filter((a) => a && a.type === 'ban' && a.championId)
      .map((a) => a.championId),
  };
}

// v1: только общий винрейт по роли — данных «этот чемпион против того» пока нет (см. ledger).
function suggestPicks(enemies, candidates, limit = 5) {
  if (!enemies || !enemies.length) return [];
  return (candidates || [])
    .filter((c) => c && typeof c.winrate === 'number')
    .slice()
    .sort((a, b) => b.winrate - a.winrate)
    .slice(0, limit)
    .map((c) => ({ championId: c.championId, winrate: c.winrate, vs: null }));
}

module.exports = { parseSession, suggestPicks };
