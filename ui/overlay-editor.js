const { ipcRenderer } = require('electron');

const stage = document.getElementById('stage');
const canvas = document.getElementById('canvas');
const scene = document.getElementById('scene');
const addWrap = document.getElementById('addWrap');
const addBtn = document.getElementById('addBtn');
const addMenu = document.getElementById('addMenu');
const delBtn = document.getElementById('delBtn');
const opacity = document.getElementById('opacity');
const opacityNum = document.getElementById('opacityNum');
const opacityVal = document.getElementById('opacityVal');
const undoBtn = document.getElementById('undoBtn');
const redoBtn = document.getElementById('redoBtn');

let layout = null;
let catalog = [];
let selection = new Set();
let scale = 1;
let history = [];
let future = [];
let opacityStart = null;
let lastIngame = null;
let moveFrame = 0;

// привязка: включена по умолчанию, состояние помним между запусками
const { snapTargets, nearestSnap } = require('../src/snap');
const gv = document.getElementById('gv');
const gh = document.getElementById('gh');
const snapOn = document.getElementById('snapOn');
const SNAP_PX = 7;
snapOn.checked = localStorage.getItem('overlay:snap') !== 'off';
snapOn.onchange = () => {
  localStorage.setItem('overlay:snap', snapOn.checked ? 'on' : 'off');
  hideGuides();
};

function showGuide(el, value, axis) {
  if (value === null) {
    el.style.display = 'none';
    return;
  }
  el.style.display = 'block';
  if (axis === 'v') el.style.left = Math.round(value * scale) + 'px';
  else el.style.top = Math.round(value * scale) + 'px';
}

function showGuides(vx, hy) {
  showGuide(gv, vx, 'v');
  showGuide(gh, hy, 'h');
}

function hideGuides() {
  showGuides(null, null);
}

// Сдвиг и линия для краёв/центра по одной оси. threshold — в единицах раскладки.
function snapAxis(edges, targets, threshold) {
  const hit = nearestSnap(edges, targets, threshold);
  return hit ? { delta: hit.delta, line: hit.line } : { delta: 0, line: null };
}

