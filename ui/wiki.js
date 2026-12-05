// ——— вики: чемпионы, предметы, руны, тактика
const wikiState = { tab: 'champions', data: {}, loaded: {} };

function dd(path) {
  return 'https://ddragon.leagueoflegends.com/cdn/' + (state.catalog.patch || '16.23.1') + path;
}

function cleanHtml(text) {
  return String(text || '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
}

function wikiSetTab(tab) {
  wikiState.tab = tab;
  for (const b of document.querySelectorAll('.wiki-tabs button')) {
    b.classList.toggle('active', b.dataset.tab === tab);
  }
  $('wikiSearch').value = '';
  $('wikiDetail').innerHTML = '<div class="wiki-empty">Выбери слева</div>';
  renderWikiList('');
}

function wikiListChampions(query) {
  const q = (query || '').toLowerCase();
  return (state.catalog.champions || [])
    .filter((c) => !q || c.name.toLowerCase().includes(q) || c.alias.toLowerCase().includes(q))
    .map((c) => ({ key: c.alias, name: c.name, img: dd('/img/champion/' + c.alias + '.png') }));
}

function wikiListItems(query) {
  const q = (query || '').toLowerCase();
  const items = state.catalog.items || {};
  return Object.entries(items)
    .filter(([id, it]) => it && it.name && it.gold && it.gold.total > 0)
    .filter(([id, it]) => !q || it.name.toLowerCase().includes(q))
    .sort((a, b) => a[1].name.localeCompare(b[1].name, 'ru'))
    .map(([id, it]) => ({ key: id, name: it.name, img: dd('/img/item/' + (it.image && it.image.full ? it.image.full : id + '.png')) }));
}

function wikiListRunes(query) {
  const q = (query || '').toLowerCase();
  return (wikiState.data.runes || [])
    .filter((r) => !q || r.name.toLowerCase().includes(q))
    .map((r) => ({ key: String(r.id), name: r.name, img: 'https://raw.communitydragon.org/latest/plugins/rcp-be-lol-game-data/global/default' + String(r.icon).toLowerCase() }));
}

function wikiListTactics(query) {
  const q = (query || '').toLowerCase();
  return Object.keys(wikiState.data.counters || {})
    .filter((n) => !q || n.toLowerCase().includes(q))
    .map((n) => ({ key: n, name: n, img: state.catalog.champions.find((c) => c.name === n) ? dd('/img/champion/' + state.catalog.champions.find((c) => c.name === n).alias + '.png') : '' }));
}

function renderWikiList(query) {
  const box = $('wikiList');
  const map = { champions: wikiListChampions, items: wikiListItems, runes: wikiListRunes, tactics: wikiListTactics };
  const list = (map[wikiState.tab] || (() => []))(query).slice(0, 400);
  box.innerHTML = list.map((x) => `
    <button class="wiki-item" data-key="${x.key}" data-name="${x.name}">
      ${x.img ? `<img src="${x.img}" alt="">` : '<span class="wiki-dot">✦</span>'}
      <span>${x.name}</span>
    </button>`).join('') || '<div class="wiki-empty">Ничего не найдено</div>';
  for (const b of box.querySelectorAll('.wiki-item')) {
    b.onclick = () => {
      for (const o of box.querySelectorAll('.wiki-item')) o.classList.toggle('active', o === b);
      openWikiEntry(b.dataset.key, b.dataset.name);
    };
  }
}

async function openWikiEntry(key, name) {
  if (wikiState.tab === 'champions') return wikiChampion(key);
  if (wikiState.tab === 'items') return wikiItem(key);
  if (wikiState.tab === 'runes') return wikiRune(key);
  return wikiTactic(name);
}

function wikiStat(label, value) {
  if (value === undefined || value === null) return '';
  return `<div class="wiki-stat"><b>${value}</b><span>${label}</span></div>`;
}

async function wikiChampion(alias) {
  const box = $('wikiDetail');
  box.innerHTML = '<div class="wiki-empty">Загружаю…</div>';
  const res = await ipcRenderer.invoke('wiki:champion', alias);
  if (!res.ok || !res.champion) {
    box.innerHTML = '<div class="wiki-empty">Не удалось загрузить</div>';
    return;
  }
  const c = res.champion;
  const splash = 'https://ddragon.leagueoflegends.com/cdn/img/champion/splash/' + c.id + '_0.jpg';
  const spells = c.spells.map((s, i) => `
    <div class="wiki-card spell">
      <img src="${dd('/img/spell/' + s.image)}" alt="">
      <div class="grow">
        <div class="wiki-card-name">${['Q', 'W', 'E', 'R'][i] || ''} · ${s.name}</div>
        <div class="wiki-meta">КД ${(s.cooldown || []).join(' / ')} · стоимость ${(s.cost || []).join(' / ')}</div>
        <div class="wiki-text">${s.description}</div>
      </div>
    </div>`).join('');
  const tips = (arr) => arr.length ? `<div class="wiki-tips">${arr.map((t) => `<div class="wiki-tip">${t}</div>`).join('')}</div>` : '<div class="wiki-text">—</div>';

  box.innerHTML = `
    <div class="wiki-hero" style="background-image:url('${splash}')">
      <div class="wiki-hero-fade">
        <img class="wiki-hero-icon" src="${dd('/img/champion/' + c.id + '.png')}" alt="">
        <div>
          <div class="wiki-name">${c.name}</div>
          <div class="wiki-sub">${c.title} · ${(c.tags || []).join(', ')}</div>
        </div>
      </div>
    </div>
    <div class="wiki-stats">
      ${wikiStat('здоровье', c.stats.hp)}
      ${wikiStat('атака', c.stats.attackdamage)}
      ${wikiStat('броня', c.stats.armor)}
      ${wikiStat('скорость', c.stats.movespeed)}
    </div>
    <div class="wiki-section">Пассивка</div>
    <div class="wiki-card spell">
      <img src="${dd('/img/passive/' + c.passive.image)}" alt="">
      <div class="grow">
        <div class="wiki-card-name">${c.passive.name}</div>
        <div class="wiki-text">${c.passive.description}</div>
      </div>
    </div>
    <div class="wiki-section">Способности</div>
    ${spells}
    <div class="wiki-section">Советы за него</div>
    ${tips(c.allytips)}
    <div class="wiki-section">Как играть против</div>
    ${tips(c.enemytips)}
    <div class="wiki-section">Лор</div>
    <div class="wiki-text">${c.lore}</div>`;
}

function wikiItem(id) {
  const it = (state.catalog.items || {})[String(id)];
  const box = $('wikiDetail');
  if (!it) return;
  const tags = (it.tags || []).map((t) => `<span class="wiki-tag">${t}</span>`).join('');
  box.innerHTML = `
    <div class="wiki-item-hero">
      <img src="${dd('/img/item/' + (it.image && it.image.full ? it.image.full : id + '.png'))}" alt="">
      <div>
        <div class="wiki-name">${it.name}</div>
        <div class="wiki-sub">${it.gold && it.gold.total ? it.gold.total + ' золота' : ''}</div>
      </div>
    </div>
    <div class="wiki-tags">${tags}</div>
    <div class="wiki-section">Описание</div>
    <div class="wiki-text">${cleanHtml(it.description) || cleanHtml(it.plaintext) || '—'}</div>`;
}

function wikiRune(id) {
  const r = (wikiState.data.runes || []).find((x) => String(x.id) === String(id));
  const box = $('wikiDetail');
  if (!r) return;
  box.innerHTML = `
    <div class="wiki-item-hero">
      <img src="https://raw.communitydragon.org/latest/plugins/rcp-be-lol-game-data/global/default${String(r.icon).toLowerCase()}" alt="">
      <div><div class="wiki-name">${r.name}</div><div class="wiki-sub">руна</div></div>
    </div>
    <div class="wiki-section">Что делает</div>
    <div class="wiki-text">${cleanHtml(r.desc) || cleanHtml(r.long) || '—'}</div>`;
}

function wikiTactic(name) {
  const text = (wikiState.data.counters || {})[name] || '';
  const champ = state.catalog.champions.find((c) => c.name === name);
  const box = $('wikiDetail');
  box.innerHTML = `
    <div class="wiki-item-hero">
      ${champ ? `<img src="${dd('/img/champion/' + champ.alias + '.png')}" alt="">` : ''}
      <div><div class="wiki-name">${name}</div><div class="wiki-sub">как стоять против</div></div>
    </div>
    <div class="wiki-section">Совет</div>
    <div class="wiki-text">${text || 'Пока нет совета по этому чемпиону.'}</div>`;
}

async function ensureWikiData(tab) {
  if (tab === 'runes' && !wikiState.loaded.runes) {
    const res = await ipcRenderer.invoke('wiki:runes');
    wikiState.data.runes = res.ok ? res.runes : [];
    wikiState.loaded.runes = true;
  }
  if (tab === 'tactics' && !wikiState.loaded.tactics) {
    const res = await ipcRenderer.invoke('wiki:counters');
    wikiState.data.counters = res.ok ? res.counters : {};
    wikiState.loaded.tactics = true;
  }
}

(function initWiki() {
  const openBtn = document.getElementById('btnWiki');
  const overlay = document.getElementById('wikiOverlay');
  if (!openBtn || !overlay) return;
  openBtn.onclick = () => {
    overlay.classList.remove('hidden');
    wikiSetTab('champions');
    document.getElementById('wikiSearch').focus();
  };
  document.getElementById('wikiClose').onclick = () => overlay.classList.add('hidden');
  document.getElementById('wikiSearch').oninput = (e) => renderWikiList(e.target.value);
  for (const b of document.querySelectorAll('.wiki-tabs button')) {
    b.onclick = async () => {
      await ensureWikiData(b.dataset.tab);
      wikiSetTab(b.dataset.tab);
    };
  }
  overlay.onclick = (e) => { if (e.target === overlay) overlay.classList.add('hidden'); };
})();
