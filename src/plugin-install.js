const path = require('node:path');
const fs = require('node:fs');
const { execFileSync } = require('node:child_process');
const { parseGithubUrl, validateManifest, resolvePluginRoot } = require('./plugins');

const MAX_ARCHIVE = 30 * 1024 * 1024;
const MAX_FILE = 5 * 1024 * 1024;
const ID = /^[a-z0-9-]{2,32}$/;

function errorText(err) {
  return err && typeof err.message === 'string' && err.message ? err.message : String(err);
}

// Общие правила для имени из zip: сегменты без «.», «..», пустых, без диска и «~».
function zipEntryParts(raw) {
  if (typeof raw !== 'string') return null;
  const slashed = raw.replace(/\\/g, '/');
  const isDir = slashed.endsWith('/');
  const entry = slashed.replace(/^(?:\.\/)+/, '').replace(/\/+$/, '');
  if (!entry) return null;
  if (entry.startsWith('/') || entry.startsWith('~') || entry.includes(':')) return null;
  if (/[\u0000-\u001f\u007f]/.test(entry)) return null;
  const parts = entry.split('/');
  if (parts.some((part) => part === '' || part === '.' || part === '..')) return null;
  return { parts, isDir };
}

// Единственная корневая папка архива: codeload кладёт всё в «<repo>-<branch>/».
// null — корня нет (файл в корне) или корней несколько: непонятно, что ставить.
function zipTopDir(entries) {
  if (!Array.isArray(entries) || !entries.length) return null;
  let top = null;
  for (const raw of entries) {
    const parsed = zipEntryParts(raw);
    if (!parsed) return null;
    if (parsed.parts.length === 1 && !parsed.isDir) return null;
    if (top === null) top = parsed.parts[0];
    else if (top !== parsed.parts[0]) return null;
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

function quotePs(value) {
  return "'" + String(value).replace(/'/g, "''") + "'";
}

function runPowerShell(command) {
  return execFileSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', command], {
    windowsHide: true,
    encoding: 'utf8',
  });
}

async function defaultBranch(owner, repo, fetchFn) {
  let res;
  try {
    res = await fetchFn(`https://api.github.com/repos/${owner}/${repo}`, {
      headers: { accept: 'application/vnd.github+json' },
    });
  } catch (err) {
    throw new Error('GitHub не отвечает: ' + errorText(err));
  }
  if (res.status === 403) {
    throw new Error('GitHub ограничил запросы (403) — попробуйте позже или укажите ветку в ссылке: /tree/<ветка>');
  }
  if (res.status === 404) throw new Error(`репозиторий ${owner}/${repo} не найден. Если это папка на диске, скопируй её в папку плагинов — кнопка «Открыть папку плагинов» в окне плагинов`);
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
    // fetch сам проходит редиректы; адрес собирается локально из owner/repo/ветки.
    res = await fetchImpl(url, { headers: { accept: 'application/zip' } });
  } catch (err) {
    throw new Error('не удалось скачать архив: ' + errorText(err));
  }
  if (!res.ok) throw new Error(`не удалось скачать архив (${res.status})`);

  const length = res.headers && typeof res.headers.get === 'function' ? Number(res.headers.get('content-length')) : 0;
  const declared = sizeError(Number.isFinite(length) ? length : 0, MAX_ARCHIVE, 'архив');
  if (declared) throw new Error(declared);

  const chunks = [];
  let total = 0;
  const push = (chunk) => {
    total += chunk.length;
    // Проверка на каждом куске: тело не успевает вырасти в памяти больше лимита.
    if (total > MAX_ARCHIVE) throw new Error(`архив больше ${MAX_ARCHIVE / 1048576} МБ`);
    chunks.push(chunk);
  };

  if (res.body && typeof res.body.getReader === 'function') {
    const reader = res.body.getReader();
    try {
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        push(Buffer.from(value));
      }
    } catch (err) {
      try {
        await reader.cancel();
      } catch {}
      throw err;
    }
  } else {
    // Тело уже в памяти (инжектированный fetch без стрима): проверяем целиком.
    push(Buffer.from(await res.arrayBuffer()));
  }

  const buf = Buffer.concat(chunks);
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  fs.writeFileSync(dest, buf);
  return { bytes: buf.length };
}

// Список файлов архива до распаковки. Имена идут в base64 — консольная кодировка их не портит.
function listZipEntries(zipPath) {
  if (process.platform !== 'win32') throw new Error('распаковка плагинов поддержана только в Windows');
  const script =
    'Add-Type -AssemblyName System.IO.Compression.FileSystem; ' +
    `$zip = [IO.Compression.ZipFile]::OpenRead(${quotePs(zipPath)}); ` +
    'try { $zip.Entries | ForEach-Object { "$($_.Length)|" + [Convert]::ToBase64String([Text.Encoding]::UTF8.GetBytes($_.FullName)) } } finally { $zip.Dispose() }';
  let out;
  try {
    out = runPowerShell(script);
  } catch (err) {
    const stderr = err.stderr ? String(err.stderr).trim() : '';
    throw new Error('архив не читается: ' + (stderr || errorText(err)));
  }

  const entries = [];
  for (const line of String(out).split(/\r?\n/)) {
    if (!line.trim()) continue;
    const tab = line.indexOf('|');
    const size = tab > 0 ? Number(line.slice(0, tab)) : NaN;
    const name = tab > 0 ? Buffer.from(line.slice(tab + 1).trim(), 'base64').toString('utf8') : '';
    if (!name || !Number.isFinite(size)) throw new Error('не удалось прочитать список файлов архива');
    entries.push({ name, size });
  }
  return entries;
}