function mmss(seconds) {
  const s = Math.max(0, Math.round(Number(seconds) || 0));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

function itemIcon(id) {
  return `https://ddragon.leagueoflegends.com/cdn/16.23.1/img/item/${id}.png`;
}

function fillWidget(el, w) {
  const content = el.querySelector('.content');
  if (!content) return;
  const g = lastIngame;
  const me = g && g.me;
  if (w.id === 'clock') {
    content.innerHTML = `<b>${mmss(g && g.gameTime)}</b>`;
    return;
  }
  if (w.id === 'stats') {
    content.innerHTML = me
      ? `<div><b>${me.kills}/${me.deaths}/${me.assists}</b> · CS ${me.cs} · ур. ${me.level}</div>`
      : '<div class="muted">Статы появятся в игре</div>';
    return;
  }
  if (w.id === 'items') {
    const ids = (me && me.itemIds) || [];
    content.innerHTML = ids.length
      ? `<div class="row">${ids.map((id) => `<img src="${itemIcon(id)}" alt="">`).join('')}</div>`
      : '<div class="muted">Предметы появятся в игре</div>';
    return;
  }
  if (w.id === 'timers') {
    const timers = (g && g.timers) || [];
    content.innerHTML = timers.length
      ? timers.map((t) => `<div class="tm"><span>${t.label}</span><b>${t.value || ''}</b></div>`).join('')
      : '<div class="muted">Таймеры появятся в игре</div>';
    return;
  }
  content.innerHTML = '<div class="muted">Виджет плагина</div>';
}

function updateContents() {
  for (const el of canvas.children) fillWidget(el, layout.widgets.find((w) => w.id === el.dataset.id));
}

function titleOf(id) {
  const found = catalog.find((item) => item.id === id);
  return found ? found.title : id;
}

function selectedWidgets() {
  return [...selection]
    .map((id) => layout.widgets.find((w) => w.id === id))
    .filter(Boolean);
}

function widgetNode(id) {
  return canvas.querySelector(`.ow[data-id="${CSS.escape(id)}"]`);
}

function snapshot() {
  return JSON.stringify(layout);
}

function pushHistory() {
  history.push(snapshot());
  if (history.length > 60) history.shift();
  future = [];
  updateHistory();
}

function updateHistory() {
  undoBtn.disabled = !history.length;
  redoBtn.disabled = !future.length;
}

function fit() {
  const pad = 2;
  scale = Math.min(
    (stage.clientWidth - pad * 2) / layout.w,
    (stage.clientHeight - pad * 2) / layout.h
  );
  scale = Math.max(0.1, scale);
  canvas.style.width = layout.w * scale + 'px';
  canvas.style.height = layout.h * scale + 'px';
  canvas.style.left = Math.max(pad, (stage.clientWidth - layout.w * scale) / 2) + 'px';
  canvas.style.top = Math.max(pad, (stage.clientHeight - layout.h * scale) / 2) + 'px';
}

function pruneSelection() {
  for (const id of [...selection]) {
    if (!layout.widgets.some((w) => w.id === id)) selection.delete(id);
  }
}

function syncSelection() {
  for (const el of canvas.querySelectorAll('.ow')) {
    if (el.dataset && el.dataset.id) el.classList.toggle('sel', selection.has(el.dataset.id));
  }
}

function select(id, additive = false) {
  if (!id) {
    selection.clear();
  } else if (additive) {
    if (selection.has(id)) selection.delete(id);
    else selection.add(id);
  } else {
    selection = new Set([id]);
  }
  syncSelection();
  updateControls();
}

function selectAll() {
  selection = new Set(layout.widgets.map((w) => w.id));
  syncSelection();
  updateControls();
}

function opacityOf(w) {
  return w && w.opacity !== undefined && w.opacity !== null ? w.opacity : 1;
}

function updateControls() {
  const currents = selectedWidgets();
  delBtn.disabled = !currents.length;
  opacity.disabled = !currents.length;
  opacityNum.disabled = !currents.length;
  const pct = currents.length ? Math.round(opacityOf(currents[0]) * 100) : 100;
  opacity.value = String(pct);
  opacityNum.value = String(pct);
  opacityVal.textContent = currents.length
    ? pct + '%' + (currents.length > 1 ? ' · ' + currents.length : '')
    : '100%';
  updateHistory();
}

function render() {
  fit();
  pruneSelection();
  // подсказки-линии живут в холсте всегда, чистим только виджеты
  for (const el of [...canvas.querySelectorAll('.ow')]) el.remove();
  for (const w of layout.widgets) {
    const el = document.createElement('div');
    el.className = 'ow' + (selection.has(w.id) ? ' sel' : '');
    el.style.transform = `translate3d(${w.x * scale}px, ${w.y * scale}px, 0)`;
    el.style.width = w.w * scale + 'px';
    el.style.height = w.h * scale + 'px';
    el.style.opacity = w.opacity === undefined ? '1' : String(w.opacity);
    el.dataset.id = w.id;

    const content = document.createElement('div');
    content.className = 'content';
    el.appendChild(content);
    fillWidget(el, w);

    const label = document.createElement('span');
    label.className = 'lbl';
    label.textContent = titleOf(w.id) + ' · ' + Math.round(opacityOf(w) * 100) + '%';
    el.appendChild(label);

    const grip = document.createElement('span');
    grip.className = 'grip';
    el.appendChild(grip);

    el.addEventListener('pointerdown', (e) => {
      if (e.target === grip) return;
      e.preventDefault();
      const additive = e.ctrlKey || e.metaKey || e.shiftKey;
      if (additive) {
        select(w.id, true);
        if (!selection.has(w.id)) return;
      } else if (!selection.has(w.id)) {
        select(w.id, false);
      }
      pushHistory();
      const starts = selectedWidgets().map((item) => ({ rec: item, x0: item.x, y0: item.y }));
      if (!starts.length) return;
      const primary = starts.find((s) => s.rec.id === w.id) || starts[0];
      const minX = Math.min(...starts.map((s) => s.x0));
      const maxX = Math.max(...starts.map((s) => s.x0 + s.rec.w));
      const minY = Math.min(...starts.map((s) => s.y0));
      const maxY = Math.max(...starts.map((s) => s.y0 + s.rec.h));
      const sx = e.clientX;
      const sy = e.clientY;

      const apply = (dx, dy) => {
        for (const s of starts) {
          s.rec.x = Math.round(s.x0 + dx);
          s.rec.y = Math.round(s.y0 + dy);
          const node = widgetNode(s.rec.id);
          if (node) node.style.transform = `translate3d(${s.rec.x * scale}px, ${s.rec.y * scale}px, 0)`;
        }
      };

      const move = (ev) => {
        let dx = (ev.clientX - sx) / scale;
        let dy = (ev.clientY - sy) / scale;
        dx = Math.max(-minX, Math.min(layout.w - maxX, dx));
        dy = Math.max(-minY, Math.min(layout.h - maxY, dy));
        let nx = primary.x0 + dx;
        let ny = primary.y0 + dy;
        if (snapOn.checked) {
          const { xs, ys } = snapTargets(layout, starts.map((s) => s.rec.id));
          const hx = snapAxis([nx, nx + primary.rec.w / 2, nx + primary.rec.w], xs, SNAP_PX / scale);
          const hy = snapAxis([ny, ny + primary.rec.h / 2, ny + primary.rec.h], ys, SNAP_PX / scale);
          nx += hx.delta;
          ny += hy.delta;
          showGuides(hx.line, hy.line);
        }
        dx = Math.max(-minX, Math.min(layout.w - maxX, nx - primary.x0));
        dy = Math.max(-minY, Math.min(layout.h - maxY, ny - primary.y0));
        if (!moveFrame) {
          moveFrame = requestAnimationFrame(() => {
            apply(dx, dy);
            moveFrame = 0;
          });
        }
      };
      const up = () => {
        hideGuides();
        window.removeEventListener('pointermove', move);
        window.removeEventListener('pointerup', up);
      };
      window.addEventListener('pointermove', move);
      window.addEventListener('pointerup', up);
    });

    grip.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      e.stopPropagation();
      if (!selection.has(w.id)) select(w.id, false);
      pushHistory();
      const sx = e.clientX;
      const sy = e.clientY;
      const ow = w.w;
      const oh = w.h;
      const move = (ev) => {
        let nw = Math.max(20, Math.min(layout.w - w.x, ow + (ev.clientX - sx) / scale));
        let nh = Math.max(16, Math.min(layout.h - w.y, oh + (ev.clientY - sy) / scale));
        if (snapOn.checked) {
          const { xs, ys } = snapTargets(layout, w.id);
          const hx = snapAxis([w.x + nw], xs, SNAP_PX / scale);
          const hy = snapAxis([w.y + nh], ys, SNAP_PX / scale);
          nw += hx.delta;
          nh += hy.delta;
          showGuides(hx.line, hy.line);
        }
        w.w = Math.round(Math.max(20, Math.min(layout.w - w.x, nw)));
        w.h = Math.round(Math.max(16, Math.min(layout.h - w.y, nh)));
        el.style.width = w.w * scale + 'px';
        el.style.height = w.h * scale + 'px';
      };
      const up = () => {
        hideGuides();
        window.removeEventListener('pointermove', move);
        window.removeEventListener('pointerup', up);
      };
      window.addEventListener('pointermove', move);
      window.addEventListener('pointerup', up);
    });

    canvas.appendChild(el);
  }
  updateControls();
}

