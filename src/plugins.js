const path = require('node:path');
const fs = require('node:fs');

const ID = /^[a-z0-9-]{2,32}$/;
const API = 1;

const RAIL_H = 220;
const OVERLAY_W = 240;
const OVERLAY_H = 90;

// Владелец GitHub — буквы, цифры и дефис; репозиторий допускает точки и подчёркивания.
const OWNER = /^[a-z0-9-]+$/i;
const REPO = /^[a-z0-9._-]+$/i;

function parseGithubUrl(input) {
  if (typeof input !== 'string') return null;
  const text = input.trim();
  if (!text) return null;

  const full = /^(?:https?:\/\/)?(?:www\.)?github\.com\/([^?#]*)/i.exec(text);
  if (/^[a-z][a-z0-9+.-]*:\/\//i.test(text) && !full) return null;
  let rest = (full ? full[1] : text).replace(/\/+$/, '');
  const chunks = rest.split('/');
  if (chunks.length < 2) return null;

  const owner = chunks[0];
  const repo = chunks[1].replace(/\.git$/i, '');
  if (!OWNER.test(owner) || !REPO.test(repo)) return null;

  const result = { owner, repo };
  if (chunks.length === 2) return result;
  if (chunks[2] !== 'tree' || !chunks[3]) return null;
  // Ветка занимает ровно один сегмент; слэши в имени ветки не поддержаны намеренно.
  if (!/^[a-z0-9._-]+$/i.test(chunks[3]) || chunks[3] === '.' || chunks[3] === '..') return null;

  result.branch = chunks[3];
  const subdir = chunks.slice(4).join('/');
  if (subdir) {
    if (/[\\?#:~]/.test(subdir) || /[\u0000-\u001f\u007f]/.test(subdir)) return null;
    if (subdir.split('/').some((part) => part === '' || part === '.' || part === '..')) return null;
    result.subdir = subdir;
  }
  return result;
}

// Возвращает нормализованный относительный путь или null, если путь выходит за папку плагина.
function safeEntry(entry) {
  if (typeof entry !== 'string') return null;
  const value = entry.trim();
  if (!value || value !== entry) return null;
  // Ведущее «./» встречается в архивах и безопасно; всё остальное с точками — нет.
  const relative = value.replace(/^(?:\.\/)+/, '');
  if (!relative) return null;
  if (relative.startsWith('/') || relative.startsWith('~')) return null;
  // Обратный слэш на Windows — разделитель, поэтому «rail\x» обошёл бы проверку сегментов.
  if (relative.includes('\\')) return null;
  // Двоеточие — буква диска, «file:» или «http:».
  if (relative.includes(':')) return null;
  if (/[\u0000-\u001f\u007f]/.test(relative)) return null;

  const segments = relative.split('/');
  if (segments.some((part) => part === '' || part === '.' || part === '..')) return null;

  const normalized = path.posix.normalize(relative);
  if (normalized === '..' || normalized.startsWith('../') || path.posix.isAbsolute(normalized)) return null;
  return normalized;
}

function normalizeSize(value, fallback, label) {
  if (value === undefined) return { ok: true, value: fallback };
  if (typeof value !== 'number' || !Number.isFinite(value) || value <= 0) {
    return { ok: false, error: `размер «${label}» должен быть положительным числом` };
  }
  return { ok: true, value };
}

function validateItem(raw, kind, fileSet) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return { ok: false, error: `элемент ${kind} должен быть объектом` };
  if (typeof raw.id !== 'string' || !ID.test(raw.id)) return { ok: false, error: `неверный id элемента ${kind}: ${raw.id}` };
  if (typeof raw.title !== 'string' || !raw.title.trim()) return { ok: false, error: `у элемента ${kind}.${raw.id} нет названия` };

  const entry = safeEntry(raw.entry);
  if (!entry) return { ok: false, error: `entry элемента ${kind}.${raw.id} ведёт за пределы папки плагина: ${raw.entry}` };
  if (!fileSet.has(entry)) return { ok: false, error: `файл «${entry}» не найден в папке плагина` };

  const item = { id: raw.id, title: raw.title.trim(), entry };
  // overlay-виджет с кнопками должен получать клики, пока курсор над ним
  if (kind === 'overlay' && raw.interactive === true) item.interactive = true;
  const sizes = kind === 'rail'
    ? [['h', RAIL_H]]
    : kind === 'dashboard'
      ? [['w', 1], ['h', 220]]
      : [['w', OVERLAY_W], ['h', OVERLAY_H]];
  for (const [field, fallback] of sizes) {
    const size = normalizeSize(raw[field], fallback, `${kind}.${raw.id}.${field}`);
    if (!size.ok) return size;
    item[field] = kind === 'dashboard' && field === 'w' ? Math.min(4, Math.max(1, Math.round(size.value))) : size.value;
  }
  return { ok: true, item };
}

function validateFloatingItem(raw, fileSet) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return { ok: false, error: 'элемент floating должен быть объектом' };
  }
  if (typeof raw.id !== 'string' || !ID.test(raw.id)) {
    return { ok: false, error: `неверный id элемента floating: ${JSON.stringify(raw.id)}` };
  }
  if (typeof raw.title !== 'string' || !raw.title.trim()) {
    return { ok: false, error: `у элемента floating.${raw.id} нет названия` };
  }
  const iconRaw = typeof raw.icon === 'string' ? raw.icon.trim() : '';
  if (!iconRaw) return { ok: false, error: `у floating.${raw.id} нет иконки` };
  let icon = '';
  const iconPath = safeEntry(iconRaw);
  if (iconPath && fileSet.has(iconPath) && /\.(svg|png|jpe?g|webp)$/i.test(iconPath)) icon = iconPath;
  else if (!/[\/\\.]/.test(iconRaw) && [...iconRaw].length <= 4) icon = iconRaw;
  else return { ok: false, error: `иконка floating.${raw.id} не найдена в папке плагина: ${iconRaw}` };

  const base = { id: raw.id, title: raw.title.trim(), icon };
  if (raw.url !== undefined) {
    if (typeof raw.url !== 'string' || !/^https?:\/\//i.test(raw.url)) {
      return { ok: false, error: `floating.${raw.id}.url должен быть http(s)-ссылкой` };
    }
    return { ok: true, item: { ...base, action: 'link', url: raw.url } };
  }

  const entry = safeEntry(raw.entry);
  if (!entry) return { ok: false, error: `entry floating.${raw.id} ведёт за пределы папки плагина: ${raw.entry}` };
  if (!fileSet.has(entry)) return { ok: false, error: `файл «${entry}» не найден в папке плагина` };
  const w = normalizeSize(raw.w, 340, `floating.${raw.id}.w`);
  if (!w.ok) return w;
  const h = normalizeSize(raw.h, 420, `floating.${raw.id}.h`);
  if (!h.ok) return h;
  return {
    ok: true,
    item: {
      ...base,
      action: 'panel',
      entry,
      w: Math.min(900, Math.max(200, Math.round(w.value))),
      h: Math.min(900, Math.max(160, Math.round(h.value))),
    },
  };
}

function validateManifest(raw, dirFiles) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return { ok: false, error: 'манифест должен быть объектом' };

  if (typeof raw.id !== 'string' || !ID.test(raw.id)) {
    return { ok: false, error: `неверный id плагина: ${JSON.stringify(raw.id)} (нужно [a-z0-9-]{2,32})` };
  }
  if (raw.api !== API || !Number.isInteger(raw.api)) {
    return { ok: false, error: `несовместимая версия api: ${JSON.stringify(raw.api)}, нужна ${API}` };
  }
  if (typeof raw.name !== 'string' || !raw.name.trim()) return { ok: false, error: 'у плагина нет названия' };
  if (raw.version !== undefined && (typeof raw.version !== 'string' || !raw.version.trim())) {
    return { ok: false, error: 'version должна быть непустой строкой' };
  }

  const fileSet = new Set(
    (Array.isArray(dirFiles) ? dirFiles : [])
      .filter((file) => typeof file === 'string')
      .map(cleanPath)
      .filter(Boolean),
  );

  const manifest = {
    id: raw.id,
    name: raw.name.trim(),
    version: raw.version === undefined ? '0.0.0' : raw.version.trim(),
    api: API,
    rail: [],
    overlay: [],
    dashboard: [],
    floating: [],
  };
  for (const field of ['author', 'description', 'homepage']) {
    if (typeof raw[field] === 'string' && raw[field].trim()) manifest[field] = raw[field].trim();
  }

  for (const kind of ['rail', 'overlay', 'dashboard']) {
    if (raw[kind] === undefined) continue;
    if (!Array.isArray(raw[kind])) return { ok: false, error: `${kind} должен быть массивом` };
    for (const rawItem of raw[kind]) {
      const result = validateItem(rawItem, kind, fileSet);
      if (!result.ok) return { ok: false, error: result.error };
      manifest[kind].push(result.item);
    }
  }

  if (raw.floating !== undefined) {
    if (!Array.isArray(raw.floating)) return { ok: false, error: 'floating должен быть массивом' };
    for (const rawItem of raw.floating) {
      const result = validateFloatingItem(rawItem, fileSet);
      if (!result.ok) return { ok: false, error: result.error };
      manifest.floating.push(result.item);
    }
  }

  return { ok: true, manifest };
}

function cleanPath(value) {
  return value.replace(/\\/g, '/').replace(/^\.\//, '').replace(/\/+$/, '');
}

// Путь из архива — такая же недоверенная строка, как entry: «..» и «C:» дали бы root за папкой.
function safeSegments(value) {
  return value.split('/').every((part) => part !== '' && part !== '.' && part !== '..' && !part.includes(':') && !part.startsWith('~'));
}

function resolvePluginRoot(files, subdir) {
  const list = (Array.isArray(files) ? files : [])
    .filter((file) => typeof file === 'string')
    .map(cleanPath)
    .filter((file) => file && safeSegments(file));

  const prefix = typeof subdir === 'string' ? cleanPath(subdir) : '';
  if (prefix && !safeSegments(prefix)) return null;
  const scope = prefix ? prefix + '/' : '';
  const candidates = new Set();
  for (const file of list) {
    if (!file.startsWith(scope)) continue;
    const rel = file.slice(scope.length);
    if (rel === 'plugin.json') {
      candidates.add(prefix);
      continue;
    }
    if (!rel.endsWith('/plugin.json')) continue;
    const dir = rel.slice(0, -'/plugin.json'.length);
    // Без явной подпапки принимаем только корень архива и один уровень вглубь:
    // это либо сам репозиторий, либо папка-плагин в нём.
    // Глубже — например examples/plugin-hello внутри чужого репозитория — ставить нельзя.
    if (!prefix && dir.includes('/')) continue;
    if (prefix && dir.includes('/')) continue;
    candidates.add(scope + dir);
  }

  // Манифест в корне важнее вложенных копий; иначе побеждает единственный кандидат,
  // а два кандидата на одном уровне — уже неоднозначность.
  if (candidates.has(prefix)) return prefix || '.';
  const roots = [...candidates];
  if (!roots.length) return null;
  const depth = (root) => root.split('/').length;
  const min = Math.min(...roots.map(depth));
  const shallow = roots.filter((root) => depth(root) === min);
  return shallow.length === 1 ? shallow[0] : null;
}

// Файлы папки плагина относительно её корня, в POSIX-виде.
// Симлинки не разыменовываем и не пускаем в список: манифест должен ссылаться только на своё.
// Ошибку чтения пробрасываем: «не читается» — не то же самое, что «пусто».
function listFiles(root, prefix = '', depth = 0) {
  const files = [];
  // shortcut: глубже 8 уровней плагинов не бывает, при нужде поднять лимит.
  if (depth > 8) return files;
  const entries = fs.readdirSync(prefix ? path.join(root, prefix) : root, { withFileTypes: true });
  for (const entry of entries) {
    const rel = prefix ? prefix + '/' + entry.name : entry.name;
    if (entry.isDirectory()) files.push(...listFiles(root, rel, depth + 1));
    else if (entry.isFile()) files.push(rel);
  }
  return files;
}

// Обход dir/*/plugin.json. Папка без манифеста — не плагин и в список не попадает.
// null — «список неизвестен» (папка есть, но не читается); вызывающий не должен трогать конфиг.
function scanPlugins(dir) {
  let entries;
  try {
    entries = fs.readdirSync(dir, { withFileTypes: true });
  } catch (err) {
    // папки ещё нет — плагинов нет; права, EBUSY, отвалившийся диск — конфиг трогать нельзя
    return err.code === 'ENOENT' ? [] : null;
  }

  const list = [];
  const names = entries.filter((entry) => entry.isDirectory()).map((entry) => entry.name).sort();
  for (const name of names) {
    const root = path.join(dir, name);
    const item = { id: name, manifest: null, dir: root };
    let files;
    try {
      files = listFiles(root);
    } catch (err) {
      item.broken = 'папка не читается: ' + err.message;
      list.push(item);
      continue;
    }
    if (!files.includes('plugin.json')) continue;

    let raw;
    try {
      raw = JSON.parse(fs.readFileSync(path.join(root, 'plugin.json'), 'utf8').replace(/^\uFEFF/, ''));
    } catch (err) {
      item.broken = 'битый JSON: ' + err.message;
      list.push(item);
      continue;
    }

    const result = validateManifest(raw, files);
    if (!result.ok) {
      item.broken = result.error;
      list.push(item);
      continue;
    }
    item.id = result.manifest.id;
    item.manifest = result.manifest;
    list.push(item);
  }
  return dedupeIds(list);
}

// Две папки с одним manifest.id: id остаётся за папкой, названной так же (туда ставит Task 14),
// иначе — за первой по имени; проигравшая видна как битая под именем своей папки.
function dedupeIds(list) {
  const owners = new Map();
  for (const item of list) {
    if (item.broken) continue;
    const prev = owners.get(item.id);
    if (!prev) {
      owners.set(item.id, item);
      continue;
    }
    const id = item.id;
    const exact = (x) => path.basename(x.dir) === x.id;
    const winner = exact(item) && !exact(prev) ? item : prev;
    const loser = winner === item ? prev : item;
    loser.broken = `id «${loser.id}» уже занят папкой «${path.basename(winner.dir)}»`;
    loser.id = path.basename(loser.dir);
    owners.set(id, winner);
  }
  return list;
}

function mergePluginConfig(scanned, cfg) {
  const prev = cfg && typeof cfg === 'object' && !Array.isArray(cfg) ? cfg : {};
  // null — список неизвестен (папка не читается): конфиг возвращаем как есть, ничего не теряем
  if (scanned === null) return { ...prev };
  const merged = {};
  for (const item of Array.isArray(scanned) ? scanned : []) {
    if (!item || typeof item.id !== 'string' || !item.id) continue;
    const old = prev[item.id] && typeof prev[item.id] === 'object' && !Array.isArray(prev[item.id]) ? prev[item.id] : {};
    // Новые включаются, выключенные остаются выключенными; удалённые в scanned нет — они выпадают.
    const entry = { ...old, enabled: old.enabled !== false };
    if (item.broken) {
      // битая копия не должна затирать живую запись с тем же id
      if (merged[item.id] && !merged[item.id].broken) continue;
      entry.broken = String(item.broken);
    } else {
      delete entry.broken;
    }
    merged[item.id] = entry;
  }
  return merged;
}

module.exports = { parseGithubUrl, validateManifest, resolvePluginRoot, scanPlugins, mergePluginConfig };
