const path = require('node:path');
const fs = require('node:fs');
const { execFileSync } = require('node:child_process');
const { parseGithubUrl, validateManifest, resolvePluginRoot } = require('./plugins');

const MAX_ARCHIVE = 30 * 1024 * 1024;
const MAX_FILE = 5 * 1024 * 1024;
const ID = /^[a-z0-9-]{2,32}$/;

// Единственная корневая папка архива: codeload кладёт всё в «<repo>-<branch>/».
// null — корня нет (файл в корне) или корней несколько: непонятно, что ставить.
function zipTopDir(entries) {
  if (!Array.isArray(entries) || !entries.length) return null;
  let top = null;
  for (const raw of entries) {
    if (typeof raw !== 'string') return null;
    const slashed = raw.replace(/\\/g, '/');
    const isDir = slashed.endsWith('/');
    const entry = slashed.replace(/^(?:\.\/)+/, '').replace(/\/+$/, '');
    if (!entry) return null;
    if (entry.startsWith('/') || entry.startsWith('~') || entry.includes(':')) return null;
    if (/[\u0000-\u001f\u007f]/.test(entry)) return null;
    const parts = entry.split('/');
    if (parts.some((part) => part === '' || part === '.' || part === '..')) return null;
    if (parts.length === 1 && !isDir) return null;
    if (top === null) top = parts[0];
    else if (top !== parts[0]) return null;
  }
  return top;
}

// Ребёнок ли target для root; равный путь и сосед с общим префиксом имени — нет.
function isInside(root, target) {
  const rel = path.relative(path.resolve(root), path.resolve(target));
  return Boolean(rel) && rel !== '..' && !rel.startsWith('..' + path.sep) && !path.isAbsolute(rel);
}

function sizeError(bytes, max, label) {
  if (typeof bytes !== 'number' || !Number.isFinite(bytes) || bytes < 0) return `${label}: размер неизвестен`;
  if (bytes > max) return `${label} больше ${Math.round(max / 1048576)} МБ`;
  return null;
}

function targetDir(rootDir, id) {
  return typeof id === 'string' && ID.test(id) ? path.join(rootDir, id) : null;
}

function githubUrl(ref, branch) {
  let url = `https://github.com/${ref.owner}/${ref.repo}`;
  if (branch) url += `/tree/${branch}`;
  if (ref.subdir) url += `/${ref.subdir}`;
  return url;
}

function zipUrl(ref, branch) {
  return `https://codeload.github.com/${ref.owner}/${ref.repo}/zip/refs/heads/${encodeURIComponent(branch)}`;
}

async function defaultBranch(owner, repo, fetchFn) {
  let res;
  try {
    res = await fetchFn(`https://api.github.com/repos/${owner}/${repo}`, {
      headers: { accept: 'application/vnd.github+json' },
    });
  } catch (err) {
    throw new Error('GitHub не отвечает: ' + (err.cause && err.cause.message ? err.cause.message : err.message));
  }
  if (res.status === 403) {
    throw new Error('GitHub ограничил запросы (403) — попробуйте позже или укажите ветку в ссылке: /tree/<ветка>');
  }
  if (res.status === 404) throw new Error(`репозиторий ${owner}/${repo} не найден`);
  if (!res.ok) throw new Error(`GitHub ответил ${res.status} на запрос репозитория ${owner}/${repo}`);
  const data = await res.json();
  if (!data || typeof data.default_branch !== 'string' || !data.default_branch) {
    throw new Error('GitHub не назвал ветку по умолчанию');
  }
  return data.default_branch;
}

async function downloadZip(url, dest, fetchImpl) {
  let res;
  try {
    res = await fetchImpl(url, { headers: { accept: 'application/zip' } });
  } catch (err) {
    throw new Error('не удалось скачать архив: ' + (err.cause && err.cause.message ? err.cause.message : err.message));
  }
  if (!res.ok) throw new Error(`не удалось скачать архив (${res.status})`);

  const length = res.headers && typeof res.headers.get === 'function' ? Number(res.headers.get('content-length')) : 0;
  const declared = sizeError(Number.isFinite(length) ? length : 0, MAX_ARCHIVE, 'архив');
  if (declared) throw new Error(declared);

  const buf = Buffer.from(await res.arrayBuffer());
  // shortcut: архив целиком читается в память до проверки, content-length закрывает обычный случай; при потоковой загрузке перейти на стрим.
  const actual = sizeError(buf.length, MAX_ARCHIVE, 'архив');
  if (actual) throw new Error(actual);
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  fs.writeFileSync(dest, buf);
  return { bytes: buf.length };
}

