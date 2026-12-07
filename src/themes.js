const fs = require('node:fs');
const path = require('node:path');

const THEME_COLORS = ['bg', 'panel', 'panel-2', 'line', 'pink', 'teal', 'gold', 'text', 'muted'];

const HEX = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i;
const BACKGROUND = /^(#([0-9a-f]{3}|[0-9a-f]{6})|(linear|radial|conic)-gradient\(.+\))$/i;

function normalizeColor(value) {
  if (typeof value !== 'string' || !HEX.test(value)) return null;
  const hex = value.toLowerCase();
  return hex.length === 4 ? '#' + hex[1] + hex[1] + hex[2] + hex[2] + hex[3] + hex[3] : hex;
}

// Тема либо принимается целиком, либо не применяется: наполовину перекрашенный интерфейс хуже дефолта.
function validateTheme(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return { ok: false, error: 'тема должна быть объектом' };

  const name = typeof raw.name === 'string' ? raw.name.trim() : '';
  if (!name) return { ok: false, error: 'у темы нет названия' };

  const source = raw.colors && typeof raw.colors === 'object' ? raw.colors : {};
  const colors = {};
  for (const key of THEME_COLORS) {
    const color = normalizeColor(source[key]);
    if (!color) return { ok: false, error: `цвет «${key}» задан неверно: нужен #rgb или #rrggbb` };
    colors[key] = color;
  }

  const background = raw.background === undefined ? [] : raw.background;
  if (!Array.isArray(background)) return { ok: false, error: 'background должен быть массивом строк' };
  const layers = background.filter((layer) => typeof layer === 'string' && BACKGROUND.test(layer));
  const css = typeof raw.css === 'string' ? raw.css.trim().slice(0, 50000) : '';

  return { ok: true, theme: { name, colors, background: layers, css } };
}

function slugFromName(name) {
  const slug = String(name || '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  if (slug) return slug;
  // Кириллическое имя в имя файла не влезает — стабильный хеш, чтобы тема переживала переименования.
  let hash = 5381;
  for (const ch of String(name || '')) hash = ((hash * 33) ^ ch.codePointAt(0)) >>> 0;
  return 'theme-' + hash.toString(36);
}

function themeFile(dir, file) {
  let base = String(file || '');
  if (!base || base !== path.basename(base) || base === '.' || base === '..') {
    throw new Error(`недопустимое имя файла темы: ${base}`);
  }
  // Без .json файл не попадёт в readThemes и тема молча исчезнет из списка.
  if (!base.endsWith('.json')) base += '.json';
  return path.join(dir, base);
}

function readThemes(dir) {
  let names;
  try {
    names = fs.readdirSync(dir);
  } catch {
    return [];
  }
  return names
    .filter((name) => name.endsWith('.json'))
    .sort()
    .map((file) => {
      let raw;
      try {
        raw = JSON.parse(fs.readFileSync(path.join(dir, file), 'utf8'));
      } catch {
        raw = null;
      }
      const result = validateTheme(raw);
      return result.ok
        ? { ...result.theme, file }
        : { name: '', colors: {}, background: [], file, broken: true };
    });
}

function writeTheme(dir, theme, file) {
  const target = themeFile(dir, file);
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(target, JSON.stringify(theme, null, 2), 'utf8');
}

function deleteTheme(dir, file) {
  try {
    fs.unlinkSync(themeFile(dir, file));
  } catch (err) {
    if (err.code !== 'ENOENT') throw err;
  }
}

module.exports = { THEME_COLORS, validateTheme, slugFromName, readThemes, writeTheme, deleteTheme };
