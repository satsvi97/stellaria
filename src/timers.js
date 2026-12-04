const FIRST = { dragon: 300, grubs: 360, herald: 840, baron: 1200 };
const RESPAWN = { dragon: 300, elder: 360, baron: 360 };

function lastKill(events, name) {
  const hits = (events || []).filter((e) => e.EventName === name);
  return hits.length ? hits[hits.length - 1] : null;
}

// Таймеры считаются от момента убийства объекта, а не по фиксированной сетке:
// дракон возрождается через 5 минут (старший — через 6), барон — через 6. Глашатай не возрождается.
function computeTimers({ gameTime, events }) {
  const now = Number(gameTime) || 0;
  const timers = [];

  const dragonKill = lastKill(events, 'DragonKill');
  if (dragonKill) {
    const seconds = dragonKill.DragonType === 'Elder' ? RESPAWN.elder : RESPAWN.dragon;
    timers.push({ key: 'dragon', label: 'Дракон', spawnAt: dragonKill.EventTime + seconds, state: 'dead', killer: dragonKill.KillerName || null });
  } else {
    timers.push({ key: 'dragon', label: 'Дракон', spawnAt: FIRST.dragon, state: now < FIRST.dragon ? 'upcoming' : 'alive' });
  }

  const baronKill = lastKill(events, 'BaronKill');
  if (baronKill) {
    timers.push({ key: 'baron', label: 'Барон', spawnAt: baronKill.EventTime + RESPAWN.baron, state: 'dead', killer: baronKill.KillerName || null });
  } else if (now < FIRST.baron) {
    timers.push({ key: 'baron', label: 'Барон', spawnAt: FIRST.baron, state: 'upcoming' });
  }

  const heraldKill = lastKill(events, 'HeraldKill');
  if (heraldKill) {
    timers.push({ key: 'herald', label: 'Глашатай', spawnAt: null, state: 'dead', killer: heraldKill.KillerName || null });
  } else if (now < FIRST.herald) {
    timers.push({ key: 'herald', label: 'Глашатай', spawnAt: FIRST.herald, state: 'upcoming' });
  }

  if (now < FIRST.grubs) {
    timers.push({ key: 'grubs', label: 'Грифы', spawnAt: FIRST.grubs, state: 'upcoming' });
  }

  return timers.map((t) => (t.state === 'dead' && t.spawnAt != null && t.spawnAt <= now ? { ...t, state: 'alive' } : t));
}

function mmss(seconds) {
  const s = Math.max(0, Math.round(seconds));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

// В окне показываем остаток времени, а не абсолютную минуту спавна.
function timerText(t, gameTime) {
  if (!t || t.spawnAt == null) return t && t.state === 'alive' ? 'жив' : '—';
  if (t.state === 'alive') return 'жив';
  return mmss(t.spawnAt - gameTime);
}

module.exports = { computeTimers, timerText };
