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
        reject(new Error(`HTTP ${res.statusCode} для ${url}`));
        return;
      }
      let data = '';
      res.setEncoding('utf8');
      res.on('data', (c) => (data += c));
      res.on('end', () => resolve(data));
    });
    req.on('timeout', () => req.destroy(new Error('таймаут запроса')));
    req.on('error', reject);
  });
}

// Выбранные руны на lolalytics отрисованы без класса grayscale (невыбранные — приглушены).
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
  const groups = ITEM_LABELS.map((label) => {
    const start = labels.find((l) => l.label === label);
    if (!start) return null;
    const nextLabel = labels.filter((l) => l.at > start.at && l.label !== label)[0];
    const end = nextLabel ? nextLabel.at : html.length;
    const ids = [...new Set([...html.slice(start.at, end).matchAll(/item64\/(\d+)\.webp/g)].map((m) => m[1]))];
    return { label, ids };
  }).filter(Boolean);

  // все подписи, после которых идут предметы — оттуда берём альтернативы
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
    // порядок прокачки по уровням и заклинания призывателя
    skillRows: parseSkillOrder(html),
    summoners: parseSummoners(html),
  };
}

// На странице несколько подписей «Skill Order» (подсказка, графики, копия в данных).
// Нужна та, после которой сразу идёт таблица вида «? Q 1 4 5 7 9 …».
function parseSkillOrder(html) {
  // таблица порядка прокачки лежит сразу после подписи «Skill Order» и обёртки rx_2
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

// perkId -> styleId, из Data Dragon runesReforged.json
function buildTreeMap(runesReforged) {
  const map = {};
  for (const tree of runesReforged || []) {
    for (const slot of tree.slots || []) {
      for (const perk of slot.runes || []) map[perk.id] = tree.id;
    }
  }
  return map;
}

// Главная ветка — та, из которой больше всего рун; вторая — оставшаяся.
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

const LANES = { top: 'top', jungle: 'jungle', middle: 'middle', bottom: 'bottom', support: 'support' };

// Пустая страница (капча, новый макет, чемпион без данных) не должна попадать в кэш:
// иначе кнопки остаются активными и весь патч отдаётся пустышка.
function validateBuild(parsed) {
  const perkIds = (parsed && parsed.perkIds) || [];
  const groups = (parsed && parsed.groups) || [];
  if (perkIds.length < 6 || !groups.some((g) => g.ids && g.ids.length)) {
    throw new Error('нет данных о билде на странице');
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

async function fetchBuild(championKey, role, patch, cacheDir) {
  const lane = LANES[role] || 'middle';
  const url = `https://www.lolalytics.com/lol/${championKey.toLowerCase()}/build/?lane=${lane}`;
  const html = await httpGet(url);
  const parsed = parseBuild(html);
  validateBuild(parsed);
  const trees = await fetchRuneTrees(patch, cacheDir);
  const runes = resolveRunes(parsed.perkIds, parsed.statMods, trees);

  const groupOf = (re) => (parsed.groups.find((g) => re.test(g.label)) || { ids: [] }).ids;
  const laterGroups = parsed.groups.filter((g) => /Item [4-6]/.test(g.label));
  const later = [...new Set(laterGroups.flatMap((g) => g.ids))];
  const altGroup = (parsed.extraGroups || []).find((g) => /counter/i.test(g.label) && g.ids.length > 3);
  // Берём все предметы со страницы, а не только первые восемь: в магазине список не должен быть куцым.
  const alternatives = altGroup ? altGroup.ids.filter((id) => !later.includes(id)).slice(0, 18) : [];
  const build = {
    championKey,
    role,
    patch,
    runes,
    items: {
      start: groupOf(/Starting Items/),
      core: groupOf(/Core Build/).slice(0, 4),
      later,
      alternatives,
    },
    stats: parseChampionStats(html),
    groups: parsed.groups,
    skills: parsed.skills,
    skillRows: parsed.skillRows,
    summoners: parsed.summoners,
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
    // кэш старого формата (до «Дальше / Альтернативы» и порядка прокачки) считаем устаревшим
    if (!build.items || build.items.later === undefined || !build.stats) return null;
    if (!build.skillRows || !build.skillRows.length) return null;
    return build;
  } catch {
    return null;
  }
}

// На lolalytics над сборкой висит блок: тир, винрейт, пикрейт, банрейт.
// Значение стоит перед подписью, подписи помечены классом text-xs text-[#bbbbbb].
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

module.exports = { parseBuild, parseChampionStats, resolveRunes, buildTreeMap, fetchBuild, cachedBuild, httpGet, validateBuild };
