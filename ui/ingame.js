const { ipcRenderer } = require('electron');
const { timerText } = require('../src/timers');
const { clampWidget } = require('../src/overlay-layout');

const $ = (id) => document.getElementById(id);
const WIDGET_IDS = ['clock', 'stats', 'items', 'timers'];

let layout = { w: 0, h: 0, widgets: [] };
let lastState = {};

function mmss(seconds) {
  const s = Math.max(0, Math.round(seconds));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

function renderContent(ingame) {
  const canvas = $('canvas');
  const idle = $('idle');
  if (!ingame) {
    canvas.classList.add('hidden');
    idle.classList.remove('hidden');
    return;
  }
  canvas.classList.remove('hidden');
  idle.classList.add('hidden');

  $('clock').textContent = mmss(ingame.gameTime);

  const me = ingame.me;
  $('stats').innerHTML = me
    ? `<b>${me.kills}/${me.deaths}/${me.assists}</b> · CS ${me.cs} · ур. ${me.level}`
    : '<span class="muted">состав не получен</span>';

  const items = $('items');
  items.innerHTML = '';
  for (const id of (me && me.itemIds) || []) {
    if (!id) continue;
    const img = document.createElement('img');
    img.src = `https://ddragon.leagueoflegends.com/cdn/img/item/${id}.png`;
    img.onerror = () => img.remove();
    items.appendChild(img);
  }

  const timers = $('timers');
  timers.innerHTML = '';
  for (const t of ingame.timers || []) {
    const div = document.createElement('div');
    div.className = `timer ${t.state}`;
    const value = timerText(t, ingame.gameTime);
    div.innerHTML = `<span class="label">${t.label}</span><span class="value">${value}</span>`;
    timers.appendChild(div);
  }
}

// Расставляет блоки по x/y/w/h из раскладки; наличие виджета в ней — единственный
// источник правды о видимости.
function renderWidgets(nextLayout, s) {
  layout = nextLayout || layout;
  lastState = s || lastState;
  const byId = new Map();
  for (const raw of layout.widgets || []) {
    if (!raw || raw.id === undefined) continue;
    byId.set(raw.id, Number.isFinite(layout.w) && Number.isFinite(layout.h) ? clampWidget(raw, layout) : raw);
  }
  for (const id of WIDGET_IDS) {
    const el = $(id);
    const w = byId.get(id);
    if (!w) {
      el.classList.add('hidden');
      continue;
    }
    el.classList.remove('hidden');
    el.style.left = `${w.x}px`;
    el.style.top = `${w.y}px`;
    el.style.width = `${w.w}px`;
    el.style.height = `${w.h}px`;
  }
  renderContent(lastState.ingame);
}

ipcRenderer.on('state', (_e, s) => renderWidgets(s.overlayLayout, s));
ipcRenderer.on('overlayLayout', (_e, l) => renderWidgets(l, lastState));
ipcRenderer.invoke('state:get').then((s) => renderWidgets(s.overlayLayout, s));
