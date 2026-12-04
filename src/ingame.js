const { computeTimers } = require('./timers');

function shouldShowIngame(gamestats) {
  return Boolean(gamestats && Number(gamestats.gameTime) > 2);
}

function normalizeIngame(gamestats, playerlist, events = []) {
  const gameMode = (gamestats && gamestats.gameMode) || 'UNKNOWN';
  const gameTime = Number((gamestats && gamestats.gameTime) || 0);
  const active = (playerlist && playerlist.activePlayer && playerlist.activePlayer.summonerName) || null;
  const all = (playerlist && playerlist.allPlayers) || [];
  const mine = all.find((p) => p.summonerName === active) || null;

  const me = mine
    ? {
        kills: (mine.scores && mine.scores.kills) || 0,
        deaths: (mine.scores && mine.scores.deaths) || 0,
        assists: (mine.scores && mine.scores.assists) || 0,
        cs: (mine.scores && mine.scores.creepScore) || 0,
        level: mine.level || 1,
        itemIds: (mine.items || []).map((i) => i.itemID),
      }
    : null;

  const timers = gameMode === 'CLASSIC' ? computeTimers({ gameTime, events: events || [] }) : [];

  return { gameTime, gameMode, me, timers };
}

module.exports = { shouldShowIngame, normalizeIngame };