// Expand-Archive есть в Windows; внешних зависимостей не добавляем.
function extractZip(zipPath, dest) {
  if (process.platform !== 'win32') throw new Error('распаковка плагинов поддержана только в Windows');
  fs.mkdirSync(dest, { recursive: true });
  const quote = (value) => "'" + String(value).replace(/'/g, "''") + "'";
  try {
    execFileSync(
      'powershell.exe',
      ['-NoProfile', '-NonInteractive', '-Command', `Expand-Archive -LiteralPath ${quote(zipPath)} -DestinationPath ${quote(dest)} -Force`],
      { windowsHide: true },
    );
  } catch (err) {
    const stderr = err.stderr ? String(err.stderr).trim() : '';
    throw new Error('архив не распаковался: ' + (stderr || err.message));
  }
}

// Все файлы распакованного архива с проверкой, что никто не вылез за временную папку.
// Симлинки не поддерживаем: они и есть обход zip-slip.
function listUnpacked(root) {
  const files = [];
  const walk = (rel) => {
    for (const entry of fs.readdirSync(rel ? path.join(root, rel) : root, { withFileTypes: true })) {
      const child = rel ? rel + '/' + entry.name : entry.name;
      if (entry.isSymbolicLink()) throw new Error(`в архиве есть ссылка «${child}» — такие плагины не поддерживаются`);
      if (entry.isDirectory()) walk(child);
      else if (entry.isFile()) files.push(child);
    }
  };
  walk('');
  return files;
}

function checkUnpacked(root) {
  const files = listUnpacked(root);
  const realRoot = fs.realpathSync(root);
  for (const rel of files) {
    const abs = path.join(root, rel);
    if (!isInside(realRoot, fs.realpathSync(abs))) {
      throw new Error(`файл «${rel}» распаковался за пределы временной папки`);
    }
    const err = sizeError(fs.statSync(abs).size, MAX_FILE, `файл «${rel}»`);
    if (err) throw new Error(err);
  }
  return files;
}

// Скачать, распаковать, проверить манифест и положить в rootDir/<id>.
// tmpDir — рабочая папка этого запуска; после установки её не остаётся.
async function installPlugin({ url, rootDir, tmpDir, fetchFn = fetch } = {}) {
  try {
    const ref = parseGithubUrl(url);
    if (!ref) return { ok: false, error: 'не похоже на ссылку GitHub: нужен https://github.com/<владелец>/<репозиторий>' };
    const branch = ref.branch || (await defaultBranch(ref.owner, ref.repo, fetchFn));
    // Ветки со «/» codeload по этому пути не отдаёт; имя приходило из API, а не от нас.
    if (!/^[a-z0-9._-]+$/i.test(branch) || branch === '.' || branch === '..') {
      return { ok: false, error: `ветка «${branch}» не поддерживается: в имени не должно быть слэшей` };
    }

    fs.rmSync(tmpDir, { recursive: true, force: true });
    fs.mkdirSync(tmpDir, { recursive: true });
    const zipPath = path.join(tmpDir, 'plugin.zip');
    await downloadZip(zipUrl(ref, branch), zipPath, fetchFn);

    const unpacked = path.join(tmpDir, 'unpacked');
    extractZip(zipPath, unpacked);
    const files = checkUnpacked(unpacked);

    const top = zipTopDir(files);
    if (!top) return { ok: false, error: 'в архиве не одна корневая папка — не понимаю, что ставить' };
    const scope = ref.subdir ? `${top}/${ref.subdir}` : top;
    const root = resolvePluginRoot(files, scope);
    if (!root) {
      return { ok: false, error: ref.subdir ? `в архиве нет plugin.json по пути «${ref.subdir}»` : 'в архиве не нашёлся plugin.json' };
    }

    const prefix = root === '.' ? '' : root + '/';
    let raw;
    try {
      const text = fs.readFileSync(path.join(unpacked, root, 'plugin.json'), 'utf8').replace(/^\uFEFF/, '');
      raw = JSON.parse(text);
    } catch (err) {
      return { ok: false, error: 'plugin.json не читается: ' + err.message };
    }
    const checked = validateManifest(raw, files.filter((file) => file.startsWith(prefix)).map((file) => file.slice(prefix.length)));
    if (!checked.ok) return { ok: false, error: checked.error };

    const target = targetDir(rootDir, checked.manifest.id);
    if (!target) return { ok: false, error: `недопустимый id плагина: ${checked.manifest.id}` };

    // Копируем рядом и подменяем: упавшая копия не должна оставить пользователя без плагина.
    const next = target + '.new';
    fs.rmSync(next, { recursive: true, force: true });
    fs.cpSync(path.join(unpacked, root), next, { recursive: true });
    const had = fs.existsSync(target);
    fs.rmSync(target, { recursive: true, force: true });
    fs.renameSync(next, target);

    return {
      ok: true,
      id: checked.manifest.id,
      version: checked.manifest.version,
      branch,
      subdir: ref.subdir || '',
      source: `${ref.owner}/${ref.repo}`,
      url: githubUrl(ref, branch),
      updated: had,
    };
  } catch (err) {
    return { ok: false, error: err.message };
  } finally {
    try {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    } catch {}
  }
}

module.exports = {
  MAX_ARCHIVE,
  MAX_FILE,
  zipTopDir,
  isInside,
  sizeError,
  targetDir,
  githubUrl,
  downloadZip,
  extractZip,
  installPlugin,
};
