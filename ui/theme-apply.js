// Тема ложится на CSS-переменные из theme.css: применяется целиком или никак.
const THEME_VARS = ['--bg', '--panel', '--panel-2', '--line', '--pink', '--teal', '--gold', '--text', '--muted'];
const THEME_HEX = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i;

// внешний вид без цветов: дефолты совпадают с src/themes.js
const APPEARANCE_DEFAULT = {
  radius: 12, fontScale: 1, density: 'normal', bgDim: 0, bgBlur: 0,
  motion: { particles: true, chat: true, glow: true },
};

function appearanceOf(theme) {
  const src = (theme && theme.appearance && typeof theme.appearance === 'object') ? theme.appearance : {};
  const clamp = (value, min, max, fallback) => {
    const n = Number(value);
    return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : fallback;
  };
  const motionSrc = src.motion && typeof src.motion === 'object' ? src.motion : {};
  const motion = {};
  for (const key of Object.keys(APPEARANCE_DEFAULT.motion)) {
    motion[key] = typeof motionSrc[key] === 'boolean' ? motionSrc[key] : APPEARANCE_DEFAULT.motion[key];
  }
  return {
    radius: Math.round(clamp(src.radius, 0, 24, APPEARANCE_DEFAULT.radius)),
    fontScale: clamp(src.fontScale, 0.85, 1.25, APPEARANCE_DEFAULT.fontScale),
    density: ['compact', 'normal', 'airy'].includes(src.density) ? src.density : APPEARANCE_DEFAULT.density,
    bgDim: clamp(src.bgDim, 0, 0.9, APPEARANCE_DEFAULT.bgDim),
    bgBlur: Math.round(clamp(src.bgBlur, 0, 24, APPEARANCE_DEFAULT.bgBlur)),
    motion,
  };
}

function applyAppearance(theme) {
  const a = appearanceOf(theme);
  const root = document.documentElement.style;
  root.setProperty('--radius', a.radius + 'px');
  root.setProperty('--ui-scale', String(a.fontScale));
  root.setProperty('--ui-inv', String(1 / a.fontScale));
  root.setProperty('--bg-dim', String(a.bgDim));
  root.setProperty('--bg-blur', a.bgBlur + 'px');
  document.body.dataset.density = a.density;
  // выключенные анимации гасим классами, а не JS-таймерами
  document.body.classList.toggle('no-particles', !a.motion.particles);
  document.body.classList.toggle('no-chat-motion', !a.motion.chat);
  document.body.classList.toggle('no-glow', !a.motion.glow);
}

function clearTheme() {
  for (const name of THEME_VARS) document.documentElement.style.removeProperty(name);
  document.body.style.background = '';
  applyThemeCss('');
  applyAppearance(null);
}

function applyThemeCss(css) {
  let style = document.getElementById('theme-custom-css');
  if (!style) {
    style = document.createElement('style');
    style.id = 'theme-custom-css';
    document.head.appendChild(style);
  }
  style.textContent = String(css || '');
}

function applyTheme(theme) {
  if (!theme) {
    clearTheme();
    return true;
  }
  const colors = theme.colors;
  if (!colors || typeof colors !== 'object') return false;
  // Сначала проверяем все девять цветов, потом меняем — полупустая палитра хуже встроенной.
  for (const name of THEME_VARS) {
    const value = colors[name.slice(2)];
    if (typeof value !== 'string' || !THEME_HEX.test(value)) return false;
  }
  const layers = Array.isArray(theme.background) ? theme.background.filter((layer) => typeof layer === 'string') : [];

  THEME_VARS.forEach((name) => document.documentElement.style.setProperty(name, colors[name.slice(2)]));
  document.body.style.background = layers.length ? layers.join(', ') : '';
  // фон темы тоже не должен ездить вместе с высотой страницы
  document.body.style.backgroundAttachment = 'fixed';
  applyThemeCss(theme.css);
  applyAppearance(theme);
  return true;
}

function loadTheme(file, themes) {
  if (!file || !Array.isArray(themes)) return null;
  const found = themes.find((th) => th && th.file === file && !th.broken && th.colors);
  return found
    ? { name: found.name, colors: found.colors, background: found.background || [], css: found.css || '', appearance: appearanceOf(found) }
    : null;
}
