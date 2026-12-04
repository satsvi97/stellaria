const test = require('node:test');
const assert = require('node:assert');
const { shouldShowIngame, normalizeIngame } = require('../src/ingame');

test('hides window outside a game', () => {
  assert.strictEqual(shouldShowIngame(null), false);
  assert.strictEqual(shouldShowIngame({ gameTime: 0 }), false);
  assert.strictEqual(shouldShowIngame({ gameTime: 30 }), true);
});

test('normalizes own stats', () => {
  const gs = { gameTime: 420, gameMode: 'CLASSIC' };
  const pl = {
    activePlayer: { summonerName: 'Тристана' },
    allPlayers: [
      { summonerName: 'Тристана', scores: { kills: 2, deaths: 1, assists: 3, creepScore: 55 }, level: 7, items: [{ itemID: 1055, count: 1 }] },
    ],
  };
  const r = normalizeIngame(gs, pl);
  assert.strictEqual(r.me.cs, 55);
  assert.strictEqual(r.me.itemIds[0], 1055);
  assert.strictEqual(r.me.kills, 2);
  assert.strictEqual(r.gameMode, 'CLASSIC');
  assert.ok(r.timers.length > 0);
});

test('non-rift mode keeps stats but drops timers', () => {
  const r = normalizeIngame(
    { gameTime: 60, gameMode: 'ARAM' },
    { activePlayer: { summonerName: 'X' }, allPlayers: [{ summonerName: 'X', scores: {}, level: 1, items: [] }] }
  );
  assert.strictEqual(r.gameMode, 'ARAM');
  assert.strictEqual(r.timers.length, 0);
});

test('unknown player does not crash', () => {
  const r = normalizeIngame({ gameTime: 30, gameMode: 'CLASSIC' }, { activePlayer: { summonerName: 'нет' }, allPlayers: [] });
  assert.strictEqual(r.me, null);
});
