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
    // в режиме раскладки двигать надо даже вне матча — показываем пустые блоки
    canvas.classList.toggle('hidden', !window.overlayEdit);
    idle.classList.toggle('hidden', Boolean(window.overlayEdit));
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
  if (drag) return; // блок под курсором не дёргаем, пока его тащат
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

// ——— режим раскладки: перетаскивание виджетов мышью

window.overlayEdit = false;
let drag = null;

function widgetRecord(id) {
  const list = layout.widgets || [];
  return list.find((w) => w && w.id === id) || null;
}

function setEditMode(on) {
  window.overlayEdit = Boolean(on);
  document.body.classList.toggle('edit-mode', window.overlayEdit);
  if (!window.overlayEdit) {
    endDrag(false);
    renderWidgets(layout, lastState);
    return;
  }
  renderContent(lastState.ingame);
}

function saveLayout() {
  if (!Number.isFinite(layout.w) || !Number.isFinite(layout.h)) return;
  ipcRenderer.invoke('overlay:layoutSave', { w: layout.w, h: layout.h, widgets: layout.widgets }).then((res) => {
    if (res && res.ok && res.layout) layout = res.layout;
  });
}

// Один выход из перетаскивания: мышь отпустили (save), отменили или окно потеряло фокус.
function endDrag(save) {
  if (!drag) return;
  const { el, id, x, y } = drag;
  drag = null;
  el.classList.remove('dragging');
  if (!save || x === undefined) return; // не сдвинули или отменили — сохранять нечего
  layout = { ...layout, widgets: (layout.widgets || []).map((w) => (w && w.id === id ? { ...w, x, y } : w)) };
  el.style.left = `${x}px`;
  el.style.top = `${y}px`;
  saveLayout();
}

document.addEventListener('pointerdown', (e) => {
  if (!window.overlayEdit) return;
  const el = e.target && e.target.closest ? e.target.closest('.widget') : null;
  if (!el || WIDGET_IDS.indexOf(el.id) === -1) return;
  const record = widgetRecord(el.id);
  if (!record) return;
  e.preventDefault();
  endDrag(false); // класс с прошлого блока не остаётся
  drag = {
    el,
    id: el.id,
    startX: e.clientX,
    startY: e.clientY,
    baseX: Number(record.x) || 0,
    baseY: Number(record.y) || 0,
  };
  el.classList.add('dragging');
  if (el.setPointerCapture) el.setPointerCapture(e.pointerId);
});

document.addEventListener('pointermove', (e) => {
  if (!drag) return;
  const record = widgetRecord(drag.id);
  if (!record) return;
  const next = clampWidget(
    { ...record, x: drag.baseX + (e.clientX - drag.startX), y: drag.baseY + (e.clientY - drag.startY) },
    layout
  );
  drag.el.style.left = `${next.x}px`;
  drag.el.style.top = `${next.y}px`;
  drag.x = next.x;
  drag.y = next.y;
});

document.addEventListener('pointerup', () => endDrag(true));
document.addEventListener('pointercancel', () => endDrag(false));
window.addEventListener('blur', () => endDrag(false));

document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && window.overlayEdit) ipcRenderer.invoke('overlay:editMode', false);
});

ipcRenderer.on('overlayEdit', (_e, on) => setEditMode(on));
