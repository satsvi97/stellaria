const test = require('node:test');
const assert = require('node:assert');
const { analyzePostGame } = require('../src/postgame');

const PUUID = 'me';

const match = {
  metadata: { matchId: 'RU_1' },
  info: {
    gameId: 1,
    gameCreation: 1000,
    gameDuration: 1500,
    queueId: 400,
    participants: [{ puuid: PUUID, participantId: 3, championId: 18, teamId: 100, win: true, kills: 5, deaths: 4, assists: 7 }],
  },
};

const frame = (minute, cs, gold, level, events = []) => ({
  timestamp: minute * 60000,
  participantFrames: { 3: { minionsKilled: cs, jungleMinionsKilled: 0, totalGold: gold, level } },
  events,
});

const timeline = {
  info: {
    frames: [
      frame(0, 0, 500, 1),
      frame(10, 70, 4000, 7, [{ type: 'CHAMPION_KILL', victimId: 3, killerId: 5, timestamp: 300000 }]),
      frame(15, 110, 7000, 11, [{ type: 'ITEM_PURCHASED', participantId: 3, itemId: 6655, timestamp: 700000 }]),
      frame(20, 160, 10000, 14),
    ],
  },
};

test('reads checkpoints at 10, 15 and 20 minutes', () => {
  const r = analyzePostGame(match, timeline, PUUID);
  assert.strictEqual(r.checkpoints[10].cs, 70);
  assert.strictEqual(r.checkpoints[20].gold, 10000);
  assert.strictEqual(r.checkpoints[15].level, 11);
});

test('collects a per-minute series and purchases for charts', () => {
  const r = analyzePostGame(match, timeline, PUUID);
  assert.strictEqual(r.series.length, 4);
  assert.strictEqual(r.series[2].minute, 15);
  assert.strictEqual(r.series[2].gold, 7000);
  assert.strictEqual(r.series[2].cs, 110);
  assert.strictEqual(r.purchases.length, 1);
  assert.strictEqual(r.teamId, 100);
});

test('collects deaths and objectives', () => {
  const r = analyzePostGame(match, timeline, PUUID);
  assert.strictEqual(r.deaths.length, 1);
  assert.strictEqual(r.deaths[0].minute, 5);
});

test('finds first major item', () => {
  const r = analyzePostGame(match, timeline, PUUID);
  assert.strictEqual(r.firstItem.itemId, 6655);
  assert.strictEqual(r.firstItem.minute, 12);
});

test('flags early deaths', () => {
  const t2 = JSON.parse(JSON.stringify(timeline));
  t2.info.frames[1].events.push({ type: 'CHAMPION_KILL', victimId: 3, killerId: 6, timestamp: 320000 });
  t2.info.frames[1].events.push({ type: 'CHAMPION_KILL', victimId: 3, killerId: 6, timestamp: 400000 });
  const r = analyzePostGame(match, t2, PUUID);
  assert.ok(r.findings.some((f) => /10-й минуты/.test(f.text)));
});

test('missing timeline gives null, not a crash', () => {
  assert.strictEqual(analyzePostGame(match, null, PUUID), null);
});
