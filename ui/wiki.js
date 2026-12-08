// вЂ”вЂ”вЂ” РІРёРєРё: С‡РµРјРїРёРѕРЅС‹, РїСЂРµРґРјРµС‚С‹, СЂСѓРЅС‹, С‚Р°РєС‚РёРєР°
const WIKI_FAV_KEY = 'stellaria:wiki-fav';
const wikiState = {
  tab: 'champions', data: {}, loaded: {},
  fav: (() => {
    try {
      return JSON.parse(localStorage.getItem(WIKI_FAV_KEY) || '[]')
        .map((f) => (typeof f === 'string' ? { t: 'champions', key: f, name: f, img: '' } : f));
    } catch { return []; }
  })(),
};

function wikiFavHas(tab, key) {
  return wikiState.fav.some((f) => f.t === tab && String(f.key) === String(key));
}

function wikiFavSave() {
  localStorage.setItem(WIKI_FAV_KEY, JSON.stringify(wikiState.fav));
}

function wikiToggleFav(tab, key, name, img, btn) {
  if (!key) return;
  const i = wikiState.fav.findIndex((f) => f.t === tab && String(f.key) === String(key));
  if (i >= 0) wikiState.fav.splice(i, 1);
  else wikiState.fav.push({ t: tab, key: String(key), name, img: img || '' });
  wikiFavSave();
  if (btn) btn.classList.toggle('on', i < 0);
  renderWikiList(($('wikiSearch') || {}).value || '');
}

