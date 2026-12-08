const fs = require('node:fs');
const path = require('node:path');
const https = require('node:https');

const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36';
const ITEM_LABELS = ['Starting Items', 'Core Build', 'Item 4', 'Item 5', 'Item 6'];

function httpGet(url) {
  return new Promise((resolve, reject) => {
    const req = https.get(url, { headers: { 'User-Agent': UA, Accept: 'text/html,application/json' }, timeout: 20000 }, (res) => {
      if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location) {
        res.resume();
        httpGet(new URL(res.headers.location, url).toString()).then(resolve, reject);
        return;
      }
      if (res.statusCode !== 200) {
        res.resume();
        reject(new Error(`HTTP ${res.statusCode} РґР»СЏ ${url}`));
        return;
      }
      let data = '';
      res.setEncoding('utf8');
      res.on('data', (c) => (data += c));
      res.on('end', () => resolve(data));
    });
    req.on('timeout', () => req.destroy(new Error('С‚Р°Р№РјР°СѓС‚ Р·Р°РїСЂРѕСЃР°')));
    req.on('error', reject);
  });
}

// Р’С‹Р±СЂР°РЅРЅС‹Рµ СЂСѓРЅС‹ РЅР° lolalytics РѕС‚СЂРёСЃРѕРІР°РЅС‹ Р±РµР· РєР»Р°СЃСЃР° grayscale (РЅРµРІС‹Р±СЂР°РЅРЅС‹Рµ вЂ” РїСЂРёРіР»СѓС€РµРЅС‹).
function parseBuild(html) {
  const selected = (re) =>
    [...html.matchAll(re)]
      .filter((m) => !/grayscale/.test(m[2]))
      .map((m) => Number(m[1]));

  const perkIds = selected(/rune68\/(\d+)\.webp"[^>]*class="([^"]*)"/g);
  const statMods = selected(/statmod32\/(\d+)\.webp"[^>]*class="([^"]*)"/g);

  const labels = [...html.matchAll(/<!--t=[a-z0-9]+-->([^<]*)<!---->/g)].map((m) => ({
    label: m[1],
    at: m.index,
  }));
  // РіСЂР°РЅРёС†Р° РіСЂСѓРїРїС‹ вЂ” СЃР»РµРґСѓСЋС‰РёР№ Р·Р°РіРѕР»РѕРІРѕРє СЃР»РѕС‚Р°, Р° РЅРµ РїРµСЂРІР°СЏ РїРѕРїР°РІС€Р°СЏСЃСЏ РїРѕРґРїРёСЃСЊ
  // (РІРЅСѓС‚СЂРё СЃС‚СЂРѕРєРё С‚РѕР¶Рµ РµСЃС‚СЊ РїРѕРґРїРёСЃРё СЃ РїСЂРѕС†РµРЅС‚Р°РјРё, РѕРЅРё РЅРµ РґРѕР»Р¶РЅС‹ СЂРµР·Р°С‚СЊ РіСЂСѓРїРїСѓ)
  const groups = ITEM_LABELS.map((label, index) => {
    const start = labels.find((l) => l.label === label);
    if (!start) return null;
    const nextName = ITEM_LABELS.slice(index + 1).map((name) => labels.find((l) => l.label === name)).find(Boolean);
    const counter = labels.find((l) => l.label === 'Counter' && l.at > start.at);
    const end = nextName ? nextName.at : counter ? counter.at : html.length;
    const ids = [...new Set([...html.slice(start.at, end).matchAll(/item64\/(\d+)\.webp/g)].map((m) => m[1]))];
    return { label, ids };
  }).filter(Boolean);

  // РІСЃРµ РїРѕРґРїРёСЃРё, РїРѕСЃР»Рµ РєРѕС‚РѕСЂС‹С… РёРґСѓС‚ РїСЂРµРґРјРµС‚С‹ вЂ” РѕС‚С‚СѓРґР° Р±РµСЂС‘Рј Р°Р»СЊС‚РµСЂРЅР°С‚РёРІС‹
  const extraGroups = [];
  for (const l of labels) {
    const next = labels.filter((x) => x.at > l.at)[0];
    const seg = html.slice(l.at, next ? next.at : l.at + 3000);
    const ids = [...new Set([...seg.matchAll(/item64\/(\d+)\.webp/g)].map((m) => m[1]))];
    if (ids.length && !extraGroups.some((g) => g.label === l.label)) extraGroups.push({ label: l.label, ids });
  }

  const skills = [];
  for (const m of html.matchAll(/skill68\/[a-z0-9]+_([a-z])\.webp/g)) {
    if (m[1] !== 'p' && m[1] !== 'r' && !skills.includes(m[1])) skills.push(m[1]);
  }

  return {
    perkIds,
    statMods,
    groups,
    extraGroups,
    skills,
    // РїРѕСЂСЏРґРѕРє РїСЂРѕРєР°С‡РєРё РїРѕ СѓСЂРѕРІРЅСЏРј Рё Р·Р°РєР»РёРЅР°РЅРёСЏ РїСЂРёР·С‹РІР°С‚РµР»СЏ
    skillRows: parseSkillOrder(html),
    summoners: parseSummoners(html),
  };
}

// РќР° СЃС‚СЂР°РЅРёС†Рµ РЅРµСЃРєРѕР»СЊРєРѕ РїРѕРґРїРёСЃРµР№ В«Skill OrderВ» (РїРѕРґСЃРєР°Р·РєР°, РіСЂР°С„РёРєРё, РєРѕРїРёСЏ РІ РґР°РЅРЅС‹С…).
// РќСѓР¶РЅР° С‚Р°, РїРѕСЃР»Рµ РєРѕС‚РѕСЂРѕР№ СЃСЂР°Р·Сѓ РёРґС‘С‚ С‚Р°Р±Р»РёС†Р° РІРёРґР° В«? Q 1 4 5 7 9 вЂ¦В».
function parseSkillOrder(html) {
  // С‚Р°Р±Р»РёС†Р° РїРѕСЂСЏРґРєР° РїСЂРѕРєР°С‡РєРё Р»РµР¶РёС‚ СЃСЂР°Р·Сѓ РїРѕСЃР»Рµ РїРѕРґРїРёСЃРё В«Skill OrderВ» Рё РѕР±С‘СЂС‚РєРё rx_2
  let tableAt = -1;
  const re = /Skill Order/g;
  let m;
  while ((m = re.exec(html))) {
    const at = html.indexOf('q:key="rx_2"', m.index);
    if (at > 0 && at - m.index < 5000) {
      tableAt = at;
      break;
    }
  }
  if (tableAt < 0) return [];

  const seg = html.slice(tableAt, tableAt + 13000);
  const icons = [...seg.matchAll(/skill68\/[a-z0-9]+_([qwer])\.webp/g)].map((x) => ({
    at: x.index,
    skill: x[1].toUpperCase(),
  }));
  const rows = [];
  for (const icon of icons) {
    if (rows.length && rows[rows.length - 1].skill === icon.skill) continue; // srcset + src
    rows.push(icon);
  }

  return rows
    .map((row, index) => {
      const next = rows[index + 1];
      const chunk = seg.slice(row.at, next ? next.at : row.at + 3500);
      const points = [...chunk.matchAll(/>(\d{1,2})<\/div>/g)]
        .map((x) => Number(x[1]))
        .filter((n) => n >= 1 && n <= 18);
      return { skill: row.skill, points };
    })
    .filter((row) => row.points.length);
}

function parseSummoners(html) {
  const at = html.indexOf('Summoner Spells');
  if (at < 0) return [];
  const seg = html.slice(at, at + 4000);
  const ids = [...new Set([...seg.matchAll(/spell64\/(\d+)\.webp/g)].map((m) => Number(m[1])))].slice(0, 2);
  const names = [...seg.matchAll(/alt="([^"]+)"/g)]
    .map((m) => m[1])
    .filter((n) => !/skill/i.test(n))
    .slice(0, 2);
  return ids.map((id, i) => ({ id, name: names[i] || '' }));
}

// perkId -> styleId, РёР· Data Dragon runesReforged.json
function buildTreeMap(runesReforged) {
  const map = {};
  for (const tree of runesReforged || []) {
    for (const slot of tree.slots || []) {
      for (const perk of slot.runes || []) map[perk.id] = tree.id;
    }
  }
  return map;
}

// Р“Р»Р°РІРЅР°СЏ РІРµС‚РєР° вЂ” С‚Р°, РёР· РєРѕС‚РѕСЂРѕР№ Р±РѕР»СЊС€Рµ РІСЃРµРіРѕ СЂСѓРЅ; РІС‚РѕСЂР°СЏ вЂ” РѕСЃС‚Р°РІС€Р°СЏСЃСЏ.
function resolveRunes(perkIds, statMods, treeMap) {
  const counts = {};
  for (const id of perkIds) {
    const style = treeMap[id];
    if (style) counts[style] = (counts[style] || 0) + 1;
  }
  const ranked = Object.entries(counts).sort((a, b) => b[1] - a[1]);
  if (!ranked.length) return { primaryStyleId: null, subStyleId: null, selectedPerkIds: perkIds };
  const primary = Number(ranked[0][0]);
  const sub = ranked[1] ? Number(ranked[1][0]) : null;
  return { primaryStyleId: primary, subStyleId: sub, selectedPerkIds: [...perkIds, ...statMods] };
}

// РќР° СЃС‚СЂР°РЅРёС†Рµ counters РґРІРµ РІРµС‰Рё: СЃРІРѕРґРєР°-РїСЂРµРґР»РѕР¶РµРЅРёРµ Рё С‚Р°Р±Р»РёС†Р° РјР°С‚С‡Р°РїРѕРІ.
// РџСЂРµРґР»РѕР¶РµРЅРёРµ (В«Tristana middle is the strongest counter to ... of Smolder, Riven & KayleВ»)
// Р±РµСЂС‘С‚ РєСЂР°Р№РЅРёРµ СЃС‚СЂРѕРєРё С‚Р°Р±Р»РёС†С‹ Р±РµР· РѕРіР»СЏРґРєРё РЅР° РІС‹Р±РѕСЂРєСѓ вЂ” С‚Р°Рј РІСЃРїР»С‹РІР°СЋС‚ Kalista mid СЃ 250 РёРіСЂР°РјРё.
// РџРѕСЌС‚РѕРјСѓ С‡РёС‚Р°РµРј С‚Р°Р±Р»РёС†Сѓ: РёРјСЏ, РІРёРЅСЂРµР№С‚ С‡РµРјРїРёРѕРЅР° РїСЂРѕС‚РёРІ РЅРµРіРѕ, СЃСЂРµРґРЅРёР№ РІРёРЅСЂРµР№С‚ РІСЃРµС… РїСЂРѕС‚РёРІ РЅРµРіРѕ
// Рё С‡РёСЃР»Рѕ РёРіСЂ. РЎС‚СЂРѕРєР° РІС‹РіР»СЏРґРёС‚ С‚Р°Рє:
// В«Kalista 48.62 % VS О” 1 0.72 вЂў О” 2 -4.01 47.9 % VS 253 GamesВ»
const COUNTER_ROW = /([A-Z][A-Za-z'вЂ™. ]{1,22}?)\s(\d{1,3}\.\d+)\s% VS\sО” 1\s(-?[\d.]+)\sвЂў\sО” 2\s(-?[\d.]+)\s([\d.]+)\s% VS\s([\d,]+)\sGames/g;

function parseCounterRows(text) {
  const head = text.indexOf('Name WR vs All Champs');
  const body = head >= 0 ? text.slice(head) : '';
  const rows = [];
  let m;
  while ((m = COUNTER_ROW.exec(body))) {
    const name = m[1].replace(/^Games\s+/, '').trim();
    if (!name || /^(Games|Name)$/.test(name)) continue;
    rows.push({
      name,
      wr: Number(m[2]),
      base: Number(m[5]),
      games: Number(m[6].replace(/,/g, '')),
    });
  }
  // СЃРЅР°С‡Р°Р»Р° С…РѕС‚РёРј РјР°С‚С‡Р°РїС‹ СЃ РїСЂРёР»РёС‡РЅРѕР№ РІС‹Р±РѕСЂРєРѕР№; РµСЃР»Рё РёС… РјР°Р»Рѕ вЂ” СЃРїСѓСЃРєР°РµРјСЃСЏ РЅРёР¶Рµ
  for (const min of [1000, 300, 100]) {
    const solid = rows.filter((r) => r.games >= min);
    if (solid.length >= 6) return solid;
  }
  return rows;
}

// В«Vex РЅРµ РєРѕРЅС‚СЂРёС‚ РЇСЃСѓРѕВ»: СЃС‹СЂРѕР№ РІРёРЅСЂРµР№С‚ РІСЂС‘С‚, РїРѕС‚РѕРјСѓ С‡С‚Рѕ Сѓ С‡РµРјРїРёРѕРЅРѕРІ СЂР°Р·РЅР°СЏ Р±Р°Р·Р°.
// РЎС‡РёС‚Р°РµРј РѕР¶РёРґР°РµРјС‹Р№ РІРёРЅСЂРµР№С‚ РїРѕ log5 (РєР°Рє MetaBot): РµСЃР»Рё Р±С‹ РѕР±Р° РёРіСЂР°Р»Рё РЅР° СЃРІРѕС‘Рј СЃСЂРµРґРЅРµРј
// СѓСЂРѕРІРЅРµ, E = A(1в€’B) / (A(1в€’B) + B(1в€’A)), РіРґРµ A вЂ” РµС‘ РІРёРЅСЂРµР№С‚, B вЂ” РІРёРЅСЂРµР№С‚ СЃРѕРїРµСЂРЅРёРєР°.
// Р­С„С„РµРєС‚ = С„Р°РєС‚ в€’ РѕР¶РёРґР°РЅРёРµ. РўРѕР»СЊРєРѕ РѕРЅ РіРѕРІРѕСЂРёС‚, РєС‚Рѕ РєРѕРіРѕ СЂРµР°Р»СЊРЅРѕ РєРѕРЅС‚СЂРёС‚.
function matchupEffect(wr, ownWr, oppWr) {
  const a = ownWr / 100;
  const b = oppWr / 100;
  const expected = (a * (1 - b)) / (a * (1 - b) + b * (1 - a));
  return wr - expected * 100;
}

function rankCounters(rows, ownWr) {
  const scored = rows
    .map((row) => ({
      ...row,
      // В«All Champs WRВ» вЂ” СЃСЂРµРґРЅРёР№ РІРёРЅСЂРµР№С‚ РІСЃРµС… РїСЂРѕС‚РёРІ СЌС‚РѕРіРѕ С‡РµРјРїРёРѕРЅР°, Р·РЅР°С‡РёС‚ РµРіРѕ СЃРѕР±СЃС‚РІРµРЅРЅС‹Р№ = 100 в€’ base
      effect: ownWr && row.base ? matchupEffect(row.wr, ownWr, 100 - row.base) : row.wr - 50,
    }))
    .sort((x, y) => y.effect - x.effect);
  // СЃРёР»СЊРЅРµРµ РІСЃРµС… РёРіСЂР°РµС‚ = РїРµСЂРµРёРіСЂС‹РІР°РµС‚ РѕР¶РёРґР°РЅРёРµ, С‚СЏР¶РµР»РµРµ = РЅРµРґРѕР±РёСЂР°РµС‚.
  // РЎРїРёСЃРєРё РґРµР»РёРј РїРѕ Р·РЅР°РєСѓ СЌС„С„РµРєС‚Р°, РёРЅР°С‡Рµ РїСЂРё РјР°Р»РѕРј С‡РёСЃР»Рµ СЃС‚СЂРѕРє РѕРґРёРЅ С‡РµРјРїРёРѕРЅ
  // РїРѕРїР°РґР°Р» Рё РІ С…РѕСЂРѕС€РёРµ, Рё РІ РїР»РѕС…РёРµ.
  return {
    strong: scored.filter((row) => row.effect > 0).slice(0, 3),
    weak: scored.filter((row) => row.effect < 0).slice(-3).reverse(),
  };
}

function parseCounters(html) {
  const text = String(html || '')
    .replace(/<q:template[\s\S]*?<\/q:template>/g, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/\s+([,.])/g, '$1')
    .replace(/\s+/g, ' ');
  return parseCounterRows(text);
}

const LANES = { top: 'top', jungle: 'jungle', middle: 'middle', bottom: 'bottom', support: 'support' };

// РџСѓСЃС‚Р°СЏ СЃС‚СЂР°РЅРёС†Р° (РєР°РїС‡Р°, РЅРѕРІС‹Р№ РјР°РєРµС‚, С‡РµРјРїРёРѕРЅ Р±РµР· РґР°РЅРЅС‹С…) РЅРµ РґРѕР»Р¶РЅР° РїРѕРїР°РґР°С‚СЊ РІ РєСЌС€:
// РёРЅР°С‡Рµ РєРЅРѕРїРєРё РѕСЃС‚Р°СЋС‚СЃСЏ Р°РєС‚РёРІРЅС‹РјРё Рё РІРµСЃСЊ РїР°С‚С‡ РѕС‚РґР°С‘С‚СЃСЏ РїСѓСЃС‚С‹С€РєР°.
function validateBuild(parsed) {
  const perkIds = (parsed && parsed.perkIds) || [];
  const groups = (parsed && parsed.groups) || [];
  if (perkIds.length < 6 || !groups.some((g) => g.ids && g.ids.length)) {
    throw new Error('РЅРµС‚ РґР°РЅРЅС‹С… Рѕ Р±РёР»РґРµ РЅР° СЃС‚СЂР°РЅРёС†Рµ');
  }
  return true;
}

async function fetchRuneTrees(patch, cacheDir) {
  const cachePath = path.join(cacheDir, `runes-${patch}.json`);
  if (fs.existsSync(cachePath)) return buildTreeMap(JSON.parse(fs.readFileSync(cachePath, 'utf8')));
  const url = `https://ddragon.leagueoflegends.com/cdn/${patch}/data/en_US/runesReforged.json`;
  const raw = await httpGet(url);
  fs.mkdirSync(cacheDir, { recursive: true });
  fs.writeFileSync(cachePath, raw, 'utf8');
  return buildTreeMap(JSON.parse(raw));
}

async function fetchCounters(championKey, role) {
  const lane = LANES[role] || 'middle';
  const url = `https://www.lolalytics.com/lol/${championKey.toLowerCase()}/counters/?lane=${lane}`;
  return parseCounters(await httpGet(url));
}

// РЎР»РѕС‚С‹ 4вЂ“6 РЅР° lolalytics вЂ” СЌС‚Рѕ В«СЌС‚РѕС‚ РР›Р С‚РѕС‚В». Р‘РµСЂС‘Рј РїРѕ РѕРґРЅРѕРјСѓ РµС‰С‘ РЅРµ РІС‹Р±СЂР°РЅРЅРѕРјСѓ,
// РѕСЃС‚Р°Р»СЊРЅС‹Рµ РІР°СЂРёР°РЅС‚С‹ СЃРєР»Р°РґС‹РІР°РµРј РІ Р°Р»СЊС‚РµСЂРЅР°С‚РёРІС‹.
function pickItemPlan(groups, counterIds = []) {
  const groupOf = (re) => (groups.find((g) => re.test(g.label)) || { ids: [] }).ids;
  const start = groupOf(/Starting Items/);
  const core = groupOf(/Core Build/).slice(0, 4);
  const used = new Set([...start, ...core]);
  const later = [];
  for (const name of ['Item 4', 'Item 5', 'Item 6']) {
    const group = groups.find((g) => g.label === name);
    const pick = group && group.ids.find((id) => !used.has(id));
    if (pick) {
      later.push(pick);
      used.add(pick);
    }
  }
  const slotAlts = ['Item 4', 'Item 5', 'Item 6']
    .flatMap((name) => (groups.find((g) => g.label === name) || { ids: [] }).ids);
  const alternatives = [...new Set([...slotAlts, ...counterIds])]
    .filter((id) => !used.has(id))
    .slice(0, 18);
  return { start, core, later, alternatives };
}

async function fetchBuild(championKey, role, patch, cacheDir) {
  const lane = LANES[role] || 'middle';
  const url = `https://www.lolalytics.com/lol/${championKey.toLowerCase()}/build/?lane=${lane}`;
  const [html, counterRows] = await Promise.all([
    httpGet(url),
    fetchCounters(championKey, role).catch(() => []),
  ]);
  const stats = parseChampionStats(html);
  const counters = rankCounters(counterRows, stats.winrate);
  const parsed = parseBuild(html);
  validateBuild(parsed);
  const trees = await fetchRuneTrees(patch, cacheDir);
  const runes = resolveRunes(parsed.perkIds, parsed.statMods, trees);

  const altGroup = (parsed.extraGroups || []).find((g) => /counter/i.test(g.label) && g.ids.length > 3);
  const { start, core, later, alternatives } = pickItemPlan(parsed.groups, altGroup ? altGroup.ids : []);
  const sitGroup = (parsed.extraGroups || []).find((g) => /situational/i.test(g.label));
  const situational = sitGroup
    ? sitGroup.ids.filter((id) => !core.includes(id) && !later.includes(id) && !start.includes(id))
    : [];
  const build = {
    format: 5,
    championKey,
    role,
    patch,
    runes,
    items: {
      start,
      core,
      later,
      alternatives,
      situational,
    },
    stats,
    groups: parsed.groups,
    skills: parsed.skills,
    skillRows: parsed.skillRows,
    summoners: parsed.summoners,
    counters,
    sourceDate: new Date().toISOString(),
  };

  fs.mkdirSync(path.join(cacheDir, patch), { recursive: true });
  fs.writeFileSync(path.join(cacheDir, patch, `${championKey}-${role}.json`), JSON.stringify(build, null, 2), 'utf8');
  return build;
}

function cachedBuild(cacheDir, patch, championKey, role) {
  const file = path.join(cacheDir, patch, `${championKey}-${role}.json`);
  if (!fs.existsSync(file)) return null;
  try {
    const build = JSON.parse(fs.readFileSync(file, 'utf8'));
    // РєСЌС€ СЃС‚Р°СЂРѕРіРѕ С„РѕСЂРјР°С‚Р° (РґРѕ В«Р”Р°Р»СЊС€Рµ / РђР»СЊС‚РµСЂРЅР°С‚РёРІС‹В», РїРѕСЂСЏРґРєР° РїСЂРѕРєР°С‡РєРё Рё РєРѕРЅС‚СЂРїРёРєРѕРІ)
    // СЃС‡РёС‚Р°РµРј СѓСЃС‚Р°СЂРµРІС€РёРј
    if (build.format !== 5 || !build.items || !build.stats) return null;
    if (!build.skillRows || !build.skillRows.length) return null;
    if (!build.counters) return null;
    return build;
  } catch {
    return null;
  }
}

// РќР° lolalytics РЅР°Рґ СЃР±РѕСЂРєРѕР№ РІРёСЃРёС‚ Р±Р»РѕРє: С‚РёСЂ, РІРёРЅСЂРµР№С‚, РїРёРєСЂРµР№С‚, Р±Р°РЅСЂРµР№С‚.
// Р—РЅР°С‡РµРЅРёРµ СЃС‚РѕРёС‚ РїРµСЂРµРґ РїРѕРґРїРёСЃСЊСЋ, РїРѕРґРїРёСЃРё РїРѕРјРµС‡РµРЅС‹ РєР»Р°СЃСЃРѕРј text-xs text-[#bbbbbb].
function parseChampionStats(html) {
  const out = { winrate: null, wrDelta: null, pickrate: null, banrate: null, tier: null };
  const labelRe = /class="text-xs text-\[#bbbbbb\]"[^>]*>([A-Za-z][A-Za-z ]{2,14})</g;
  let m;
  while ((m = labelRe.exec(html))) {
    const label = m[1].trim();
    const before = html.slice(Math.max(0, m.index - 700), m.index);
    const vals = [...before.matchAll(/<!--t=[a-z0-9]+-->([^<]{1,20})<!---->/g)].map((x) => x[1].trim());
    const last = vals.length ? vals[vals.length - 1] : null;
    const num = last === null ? null : Number(last.replace(/[^0-9.,]/g, '').replace(',', '.'));
    if (label === 'Win Rate' && Number.isFinite(num)) out.winrate = num;
    if (label === 'WR Delta' && Number.isFinite(num)) out.wrDelta = num;
    if (label === 'Pick Rate' && Number.isFinite(num)) out.pickrate = num;
    if (label === 'Ban Rate' && Number.isFinite(num)) out.banrate = num;
    if (label === 'Tier' && last && last.length <= 3) out.tier = last;
  }
  return out;
}

module.exports = { parseBuild, parseCounters, rankCounters, matchupEffect, parseChampionStats, pickItemPlan, resolveRunes, buildTreeMap, fetchBuild, fetchCounters, cachedBuild, httpGet, validateBuild };

