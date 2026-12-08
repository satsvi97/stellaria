const { ipcRenderer } = require('electron');

const stage = document.getElementById('stage');
const canvas = document.getElementById('canvas');
const scene = document.getElementById('scene');
const addSel = document.getElementById('addSel');
const addBtn = document.getElementById('addBtn');
const delBtn = document.getElementById('delBtn');
const opacity = document.getElementById('opacity');
const opacityVal = document.getElementById('opacityVal');
const undoBtn = document.getElementById('undoBtn');
const redoBtn = document.getElementById('redoBtn');

let layout = null;
let catalog = [];
let selected = null;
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

function select(id) {
  selected = id;
  for (const el of canvas.children) {
    if (el.dataset && el.dataset.id) el.classList.toggle('sel', el.dataset.id === id);
  }
  updateControls();
}

function updateControls() {
  delBtn.disabled = !selected;
  const current = layout.widgets.find((w) => w.id === selected);
  opacity.disabled = !current;
  opacity.value = String(Math.round(((current && current.opacity !== undefined ? current.opacity : 1) * 100)));
  opacityVal.textContent = opacity.value + '%';
  updateHistory();
}

function render() {
  fit();
  // подсказки-линии живут в холсте всегда, чистим только виджеты
  for (const el of [...canvas.querySelectorAll('.ow')]) el.remove();
  for (const w of layout.widgets) {
    const el = document.createElement('div');
    el.className = 'ow' + (w.id === selected ? ' sel' : '');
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
    label.textContent = titleOf(w.id) + ' · ' + Math.round((w.opacity === undefined ? 1 : w.opacity) * 100) + '%';
    el.appendChild(label);

    const grip = document.createElement('span');
    grip.className = 'grip';
    el.appendChild(grip);

    el.addEventListener('pointerdown', (e) => {
      if (e.target === grip) return;
      e.preventDefault();
      select(w.id);
      pushHistory();
      const sx = e.clientX;
      const sy = e.clientY;
      const ox = w.x;
      const oy = w.y;
      const move = (ev) => {
        let nx = Math.max(0, Math.min(layout.w - w.w, ox + (ev.clientX - sx) / scale));
        let ny = Math.max(0, Math.min(layout.h - w.h, oy + (ev.clientY - sy) / scale));
        if (snapOn.checked) {
          const { xs, ys } = snapTargets(layout, w.id);
          const hx = snapAxis([nx, nx + w.w / 2, nx + w.w], xs, SNAP_PX / scale);
          const hy = snapAxis([ny, ny + w.h / 2, ny + w.h], ys, SNAP_PX / scale);
          nx += hx.delta;
          ny += hy.delta;
          showGuides(hx.line, hy.line);
        }
        w.x = Math.round(Math.max(0, Math.min(layout.w - w.w, nx)));
        w.y = Math.round(Math.max(0, Math.min(layout.h - w.h, ny)));
        if (!moveFrame) {
          moveFrame = requestAnimationFrame(() => {
            el.style.transform = `translate3d(${w.x * scale}px, ${w.y * scale}px, 0)`;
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
      select(w.id);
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
  const available = catalog.filter((item) => !used.has(item.id));
  addSel.textContent = '';
  for (const item of available) {
    const option = document.createElement('option');
    option.value = item.id;
    option.textContent = item.title;
    addSel.appendChild(option);
  }
  addBtn.disabled = !available.length;
}

function addWidget() {
  const item = catalog.find((x) => x.id === addSel.value);
  if (!item) return;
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
  selected = item.id;
  render();
  fillAdd();
}

function removeWidget() {
  if (!selected) return;
  pushHistory();
  layout.widgets = layout.widgets.filter((w) => w.id !== selected);
  selected = null;
  render();
  fillAdd();
}

function undo() {
  if (!history.length) return;
  future.push(snapshot());
  layout = JSON.parse(history.pop());
  selected = null;
  render();
  fillAdd();
}

function redo() {
  if (!future.length) return;
  history.push(snapshot());
  layout = JSON.parse(future.pop());
  selected = null;
  render();
  fillAdd();
}

function setOpacity(value) {
  const current = layout.widgets.find((w) => w.id === selected);
  if (!current) return;
  if (opacityStart === null) opacityStart = snapshot();
  current.opacity = Math.max(0.2, Math.min(1, value / 100));
  opacityVal.textContent = Math.round(current.opacity * 100) + '%';
  const el = canvas.querySelector(`.ow[data-id="${CSS.escape(current.id)}"]`);
  if (el) {
    el.style.opacity = String(current.opacity);
    const label = el.querySelector('.lbl');
    if (label) label.textContent = titleOf(current.id) + ' · ' + Math.round(current.opacity * 100) + '%';
  }
}

opacity.addEventListener('input', () => setOpacity(Number(opacity.value)));
opacity.addEventListener('change', () => {
  if (opacityStart !== null) {
    history.push(opacityStart);
    if (history.length > 60) history.shift();
    future = [];
    opacityStart = null;
    updateHistory();
  }
});

addBtn.onclick = addWidget;
delBtn.onclick = removeWidget;
undoBtn.onclick = undo;
redoBtn.onclick = redo;
document.getElementById('saveBtn').onclick = async () => {
  const res = await ipcRenderer.invoke('overlay:layoutSave', {
    w: layout.w,
    h: layout.h,
    widgets: layout.widgets.map((w) => ({ id: w.id, x: w.x, y: w.y, w: w.w, h: w.h, opacity: w.opacity })),
  }).catch(() => null);
  if (res && res.ok && res.layout) layout = res.layout;
  await ipcRenderer.invoke('overlay:editorClose');
};
document.getElementById('cancelBtn').onclick = () => ipcRenderer.invoke('overlay:editorClose');

canvas.addEventListener('pointerdown', (e) => {
  if (e.target === canvas) {
    selected = null;
    render();
  }
});

document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') ipcRenderer.invoke('overlay:editorClose');
  else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') {
    e.preventDefault();
    if (e.shiftKey) redo();
    else undo();
  } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'y') {
    e.preventDefault();
    redo();
  } else if ((e.key === 'Delete' || e.key === 'Backspace') && selected) {
    e.preventDefault();
    removeWidget();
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
