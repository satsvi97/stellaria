const fs = require('node:fs');
const path = require('node:path');
const https = require('node:https');

const ROLE_MAP = { TOP: 'top', JUNGLE: 'jungle', MIDDLE: 'middle', BOTTOM: 'bottom', UTILITY: 'support' };

function riotGet(url) {
  return new Promise((resolve, reject) => {
    const req = https.get(url, { timeout: 15000 }, (res) => {
      let data = '';
      res.setEncoding('utf8');
      res.on('data', (c) => (data += c));
      res.on('end', () => {
        if (res.statusCode === 429) return reject(new Error('Riot API: лимит запросов, попробуй позже'));
        if (res.statusCode !== 200) return reject(new Error(`Riot API ${res.statusCode} ${url.split('?')[0]}: ${data.slice(0, 120)}`));
        try {
          resolve(JSON.parse(data));
        } catch (e) {
          reject(e);
        }
      });
    });
    req.on('timeout', () => req.destroy(new Error('Riot API: таймаут')));
    req.on('error', reject);
  });
}

class RiotApi {
  constructor({ apiKey, platform, region }) {
    this.apiKey = apiKey;
    this.platform = platform || 'ru';
    this.region = region || 'europe';
  }

  get available() {
    return Boolean(this.apiKey);
  }

  url(host, path) {
    const sep = path.includes('?') ? '&' : '?';
    return `https://${host}.api.riotgames.com${path}${sep}api_key=${encodeURIComponent(this.apiKey)}`;
  }

  accountByRiotId(gameName, tagLine) {
    return riotGet(this.url(this.region, `/riot/account/v1/accounts/by-riot-id/${encodeURIComponent(gameName)}/${encodeURIComponent(tagLine)}`));
  }

  leagueEntries(puuid) {
    return riotGet(this.url(this.platform, `/lol/league/v4/entries/by-puuid/${puuid}`));
  }

  matchIds(puuid, count = 50, start = 0) {
    return riotGet(this.url(this.region, `/lol/match/v5/matches/by-puuid/${puuid}/ids?start=${start}&count=${count}`));
  }

  timelineById(matchId) {
    return riotGet(this.url(this.region, `/lol/match/v5/matches/${matchId}/timeline`));
  }

  matchById(matchId) {
    return riotGet(this.url(this.region, `/lol/match/v5/matches/${matchId}`));
  }

  tftMatchIds(puuid, count = 20) {
    return riotGet(this.url(this.region, `/tft/match/v1/matches/by-puuid/${puuid}/ids?start=0&count=${count}`));
  }

  tftMatchById(matchId) {
    return riotGet(this.url(this.region, `/tft/match/v1/matches/${matchId}`));
  }
}

function mapMatch(match, puuid) {
  const info = match && match.info;
  if (!info || !Array.isArray(info.participants)) return null;
  const me = info.participants.find((p) => p && p.puuid === puuid);
  if (!me) return null;
  const duration = Number(info.gameDuration) || 0;
  const cs = (me.totalMinionsKilled || 0) + (me.neutralMinionsKilled || 0);
  return {
    gameId: info.gameId,
    championId: me.championId,
    win: Boolean(me.win),
    kills: me.kills || 0,
    deaths: me.deaths || 0,
    assists: me.assists || 0,
    teamKills: info.participants.filter((p) => p.teamId === me.teamId).reduce((s, p) => s + (p.kills || 0), 0),
    cs,
    csPerMin: duration ? Math.round((cs / (duration / 60)) * 10) / 10 : 0,
    gold: me.goldEarned || 0,
    goldPerMin: duration ? Math.round(me.goldEarned / (duration / 60)) : 0,
    damage: me.totalDamageDealtToChampions || 0,
    damageTaken: me.totalDamageTaken || 0,
    vision: me.visionScore || 0,
    wardsPlaced: me.wardsPlaced || 0,
    wardsKilled: me.wardsKilled || 0,
    items: [me.item0, me.item1, me.item2, me.item3, me.item4, me.item5, me.item6].filter(Boolean),
    durationSec: duration,
    queueId: info.queueId || 0,
    gameMode: info.gameMode || '',
    role: ROLE_MAP[me.teamPosition] || null,
    createdAt: Number(info.gameCreation) || 0,
  };
}

function mapTftMatch(match, puuid) {
  const info = match && match.info;
  if (!info || !Array.isArray(info.participants)) return null;
  const me = info.participants.find((p) => p && p.puuid === puuid);
  if (!me) return null;
  return {
    matchId: String(match.metadata && match.metadata.match_id),
    placement: me.placement || null,
    level: me.level || null,
    lastRound: me.last_round || null,
    playersEliminated: me.players_eliminated || null,
    goldLeft: me.gold_left || null,
    totalDamage: me.total_damage_to_players || null,
    units: (me.units || []).map((u) => u.character_id).filter(Boolean),
    traits: (me.traits || []).filter((t) => t.tier_current > 0).map((t) => t.name),
    queueId: info.queue_id || 0,
    createdAt: Number(info.game_datetime) || 0,
  };
}

// Кэш матчей на диске: Riot не любит лишние запросы, а история не меняется.
function withCache(cacheFile) {
  let cache = {};
  try {
    cache = JSON.parse(fs.readFileSync(cacheFile, 'utf8'));
  } catch {
    cache = {};
  }
  let dirty = false;
  return {
    get(id) {
      return cache[id] || null;
    },
    values() {
      return Object.values(cache);
    },
    set(id, value) {
      if (cache[id]) return;
      cache[id] = value;
      dirty = true;
    },
    save() {
      if (!dirty) return;
      fs.mkdirSync(path.dirname(cacheFile), { recursive: true });
      fs.writeFileSync(cacheFile, JSON.stringify(cache), 'utf8');
      dirty = false;
    },
  };
}

async function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

// Тянем подробности матчей параллельно, но аккуратно к лимиту Riot (20 запросов/сек).
async function loadMatches(api, puuid, count, cache) {
  // Riot отдаёт максимум 100 id за запрос, поэтому листаем страницами.
  const ids = [];
  for (let start = 0; start < count; start += 100) {
    const page = await api.matchIds(puuid, Math.min(100, count - start), start);
    ids.push(...page);
    if (page.length < 100) break;
  }
  const out = [];
  for (let i = 0; i < ids.length; i += 5) {
    const batch = ids.slice(i, i + 5);
    const results = await Promise.all(
      batch.map(async (id) => {
        const cached = cache.get(id);
        if (cached) return cached;
        try {
          const raw = await api.matchById(id);
          const mapped = mapMatch(raw, puuid);
          if (mapped) cache.set(id, mapped);
          return mapped;
        } catch {
          return null;
        }
      })
    );
    for (const r of results) if (r) out.push(r);
    if (i + 5 < ids.length) await sleep(150);
  }
  cache.save();
  return out.sort((a, b) => b.createdAt - a.createdAt);
}

module.exports = { RiotApi, mapMatch, mapTftMatch, withCache, loadMatches, sleep };