// Отказ до распаковки: Expand-Archive не должен даже попытаться выйти за папку.
function checkZipEntries(entries) {
  for (const entry of entries) {
    if (!zipEntryParts(entry.name)) throw new Error(`в архиве небезопасный путь: ${entry.name}`);
    if (entry.size > MAX_FILE) throw new Error(`файл «${entry.name}» больше ${MAX_FILE / 1048576} МБ`);
  }
}

// Expand-Archive есть в Windows; внешних зависимостей не добавляем.
function extractZip(zipPath, dest) {
  if (process.platform !== 'win32') throw new Error('распаковка плагинов поддержана только в Windows');
  fs.mkdirSync(dest, { recursive: true });
  try {
    runPowerShell(`Expand-Archive -LiteralPath ${quotePs(zipPath)} -DestinationPath ${quotePs(dest)} -Force`);
  } catch (err) {
    const stderr = err.stderr ? String(err.stderr).trim() : '';
    throw new Error('архив не распаковался: ' + (stderr || errorText(err)));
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

// Всё, что появилось в папке помимо снимка и разрешённых имён, — побег из архива.
function foreignEntries(before, after, allowed = []) {
  const known = new Set([...(Array.isArray(before) ? before : []), ...(Array.isArray(allowed) ? allowed : [])]);
  return (Array.isArray(after) ? after : []).filter((name) => !known.has(name));
}

// cpSync в <id>.new, затем подмена через <id>.old; при любом сбое старая версия возвращается.
function replaceDir(src, target) {
  const next = target + '.new';
  const old = target + '.old';
  fs.mkdirSync(path.dirname(target), { recursive: true });
  fs.rmSync(next, { recursive: true, force: true });
  fs.cpSync(src, next, { recursive: true });
  const had = fs.existsSync(target);
  try {
    if (had) {
      fs.rmSync(old, { recursive: true, force: true });
      fs.renameSync(target, old);
    }
    try {
      fs.renameSync(next, target);
    } catch (err) {
      // Окно между двумя rename: без возврата плагин просто исчез. Старая копия цела — вернём её.
      if (had) {
        try {
          fs.renameSync(old, target);
        } catch {}
      }
      throw err;
    }
  } catch (err) {
    fs.rmSync(next, { recursive: true, force: true });
    throw err;
  }
  if (had) {
    try {
      fs.rmSync(old, { recursive: true, force: true });
    } catch {}
  }
  return had;
}

// Скачать, распаковать, проверить манифест и положить в rootDir/<id>.
// tmpDir — рабочая папка этого запуска; после установки её не остаётся.
async function installPlugin({ url, rootDir, tmpDir, fetchFn = fetch, expectedId, extractFn = extractZip } = {}) {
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
    // Архив и распаковка — в work; граница проверки — work, единственный её ребёнок — unpacked.
    const work = path.join(tmpDir, 'work');
    const zipPath = path.join(tmpDir, 'plugin.zip');
    await downloadZip(zipUrl(ref, branch), zipPath, fetchFn);

    // Отказ до распаковки: файл с «..» или диском не должен даже появиться на диске.
    checkZipEntries(listZipEntries(zipPath));

    fs.mkdirSync(work, { recursive: true });
    const unpacked = path.join(work, 'unpacked');
    const before = fs.readdirSync(work);
    extractFn(zipPath, unpacked);
    const escaped = foreignEntries(before, fs.readdirSync(work), ['unpacked']);
    if (escaped.length) throw new Error('архив распаковался за пределы временной папки: ' + escaped.join(', '));

    const files = checkUnpacked(unpacked);

    const top = zipTopDir(files);
    if (!top) return { ok: false, error: 'в архиве не одна корневая папка — не понимаю, что ставить' };
    const scope = ref.subdir ? `${top}/${ref.subdir}` : top;
    const root = resolvePluginRoot(files, scope);
    if (!root) {
      return { ok: false, error: ref.subdir ? `в архиве нет plugin.json по пути «${ref.subdir}»` : 'в архиве не нашёлся plugin.json — он должен быть в корне репозитория или в папке, указанной через /tree/<ветка>/<папка>' };
    }

    const prefix = root === '.' ? '' : root + '/';
    let raw;
    try {
      const text = fs.readFileSync(path.join(unpacked, root, 'plugin.json'), 'utf8').replace(/^\uFEFF/, '');
      raw = JSON.parse(text);
    } catch (err) {
      return { ok: false, error: 'plugin.json не читается: ' + errorText(err) };
    }
    const checked = validateManifest(raw, files.filter((file) => file.startsWith(prefix)).map((file) => file.slice(prefix.length)));
    if (!checked.ok) return { ok: false, error: checked.error };
    if (expectedId && checked.manifest.id !== expectedId) {
      return {
        ok: false,
        error: `в новой версии id плагина сменился: «${expectedId}» → «${checked.manifest.id}». Удалите его и поставьте заново`,
      };
    }

    const target = targetDir(rootDir, checked.manifest.id);
    if (!target) return { ok: false, error: `недопустимый id плагина: ${checked.manifest.id}` };

    const replaced = replaceDir(path.join(unpacked, root), target);

    return {
      ok: true,
      id: checked.manifest.id,
      version: checked.manifest.version,
      branch,
      subdir: ref.subdir || '',
      source: `${ref.owner}/${ref.repo}`,
      url: githubUrl(ref, branch),
      replaced,
    };
  } catch (err) {
    return { ok: false, error: errorText(err) };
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
  foreignEntries,
  listZipEntries,
  downloadZip,
  extractZip,
  installPlugin,
};
