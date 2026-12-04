const FIRST = { dragon: 300, grubs: 360, herald: 840, baron: 1500 };
const RESPAWN = { dragon: 300, baron: 360, herald: 360, grubs: null };

function lastKill(events, name) {
  const hits = (events || []).filter((e) => e.EventName === name);
  return hits.length ? hits[hits.length - 1] : null;
}

// Таймеры считаются от момента убийства объекта, а не по фиксированной сетке:
// дракон возрождается через 5 минут после смерти, барон — через 6.
function computeTimers({ gameTime, events }) {
  const now = Number(gameTime) || 0;
  const timers = [];

  const dragonKill = lastKill(events, 'DragonKill');
  timers.push(
    dragonKill
      ? { key: 'dragon', label: 'Дракон', spawnAt: dragonKill.EventTime + RESPAWN.dragon, state: 'dead', killer: dragonKill.KillerName || null }
      : { key: 'dragon', label: 'Дракон', spawnAt: FIRST.dragon, state: now < FIRST.dragon ? 'upcoming' : 'alive' }
  );

  const baronKill = lastKill(events, 'BaronKill');
  if (baronKill) {
    timers.push({ key: 'baron', label: 'Барон', spawnAt: baronKill.EventTime + RESPAWN.baron, state: 'dead', killer: baronKill.KillerName || null });
  } else if (now < FIRST.baron) {
    timers.push({ key: 'baron', label: 'Барон', spawnAt: FIRST.baron, state: 'upcoming' });
  }

  const heraldKill = lastKill(events, 'HeraldKill');
  if (heraldKill) {
    timers.push({ key: 'herald', label: 'Глашатай', spawnAt: heraldKill.EventTime + RESPAWN.herald, state: 'dead', killer: heraldKill.KillerName || null });
  } else if (now < FIRST.herald) {
    timers.push({ key: 'herald', label: 'Глашатай', spawnAt: FIRST.herald, state: 'upcoming' });
  }

  if (now < FIRST.grubs) {
    timers.push({ key: 'grubs', label: 'Грифы', spawnAt: FIRST.grubs, state: 'upcoming' });
  }

  return timers.map((t) => (t.state === 'dead' && t.spawnAt <= now ? { ...t, state: 'alive' } : t));
}

module.exports = { computeTimers };
