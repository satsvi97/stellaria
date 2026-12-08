const POSITIONS = {
  top: 'top',
  jungle: 'jungle',
  middle: 'middle',
  bottom: 'bottom',
  utility: 'support',
  support: 'support',
};
const ARAM_QUEUES = new Set([450, 2400]);

function parseSession(session) {
  const s = session || {};
  const myTeam = Array.isArray(s.myTeam) ? s.myTeam : [];
  const theirTeam = Array.isArray(s.theirTeam) ? s.theirTeam : [];
  const cell = Number.isInteger(s.localPlayerCellId) ? s.localPlayerCellId : -1;
  const me = myTeam.find((t) => t && t.cellId === cell)
    || myTeam[cell]
    || myTeam.find((t) => t && t.assignedPosition)
    || {};

  // В слепом пике и ARAM чемпион сначала появляется как «намерение», а не как выбор.
  const intents = (Array.isArray(s.actions) ? s.actions : [])
    .flat()
    .filter((a) => a && a.actorCellId === cell && a.championId && a.type !== 'ban')
    .map((a) => a.championId);

  const queueId = Number.isInteger(s.queueId) ? s.queueId : null;
  const isAram = ARAM_QUEUES.has(queueId);
  const isMayhem = queueId === 2400;

  return {
    active: Boolean(session && (myTeam.length || theirTeam.length)),
    // В ARAM линии нет, но сборка должна быть ARAM-ной (в Mayhem — отдельной).
    myRole: isMayhem ? 'mayhem' : isAram ? 'aram' : (POSITIONS[me.assignedPosition] || null),
    queueId,
    isAram,
    isMayhem,
    myChampionId: me.championId || me.championPickIntent || intents[intents.length - 1] || 0,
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
