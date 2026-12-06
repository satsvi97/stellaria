const path = require('node:path');
const fs = require('node:fs');

const ID = /^[a-z0-9-]{2,32}$/;

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.htm': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.ttf': 'font/ttf',
  '.otf': 'font/otf',
  '.mp3': 'audio/mpeg',
  '.wav': 'audio/wav',
  '.ogg': 'audio/ogg',
};

function mimeOf(file) {
  return MIME[path.extname(file).toLowerCase()] || 'application/octet-stream';
}

function inside(root, target) {
  return target === root || target.startsWith(root + path.sep);
}

// plugin-file://<id>/<path> → реальный файл внутри plugins/<id>.
// 403 — неверная схема/id/путь или симлинк наружу; 404 — файла нет.
function pluginFilePath(pluginsDir, rawUrl) {
  let url;
  try {
    url = new URL(rawUrl);
  } catch {
    return { status: 403 };
  }
  if (url.protocol !== 'plugin-file:') return { status: 403 };
  const id = url.hostname;
  if (!ID.test(id)) return { status: 403 };

  let decoded;
  try {
    decoded = decodeURIComponent(url.pathname);
  } catch {
    return { status: 403 };
  }
  const rel = decoded.replace(/^\/+/, '');
  // Обратный слэш на Windows — разделитель, двоеточие — буква диска или схема.
  if (!rel || rel.includes('\\') || rel.includes(':') || /[\u0000-\u001f\u007f]/.test(rel)) {
    return { status: 403 };
  }
  const segments = rel.split('/');
  if (segments.some((part) => part === '' || part === '.' || part === '..' || part.startsWith('~'))) {
    return { status: 403 };
  }

  let realPlugins;
  let realRoot;
  try {
    realPlugins = fs.realpathSync(pluginsDir);
    realRoot = fs.realpathSync(path.join(pluginsDir, id));
  } catch {
    return { status: 404 };
  }
  // Папка плагина сама может быть симлинком: наружу из plugins её не пускаем.
  if (!inside(realPlugins, realRoot)) return { status: 403 };

  let realTarget;
  try {
    realTarget = fs.realpathSync(path.join(realRoot, ...segments));
  } catch {
    return { status: 404 };
  }
  if (!inside(realRoot, realTarget)) return { status: 403 };

  let stat;
  try {
    stat = fs.statSync(realTarget);
  } catch {
    return { status: 404 };
  }
  if (!stat.isFile()) return { status: 404 };

  return { status: 200, path: realTarget, mime: mimeOf(realTarget) };
}

module.exports = { pluginFilePath, mimeOf };
