const fs = require('node:fs');
const path = require('node:path');
const { httpGet } = require('./stats-source');

const BASE = 'https://ddragon.leagueoflegends.com';

async function cachedJson(cacheDir, key, url) {
  const file = path.join(cacheDir, `${key}.json`);
  if (fs.existsSync(file)) {
    try {
      return JSON.parse(fs.readFileSync(file, 'utf8'));
    } catch {
      // битый кэш — перекачаем
    }
  }
  const raw = await httpGet(url);
  fs.mkdirSync(cacheDir, { recursive: true });
  fs.writeFileSync(file, raw, 'utf8');
  return JSON.parse(raw);
}

async function latestPatch(cacheDir) {
  const versions = await cachedJson(cacheDir, 'versions', `${BASE}/api/versions.json`);
  return versions[0];
}

async function championIndex(patch, cacheDir) {
  const data = await cachedJson(cacheDir, `champions-${patch}`, `${BASE}/cdn/${patch}/data/ru_RU/champion.json`);
  return Object.values(data.data).map((c) => ({ id: Number(c.key), name: c.name, alias: c.id, tags: c.tags }));
}

async function runeTrees(patch, cacheDir) {
  return cachedJson(cacheDir, `runes-${patch}`, `${BASE}/cdn/${patch}/data/ru_RU/runesReforged.json`);
}

async function itemData(patch, cacheDir) {
  const data = await cachedJson(cacheDir, `items-${patch}`, `${BASE}/cdn/${patch}/data/ru_RU/item.json`);
  return data.data;
}

const iconUrl = {
  champion: (patch, alias) => `${BASE}/cdn/${patch}/img/champion/${alias}.png`,
  item: (patch, id) => `${BASE}/cdn/${patch}/img/item/${id}.png`,
};

module.exports = { latestPatch, championIndex, runeTrees, itemData, iconUrl };
