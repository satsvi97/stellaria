const { computeTimers } = require('./timers');

function shouldShowIngame(gamestats) {
  return Boolean(gamestats && Number(gamestats.gameTime) > 2);
}

function normalizeIngame(gamestats, playerlist, events = []) {
  const gameMode = (gamestats && gamestats.gameMode) || 'UNKNOWN';
  const gameTime = Number((gamestats && gamestats.gameTime) || 0);
  const activeObj = (playerlist && playerlist.activePlayer) || {};
  const all = (playerlist && playerlist.allPlayers) || [];

  // В Live Client Data activePlayer может отдавать Riot ID с тегом, а allPlayers —
  // только имя. Сравниваем без тега и регистра, иначе свои статы и предметы пустые.
  const base = (value) => String(value || '').split('#')[0].trim().toLowerCase();
  const activeKeys = [activeObj.summonerName, activeObj.riotId, activeObj.riotIdGameName]
    .map(base)
    .filter(Boolean);
  const matches = (p) => [p.summonerName, p.riotId, p.riotIdGameName]
    .map(base)
    .filter(Boolean)
    .some((value) => activeKeys.includes(value));

  const mine = all.find(matches) || null;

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
