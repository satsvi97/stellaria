const { ipcRenderer } = require('electron');

const $ = (id) => document.getElementById(id);

function mmss(seconds) {
  const s = Math.max(0, Math.round(seconds));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

function render(ingame) {
  const root = $('root');
  const idle = $('idle');
  if (!ingame) {
    root.classList.add('hidden');
    idle.classList.remove('hidden');
    return;
  }
  root.classList.remove('hidden');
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
    const value = t.spawnAt == null ? '—' : t.state === 'dead' ? mmss(t.spawnAt - ingame.gameTime) : mmss(t.spawnAt);
    div.innerHTML = `<span class="label">${t.label}</span><span class="value">${value}</span>`;
    timers.appendChild(div);
  }
}

ipcRenderer.on('state', (_e, s) => render(s.ingame));
ipcRenderer.invoke('state:get').then((s) => render(s.ingame));
