const MINUTES = [10, 15, 20];

function frameAt(frames, minutes) {
  const ts = minutes * 60 * 1000;
  const frame = frames.find((f) => f.timestamp >= ts);
  return frame || frames[frames.length - 1] || null;
}

// Разбор таймлайна матча: что было на 10/15/20 минуте, когда умирал, что брали.
function analyzePostGame(match, timeline, puuid) {
  const info = match && match.info;
  if (!info) return null;
  const me = (info.participants || []).find((p) => p.puuid === puuid);
  const frames = (timeline && timeline.info && timeline.info.frames) || [];
  if (!me || !frames.length) return null;

  const myId = me.participantId;
  const durationMin = Math.round((info.gameDuration || 0) / 60);
  const events = frames.flatMap((f) => f.events || []);

  const checkpoints = {};
  for (const m of MINUTES) {
    const f = frameAt(frames, m);
    const pf = f && f.participantFrames && f.participantFrames[String(myId)];
    if (!pf) continue;
    checkpoints[m] = {
      cs: (pf.minionsKilled || 0) + (pf.jungleMinionsKilled || 0),
      gold: pf.totalGold || 0,
      level: pf.level || 0,
    };
  }

  const deaths = events
    .filter((e) => e.type === 'CHAMPION_KILL' && e.victimId === myId)
    .map((e) => ({ minute: Math.round(e.timestamp / 60000), by: e.killerId || null }));

  const objectives = events
    .filter((e) => e.type === 'ELITE_MONSTER_KILL')
    .map((e) => ({ minute: Math.round(e.timestamp / 60000), monster: e.monsterType, team: e.killerTeamId }));

  const purchases = events
    .filter((e) => e.type === 'ITEM_PURCHASED' && e.participantId === myId)
    .map((e) => ({ minute: Math.round(e.timestamp / 60000), itemId: e.itemId }));

  const firstItem = purchases.find((p) => p.itemId && p.itemId > 2000) || null;

  // кривые по минутам для графиков: золото, CS, уровень
  const series = frames
    .map((f) => {
      const pf = f.participantFrames && f.participantFrames[String(myId)];
      if (!pf) return null;
      return {
        minute: Math.round((f.timestamp || 0) / 60000),
        gold: pf.totalGold || 0,
        cs: (pf.minionsKilled || 0) + (pf.jungleMinionsKilled || 0),
        level: pf.level || 0,
        xp: pf.xp || 0,
      };
    })
    .filter(Boolean)
    .filter((p, i, arr) => i === 0 || p.minute !== arr[i - 1].minute);

  const teamKills = (info.participants || [])
    .filter((p) => p.teamId === me.teamId)
    .reduce((s, p) => s + (p.kills || 0), 0);
  const kp = teamKills ? Math.round(((me.kills + me.assists) / teamKills) * 100) : null;
  const goldPerMin = durationMin ? Math.round((me.goldEarned || 0) / durationMin) : 0;
  const myObjectives = objectives.filter((o) => o.team === me.teamId);

  const isAram = [450, 2400].includes(info.queueId);
  const findings = [];
  const earlyDeaths = deaths.filter((d) => d.minute <= 10).length;
  if (earlyDeaths >= 3) {
    findings.push({ tone: 'bad', text: `Три и больше смертей до 10-й минуты (${earlyDeaths}). Ранние смерти стоят дороже всего: пропущенный опыт и волны.` });
  }
  if (!isAram && checkpoints[10] && checkpoints[10].cs < 60 && durationMin >= 15) {
    findings.push({ tone: 'bad', text: `К 10-й минуте ${checkpoints[10].cs} CS. Ориентир для соло-линии — 65–80.` });
  }
  if (!isAram && firstItem && firstItem.minute > 12) {
    findings.push({ tone: 'neutral', text: `Первый крупный предмет только на ${firstItem.minute}-й минуте — обычно стоит успевать к 10–12.` });
  }
  if (deaths.length === 0) {
    findings.push({ tone: 'good', text: 'Ни одной смерти за игру — редкий и хороший результат.' });
  }
  const earlyItems = purchases.filter((p) => p.itemId > 2000);
  if (earlyItems.length && firstItem && firstItem.minute > 10 && !isAram) {
    findings.push({ tone: 'neutral', text: 'Первый крупный предмет позже 10-й минуты — теряется темп на линии.' });
  }
  if (kp !== null && kp < 40 && !isAram) {
    findings.push({ tone: 'bad', text: 'Участие в убийствах команды всего ' + kp + ' % — много времени вне драк.' });
  }
  if (!findings.length) {
    findings.push({ tone: 'good', text: 'По таймлайну критичных провалов нет: смертей в ранней игре мало, фарм в норме.' });
  }

  return {
    matchId: String((match.metadata && match.metadata.matchId) || info.gameId),
    championId: me.championId,
    win: Boolean(me.win),
    teamId: me.teamId,
    durationMin,
    queueId: info.queueId || 0,
    isAram,
    createdAt: Number(info.gameCreation) || 0,
    kda: { kills: me.kills, deaths: me.deaths, assists: me.assists },
    checkpoints,
    series,
    deaths,
    objectives,
    purchases,
    firstItem,
    kp,
    goldPerMin,
    damage: me.totalDamageDealtToChampions || 0,
    damageShare: (() => {
      const team = (info.participants || []).filter((p) => p.teamId === me.teamId);
      const total = team.reduce((s, p) => s + (p.totalDamageDealtToChampions || 0), 0);
      return total ? Math.round(((me.totalDamageDealtToChampions || 0) / total) * 100) : null;
    })(),
    objectivesTaken: myObjectives.length,
    objectivesLost: objectives.filter((o) => o.team !== me.teamId).length,
    findings,
    hasTimeline: true,
  };
}

module.exports = { analyzePostGame };
