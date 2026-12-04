const ROLE_NAME = { top: 'Топ', jungle: 'Лес', middle: 'Мид', bottom: 'Бот', support: 'Саппорт' };
const MIN_GAMES_FOR_ROLE = 2;
// Роли, фарм и обзор имеют смысл только в Ущелье призывателей.
const SR_QUEUES = new Set([400, 420, 430, 440]);

const avg = (arr) => (arr.length ? arr.reduce((a, b) => a + b, 0) / arr.length : 0);
const r1 = (x) => Math.round(x * 10) / 10;

function metrics(list) {
  const games = list.length;
  if (!games) return null;
  const wins = list.filter((m) => m.win).length;
  return {
    games,
    wins,
    winrate: Math.round((wins / games) * 100),
    kda: r1((avg(list.map((m) => m.kills)) + avg(list.map((m) => m.assists))) / Math.max(0.5, avg(list.map((m) => m.deaths)))),
    deaths: r1(avg(list.map((m) => m.deaths))),
    csPerMin: r1(avg(list.map((m) => m.csPerMin || 0))),
    goldPerMin: Math.round(avg(list.map((m) => m.goldPerMin || 0))),
    vision: r1(avg(list.map((m) => m.vision || 0))),
    damage: Math.round(avg(list.map((m) => m.damage || 0))),
    kp: (() => {
      const valid = list.filter((m) => m.teamKills > m.kills + m.assists);
      if (!valid.length) return null;
      return Math.round(avg(valid.map((m) => ((m.kills + m.assists) / m.teamKills) * 100)));
    })(),
  };
}

// Личное ревью: сравнение с собственными средними, а не с мировыми — чужих данных у нас нет.
function buildReview(matches) {
  const list = (matches || []).filter(Boolean);
  const overall = metrics(list);
  if (!overall) return { overall: null, byRole: [], findings: [], topItems: [] };

  const roles = [...new Set(list.filter((m) => SR_QUEUES.has(m.queueId)).map((m) => m.role).filter(Boolean))];
  const byRole = roles
    .map((role) => ({
      role,
      name: ROLE_NAME[role] || role,
      ...metrics(list.filter((m) => m.role === role && SR_QUEUES.has(m.queueId))),
    }))
    .filter((r) => r.games >= MIN_GAMES_FOR_ROLE)
    .sort((a, b) => b.games - a.games);

  const findings = [];
  const losses = list.filter((m) => !m.win);
  const wins = list.filter((m) => m.win);

  if (losses.length >= 3) {
    const lossVision = avg(losses.map((m) => m.vision || 0));
    const winVision = avg(wins.map((m) => m.vision || 0));
    if (winVision > 0 && lossVision < winVision * 0.8) {
      findings.push({
        tone: 'bad',
        title: 'Обзор проседает в проигрышах',
        text: `В победах обзор в среднем ${r1(winVision)}, в поражениях — ${r1(lossVision)}. Разница заметная: похоже, часть игр ломается на отсутствии карты, а не на механики.`,
      });
    }
  }

  // Смерти в ARAM и Ущелье — разные величины, поэтому норму оцениваем по Ущелью, если там есть игры.
  const srList = list.filter((m) => SR_QUEUES.has(m.queueId));
  const deathBase = srList.length >= 5 ? metrics(srList) : null;
  const deathValue = deathBase ? deathBase.deaths : overall.deaths;
  const deathScope = deathBase ? 'в Ущелье' : 'по всем режимам';

  if (deathValue >= 5.5) {
    findings.push({
      tone: 'bad',
      title: 'Много смертей',
      text: `${deathScope} в среднем ${deathValue} смертей за игру. Если снизить хотя бы до 4 — винрейт обычно подрастает без изменения механики.`,
    });
  } else {
    findings.push({
      tone: 'good',
      title: 'Дисциплина по смертям',
      text: `${deathScope} в среднем ${deathValue} смертей за игру — это аккуратно. Ты не раздаёшь фраги бесплатно.`,
    });
  }

  const weakFarm = byRole.filter((r) => ['bottom', 'middle', 'top'].includes(r.role) && r.csPerMin < 5);
  if (weakFarm.length) {
    findings.push({
      tone: 'bad',
      title: 'Фарм ниже нормы',
      text: `На ${weakFarm.map((r) => r.name).join(', ')} CS в минуту ${weakFarm.map((r) => r.csPerMin).join(' / ')}. Ориентир для соло-линий — 6–7.`,
    });
  }

  const best = [...byRole].sort((a, b) => b.winrate - a.winrate).filter((r) => r.games >= 2)[0];
  if (best) {
    findings.push({
      tone: 'good',
      title: `Лучшая позиция — ${best.name}`,
      text: `${best.games} игр, винрейт ${best.winrate} %, KDA ${best.kda}. Это твоя сильная сторона, её и стоит держать основной.`,
    });
  }

  if (overall.kp === null) {
    // клиент не всегда отдаёт kills союзников — тогда участие в убийствах не считаем
  } else if (overall.kp >= 60) {
    findings.push({
      tone: 'good',
      title: 'Вовлечённость в командные драки',
      text: `В среднем ${overall.kp} % убийств команды проходят с твоим участием — ты рядом, когда решается игра.`,
    });
  } else if (overall.kp > 0) {
    findings.push({
      tone: 'neutral',
      title: 'Участие в убийствах ниже среднего',
      text: `В среднем ${overall.kp} % убийств команды происходит с тобой. Возможно, ты часто одна на другом краю карты, когда идёт драка.`,
    });
  }
  const itemCount = new Map();
  for (const m of list) {
    for (const id of m.items || []) itemCount.set(id, (itemCount.get(id) || 0) + 1);
  }
  const topItems = [...itemCount.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, 6)
    .map(([id, count]) => ({ id, count, share: Math.round((count / list.length) * 100) }));

  return { overall, byRole, findings, topItems };
}

module.exports = { buildReview };
