const DAY = 24 * 60 * 60 * 1000;

function startOfDay(ts) {
  const d = new Date(ts);
  d.setHours(0, 0, 0, 0);
  return d.getTime();
}

function lossStreak(matches) {
  let n = 0;
  for (const m of matches) {
    if (m.win) break;
    n += 1;
  }
  return n;
}

// «Хватит»: считаем сегодняшнюю сессию по времени матчей. Совет — одна строка, не лекция.
function sessionAdvice(matches, now = Date.now()) {
  const list = (matches || []).filter(Boolean).sort((a, b) => b.createdAt - a.createdAt);
  const today = list.filter((m) => m.createdAt >= startOfDay(now));
  const hours = today.reduce((sum, m) => sum + (m.durationSec || 0), 0) / 3600;
  const streak = lossStreak(list);

  let advice = null;
  if (streak >= 3) advice = 'Три поражения подряд — сделай перерыв на 15 минут. Серьёзно.';
  else if (today.length >= 6) advice = 'Шесть матчей за день. Руки устают раньше головы — встань, пройдись.';
  else if (hours >= 4) advice = 'Четыре часа в клиенте. Дальше винрейт обычно падает — это не характер, это усталость.';

  return {
    gamesToday: today.length,
    hoursToday: Math.round(hours * 10) / 10,
    lossStreak: streak,
    advice,
  };
}

module.exports = { sessionAdvice };
