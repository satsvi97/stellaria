const test = require('node:test');
const assert = require('node:assert');
const { normalizeGame, normalizeMatches, roleFromTimeline } = require('../src/matches');

const PUUID = 'ff6cf740-d311-583c-bab0-7f81ec878f40';

const game = {
  gameId: 111,
  gameCreation: 1788728181514,
  gameDuration: 1308,
  queueId: 2400,
  gameMode: 'KIWI',
  participantIdentities: [
    { participantId: 1, player: { puuid: 'other' } },
    { participantId: 2, player: { puuid: PUUID } },
  ],
  participants: [
    { participantId: 1, championId: 18, teamId: 100, timeline: { lane: 'MIDDLE', role: 'SOLO' }, stats: { win: false, kills: 0, deaths: 0, assists: 0, totalMinionsKilled: 0, neutralMinionsKilled: 0 } },
    {
      participantId: 2,
      championId: 131,
      teamId: 200,
      timeline: { lane: 'BOTTOM', role: 'DUO_CARRY' },
      stats: { win: true, kills: 10, deaths: 2, assists: 5, totalMinionsKilled: 140, neutralMinionsKilled: 0, goldEarned: 12000, visionScore: 21 },
    },
  ],
};

test('normalizes my participant, not the first one', () => {
  const m = normalizeGame(game, PUUID);
  assert.strictEqual(m.championId, 131);
  assert.strictEqual(m.win, true);
  assert.strictEqual(m.kills, 10);
  assert.strictEqual(m.deaths, 2);
  assert.strictEqual(m.assists, 5);
  assert.strictEqual(m.role, 'bottom');
});

test('keeps duration and queue', () => {
  const m = normalizeGame(game, PUUID);
  assert.strictEqual(m.durationSec, 1308);
  assert.strictEqual(m.queueId, 2400);
  assert.ok(m.createdAt > 0);
});

test('returns null when the player is not in the game', () => {
  assert.strictEqual(normalizeGame(game, 'нет-такого'), null);
});

test('skips broken games instead of throwing', () => {
  const list = normalizeMatches([game, null, { foo: 1 }], PUUID);
  assert.strictEqual(list.length, 1);
});

test('maps lanes and roles to app roles', () => {
  assert.strictEqual(roleFromTimeline('MIDDLE', 'SOLO'), 'middle');
  assert.strictEqual(roleFromTimeline('JUNGLE', 'NONE'), 'jungle');
  assert.strictEqual(roleFromTimeline('BOTTOM', 'DUO_SUPPORT'), 'support');
  assert.strictEqual(roleFromTimeline('TOP', 'SOLO'), 'top');
  assert.strictEqual(roleFromTimeline('', ''), null);
});
