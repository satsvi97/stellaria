// Тема ложится на CSS-переменные из theme.css: применяется целиком или никак.
const THEME_VARS = ['--bg', '--panel', '--panel-2', '--line', '--pink', '--teal', '--gold', '--text', '--muted'];
const THEME_HEX = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i;

function clearTheme() {
  for (const name of THEME_VARS) document.documentElement.style.removeProperty(name);
  document.body.style.background = '';
  applyThemeCss('');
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
  applyThemeCss(theme.css);
  return true;
}

function loadTheme(file, themes) {
  if (!file || !Array.isArray(themes)) return null;
  const found = themes.find((th) => th && th.file === file && !th.broken && th.colors);
  return found ? { name: found.name, colors: found.colors, background: found.background || [], css: found.css || '' } : null;
}
