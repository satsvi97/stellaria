const ROLE_BY_LANE = {
  TOP: 'top',
  JUNGLE: 'jungle',
  MIDDLE: 'middle',
};

function roleFromTimeline(lane, role) {
  if (lane === 'BOTTOM') return role === 'DUO_SUPPORT' ? 'support' : 'bottom';
  return ROLE_BY_LANE[lane] || null;
}

function findMine(game, puuid) {
  const identity = (game.participantIdentities || []).find((i) => i && i.player && i.player.puuid === puuid);
  if (!identity) return null;
  const participant = (game.participants || []).find((p) => p && p.participantId === identity.participantId);
  return participant || null;
}

function normalizeGame(game, puuid) {
  if (!game || !Array.isArray(game.participants)) return null;
  const me = findMine(game, puuid);
  if (!me || !me.stats) return null;
  const s = me.stats;
  const timeline = me.timeline || {};
  const duration = Number(game.gameDuration) || 0;
  const cs = (s.totalMinionsKilled || 0) + (s.neutralMinionsKilled || 0);

  return {
    gameId: game.gameId,
    championId: me.championId,
    win: Boolean(s.win),
    kills: s.kills || 0,
    deaths: s.deaths || 0,
    assists: s.assists || 0,
    teamKills: (game.participants || [])
      .filter((p) => p && p.teamId === me.teamId)
      .reduce((sum, p) => sum + ((p.stats && p.stats.kills) || 0), 0),
    cs,
    csPerMin: duration ? Math.round((cs / (duration / 60)) * 10) / 10 : 0,
    gold: s.goldEarned || 0,
    goldPerMin: duration ? Math.round(s.goldEarned / (duration / 60)) : 0,
    damage: s.totalDamageDealtToChampions || 0,
    damageTaken: s.totalDamageTaken || 0,
    vision: s.visionScore || 0,
    wardsPlaced: s.wardsPlaced || 0,
    wardsKilled: s.wardsKilled || 0,
    items: [s.item0, s.item1, s.item2, s.item3, s.item4, s.item5, s.item6].filter(Boolean),
    durationSec: duration,
    queueId: game.queueId || 0,
    gameMode: game.gameMode || '',
    role: roleFromTimeline(timeline.lane, timeline.role),
    createdAt: Number(game.gameCreation) || 0,
  };
}

function normalizeMatches(games, puuid) {
  const out = [];
  for (const g of games || []) {
    try {
      const m = normalizeGame(g, puuid);
      if (m) out.push(m);
    } catch {
      // битый матч не должен ронять панель
    }
  }
  return out.sort((a, b) => b.createdAt - a.createdAt);
}

async function fetchMatches(lcu, count = 100) {
  const summoner = await lcu.get('/lol-summoner/v1/current-summoner');
  const res = await lcu.get(
    `/lol-match-history/v1/products/lol/current-summoner/matches?begIndex=0&endIndex=${count}`
  );
  const games = (res && res.games && res.games.games) || [];
  return normalizeMatches(games, summoner.puuid);
}

module.exports = { normalizeGame, normalizeMatches, fetchMatches, roleFromTimeline };
