const path = require('node:path');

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
  const sizes = kind === 'rail' ? [['h', RAIL_H]] : [['w', OVERLAY_W], ['h', OVERLAY_H]];
  for (const [field, fallback] of sizes) {
    const size = normalizeSize(raw[field], fallback, `${kind}.${raw.id}.${field}`);
    if (!size.ok) return size;
    item[field] = size.value;
  }
  return { ok: true, item };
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
  };
  for (const field of ['author', 'description', 'homepage']) {
    if (typeof raw[field] === 'string' && raw[field].trim()) manifest[field] = raw[field].trim();
  }

  for (const kind of ['rail', 'overlay']) {
    if (raw[kind] === undefined) continue;
    if (!Array.isArray(raw[kind])) return { ok: false, error: `${kind} должен быть массивом` };
    for (const rawItem of raw[kind]) {
      const result = validateItem(rawItem, kind, fileSet);
      if (!result.ok) return { ok: false, error: result.error };
      manifest[kind].push(result.item);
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
    if (rel === 'plugin.json') candidates.add(prefix);
    else if (rel.endsWith('/plugin.json')) candidates.add(scope + rel.slice(0, -'/plugin.json'.length));
  }

  // Манифест в корне важнее вложенных копий; иначе побеждает самый верхний уровень,
  // а равная глубина двух кандидатов — уже неоднозначность.
  if (candidates.has(prefix)) return prefix || '.';
  const roots = [...candidates];
  if (!roots.length) return null;
  const depth = (root) => root.split('/').length;
  const min = Math.min(...roots.map(depth));
  const shallow = roots.filter((root) => depth(root) === min);
  return shallow.length === 1 ? shallow[0] : null;
}

module.exports = { parseGithubUrl, validateManifest, resolvePluginRoot };
