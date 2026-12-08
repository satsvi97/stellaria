const fs = require('node:fs');
const path = require('node:path');
const https = require('node:https');

const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36';
const ITEM_LABELS = ['Starting Items', 'Core Build', 'Item 4', 'Item 5', 'Item 6'];

function httpGet(url, extraHeaders) {
  return new Promise((resolve, reject) => {
    const req = https.get(url, { headers: { 'User-Agent': UA, Accept: 'text/html,application/json', ...extraHeaders }, timeout: 20000 }, (res) => {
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
  // граница группы — следующий заголовок слота, а не первая попавшаяся подпись
  // (внутри строки тоже есть подписи с процентами, они не должны резать группу)
  const groups = ITEM_LABELS.map((label, index) => {
    const start = labels.find((l) => l.label === label);
    if (!start) return null;
    const nextName = ITEM_LABELS.slice(index + 1).map((name) => labels.find((l) => l.label === name)).find(Boolean);
    const counter = labels.find((l) => l.label === 'Counter' && l.at > start.at);
    const end = nextName ? nextName.at : counter ? counter.at : html.length;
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

// На странице counters две вещи: сводка-предложение и таблица матчапов.
// Предложение («Tristana middle is the strongest counter to ... of Smolder, Riven & Kayle»)
// берёт крайние строки таблицы без оглядки на выборку — там всплывают Kalista mid с 250 играми.
// Поэтому читаем таблицу: имя, винрейт чемпиона против него, средний винрейт всех против него
// и число игр. Строка выглядит так:
// «Kalista 48.62 % VS Δ 1 0.72 • Δ 2 -4.01 47.9 % VS 253 Games»
const COUNTER_ROW = /([A-Z][A-Za-z'’. ]{1,22}?)\s(\d{1,3}\.\d+)\s% VS\sΔ 1\s(-?[\d.]+)\s•\sΔ 2\s(-?[\d.]+)\s([\d.]+)\s% VS\s([\d,]+)\sGames/g;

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
  // сначала хотим матчапы с приличной выборкой; если их мало — спускаемся ниже
  for (const min of [1000, 300, 100]) {
    const solid = rows.filter((r) => r.games >= min);
    if (solid.length >= 6) return solid;
  }
  return rows;
}

// «Vex не контрит Ясуо»: сырой винрейт врёт, потому что у чемпионов разная база.
// Считаем ожидаемый винрейт по log5 (как MetaBot): если бы оба играли на своём среднем
// уровне, E = A(1−B) / (A(1−B) + B(1−A)), где A — её винрейт, B — винрейт соперника.
// Эффект = факт − ожидание. Только он говорит, кто кого реально контрит.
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
      // «All Champs WR» — средний винрейт всех против этого чемпиона, значит его собственный = 100 − base
      effect: ownWr && row.base ? matchupEffect(row.wr, ownWr, 100 - row.base) : row.wr - 50,
    }))
    .sort((x, y) => y.effect - x.effect);
  // сильнее всех играет = переигрывает ожидание, тяжелее = недобирает.
  // Списки делим по знаку эффекта, иначе при малом числе строк один чемпион
  // попадал и в хорошие, и в плохие.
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

const PRO_ROLES = { top: 'Top', jungle: 'Jungle', middle: 'Mid', bottom: 'Bot', support: 'Support' };

// Про-игры из Leaguepedia (публичный Cargo API): ник, команда, дата и предметы на конец игры.
// Парсить сайты про-сборок не нужно, данные отдаются JSON.
async function fetchProBuilds(championKey, role) {
  const params = new URLSearchParams({
    action: 'cargoquery',
    format: 'json',
    tables: 'ScoreboardPlayers',
    fields: 'Name,Items,DateTime_UTC,Team',
    where: `Champion="${championKey}" AND Role="${PRO_ROLES[role] || 'Mid'}"`,
    order_by: 'DateTime_UTC DESC',
    limit: '6',
  });
  const raw = await httpGet('https://lol.fandom.com/api.php?' + params.toString(), {
    'User-Agent': 'Stellaria/0.1 (desktop app)',
  });
  return parseProBuilds(raw);
}

function parseProBuilds(raw) {
  const rows = (JSON.parse(raw).cargoquery || []).map((row) => row.title || {});
  return rows
    .map((row) => ({
      player: row.Name || '',
      team: row.Team || '',
      date: row['DateTime UTC'] || '',
      items: String(row.Items || '')
        .split(';')
        .map((name) => name.trim())
        .filter(Boolean),
    }))
    .filter((pro) => pro.player && pro.items.length);
}

async function fetchCounters(championKey, role) {
  const lane = LANES[role] || 'middle';
  const url = `https://www.lolalytics.com/lol/${championKey.toLowerCase()}/counters/?lane=${lane}`;
  return parseCounters(await httpGet(url));
}

// Слоты 4–6 на lolalytics — это «этот ИЛИ тот». Берём по одному ещё не выбранному,
// остальные варианты складываем в альтернативы.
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

// только цифры чемпиона — для тир-листа: один запрос вместо полного билда
async function fetchChampionStats(championKey, query) {
  const url = `https://www.lolalytics.com/lol/${championKey.toLowerCase()}/build/?${query}`;
  return parseChampionStats(await httpGet(url));
}

async function fetchBuild(championKey, role, patch, cacheDir) {
  if (role === 'mayhem') {
    // Руны/скиллы/статы — из ARAM-страницы, предметы — из Mayhem-сборки OP.GG.
    const base = await fetchBuild(championKey, 'aram', patch, cacheDir);
    let mayhemItems = null;
    try {
      const { fetchMayhemBuild } = require('./mayhem');
      mayhemItems = await fetchMayhemBuild(championKey, cacheDir);
    } catch {}
    const build = {
      ...base,
      role: 'mayhem',
      isAram: true,
      isMayhem: true,
      items: (mayhemItems && mayhemItems.items) || base.items,
      source: mayhemItems ? 'op.gg (Mayhem) + lolalytics (ARAM)' : base.source,
      sourceDate: new Date().toISOString(),
    };
    fs.mkdirSync(path.join(cacheDir, patch), { recursive: true });
    fs.writeFileSync(path.join(cacheDir, patch, `${championKey}-mayhem.json`), JSON.stringify(build, null, 2), 'utf8');
    return build;
  }
  const lane = LANES[role] || 'middle';
  const isAram = role === 'aram';
  const url = isAram
    ? `https://lolalytics.com/lol/${championKey.toLowerCase()}/aram/build/`
    : `https://www.lolalytics.com/lol/${championKey.toLowerCase()}/build/?lane=${lane}`;
  const [html, counterRows, proBuilds] = isAram
    ? [await httpGet(url), [], []]
    : await Promise.all([
      httpGet(url),
      fetchCounters(championKey, role).catch(() => []),
      fetchProBuilds(championKey, role).catch(() => []),
    ]);
  const stats = parseChampionStats(html);
  const counters = isAram ? [] : rankCounters(counterRows, stats.winrate);
  const parsed = parseBuild(html);
  validateBuild(parsed);
  // На ARAM-странице lolalytics руны не отдаются — не притворяемся, что они есть.
  const runes = parsed.perkIds && parsed.perkIds.length
    ? resolveRunes(parsed.perkIds, parsed.statMods, await fetchRuneTrees(patch, cacheDir))
    : null;

  const altGroup = (parsed.extraGroups || []).find((g) => /counter/i.test(g.label) && g.ids.length > 3);
  const { start, core, later, alternatives } = pickItemPlan(parsed.groups, altGroup ? altGroup.ids : []);
  const sitGroup = (parsed.extraGroups || []).find((g) => /situational/i.test(g.label));
  const situational = sitGroup
    ? sitGroup.ids.filter((id) => !core.includes(id) && !later.includes(id) && !start.includes(id))
    : [];
  const build = {
    format: 6,
    championKey,
    role,
    isAram,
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
    proBuilds,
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
    // кэш старого формата (до «Дальше / Альтернативы», порядка прокачки и контрпиков)
    // считаем устаревшим
    if (build.format !== 6 || !build.items || !build.stats) return null;
    if (!build.skillRows || !build.skillRows.length) return null;
    if (!build.counters) return null;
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

module.exports = { parseBuild, parseCounters, rankCounters, matchupEffect, parseChampionStats, pickItemPlan, resolveRunes, buildTreeMap, fetchBuild, fetchChampionStats, fetchCounters, fetchProBuilds, parseProBuilds, cachedBuild, httpGet, validateBuild };
