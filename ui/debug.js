const { ipcRenderer } = require('electron');

const logEl = document.getElementById('log');
const infoEl = document.getElementById('info');
const levelEl = document.getElementById('level');
let lines = [];

function stamp(ts) {
  const d = new Date(ts);
  return d.toLocaleTimeString('ru-RU', { hour12: false }) + '.' + String(d.getMilliseconds()).padStart(3, '0');
}

function makeLine(entry) {
  const row = document.createElement('div');
  row.className = 'line';
  const t = document.createElement('span');
  t.className = 't';
  t.textContent = stamp(entry.t);
  const lvl = document.createElement('span');
  lvl.className = 'lvl ' + entry.level;
  lvl.textContent = entry.level;
  const text = document.createElement('span');
  text.textContent = entry.text;
  row.appendChild(t);
  row.appendChild(lvl);
  row.appendChild(text);
  return row;
}

function visible(entry) {
  const filter = levelEl.value;
  return filter === 'all' || entry.level === filter;
}

function render() {
  logEl.textContent = '';
  for (const entry of lines) if (visible(entry)) logEl.appendChild(makeLine(entry));
  logEl.scrollTop = logEl.scrollHeight;
}

function push(entry) {
  lines.push(entry);
  if (visible(entry)) {
    const nearBottom = logEl.scrollHeight - logEl.scrollTop - logEl.clientHeight < 40;
    logEl.appendChild(makeLine(entry));
    if (nearBottom) logEl.scrollTop = logEl.scrollHeight;
  }
}

function showInfo(info) {
  if (!info) return;
  const rows = [
    ['версия', info.version + (info.packaged ? '' : ' · dev')],
    ['канал', info.build && info.build.channel ? info.build.channel : 'dev'],
    ['коммит', info.build && info.build.commit ? info.build.commit.slice(0, 12) : '—'],
    ['League', info.lockfileExists ? 'lockfile найден' : 'lockfile не найден'],
    ['lockfile', info.lockfile || '—'],
    ['профиль', info.summoner ? info.summoner.name + '#' + info.summoner.tag : 'не подключён'],
    ['профиль (уровень)', info.summoner && info.summoner.level ? String(info.summoner.level) : '—'],
    ['фаза', info.phase || '—'],
    ['плагины', String(info.plugins || 0)],
    ['данные', info.userData || '—'],
  ];
  infoEl.textContent = '';
  for (const [label, value] of rows) {
    const div = document.createElement('div');
    div.textContent = label + ': ';
    const b = document.createElement('b');
    b.textContent = value;
    div.appendChild(b);
    infoEl.appendChild(div);
  }
}

async function refresh() {
  lines = (await ipcRenderer.invoke('debug:logs')) || [];
  render();
  showInfo(await ipcRenderer.invoke('debug:info'));
}

ipcRenderer.on('debug:log', (_e, entry) => push(entry));

levelEl.onchange = render;
document.getElementById('refresh').onclick = refresh;
document.getElementById('clear').onclick = async () => {
  await ipcRenderer.invoke('debug:clear');
  lines = [];
  render();
};
document.getElementById('copy').onclick = async () => {
  const text = lines.map((e) => `${stamp(e.t)} ${e.level} ${e.text}`).join('\n');
  try {
    await navigator.clipboard.writeText(text);
    document.getElementById('copy').textContent = 'Скопировано';
    setTimeout(() => { document.getElementById('copy').textContent = 'Копировать'; }, 1200);
  } catch {}
};

refresh();