function fillAdd() {
  const used = new Set(layout.widgets.map((w) => w.id));
  addMenu.innerHTML = '';
  addBtn.disabled = !catalog.length;
  for (const item of catalog) {
    const taken = used.has(item.id);
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.disabled = taken;
    const title = document.createElement('span');
    title.textContent = item.title;
    btn.appendChild(title);
    const src = document.createElement('small');
    src.textContent = taken ? 'уже на холсте' : (item.plugin || '');
    if (src.textContent) btn.appendChild(src);
    btn.addEventListener('click', () => {
      addWidget(item.id);
      addMenu.classList.add('hidden');
    });
    addMenu.appendChild(btn);
  }
}

function addWidget(id) {
  const item = catalog.find((x) => x.id === id);
  if (!item || layout.widgets.some((w) => w.id === id)) return;
  pushHistory();
  const count = layout.widgets.length;
  layout.widgets.push({
    id: item.id,
    x: Math.min(layout.w - item.w, 16 + (count % 5) * 16),
    y: Math.min(layout.h - item.h, 16 + (count % 5) * 16),
    w: item.w,
    h: item.h,
    opacity: 1,
  });
  selection = new Set([item.id]);
  render();
  fillAdd();
}

function removeSelected() {
  if (!selection.size) return;
  pushHistory();
  const ids = new Set(selection);
  layout.widgets = layout.widgets.filter((w) => !ids.has(w.id));
  selection.clear();
  render();
  fillAdd();
}

