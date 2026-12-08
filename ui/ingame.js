const { ipcRenderer } = require('electron');
const { timerText } = require('../src/timers');
const { clampWidget, upsertWidget } = require('../src/overlay-layout');

const $ = (id) => document.getElementById(id);
const WIDGET_IDS = ['clock', 'stats', 'items', 'timers'];

let layout = { w: 0, h: 0, widgets: [] };
let lastState = {};
// iframe живут до выключения плагина: блоки не пересобираются на каждом обновлении state
const pluginFrames = new Map();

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

// ——— виджеты плагинов: песочница без allow-same-origin, данные только через postMessage
const WIDGET_ID = /^[a-z0-9-]{1,32}$/;

function clampSize(value, min, max, fallback) {
  // null/строка/NaN из чужого манифеста — это «не задано», а не ноль
  if (typeof value !== 'number' || !Number.isFinite(value)) return fallback;
  return Math.min(max, Math.max(min, Math.round(value)));
}

// Каталог Data Dragon и прочий state виджетам не нужен — шлём только игровые данные.
function pluginPayload() {
  const s = lastState || {};
  return {
    summoner: s.summoner || null,
    champSelect: s.champSelect || null,
    ingame: s.ingame || null,
    plugins: pluginWidgetsFromState(),
    overlayLayout: s.overlayLayout || null,
  };
}

function pluginWidgetsFromState() {
  const s = lastState || {};
  return Array.isArray(s.plugins) ? s.plugins : [];
}

// overlay-виджеты: дедуп по id внутри плагина, мусорные id пропускаем
function pluginOverlayItems() {
  const items = [];
  for (const p of pluginWidgetsFromState()) {
    if (!p || typeof p.id !== 'string') continue;
    const seen = new Set();
    for (const w of p.overlay || []) {
      if (!w || typeof w.id !== 'string' || !WIDGET_ID.test(w.id) || seen.has(w.id)) continue;
      seen.add(w.id);
      items.push({ key: p.id + ':' + w.id, plugin: p, widget: w });
    }
  }
  return items;
}

function pluginFileUrl(id, entry) {
  return 'plugin-file://' + id + '/' + String(entry).split('/').map(encodeURIComponent).join('/');
}

function postPluginState(frame) {
  const win = frame && frame.contentWindow;
  if (!win) return;
  try {
    win.postMessage({ type: 'state', state: pluginPayload() }, '*');
  } catch (err) {
    // лог один раз: опрос иначе засыпал бы консоль одинаковой ошибкой
    if (!postPluginState.warned) {
      postPluginState.warned = true;
      console.error('[plugins] state не ушёл в виджет:', err && err.message);
    }
  }
}

// Нет записи в раскладке — берём размеры из манифеста (зажав их) и ставим в правый нижний угол.
function defaultPluginRect(widget) {
  const w = clampSize(widget.w, 40, 1280, 240);
  const h = clampSize(widget.h, 30, 800, 90);
  const canvasW = Number(layout.w) || 0;
  const canvasH = Number(layout.h) || 0;
  return { x: Math.max(0, canvasW - w - 16), y: Math.max(0, canvasH - h - 16), w, h };
}

// Отпечаток overlay-виджета из манифеста: заголовок и размеры правятся на месте,
// смена entry или версии плагина — другой документ, такую карточку собираем заново.
function overlaySig(widget, version) {
  return [widget.title || '', widget.w, widget.h, widget.entry || '', version || ''].join('|');
}

function createPluginBlock(item) {
  const block = document.createElement('div');
  block.className = 'widget plugin-widget' + (item.widget.interactive === true ? ' interactive' : '');
  block.id = item.key;
  block.dataset.widget = item.key;

  const frame = document.createElement('iframe');
  frame.className = 'plugin-frame';
  frame.setAttribute('sandbox', 'allow-scripts');
  frame.title = item.widget.title || '';
  frame.addEventListener('load', () => postPluginState(frame));
  frame.src = pluginFileUrl(item.plugin.id, item.widget.entry);
  block.appendChild(frame);

  $('pluginWidgets').appendChild(block);
  const entry = {
    block,
    frame,
    sig: overlaySig(item.widget, item.plugin.version),
    version: item.plugin.version || '',
    entry: typeof item.widget.entry === 'string' ? item.widget.entry : '',
  };
  pluginFrames.set(item.key, entry);
  return entry;
}

