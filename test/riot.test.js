const test = require('node:test');
const assert = require('node:assert');
const { mapMatch, mapTftMatch } = require('../src/riot');

const PUUID = 'me';

const match = {
  metadata: { matchId: 'RU_1' },
  info: {
    gameId: 999,
    gameCreation: 1000,
    gameDuration: 1800,
    queueId: 420,
    gameMode: 'CLASSIC',
    participants: [
      { puuid: 'x', teamId: 100, kills: 10, championId: 1, totalMinionsKilled: 100, neutralMinionsKilled: 0 },
      {
        puuid: PUUID, teamId: 100, championId: 18, win: true, kills: 5, deaths: 2, assists: 7,
        totalMinionsKilled: 150, neutralMinionsKilled: 10, goldEarned: 12000,
        totalDamageDealtToChampions: 20000, totalDamageTaken: 15000,
        visionScore: 25, wardsPlaced: 6, wardsKilled: 3,
        item0: 1055, item1: 3006, item2: 0, item3: 0, item4: 0, item5: 0, item6: 0,
        teamPosition: 'MIDDLE',
      },
    ],
  },
};

test('maps riot match to our record', () => {
  const m = mapMatch(match, PUUID);
  assert.strictEqual(m.championId, 18);
  assert.strictEqual(m.role, 'middle');
  assert.strictEqual(m.teamKills, 15);
  assert.strictEqual(m.cs, 160);
  assert.strictEqual(m.items.length, 2);
  assert.strictEqual(m.win, true);
});

test('returns null when player is not in the match', () => {
  assert.strictEqual(mapMatch(match, 'nobody'), null);
});

test('maps tft match', () => {
  const tft = {
    metadata: { match_id: 'TFT_1' },
    info: {
      queue_id: 1100,
      game_datetime: 5000,
      participants: [{ puuid: PUUID, placement: 2, level: 9, last_round: 32, players_eliminated: 3, units: [{ character_id: 'TFT_A' }], traits: [{ name: 'Шторм', tier_current: 2 }] }],
    },
  };
  const r = mapTftMatch(tft, PUUID);
  assert.strictEqual(r.placement, 2);
  assert.deepStrictEqual(r.traits, ['Шторм']);
});