function favBtnHtml(tab, key, name, img) {
  const esc = (s) => String(s || '').replace(/"/g, '&quot;');
  return `<button class="wiki-fav-btn ${wikiFavHas(tab, key) ? 'on' : ''}" data-fav-tab="${tab}" data-fav-key="${esc(key)}" data-fav-name="${esc(name)}" data-fav-img="${esc(img)}" title="Р’ РёР·Р±СЂР°РЅРЅРѕРµ">в™Ґ</button>`;
}

function wikiWireFav(box) {
  const b = box.querySelector('.wiki-fav-btn');
  if (!b) return;
  b.onclick = () => wikiToggleFav(b.dataset.favTab, b.dataset.favKey, b.dataset.favName, b.dataset.favImg, b);
}

function cdnIcon(iconPath) {
  const clean = String(iconPath || '').toLowerCase().replace('/lol-game-data/assets', '');
  return 'https://raw.communitydragon.org/latest/plugins/rcp-be-lol-game-data/global/default' + clean;
}

// СЂСѓСЃСЃРєРёРµ РЅР°Р·РІР°РЅРёСЏ СЂСѓРЅ РёР· Data Dragon РїРѕ id
function runeName(id) {
  for (const tree of state.catalog.runeTrees || []) {
    for (const slot of tree.slots || []) {
      for (const perk of slot.runes || []) if (perk.id === Number(id)) return perk.name;
    }
  }
  return null;
}

function dd(path) {
  return 'https://ddragon.leagueoflegends.com/cdn/' + (state.catalog.patch || '16.23.1') + path;
}

function cleanHtml(text) {
  return String(text || '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
}

const WIKI_ROLES = [
  ['top', 'РўРѕРї'],
  ['jungle', 'Р›РµСЃ'],
  ['middle', 'РњРёРґ'],
  ['bottom', 'Р‘РѕС‚'],
  ['support', 'РЎР°РїРїРѕСЂС‚'],
];

// С‚Рµ Р¶Рµ РёРєРѕРЅРєРё РїРѕР·РёС†РёР№, С‡С‚Рѕ РЅР° РіР»Р°РІРЅРѕР№ СЃС‚СЂР°РЅРёС†Рµ
const WIKI_ROLE_ICON = { top: 'top', jungle: 'jungle', middle: 'middle', bottom: 'bottom', support: 'utility' };

// Data Dragon РЅРµ РѕС‚РґР°С‘С‚ РёРјРµРЅР° Р·Р°РєР»РёРЅР°РЅРёР№ РїСЂРёР·С‹РІР°С‚РµР»СЏ РѕС‚РґРµР»СЊРЅС‹Рј СЃРїРёСЃРєРѕРј РІ РЅР°С€РµРј РєР°С‚Р°Р»РѕРіРµ,
// РїРѕСЌС‚РѕРјСѓ РґР»СЏ РєР°СЂС‚РѕС‡РєРё Р±РёР»РґР° РґРµСЂР¶РёРј РјР°Р»РµРЅСЊРєСѓСЋ С‚Р°Р±Р»РёС†Сѓ.
const SUMMONERS = {
  1: ['SummonerBoost', 'РћС‡РёС‰РµРЅРёРµ'],
  3: ['SummonerExhaust', 'РСЃС‚РѕС‰РµРЅРёРµ'],
  4: ['SummonerFlash', 'РџСЂС‹Р¶РѕРє'],
  6: ['SummonerHaste', 'РџСЂРёР·СЂР°Рє'],
  7: ['SummonerHeal', 'РСЃС†РµР»РµРЅРёРµ'],
  11: ['SummonerSmite', 'РљР°СЂР°'],
  12: ['SummonerTeleport', 'РўРµР»РµРїРѕСЂС‚'],
  14: ['SummonerDot', 'РџРѕРґР¶РѕРі'],
  21: ['SummonerBarrier', 'Р‘Р°СЂСЊРµСЂ'],
  32: ['SummonerSnowball', 'РЎРЅРµР¶РѕРє'],
};

function wikiBuildItem(id) {
  const it = (state.catalog.items || {})[String(id)] || {};
  return `<img class="wiki-build-item" src="${itemIcon(id)}" title="${it.name || id}" alt="">`;
}

function wikiBuildPath(ids) {
  return (ids || []).map(wikiBuildItem).join('<span class="wiki-arrow">вЂє</span>');
}

// РІРёРґРµРѕ СЃРїРѕСЃРѕР±РЅРѕСЃС‚РµР№ Р»РµР¶РёС‚ РЅР° CDN Riot: /x/videos/champion-abilities/<id>/ability_<id>_<SLOT>1.webm
const ABILITY_VIDEO_BASE = 'https://lol.dyn.riotcdn.net/x/videos/champion-abilities/';
function wikiAbilityVideo(key, slot) {
  const id = String(key || '').padStart(4, '0');
  return `${ABILITY_VIDEO_BASE}${id}/ability_${id}_${slot}1.webm`;
}

function wikiAbilitySlots(champInfo) {
  if (!champInfo || !champInfo.champ) return [];
  const c = champInfo.champ;
  const stats = (cd, cost) => {
    const a = cd && cd.length ? 'РљР” ' + cd.join(' / ') : '';
    const b = cost && cost.length ? 'СЃС‚РѕРёРјРѕСЃС‚СЊ ' + cost.join(' / ') : '';
    return [a, b].filter(Boolean).join(' В· ');
  };
  return [
    { k: 'P', name: c.passive.name, icon: dd('/img/passive/' + c.passive.image), video: wikiAbilityVideo(c.key, 'P'), desc: c.passive.description, stats: '' },
    ...(c.spells || []).map((s, i) => ({
      k: ['Q', 'W', 'E', 'R'][i],
      name: s.name,
      icon: dd('/img/spell/' + s.image),
      video: wikiAbilityVideo(c.key, ['Q', 'W', 'E', 'R'][i]),
      desc: s.description,
      stats: stats(s.cooldown, s.cost),
    })),
  ];
}

function wikiAbilityInfo(champInfo) {
  const slots = wikiAbilitySlots(champInfo);
  const def = slots[1] || slots[0];
  return slots.map((s) => `<div class="wiki-ability-info ${s === def ? 'active' : ''}" data-k="${s.k}">
    <div class="wiki-ability-info-name">${s.name}</div>
    ${s.stats ? `<div class="wiki-ability-info-stats">${s.stats}</div>` : ''}
    <div class="wiki-ability-info-desc">${s.desc || ''}</div>
  </div>`).join('');
}

function wikiAbilityPanel(champInfo) {
  const slots = wikiAbilitySlots(champInfo);
  if (!slots.length) return '';
  const def = slots[1] || slots[0];
  return `<div class="wiki-ability" id="wikiAbility">
    <div class="wiki-ability-list">${slots.map((s) => `<button class="wiki-ability-tab ${s === def ? 'active' : ''}" data-k="${s.k}" data-name="${s.name}" data-video="${s.video}" title="${s.name}"><img src="${s.icon}" alt="${s.k}"><b>${s.k}</b></button>`).join('')}</div>
    <div class="wiki-ability-video" title="РћС‚РєСЂС‹С‚СЊ РІРёРґРµРѕ">
      <video muted loop playsinline preload="metadata" src="${def.video}"></video>
      <div class="wiki-ability-empty"><img src="${def.icon}" alt=""><span>Р’РёРґРµРѕ-РїСЂРµРІСЊСЋ</span></div>
      <span class="wiki-ability-zoom"><svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2"><circle cx="10.5" cy="10.5" r="6.5"></circle><path d="M15.5 15.5 21 21"></path></svg></span>
    </div>
  </div>`;
}

function wikiWireAbilities(box) {
  const panel = box.querySelector('#wikiAbility');
  if (!panel) return;
  const video = panel.querySelector('.wiki-ability-video video');
  const empty = panel.querySelector('.wiki-ability-empty');
  const videoBox = panel.querySelector('.wiki-ability-video');

  const openVideo = () => {
    if (!video.src) return;
    let modal = document.getElementById('wikiVideoModal');
    if (!modal) {
      modal = document.createElement('div');
      modal.id = 'wikiVideoModal';
      modal.className = 'wiki-video-modal';
      modal.innerHTML = '<div class="wiki-video-modal-inner"><video muted loop playsinline></video><button class="wiki-video-modal-close" title="Р—Р°РєСЂС‹С‚СЊ">вњ•</button></div>';
      document.body.appendChild(modal);
      modal.addEventListener('click', (e) => {
        if (e.target === modal || e.target.closest('.wiki-video-modal-close')) wikiCloseVideoModal();
      });
    }
    const mv = modal.querySelector('video');
    mv.src = video.src;
    mv.play().catch(() => {});
    modal.classList.add('on');
  };
  videoBox.onclick = openVideo;
  video.onloadeddata = () => { empty.style.display = 'none'; video.play().catch(() => {}); };
  video.onerror = () => { empty.style.display = 'flex'; };
  video.play().catch(() => {});

  const show = (k) => {
    const tab = panel.querySelector(`.wiki-ability-tab[data-k="${k}"]`);
    if (!tab) return;
    for (const b of panel.querySelectorAll('.wiki-ability-tab')) b.classList.toggle('active', b === tab);
    for (const d of box.querySelectorAll('.wiki-ability-info')) d.classList.toggle('active', d.dataset.k === k);
    empty.style.display = 'flex';
    empty.querySelector('img').src = tab.querySelector('img').src;
    video.src = tab.dataset.video;
    video.load();
  };
  for (const b of panel.querySelectorAll('.wiki-ability-tab')) b.onclick = () => show(b.dataset.k);
  show('Q');
}

function wikiCloseVideoModal() {
  const modal = document.getElementById('wikiVideoModal');
  if (!modal) return;
  modal.classList.remove('on');
  const v = modal.querySelector('video');
  if (v) { v.pause(); v.removeAttribute('src'); v.load(); }
}

function wikiBuildSection(build, role, error, champInfo) {
  const roleButtons = WIKI_ROLES
    .map(([key, label]) => `<button class="wiki-role ${key === role ? 'active' : ''}" data-role="${key}" title="${label}"><img src="../assets/positions/${WIKI_ROLE_ICON[key]}.png" alt="${label}"></button>`)
    .join('');
  const roleRow = `<div class="wiki-role-row"><div class="wiki-role-title">Р РѕР»СЊ:</div><div class="wiki-roles">${roleButtons}</div></div>`;

  if (!build) {
    return `
      <div class="wiki-build-top">${roleRow}</div>
      <div class="wiki-empty">${error || 'Р‘РёР»Рґ РЅРµ Р·Р°РіСЂСѓР·РёР»СЃСЏ'}</div>`;
  }

  const b = build;
  const runes = (b.runes && b.runes.selectedPerkIds || []).map((id) => {
    const perk = perkById(id);
    const shard = STAT_MODS[id];
    if (!perk && !shard) return '';
    return `<img class="icon small round" src="${perkBase}${perk ? perk.icon : shard.icon}" title="${perk ? perk.name : shard.name}" alt="">`;
  }).join('');

  const summoners = (b.summoners || []).map((s) => {
    const info = SUMMONERS[s.id] || ['SummonerFlash', s.name || ('#' + s.id)];
    return `<span class="wiki-summoner"><img src="${dd('/img/spell/' + info[0] + '.png')}" title="${info[1]}" alt=""><b>${info[1]}</b></span>`;
  }).join('');

  const core = expandItemComponents(b.items && b.items.core);
  const later = expandItemComponents(b.items && b.items.later).filter((id) => !core.includes(id));
  const st = b.stats || {};
  const pctClass = (v) => (Number(v) < 40 ? 'low' : Number(v) > 70 ? 'high' : '');
  const metaParts = [
    st.tier ? `<span>С‚РёСЂ ${st.tier === '?' ? 'вЂ”' : st.tier}</span>` : '',
    st.winrate !== null && st.winrate !== undefined ? `<span class="pct ${pctClass(st.winrate)}">РІРёРЅСЂРµР№С‚ ${st.winrate} %</span>` : '',
    st.pickrate !== null && st.pickrate !== undefined ? `<span class="pct ${pctClass(st.pickrate)}">РїРёРєСЂРµР№С‚ ${st.pickrate} %</span>` : '',
  ].filter(Boolean);
  const metaStrip = metaParts.length
    ? `<div class="wiki-meta"><span class="meta-star">вњ¦</span><div class="wiki-build-meta-strip">${metaParts.join('<i></i>')}</div><span class="meta-star">вњ¦</span></div>`
    : '';

  const skillRows = (b.skillRows || []).map((row) => `
    <div class="skill-row">
      <span class="skill-name ${row.skill}">${row.skill}</span>
      ${Array.from({ length: 18 }, (_, i) => {
        const on = row.points.includes(i + 1);
        return `<div class="skill-cell ${row.skill} ${on ? 'on' : ''}">${on ? i + 1 : ''}</div>`;
      }).join('')}
    </div>`).join('');

  return `
    <div class="wiki-build-top">
      ${roleRow}
      ${metaStrip}
    </div>
    <div class="wiki-build">
      <div class="wiki-build-row"><span>Р СѓРЅС‹</span><div class="row runes">${runes || '<span class="muted small">вЂ”</span>'}</div></div>
      <div class="wiki-build-row"><span>Р—Р°РєР»РёРЅР°РЅРёСЏ</span><div class="row">${summoners || '<span class="muted small">вЂ”</span>'}</div></div>
      <div class="wiki-build-row"><span>РЎС‚Р°СЂС‚</span><div class="row">${wikiBuildPath(b.items && b.items.start) || '<span class="muted small">вЂ”</span>'}</div></div>
      <div class="wiki-build-row"><span>РЇРґСЂРѕ</span><div class="row">${wikiBuildPath(core) || '<span class="muted small">вЂ”</span>'}</div></div>
      <div class="wiki-build-row"><span>Р”Р°Р»СЊС€Рµ</span><div class="row">${wikiBuildPath(later) || '<span class="muted small">вЂ”</span>'}</div></div>
      ${skillRows ? `<div class="wiki-build-sep"><span>вњ¦</span></div>
      <div class="wiki-skills-wrap">
        <div class="wiki-skills-left">
          <div class="wiki-build-row"><span>РџСЂРѕРєР°С‡РєР°</span><div class="skill-order wiki-skill-order">${skillRows}</div></div>
          ${wikiAbilityInfo(champInfo)}
        </div>
        ${wikiAbilityPanel(champInfo)}
      </div>` : ''}
    </div>`;
}

function wikiSetTab(tab) {
  wikiState.tab = tab;
  for (const b of document.querySelectorAll('.wiki-tabs button')) {
    b.classList.toggle('active', b.dataset.tab === tab);
  }
  $('wikiSearch').value = '';
  $('wikiDetail').innerHTML = '<div class="wiki-empty">Р’С‹Р±РµСЂРё СЃР»РµРІР°</div>';
  renderWikiList('');
  wikiSelectPicked();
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
    .map((r) => ({ key: String(r.id), name: runeName(r.id) || r.name, img: cdnIcon(r.icon) }));
}

function wikiListTactics(query) {
  const q = (query || '').toLowerCase();
  const general = Object.keys(wikiState.data.general || {});
  const champs = new Set(Object.keys(wikiState.data.counters || {}));
  for (const name of Object.keys(wikiState.data.tacticsDetails || {})) champs.add(name);
  const items = [];

  for (const g of general) {
    if (q && !g.toLowerCase().includes(q)) continue;
    items.push({ key: 'general:' + g, name: g, img: '' });
  }
  for (const n of champs) {
    if (q && !n.toLowerCase().includes(q)) continue;
    const champ = state.catalog.champions.find((c) => c.name === n);
    items.push({ key: 'champ:' + n, name: n, img: champ ? dd('/img/champion/' + champ.alias + '.png') : '' });
  }
  return items;
}

function wikiListGlossary(query) {
  const q = (query || '').toLowerCase();
  return (wikiState.data.glossary || [])
    .filter((t) => !q
      || String(t.term || '').toLowerCase().includes(q)
      || (t.aliases || []).some((a) => String(a).toLowerCase().includes(q))
      || String(t.short || '').toLowerCase().includes(q))
    .sort((a, b) => String(a.term).localeCompare(String(b.term), 'ru'))
    .map((t) => ({ key: t.id, name: t.term, img: '' }));
}

async function wikiOpenFav(tab, key, name) {
  if (tab !== wikiState.tab) {
    await ensureWikiData(tab);
    wikiState.tab = tab;
    for (const b of document.querySelectorAll('.wiki-tabs button')) b.classList.toggle('active', b.dataset.tab === tab);
    $('wikiSearch').value = '';
  }
  openWikiEntry(key, name);
}

function renderWikiList(query) {
  const box = $('wikiList');
  const map = { champions: wikiListChampions, items: wikiListItems, runes: wikiListRunes, tactics: wikiListTactics, glossary: wikiListGlossary };
  const tab = wikiState.tab;
  const list = (map[tab] || (() => []))(query)
    .filter((x) => !wikiFavHas(tab, x.key))
    .slice(0, 400);
  const itemHtml = (x) => `
    <button class="wiki-item ${wikiState.pickedKey === x.key ? 'active' : ''}" data-key="${x.key}" data-name="${x.name}">
      ${x.img ? `<img src="${x.img}" alt="">` : '<span class="wiki-dot">вњ¦</span>'}
      <span>${x.name}</span>
    </button>`;
  const favHtml = `<div class="wiki-fav-title">РР·Р±СЂР°РЅРЅРѕРµ <span>в™Ґ</span></div>`
    + wikiState.fav.map((f) => `
      <button class="wiki-item ${wikiState.pickedKey === f.key ? 'active' : ''}" data-fav="1" data-tab="${f.t}" data-key="${f.key}" data-name="${f.name}">
        ${f.img ? `<img src="${f.img}" alt="">` : '<span class="wiki-dot">вњ¦</span>'}
        <span>${f.name}</span>
      </button>`).join('')
    + '<div class="wiki-fav-sep"><span>вњ¦</span></div>';
  box.innerHTML = favHtml + (list.map(itemHtml).join('') || '<div class="wiki-empty">РќРёС‡РµРіРѕ РЅРµ РЅР°Р№РґРµРЅРѕ</div>');
  for (const b of box.querySelectorAll('.wiki-item')) {
    b.onclick = async () => {
      for (const o of box.querySelectorAll('.wiki-item')) o.classList.toggle('active', o === b);
      if (b.dataset.fav) await wikiOpenFav(b.dataset.tab, b.dataset.key, b.dataset.name);
      else openWikiEntry(b.dataset.key, b.dataset.name);
    };
  }
}

// РµСЃР»Рё РѕС‚РєСЂС‹С‚СЊ РІРёРєРё РІРѕ РІСЂРµРјСЏ РїРёРєР° вЂ” СЃСЂР°Р·Сѓ РїРѕРєР°Р·С‹РІР°РµРј С‡РµРјРїРёРѕРЅР°, РєРѕС‚РѕСЂРѕРіРѕ РІС‹Р±СЂР°Р»Рё
function wikiSelectPicked() {
  if (wikiState.tab !== 'champions') return;
  const cs = (lastState && lastState.champSelect) || {};
  if (!cs.myChampionId) return;
  if (cs.myChampionId === wikiState.lastAutoPick) return; // СѓР¶Рµ РїРѕРєР°Р·С‹РІР°Р»Рё СЌС‚РѕС‚ РїРёРє
  const champ = champById(cs.myChampionId);
  if (!champ) return;
  wikiState.lastAutoPick = cs.myChampionId;
  const btn = document.querySelector('#wikiList .wiki-item[data-key="' + champ.alias + '"]');
  if (!btn) return;
  for (const o of document.querySelectorAll('#wikiList .wiki-item')) o.classList.toggle('active', o === btn);
  openWikiEntry(champ.alias, champ.name);
  btn.scrollIntoView({ block: 'center' });
}

async function openWikiEntry(key, name) {
  if (wikiState.tab === 'champions') {
    wikiState.pickedKey = key;
    return wikiChampion(key);
  }
  if (wikiState.tab === 'items') return wikiItem(key);
  if (wikiState.tab === 'runes') return wikiRune(key);
  if (wikiState.tab === 'glossary') { wikiState.pickedKey = key; return wikiGlossary(key); }
  if (String(key).startsWith('general:')) return wikiGeneral(String(key).slice(8));
  return wikiTactic(name);
}

function wikiStat(label, value) {
  if (value === undefined || value === null) return '';
  return `<div class="wiki-stat"><b>${value}</b><span>${label}</span></div>`;
}

async function wikiChampion(alias, role) {
  const box = $('wikiDetail');
  box.innerHTML = '<div class="wiki-empty">Р—Р°РіСЂСѓР¶Р°СЋвЂ¦</div>';

  // СЂРѕР»СЊ: РёР· РїРёРєР°, РµСЃР»Рё РѕС‚РєСЂС‹С‚ СЌС‚РѕС‚ Р¶Рµ С‡РµРјРїРёРѕРЅ, РёРЅР°С‡Рµ вЂ” СЃР°РјР°СЏ С‡Р°СЃС‚Р°СЏ РїРѕР·РёС†РёСЏ
  if (!role) {
    const pick = (lastState && lastState.champSelect) || {};
    const picked = pick.myChampionId ? champById(pick.myChampionId) : null;
    if (picked && picked.alias === alias && pick.myRole) role = pick.myRole;
    else if (state.pick.alias === alias && state.pick.role) role = state.pick.role;
    else {
      const res = await ipcRenderer.invoke('wiki:default-role', alias).catch(() => null);
      role = res && res.ok ? res.role : 'middle';
    }
  }

  const [res, buildRes] = await Promise.all([
    ipcRenderer.invoke('wiki:champion', alias),
    ipcRenderer.invoke('build:get', { alias, role }).catch((e) => ({ build: null, error: e.message })),
  ]);
  if (!res.ok || !res.champion) {
    box.innerHTML = '<div class="wiki-empty">РќРµ СѓРґР°Р»РѕСЃСЊ Р·Р°РіСЂСѓР·РёС‚СЊ</div>';
    return;
  }
  const build = buildRes && buildRes.build;
  const buildError = buildRes && buildRes.error;
  const c = res.champion;
  const splash = 'https://ddragon.leagueoflegends.com/cdn/img/champion/splash/' + c.id + '_0.jpg';
  const spells = c.spells.map((s, i) => `
    <div class="wiki-card spell">
      <img src="${dd('/img/spell/' + s.image)}" alt="">
      <div class="grow">
        <div class="wiki-card-name">${['Q', 'W', 'E', 'R'][i] || ''} В· ${s.name}</div>
        <div class="wiki-meta">РљР” ${(s.cooldown || []).join(' / ')} В· СЃС‚РѕРёРјРѕСЃС‚СЊ ${(s.cost || []).join(' / ')}</div>
        <div class="wiki-text">${s.description}</div>
      </div>
    </div>`).join('');
  const tips = (arr) => arr.length ? `<div class="wiki-tips">${arr.map((t) => `<div class="wiki-tip">${t}</div>`).join('')}</div>` : '<div class="wiki-text">вЂ”</div>';

  box.innerHTML = `
    <div class="wiki-hero" style="background-image:url('${splash}')">
      ${favBtnHtml('champions', alias, c.name, dd('/img/champion/' + c.id + '.png'))}
      <div class="wiki-hero-fade">
        <img class="wiki-hero-icon" src="${dd('/img/champion/' + c.id + '.png')}" alt="">
        <div>
          <div class="wiki-name">${c.name}</div>
          <div class="wiki-sub">${c.title} В· ${(c.tags || []).join(', ')}</div>
        </div>
      </div>
    </div>
    <div class="wiki-stats">
      ${wikiStat('Р·РґРѕСЂРѕРІСЊРµ', c.stats.hp)}
      ${wikiStat('Р°С‚Р°РєР°', c.stats.attackdamage)}
      ${wikiStat('Р±СЂРѕРЅСЏ', c.stats.armor)}
      ${wikiStat('СЃРєРѕСЂРѕСЃС‚СЊ', c.stats.movespeed)}
    </div>
    ${wikiBuildSection(build, role, buildError, { alias, champ: c })}
    <div class="wiki-section">РџР°СЃСЃРёРІРєР°</div>
    <div class="wiki-card spell">
      <img src="${dd('/img/passive/' + c.passive.image)}" alt="">
      <div class="grow">
        <div class="wiki-card-name">${c.passive.name}</div>
        <div class="wiki-text">${c.passive.description}</div>
      </div>
    </div>
    <div class="wiki-section">РЎРїРѕСЃРѕР±РЅРѕСЃС‚Рё</div>
    ${spells}
    <div id="wikiGuides"></div>
    <div class="wiki-section">РЎРѕРІРµС‚С‹ Р·Р° РЅРµРіРѕ</div>
    ${tips(c.allytips)}
    <div class="wiki-section">РљР°Рє РёРіСЂР°С‚СЊ РїСЂРѕС‚РёРІ</div>
    ${tips(c.enemytips)}
    <div class="wiki-section">Р›РѕСЂ</div>
    <div class="wiki-text">${c.lore}</div>`;

  for (const b of box.querySelectorAll('.wiki-role')) {
    b.onclick = () => wikiChampion(alias, b.dataset.role);
  }
  wikiWireFav(box);
  wikiWireAbilities(box);
  wikiRenderGuides(alias, role);
}

const GUIDE_ROLE_LABEL = { top: 'РўРѕРї', jungle: 'Р›РµСЃ', middle: 'РњРёРґ', bottom: 'Р‘РѕС‚', support: 'РЎР°РїРїРѕСЂС‚' };

function escHtml(value) {
  return String(value == null ? '' : value).replace(/[&<>"']/g, (ch) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
  }[ch]));
}

async function wikiRenderGuides(alias, role) {
  const box = $('wikiGuides');
  if (!box) return;
  const [res, tg] = await Promise.all([
    ipcRenderer.invoke('guides:get', { alias, role }).catch(() => ({ guides: [] })),
    ipcRenderer.invoke('wiki:text-guides').catch(() => null),
  ]);
  const guides = (res && res.guides) || [];
  const textGuides = tg && tg.ok
    ? (tg.guides || []).filter((g) => String(g.champion).toLowerCase() === String(alias).toLowerCase())
    : [];
  if (!guides.length && !textGuides.length) { box.remove(); return; }
  wikiState.textGuides = textGuides;
  box.innerHTML = `
    <div class="wiki-section">Р“Р°Р№РґС‹ Рё РІРёРґРµРѕ</div>
    <div class="wiki-guides">
      ${guides.map((g) => `<button class="wiki-guide" data-id="${escHtml(g.videoId)}" data-title="${escHtml(g.title)}" data-url="${escHtml(g.channelUrl)}">
        <span class="wiki-guide-thumb"><img src="https://i.ytimg.com/vi/${escHtml(g.videoId)}/hqdefault.jpg" alt="" loading="lazy"><span class="wiki-guide-play">в–¶</span></span>
        <span class="wiki-guide-title">${escHtml(g.title)}</span>
        <span class="wiki-guide-meta">${escHtml(g.author || 'YouTube')}${g.role ? ' В· ' + (GUIDE_ROLE_LABEL[g.role] || g.role) : ''}</span>
      </button>`).join('')}
      ${textGuides.map((g) => `<button class="wiki-guide wiki-guide-text" data-text="${escHtml(g.id)}">
        <span class="wiki-guide-thumb wiki-guide-cover"><span class="wiki-guide-label">РўР•РљРЎРўРћР’Р«Р™ Р“РђР™Р”</span></span>
        <span class="wiki-guide-title">${escHtml(g.title)}</span>
        <span class="wiki-guide-meta">${escHtml(g.author || 'Stellaria')}${g.role ? ' В· ' + (GUIDE_ROLE_LABEL[g.role] || g.role) : ''}</span>
      </button>`).join('')}
    </div>
    <div class="wiki-guides-note">Р’РёРґРµРѕ РїСЂРёРЅР°РґР»РµР¶Р°С‚ Р°РІС‚РѕСЂР°Рј вЂ” РјС‹ С‚РѕР»СЊРєРѕ СЃСЃС‹Р»Р°РµРјСЃСЏ.</div>`;
  for (const b of box.querySelectorAll('.wiki-guide')) {
    if (b.dataset.text) b.onclick = () => wikiOpenTextGuide(b.dataset.text);
    else b.onclick = () => wikiOpenYouTube(b.dataset.id, b.dataset.title, b.dataset.url);
  }
}

function wikiOpenTextGuide(id) {
  const guide = (wikiState.textGuides || []).find((g) => String(g.id) === String(id));
  if (!guide) return;
  let modal = document.getElementById('wikiTextModal');
  if (!modal) {
    modal = document.createElement('div');
    modal.id = 'wikiTextModal';
    modal.className = 'wiki-video-modal';
    modal.innerHTML = '<div class="wiki-video-modal-inner wiki-text-guide"><button class="wiki-video-modal-close" title="Р—Р°РєСЂС‹С‚СЊ">вњ•</button><div class="wiki-text-guide-body"></div></div>';
    document.body.appendChild(modal);
    modal.addEventListener('click', (e) => {
      if (e.target === modal || e.target.closest('.wiki-video-modal-close')) wikiCloseTextGuide();
    });
  }
  const body = modal.querySelector('.wiki-text-guide-body');
  const sections = (guide.sections || []).map((s) => `<div class="wiki-section">${escHtml(s.h || '')}</div><div class="wiki-text">${escHtml(s.p || '')}</div>`).join('');
  body.innerHTML = `
    <div class="wiki-text-guide-head">
      <div class="wiki-name">${escHtml(guide.title)}</div>
      <div class="wiki-sub">${escHtml(guide.summary || '')}${guide.author ? ' В· ' + escHtml(guide.author) : ''}</div>
    </div>
    ${sections}`;
  modal.classList.add('on');
  body.scrollTop = 0;
}

function wikiCloseTextGuide() {
  const modal = document.getElementById('wikiTextModal');
  if (modal) modal.classList.remove('on');
}

function wikiOpenYouTube(id, title, channelUrl) {
  let modal = document.getElementById('wikiYtModal');
  if (!modal) {
    modal = document.createElement('div');
    modal.id = 'wikiYtModal';
    modal.className = 'wiki-video-modal';
    modal.innerHTML = `<div class="wiki-video-modal-inner">
      <iframe title="Р’РёРґРµРѕ-РіР°Р№Рґ" frameborder="0" allow="autoplay; encrypted-media; picture-in-picture; fullscreen" allowfullscreen></iframe>
      <div class="wiki-yt-bar"><span class="wiki-yt-title"></span><a class="wiki-yt-open" target="_blank" rel="noopener">РћС‚РєСЂС‹С‚СЊ РЅР° YouTube</a></div>
      <div class="wiki-yt-hint">Р•СЃР»Рё РІРёРґРµРѕ РЅРµ РёРіСЂР°РµС‚, Р°РІС‚РѕСЂ РјРѕРі Р·Р°РїСЂРµС‚РёС‚СЊ РІСЃС‚СЂР°РёРІР°РЅРёРµ вЂ” РѕС‚РєСЂРѕР№С‚Рµ РµРіРѕ РЅР° YouTube.</div>
      <button class="wiki-video-modal-close" title="Р—Р°РєСЂС‹С‚СЊ">вњ•</button>
    </div>`;
    document.body.appendChild(modal);
    modal.addEventListener('click', (e) => {
      if (e.target === modal || e.target.closest('.wiki-video-modal-close')) wikiCloseYouTube();
    });
  }
  modal.querySelector('iframe').src = `https://www.youtube-nocookie.com/embed/${encodeURIComponent(id)}?autoplay=1&rel=0`;
  modal.querySelector('.wiki-yt-title').textContent = title || '';
  modal.querySelector('.wiki-yt-open').href = channelUrl || 'https://www.youtube.com';
  modal.classList.add('on');
}

function wikiCloseYouTube() {
  const modal = document.getElementById('wikiYtModal');
  if (!modal) return;
  modal.classList.remove('on');
  modal.querySelector('iframe').src = 'about:blank';
}

function wikiItem(id) {
  const it = (state.catalog.items || {})[String(id)];
  const box = $('wikiDetail');
  if (!it) return;
  const tags = (it.tags || []).map((t) => `<span class="wiki-tag">${t}</span>`).join('');
  const icon = dd('/img/item/' + (it.image && it.image.full ? it.image.full : id + '.png'));
  box.innerHTML = `
    <div class="wiki-item-hero">
      ${favBtnHtml('items', String(id), it.name, icon)}
      <img src="${icon}" alt="">
      <div>
        <div class="wiki-name">${it.name}</div>
        <div class="wiki-sub">${it.gold && it.gold.total ? it.gold.total + ' Р·РѕР»РѕС‚Р°' : ''}</div>
      </div>
    </div>
    <div class="wiki-tags">${tags}</div>
    <div class="wiki-section">РћРїРёСЃР°РЅРёРµ</div>
    <div class="wiki-text">${cleanHtml(it.description) || cleanHtml(it.plaintext) || 'вЂ”'}</div>`;
  wikiWireFav(box);
}

function wikiRune(id) {
  const r = (wikiState.data.runes || []).find((x) => String(x.id) === String(id));
  const box = $('wikiDetail');
  if (!r) return;
  const name = runeName(r.id) || r.name;
  const icon = cdnIcon(r.icon);
  box.innerHTML = `
    <div class="wiki-item-hero">
      ${favBtnHtml('runes', String(r.id), name, icon)}
      <img src="${icon}" alt="">
      <div><div class="wiki-name">${name}</div><div class="wiki-sub">СЂСѓРЅР°</div></div>
    </div>
    <div class="wiki-section">Р§С‚Рѕ РґРµР»Р°РµС‚</div>
    <div class="wiki-text">${cleanHtml(r.desc) || cleanHtml(r.long) || 'вЂ”'}</div>`;
  wikiWireFav(box);
}

async function wikiTactic(name) {
  const text = (wikiState.data.counters || {})[name] || '';
  const champ = state.catalog.champions.find((c) => c.name === name);
  const box = $('wikiDetail');
  const icon = champ ? dd('/img/champion/' + champ.alias + '.png') : '';
  const details = await wikiTacticsDetails();
  const d = details[name];
  const base = text || (d ? '' : 'РџРѕРєР° РЅРµС‚ СЃРѕРІРµС‚Р° РїРѕ СЌС‚РѕРјСѓ С‡РµРјРїРёРѕРЅСѓ.');
  box.innerHTML = `
    <div class="wiki-item-hero">
      ${favBtnHtml('tactics', 'champ:' + name, name, icon)}
      ${icon ? `<img src="${icon}" alt="">` : ''}
      <div><div class="wiki-name">${name}</div><div class="wiki-sub">РєР°Рє СЃС‚РѕСЏС‚СЊ РїСЂРѕС‚РёРІ</div></div>
    </div>
    ${base ? `<div class="wiki-section">РЎРѕРІРµС‚</div><div class="wiki-text">${base}</div>` : ''}`;
  wikiWireFav(box);

  if (!d) return;
  const list = (items) => items && items.length ? `<div class="wiki-tips">${items.map((t) => `<div class="wiki-tip">${t}</div>`).join('')}</div>` : '';
  const para = (t) => t ? `<div class="wiki-text">${t}</div>` : '';
  box.insertAdjacentHTML('beforeend', `
    ${d.summary ? `<div class="wiki-section">РљРѕСЂРѕС‚РєРѕ</div><div class="wiki-text">${d.summary}</div>` : ''}
    ${d.strengths && d.strengths.length ? `<div class="wiki-section">Р§РµРј СЃРёР»СЊРЅР°</div>${list(d.strengths)}` : ''}
    ${d.weaknesses && d.weaknesses.length ? `<div class="wiki-section">РљР°Рє РЅР°РєР°Р·С‹РІР°С‚СЊ</div>${list(d.weaknesses)}` : ''}
    ${d.lane ? `<div class="wiki-section">РќР° Р»РёРЅРёРё</div>${para(d.lane)}` : ''}
    ${d.teamfight ? `<div class="wiki-section">Р’ РґСЂР°РєР°С…</div>${para(d.teamfight)}` : ''}
    ${d.tips && d.tips.length ? `<div class="wiki-section">РЎРѕРІРµС‚С‹</div>${list(d.tips)}` : ''}`);
}

let tacticsDetailsCache = null;
async function wikiTacticsDetails() {
  if (tacticsDetailsCache) return tacticsDetailsCache;
  if (wikiState.data.tacticsDetails) {
    tacticsDetailsCache = wikiState.data.tacticsDetails;
    return tacticsDetailsCache;
  }
  const res = await ipcRenderer.invoke('wiki:tactics-details').catch(() => null);
  tacticsDetailsCache = res && res.ok && res.champions ? res.champions : {};
  return tacticsDetailsCache;
}

function wikiGlossary(id) {
  const term = (wikiState.data.glossary || []).find((t) => String(t.id) === String(id));
  const box = $('wikiDetail');
  if (!term) { box.innerHTML = '<div class="wiki-empty">РўРµСЂРјРёРЅ РЅРµ РЅР°Р№РґРµРЅ</div>'; return; }
  const related = (term.related || [])
    .map((rid) => (wikiState.data.glossary || []).find((t) => String(t.id) === String(rid)))
    .filter(Boolean);
  const aliases = (term.aliases || []).join(' В· ');
  box.innerHTML = `
    <div class="wiki-item-hero">
      ${favBtnHtml('glossary', term.id, term.term, '')}
      <div class="wiki-generic-icon">вњ§</div>
      <div><div class="wiki-name">${escHtml(term.term)}</div><div class="wiki-sub">${escHtml(term.category || '')}${aliases ? ' В· ' + escHtml(aliases) : ''}</div></div>
    </div>
    <div class="wiki-text wiki-glossary-short">${escHtml(term.short || '')}</div>
    <div class="wiki-section">РџСЂРѕСЃС‚С‹РјРё СЃР»РѕРІР°РјРё</div>
    <div class="wiki-text">${escHtml(term.text || '')}</div>
    ${term.example ? `<div class="wiki-section">РџСЂРёРјРµСЂ</div><div class="wiki-tip">${escHtml(term.example)}</div>` : ''}
    ${related.length ? `<div class="wiki-section">РЎРІСЏР·Р°РЅРЅС‹Рµ С‚РµСЂРјРёРЅС‹</div><div class="wiki-glossary-related">${related.map((r) => `<button class="wiki-related" data-key="${escHtml(r.id)}">${escHtml(r.term)}</button>`).join('')}</div>` : ''}`;
  wikiWireFav(box);
  for (const b of box.querySelectorAll('.wiki-related')) {
    b.onclick = () => {
      wikiState.pickedKey = b.dataset.key;
      wikiGlossary(b.dataset.key);
      renderWikiList($('wikiSearch').value);
    };
  }
}

function wikiGeneral(title) {
  const text = (wikiState.data.general || {})[title] || '';
  const box = $('wikiDetail');
  box.innerHTML = `
    <div class="wiki-item-hero">
      ${favBtnHtml('tactics', 'general:' + title, title, '')}
      <div class="wiki-generic-icon">вњ¦</div>
      <div><div class="wiki-name">${title}</div><div class="wiki-sub">РѕР±С‰РёРµ Р·РЅР°РЅРёСЏ</div></div>
    </div>
    <div class="wiki-section">РљРѕСЂРѕС‚РєРѕ Рё РїРѕ РґРµР»Сѓ</div>
    <div class="wiki-text">${text}</div>`;
  wikiWireFav(box);
}

async function ensureWikiData(tab) {
  if (tab === 'runes' && !wikiState.loaded.runes) {
    const res = await ipcRenderer.invoke('wiki:runes');
    wikiState.data.runes = res.ok ? res.runes : [];
    wikiState.loaded.runes = true;
  }
  if (tab === 'tactics' && !wikiState.loaded.tactics) {
    const [gen, cnt, det] = await Promise.all([
      ipcRenderer.invoke('wiki:tactics').catch(() => ({ ok: false })),
      ipcRenderer.invoke('wiki:counters').catch(() => ({ ok: false })),
      ipcRenderer.invoke('wiki:tactics-details').catch(() => ({ ok: false })),
    ]);
    wikiState.data.general = gen.ok ? gen.general : {};
    wikiState.data.counters = cnt.ok ? cnt.counters : {};
    wikiState.data.tacticsDetails = det.ok ? det.champions : {};
    wikiState.loaded.tactics = true;
  }
  if (tab === 'glossary' && !wikiState.loaded.glossary) {
    const res = await ipcRenderer.invoke('wiki:glossary').catch(() => ({ ok: false }));
    wikiState.data.glossary = res.ok ? res.terms : [];
    wikiState.loaded.glossary = true;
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
    document.addEventListener('keydown', (e) => { if (e.key === 'Escape') { wikiCloseVideoModal(); wikiCloseYouTube(); wikiCloseTextGuide(); } });
    // Ctrl+Р›РљРњ РїРѕ Р»СЋР±РѕРјСѓ СЌР»РµРјРµРЅС‚Сѓ РІРёРєРё вЂ” РѕС‚РїСЂР°РІРёС‚СЊ РµРіРѕ РЎС‚РµР»Р»Рµ
  const detail = document.getElementById('wikiDetail');
  if (detail) detail.addEventListener('click', (e) => {
    if (!e.ctrlKey) return;
    if (e.target.closest('button, input, a, textarea')) return;
    const host = e.target.closest('.wiki-card, .wiki-stat, .wiki-build-row, .wiki-hero, .wiki-item-hero, .wiki-text, .wiki-tip');
    if (!host) return;
    const nameNode = host.querySelector('.wiki-card-name, .wiki-name');
    const label = (host.getAttribute('title') || (nameNode && nameNode.textContent) || host.textContent || '')
      .replace(/\s+/g, ' ').trim().slice(0, 120);
    if (!label) return;
    e.preventDefault();
    const input = document.getElementById('wikiChatInput');
    if (!input) return;
    input.value = 'Р Р°СЃСЃРєР°Р¶Рё РїСЂРѕ: ' + label;
    wikiChatSend();
  });
})();


// вЂ”вЂ”вЂ” С‡Р°С‚ РІРЅСѓС‚СЂРё РІРёРєРё
const wikiChatHistory = [];

function wikiChatBubble(text, kind) {
  const log = document.getElementById('wikiChatLog');
  if (!log) return null;
  const div = document.createElement('div');
  div.className = 'msg ' + kind;
  if (kind === 'ai' && typeof renderMarkdown === 'function') div.innerHTML = renderMarkdown(text);
  else div.textContent = text;
  log.appendChild(div);
  log.scrollTop = log.scrollHeight;
  return div;
}

async function wikiChatSend() {
  const input = document.getElementById('wikiChatInput');
  if (!input) return;
  const text = input.value.trim();
  if (!text) return;
  input.value = '';
  wikiChatHistory.push({ role: 'user', content: text });
  wikiChatBubble(text, 'user');

  const wait = wikiChatBubble('РґСѓРјР°СЋвЂ¦', 'sys');
  const btn = document.getElementById('wikiChatSend');
  btn.disabled = true;
  const res = await ipcRenderer.invoke('ai:chat', wikiChatHistory).catch((e) => ({ ok: false, error: e.message }));
  btn.disabled = false;
  if (wait) wait.remove();

  if (!res.ok) {
    wikiChatBubble(res.error || 'РќРµ РїРѕР»СѓС‡РёР»РѕСЃСЊ', 'sys');
    return;
  }
  wikiChatHistory.push({ role: 'assistant', content: res.text });
  wikiChatBubble(res.text, 'ai');
}

(function initWikiChat() {
  const btn = document.getElementById('wikiChatSend');
  const input = document.getElementById('wikiChatInput');
  if (!btn || !input) return;
  btn.onclick = wikiChatSend;
  input.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); wikiChatSend(); }
  });
  wikiChatBubble('РЇ РјРѕРіСѓ РѕР±СЉСЏСЃРЅРёС‚СЊ РјРµС…Р°РЅРёРєСѓ, Р±РёР»Рґ РёР»Рё С‚Р°РєС‚РёРєСѓ. РЎРїСЂРѕСЃРё С‡С‚Рѕ СѓРіРѕРґРЅРѕ РїСЂРѕ РёРіСЂСѓ.', 'sys');
})();

