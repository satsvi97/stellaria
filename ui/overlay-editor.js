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
  canvas.textContent = '';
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
        w.x = Math.round(Math.max(0, Math.min(layout.w - w.w, ox + (ev.clientX - sx) / scale)));
        w.y = Math.round(Math.max(0, Math.min(layout.h - w.h, oy + (ev.clientY - sy) / scale)));
        if (!moveFrame) {
          moveFrame = requestAnimationFrame(() => {
            el.style.transform = `translate3d(${w.x * scale}px, ${w.y * scale}px, 0)`;
            moveFrame = 0;
          });
        }
      };
      const up = () => {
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
        w.w = Math.round(Math.max(20, Math.min(layout.w - w.x, ow + (ev.clientX - sx) / scale)));
        w.h = Math.round(Math.max(16, Math.min(layout.h - w.y, oh + (ev.clientY - sy) / scale)));
        el.style.width = w.w * scale + 'px';
        el.style.height = w.h * scale + 'px';
      };
      const up = () => {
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