function undo() {
  if (!history.length) return;
  future.push(snapshot());
  layout = JSON.parse(history.pop());
  selection.clear();
  opacityStart = null;
  render();
  fillAdd();
}

function redo() {
  if (!future.length) return;
  history.push(snapshot());
  layout = JSON.parse(future.pop());
  selection.clear();
  opacityStart = null;
  render();
  fillAdd();
}

function setOpacity(value) {
  const currents = selectedWidgets();
  if (!currents.length) return;
  let pct = Math.round(Number(value));
  if (!Number.isFinite(pct)) return;
  pct = Math.max(20, Math.min(100, pct));
  if (opacityStart === null) opacityStart = snapshot();
  for (const current of currents) {
    current.opacity = pct / 100;
    const el = widgetNode(current.id);
    if (el) {
      el.style.opacity = String(current.opacity);
      const label = el.querySelector('.lbl');
      if (label) label.textContent = titleOf(current.id) + ' · ' + pct + '%';
    }
  }
  // не переписываем поле, в которое сейчас печатают
  if (document.activeElement !== opacity) opacity.value = String(pct);
  if (document.activeElement !== opacityNum) opacityNum.value = String(pct);
  opacityVal.textContent = pct + '%' + (currents.length > 1 ? ' · ' + currents.length : '');
}

function commitOpacity() {
  if (opacityStart === null) return;
  history.push(opacityStart);
  if (history.length > 60) history.shift();
  future = [];
  opacityStart = null;
  updateHistory();
}

opacity.addEventListener('input', () => setOpacity(opacity.value));
opacity.addEventListener('change', commitOpacity);
opacityNum.addEventListener('input', () => {
  if (opacityNum.value !== '') setOpacity(opacityNum.value);
});
opacityNum.addEventListener('change', () => {
  if (opacityNum.value === '') {
    updateControls();
    return;
  }
  setOpacity(opacityNum.value);
  commitOpacity();
  updateControls();
});

addBtn.onclick = () => addMenu.classList.toggle('hidden');
document.addEventListener('pointerdown', (e) => {
  if (!addWrap.contains(e.target)) addMenu.classList.add('hidden');
}, true);
delBtn.onclick = removeSelected;
undoBtn.onclick = undo;
redoBtn.onclick = redo;
document.getElementById('saveBtn').onclick = async () => {
  const res = await ipcRenderer.invoke('overlay:layoutSave', {
    replace: true,
    w: layout.w,
    h: layout.h,
    widgets: layout.widgets.map((w) => ({ id: w.id, x: w.x, y: w.y, w: w.w, h: w.h, opacity: w.opacity })),
  }).catch(() => null);
  if (res && res.ok && res.layout) layout = res.layout;
  await ipcRenderer.invoke('overlay:editorClose');
};
document.getElementById('cancelBtn').onclick = () => ipcRenderer.invoke('overlay:editorClose');

canvas.addEventListener('pointerdown', (e) => {
  if (e.target === canvas) select(null);
});

document.addEventListener('keydown', (e) => {
  const typing = e.target instanceof HTMLInputElement || e.target instanceof HTMLSelectElement;
  if (e.key === 'Escape') ipcRenderer.invoke('overlay:editorClose');
  else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') {
    e.preventDefault();
    if (e.shiftKey) redo();
    else undo();
  } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'y') {
    e.preventDefault();
    redo();
  } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'a' && !typing) {
    e.preventDefault();
    selectAll();
  } else if ((e.key === 'Delete' || e.key === 'Backspace') && selection.size && !typing) {
    e.preventDefault();
    removeSelected();
  }
});

window.addEventListener('resize', render);

(async () => {
  const data = await ipcRenderer.invoke('overlay:editorData');
  layout = data.layout;
  catalog = data.catalog || [];
  lastIngame = data.ingame || null;
  if (data.bg) {
    scene.style.backgroundImage = `url("${data.bg}")`;
    scene.style.backgroundSize = 'contain';
    scene.style.backgroundRepeat = 'no-repeat';
  }
  fillAdd();
  render();
})();

ipcRenderer.on('overlay:state', (_e, s) => {
  lastIngame = s && s.ingame ? s.ingame : null;
  updateContents();
});