function renderPluginWidgets(byId) {
  const want = pluginOverlayItems();
  const keys = new Set(want.map((w) => w.key));
  for (const [key, entry] of pluginFrames) {
    if (keys.has(key)) continue;
    // выключенный или удалённый плагин не оставляет iframe в DOM
    entry.block.remove();
    pluginFrames.delete(key);
  }
  for (const item of want) {
    const entryPath = typeof item.widget.entry === 'string' ? item.widget.entry : '';
    const version = item.plugin.version || '';
    let entry = pluginFrames.get(item.key);
    // Обновили плагин: по тем же URL теперь другие файлы, iframe надо пересоздать.
    if (entry && (entry.entry !== entryPath || entry.version !== version)) {
      entry.block.remove();
      pluginFrames.delete(item.key);
      entry = null;
    }
    if (!entry) entry = createPluginBlock(item);

    const sig = overlaySig(item.widget, version);
    if (entry.sig !== sig) {
      // манифест поменялся: заголовок и размер из манифеста, iframe живёт дальше
      entry.sig = sig;
      entry.entry = entryPath;
      entry.frame.title = item.widget.title || '';
      const current = byId.get(item.key);
      if (current) {
        const w = clampSize(item.widget.w, 40, 1280, current.w);
        const h = clampSize(item.widget.h, 30, 800, current.h);
        if (w !== current.w || h !== current.h) {
          layout = upsertWidget(layout, { id: item.key, x: current.x, y: current.y, w, h });
          byId.set(item.key, layout.widgets.find((x) => x.id === item.key));
          // иначе следующий опрос принесёт старый размер из сохранённой раскладки
          saveLayout();
        }
      }
    }

    if (!byId.has(item.key)) {
      layout = upsertWidget(layout, { id: item.key, ...defaultPluginRect(item.widget) });
      byId.set(item.key, layout.widgets.find((w) => w.id === item.key));
    }
    const rect = byId.get(item.key) || defaultPluginRect(item.widget);
    entry.block.style.left = `${rect.x}px`;
    entry.block.style.top = `${rect.y}px`;
    entry.block.style.width = `${rect.w}px`;
    entry.block.style.height = `${rect.h}px`;
    entry.block.style.opacity = rect.opacity === undefined || rect.opacity === null ? '' : String(rect.opacity);
    postPluginState(entry.frame);
  }
}

// Расставляет блоки по x/y/w/h из раскладки; наличие виджета в ней — единственный
// источник правды о видимости.
function renderWidgets(nextLayout, s) {
  // блок под курсором не дёргаем, пока его тащат; раскладку не подменяем — в ней может
  // лежать ещё не сохранённая запись перетаскиваемого виджета плагина
  if (drag) {
    lastState = s || lastState;
    return;
  }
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
    el.style.opacity = w.opacity === undefined || w.opacity === null ? '' : String(w.opacity);
  }
  renderPluginWidgets(byId);
  renderContent(lastState.ingame);
}

ipcRenderer.on('state', (_e, s) => renderWidgets(s.overlayLayout, s));
ipcRenderer.on('overlayLayout', (_e, l) => renderWidgets(l, lastState));
ipcRenderer.invoke('state:get').then((s) => renderWidgets(s.overlayLayout, s));

// ——— режим раскладки: перетаскивание виджетов мышью

window.overlayEdit = false;
let drag = null;
let overlayMovable = false;
let hot = false;

// Оверлей обычно пропускает клики в игру. Над виджетом с кнопками временно
// включаем мышь: под курсором он становится обычным окном, остальное — сквозное.
function setHot(value) {
  const next = Boolean(value);
  if (next === hot) return;
  hot = next;
  ipcRenderer.invoke('overlay:interactive', hot);
}

document.addEventListener('mousemove', (e) => {
  if (window.overlayEdit || overlayMovable) {
    setHot(false);
    return;
  }
  const el = document.elementFromPoint(e.clientX, e.clientY);
  setHot(Boolean(el && el.closest && el.closest('.plugin-widget.interactive, .overlay-tool')));
});
document.addEventListener('mouseleave', () => setHot(false));

function widgetRecord(id) {
  const list = layout.widgets || [];
  return list.find((w) => w && w.id === id) || null;
}

function setEditMode(on) {
  window.overlayEdit = Boolean(on);
  if (window.overlayEdit) setHot(false);
  document.body.classList.toggle('edit-mode', window.overlayEdit);
  if (!window.overlayEdit) {
    endDrag(false);
    for (const grip of document.querySelectorAll('.resize-grip')) grip.remove();
    renderWidgets(layout, lastState);
    return;
  }
  renderContent(lastState.ingame);
  if (window.overlayEdit) setTimeout(addResizeGrips, 50);
}

function addResizeGrips() {
  if (!window.overlayEdit) return;
  for (const el of document.querySelectorAll('.widget')) {
    if (!el.id || el.classList.contains('hidden')) continue;
    if (el.querySelector('.resize-grip')) continue;
    const grip = document.createElement('div');
    grip.className = 'resize-grip';
    grip.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      e.stopPropagation();
      const rec = widgetRecord(el.id);
      if (!rec) return;
      const sx = e.clientX;
      const sy = e.clientY;
      const sw = rec.w;
      const sh = rec.h;
      const move = (ev) => {
        rec.w = Math.max(20, Math.round(sw + (ev.clientX - sx)));
        rec.h = Math.max(16, Math.round(sh + (ev.clientY - sy)));
        el.style.width = rec.w + 'px';
        el.style.height = rec.h + 'px';
      };
      const up = () => {
        window.removeEventListener('pointermove', move);
        window.removeEventListener('pointerup', up);
        saveLayout();
      };
      window.addEventListener('pointermove', move);
      window.addEventListener('pointerup', up);
    });
    el.appendChild(grip);
  }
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
  if (!el || !el.id) return;
  if (WIDGET_IDS.indexOf(el.id) === -1 && !el.classList.contains('plugin-widget')) return;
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

$('editDone').onclick = () => ipcRenderer.invoke('overlay:editMode', false);
$('editPin').onclick = () => ipcRenderer.invoke('overlay:pin');
$('overlayTool').onclick = () => ipcRenderer.invoke('overlay:editorOpen');

ipcRenderer.on('overlayEdit', (_e, on) => setEditMode(on));
ipcRenderer.on('overlayMovable', (_e, on) => {
  overlayMovable = Boolean(on);
  document.body.classList.toggle('movable', overlayMovable);
  if (overlayMovable) setHot(false);
});
