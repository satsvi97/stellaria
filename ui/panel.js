const { ipcRenderer } = require('electron');

const ROLES = [
  ['top', 'Топ'],
  ['jungle', 'Лес'],
  ['middle', 'Мид'],
  ['bottom', 'Бот'],
  ['support', 'Саппорт'],
  ['aram', 'ARAM'],
  ['mayhem', 'ARAM Mayhem'],
];

const state = { catalog: { patch: null, champions: [], runeTrees: [], items: {} }, pick: { alias: null, role: 'middle', mayhem: false }, cfg: { rail: [] } };
let currentBuild = null;
let lastState = null;

const $ = (id) => document.getElementById(id);
const perkBase = 'https://ddragon.leagueoflegends.com/cdn/img/';

// ——— рельс: общая левая колонка. Карточки строятся один раз, renderRail только
// переставляет и скрывает их — так слушатели на #champSearch и прочих id остаются живыми.
const { mergeRail } = require('../src/rail');
const RAIL_VIEWS = ['home', 'build', 'matches', 'pool', 'ranks', 'review', 'aram', 'tft', 'tier'];
let railIds = [];
let currentTab = 'home';
// Виджеты включённых плагинов из state; меняются только вместе с плагинами,
// поэтому iframe пересобирается при смене набора, а не на каждом поллинге.
let pluginWidgets = [];
let pluginSig = '';

// id виджета из чужого манифеста: мусорные и дубли не должны превращаться в карточки/фреймы
const WIDGET_ID = /^[a-z0-9-]{1,32}$/;

function clampSize(value, min, max, fallback) {
  // null/строка/NaN из чужого манифеста — это «не задано», а не ноль
  if (typeof value !== 'number' || !Number.isFinite(value)) return fallback;
  return Math.min(max, Math.max(min, Math.round(value)));
}

// Собранные rail-виджеты: дедуп по id внутри плагина, высота зажата в разумные рамки.
function pluginRailItems() {
  const items = [];
  for (const p of pluginWidgets) {
    if (!p || typeof p.id !== 'string') continue;
    const seen = new Set();
    for (const w of p.rail || []) {
      if (!w || typeof w.id !== 'string' || !WIDGET_ID.test(w.id) || seen.has(w.id)) continue;
      seen.add(w.id);
      items.push({
        key: p.id + ':' + w.id,
        plugin: p,
        widget: w,
        version: p.version || '',
        title: typeof w.title === 'string' && w.title.trim() ? w.title : t('plugins_widget_frame'),
        h: clampSize(w.h, 40, 800, 220),
        entry: typeof w.entry === 'string' ? w.entry : '',
      });
    }
  }
  return items;
}

function pluginRailKeys() {
  return pluginRailItems().map((item) => item.key);
}

function railCardProfile() {
  return `<section class="card rail-card profile-card" draggable="true" data-widget="profile">
    <button id="profileLink" class="profile-link" title="Открыть профиль в op.gg">
      <svg viewBox="0 0 16 16" width="15" height="15" aria-hidden="true">
        <path fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"
          d="M6.5 9.5 L9.5 6.5 M7 4.5 L8.6 2.9 a2.3 2.3 0 0 1 3.2 3.2 L10.2 7.7 M9 11.5 L7.4 13.1 a2.3 2.3 0 0 1 -3.2 -3.2 L5.8 8.3" />
      </svg>
    </button>
    <div class="profile-crest"><img id="avatar" class="avatar" alt="" /></div>
    <div id="nick" class="nick">—</div>
    <div id="lvl" class="lvl">уровень —</div>
    <div id="title" class="title hidden">—</div>
    <div id="profileMedals" class="profile-medals"></div>
  </section>`;
}

function railCardPick() {
  return `<section class="card rail-card pick" draggable="true" data-widget="pick">
    <h2 data-i18n="title_who">Кем играешь</h2>
    <div class="champ-search-wrap">
      <input id="champSearch" autocomplete="off" data-i18n-ph="placeholder_champ" placeholder="Начни вводить имя" />
      <div id="champSuggest" class="champ-suggest hidden"></div>
    </div>
    <div class="row roles" id="roles"></div>
    <div class="chip" id="chipInfo">Патч — · позиция не выбрана</div>
    <div class="muted small" id="source"></div>
  </section>`;
}

function railCardSession() {
  return `<section class="card rail-card hidden" id="miniSession" draggable="true" data-widget="session">
    <h2 data-i18n="title_session">Сессия</h2>
    <div id="miniSessionBody" class="mini"></div>
  </section>`;
}

function renderRail(view) {
  const builtin = view === 'build' ? ['profile', 'pick', 'session'] : ['profile'];  railIds = mergeRail(state.cfg.rail, builtin.concat(pluginRailKeys()));
  const rail = $('rail');
  // порядок из настроек: appendChild двигает готовую карточку, не пересоздавая её
  const order = [...rail.children].map((n) => n.dataset.widget).filter((id) => railIds.includes(id)).join();
  if (order !== railIds.join()) {
    for (const id of railIds) {
      const card = rail.querySelector('.rail-card[data-widget="' + id + '"]');
      if (card) rail.appendChild(card);
    }
  }
  rail.classList.toggle('hidden', !RAIL_VIEWS.includes(view));
  syncRail();
}

function syncRail() {
  for (const card of $('rail').querySelectorAll('.rail-card')) {
    const ready = card.dataset.widget !== 'session' || card.dataset.ready === '1';
    card.classList.toggle('hidden', !railIds.includes(card.dataset.widget) || !ready);
  }
}

// ——— виджеты плагинов в рельсе: отдельный iframe на каждый manifest.rail[].
// Песочница без allow-same-origin: у плагина нет доступа к нашему DOM и Node.
function pluginFileUrl(id, entry) {
  return 'plugin-file://' + id + '/' + String(entry).split('/').map(encodeURIComponent).join('/');
}

// Только то, что нужно виджету: каталог Data Dragon (тысячи чемпионов/предметов)
// в чужой iframe не уходит.
function pluginPayload() {
  const s = lastState || {};
  return {
    summoner: s.summoner || null,
    champSelect: s.champSelect || null,
    ingame: s.ingame || null,
    plugins: pluginWidgets,
    overlayLayout: s.overlayLayout || null,
  };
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

function railCardPlugin(item) {
  const card = document.createElement('section');
  card.className = 'card rail-card plugin-card';
  card.dataset.widget = item.key;
  card.dataset.sig = item.h + '|' + item.title;
  card.dataset.version = item.version;
  card.dataset.entry = item.entry;
  card.draggable = true;

  const title = document.createElement('h2');
  title.className = 'plugin-card-title';
  title.textContent = item.title;
  card.appendChild(title);

  const frame = document.createElement('iframe');
  frame.className = 'plugin-frame';
  // allow-same-origin вместе с allow-scripts снял бы песочницу целиком.
  frame.setAttribute('sandbox', 'allow-scripts');
  frame.title = item.title;
  frame.style.height = item.h + 'px';
  frame.addEventListener('load', () => postPluginState(frame));
  frame.src = pluginFileUrl(item.plugin.id, item.entry);
  card.appendChild(frame);
  return card;
}

// Обновляем карточки, когда изменился манифест. Размер и заголовок правим на месте,
// iframe не пересоздаём; новая версия плагина или другой entry — новый URL, собираем заново.
function syncPluginRail() {
  const items = pluginRailItems();
  const sig = JSON.stringify(items.map((i) => [i.key, i.h, i.title, i.entry, i.version]));
  if (sig === pluginSig) return;
  pluginSig = sig;

  const rail = $('rail');
  const existing = new Map();
  for (const card of [...rail.querySelectorAll('.rail-card.plugin-card')]) existing.set(card.dataset.widget, card);
  const wanted = new Set(items.map((i) => i.key));
  for (const [key, card] of existing) {
    if (!wanted.has(key)) card.remove(); // выключенный или удалённый плагин не оставляет iframe
  }

  for (const item of items) {
    const card = existing.get(item.key);
    const cardSig = item.h + '|' + item.title;
    if (!card) {
      rail.appendChild(railCardPlugin(item));
      continue;
    }
    // Обновили плагин: файлы по старым URL уже другие, старый документ в iframe не перезагрузить.
    if (card.dataset.version !== item.version) {
      card.remove();
      rail.appendChild(railCardPlugin(item));
      continue;
    }
    if (card.dataset.sig === cardSig && card.dataset.entry === item.entry) continue;
    if (card.dataset.entry !== item.entry) {
      card.remove();
      rail.appendChild(railCardPlugin(item));
      continue;
    }
    card.dataset.sig = cardSig;
    const title = card.querySelector('.plugin-card-title');
    if (title) title.textContent = item.title;
    const frame = card.querySelector('iframe.plugin-frame');
    if (frame) {
      frame.title = item.title;
      frame.style.height = item.h + 'px';
    }
  }
  renderRail(currentTab);
  if (currentTab === 'home') renderDashboard();
  renderFloating();
}

function broadcastPluginState() {
  for (const frame of document.querySelectorAll('iframe.plugin-frame')) postPluginState(frame);
}

$('rail').innerHTML = railCardProfile() + railCardPick() + railCardSession();
renderRail(currentTab);

// ——— перетаскивание карточек рельса. Карточки в DOM постоянные, поэтому тащим их
// сами: порядок переставляем insertBefore и сразу сохраняем через rail:save.
let dragWidget = null;

function railCardOf(el) {
  return el && el.closest ? el.closest('#rail .rail-card') : null;
}

function clearRailDrop() {
  for (const el of $('rail').querySelectorAll('.drop-before, .drop-after')) {
    el.classList.remove('drop-before', 'drop-after');
  }
}

$('rail').addEventListener('dragstart', (e) => {
  const card = railCardOf(e.target);
  if (!card || e.target.closest('input, textarea')) return; // не мешаем выделять текст в поиске
  dragWidget = card.dataset.widget;
  e.dataTransfer.effectAllowed = 'move';
  e.dataTransfer.setData('text/plain', dragWidget);
  card.classList.add('dragging');
});

$('rail').addEventListener('dragover', (e) => {
  if (!dragWidget) return;
  const card = railCardOf(e.target);
  clearRailDrop();
  // скрытые карточки (pick/session на других вкладках) как цель не подходят
  if (!card || card.dataset.widget === dragWidget || card.classList.contains('hidden')) return;
  e.preventDefault();
  e.dataTransfer.dropEffect = 'move';
  card.classList.add(e.clientY > card.getBoundingClientRect().top + card.offsetHeight / 2 ? 'drop-after' : 'drop-before');
});

$('rail').addEventListener('drop', (e) => {
  if (!dragWidget) return;
  const target = railCardOf(e.target);
  if (!target || target.dataset.widget === dragWidget || target.classList.contains('hidden')) return;
  e.preventDefault();
  const after = e.clientY > target.getBoundingClientRect().top + target.offsetHeight / 2;
  const card = $('rail').querySelector('.rail-card[data-widget="' + dragWidget + '"]');
  if (card) $('rail').insertBefore(card, after ? target.nextSibling : target);
  dragWidget = null;
  clearRailDrop();
  state.cfg.rail = [...$('rail').children].map((n) => n.dataset.widget);
  renderRail(currentTab);
  ipcRenderer.invoke('rail:save', state.cfg.rail);
});

$('rail').addEventListener('dragend', (e) => {
  dragWidget = null;
  clearRailDrop();
  const card = railCardOf(e.target);
  if (card) card.classList.remove('dragging');
});

// Осколки характеристик не входят в runesReforged, их иконки и подписи заданы жёстко.
const STAT_MODS = {
  5001: { name: 'Здоровье', icon: 'perk-images/StatMods/StatModsHealthPlusIcon.png' },
  5002: { name: 'Броня', icon: 'perk-images/StatMods/StatModsArmorIcon.png' },
  5003: { name: 'Сопротивление магии', icon: 'perk-images/StatMods/StatModsMagicResIcon.png' },
  5005: { name: 'Скорость атаки', icon: 'perk-images/StatMods/StatModsAttackSpeedIcon.png' },
  5007: { name: 'Ускорение умений', icon: 'perk-images/StatMods/StatModsCDRScalingIcon.png' },
  5008: { name: 'Адаптивная сила', icon: 'perk-images/StatMods/StatModsAdaptiveForceIcon.png' },
  5010: { name: 'Скорость передвижения', icon: 'perk-images/StatMods/StatModsMovementSpeedIcon.png' },
  5011: { name: 'Здоровье (рост)', icon: 'perk-images/StatMods/StatModsHealthScalingIcon.png' },
  5013: { name: 'Стойкость', icon: 'perk-images/StatMods/StatModsTenacityIcon.png' },
};

function perkById(id) {
  for (const tree of state.catalog.runeTrees) {
    for (const slot of tree.slots || []) {
      for (const perk of slot.runes || []) if (perk.id === id) return perk;
    }
  }
  return null;
}

function champById(id) {
  return state.catalog.champions.find((c) => c.id === Number(id)) || null;
}

function itemIcon(id) {
  const item = state.catalog.items[String(id)];
  const file = (item && item.image && item.image.full) || `${id}.png`;
  return `https://ddragon.leagueoflegends.com/cdn/${state.catalog.patch}/img/item/${file}`;
}

function champIcon(alias) {
  return `https://ddragon.leagueoflegends.com/cdn/${state.catalog.patch}/img/champion/${alias}.png`;
}

// финальный предмет -> его компоненты перед ним (для магазина и вики)
function expandItemComponents(ids) {
  const out = [];
  const seen = new Set();
  const add = (id) => {
    const item = state.catalog.items[String(id)];
    if (!item) return;
    for (const from of item.from || []) add(from);
    if (!seen.has(String(id))) {
      seen.add(String(id));
      out.push(Number(id));
    }
  };
  for (const id of ids || []) add(id);
  return out;
}

function renderCatalog() {
  const roles = $('roles');
  roles.innerHTML = '';
  const ICON_FILE = { top: 'top', jungle: 'jungle', middle: 'middle', bottom: 'bottom', support: 'utility', aram: 'fill', mayhem: 'fill' };
  for (const [key, label] of ROLES) {
    const b = document.createElement('button');
    b.title = label;
    b.className = key === state.pick.role ? 'active' : '';
    b.innerHTML = `<img src="../assets/positions/${ICON_FILE[key]}.png" alt="${label}" />`;
    b.onclick = () => {
      state.pick.role = key;
      renderCatalog();
      if (state.pick.alias) loadBuild({ keepRole: true });
    };
    roles.appendChild(b);
  }
  if (currentTab === 'home') renderDashboard();
}

// переключатель источника сборки: про-билды пока без источника
document.addEventListener('click', (e) => {
  const btn = e.target.closest('#buildSourceSwitch .mode');
  if (!btn) return;
  for (const b of document.querySelectorAll('#buildSourceSwitch .mode')) b.classList.toggle('active', b === btn);
  if (btn.dataset.src === 'pro') {
    $('buildNote').textContent = 'Про-билды отдельным источником не отдаются: нужен Riot API или партнёрский сайт. Статистика соло-очереди — честная и полная.';
  } else {
    $('buildNote').textContent = 'Сборка по статистике: старт → ядро → дальше.';
  }
});

// ——— жетоны под титулом: три челленджа, выбранные в профиле клиента
let medalsLoading = false;

function medalClass(tier) {
  const t = String(tier || '').toUpperCase();
  if (t === 'EMERALD') return 't-emerald';
  if (t === 'DIAMOND' || t === 'PLATINUM') return 't-diamond';
  if (t === 'MASTER' || t === 'GRANDMASTER' || t === 'CHALLENGER') return 't-master';
  return 't-silver';
}

async function fillProfileMedals(level) {
  const box = $('profileMedals');
  if (!box || medalsLoading) return;
  medalsLoading = true;
  try {
    const reg = await ipcRenderer.invoke('profile:regalia').catch(() => null);
    // рамка иконки: престиж-крест в клиенте — золотое кольцо
    const crest = document.querySelector('.profile-crest');
    if (crest && reg && reg.ok) crest.classList.toggle('prestige', reg.crestType === 'prestige');
    const tokens = (reg && reg.ok && Array.isArray(reg.tokens)) ? reg.tokens : [];
    const medals = [];
    if (tokens.length) {
      const icons = await Promise.all(tokens.map((t) => {
        if (!t.icon) return null;
        return ipcRenderer.invoke('lcu:asset', t.icon).then((a) => (a && a.ok ? a.dataUrl : null)).catch(() => null);
      }));
      tokens.forEach((t, i) => {
        const title = ((t.name || 'челлендж') + ' · ' + (t.level || '')).trim();
        medals.push(icons[i]
          ? `<span class="medal medal-token" title="${escapeHtml(title)}"><img src="${icons[i]}" alt=""></span>`
          : `<span class="medal ${medalClass(t.level)}" title="${escapeHtml(title)}">${escapeHtml(String(t.level || '?').slice(0, 1))}</span>`);
      });
    }
    // клиент молчит — хотя бы уровень не теряем
    if (!medals.length && Number.isFinite(Number(level))) {
      medals.push(`<span class="medal" title="Уровень ${level}">${Number(level)}</span>`);
    }
    box.innerHTML = medals.join('');
  } finally {
    medalsLoading = false;
  }
}

function renderStatus(s) {
  const connected = s.clientConnected;
  if (s.appVersion) $('version').textContent = (s.appPackaged ? '' : 'dev ') + s.appVersion;
  if (s.updateFailed) setUpdateStatus('обновление не встало — качай zip вручную', 'warn');
  if (connected && s.summoner) {
    $('avatar').src = `https://ddragon.leagueoflegends.com/cdn/${state.catalog.patch}/img/profileicon/${s.summoner.profileIconId}.png`;
    $('nick').textContent = `${s.summoner.gameName}#${s.summoner.tagLine}`;
    $('lvl').textContent = `${s.summoner.summonerLevel}`;
    fillProfileMedals(s.summoner.summonerLevel);
    const title = $('title');
    if (s.title) {
      title.textContent = s.title;
      title.classList.remove('hidden');
    } else {
      title.classList.add('hidden');
    }
  } else {
    $('avatar').removeAttribute('src');
    $('nick').textContent = 'профиль не загружен';
    $('lvl').textContent = '—';
    $('title').classList.add('hidden');
  }
  const roleLabel = state.pick.mayhem && state.pick.role === 'aram'
    ? 'ARAM Mayhem'
    : (ROLES.find(([k]) => k === state.pick.role) || [, '—'])[1];
  $('chipInfo').textContent = `Патч ${state.catalog.patch || '—'} · позиция «${roleLabel}»`;
  const statusText = s.error
    ? s.error
    : connected
      ? `Клиент подключён${s.summoner ? ' · ' + s.summoner.gameName + '#' + s.summoner.tagLine : ''}`
      : 'Клиент Лиги не запущен';

  if (s.error) {
    $('statusText').textContent = statusText;
    $('connDot').className = 'dot off';
    $('connDot').title = statusText;
  } else {
    $('statusText').textContent = statusText;
    $('connDot').className = connected ? 'dot' : 'dot off';
    $('connDot').title = statusText;
  }
  $('btnRunes').disabled = !connected || !(s.champSelect && s.champSelect.active);
  $('btnRunes').title = $('btnRunes').disabled
    ? 'Руны можно вставить только во время выбора чемпиона'
    : 'Вставить руны в клиент';
  $('btnItems').disabled = !connected;
}

function renderChampSelect(s) {
  const box = $('champSelect');
  const cs = s.champSelect || {};
  if (!cs.active || !cs.enemies || !cs.enemies.length) {
    box.classList.add('hidden');
    $('pickTips').innerHTML = '';
    return;
  }
  box.classList.remove('hidden');
  const list = $('enemyList');
  list.innerHTML = '';
  for (const id of cs.enemies) {
    const champ = champById(id);
    if (!champ) continue;
    const div = document.createElement('div');
    div.className = 'enemy';
    const img = document.createElement('img');
    img.className = 'icon small round';
    img.src = champIcon(champ.alias);
    const name = document.createElement('span');
    name.textContent = champ.name;
    div.append(img, name);
    div.onclick = () => showTips([champ.name], 'pickTips');
    list.appendChild(div);
  }
  $('pickHint').textContent =
    'Нажми на чемпиона врага — покажу, как против него стоять. Подбор «кого взять» по винрейту появится во второй версии.';
  showTips(cs.enemies.map((id) => (champById(id) || {}).name).filter(Boolean), 'pickTips');
}

async function showTips(names, target = 'tips') {
  const box = $(target);
  box.innerHTML = '';
  for (const name of names) {
    const tip = await ipcRenderer.invoke('counter:tip', name);
    if (!tip) continue;
    const div = document.createElement('div');
    div.className = 'tip';
    div.innerHTML = `<b>${name}</b> — ${tip}`;
    box.appendChild(div);
  }
  if (!box.children.length) box.innerHTML = '<div class="muted">Советов против этих чемпионов пока нет.</div>';
  if ($('tipsTitle')) $('tipsTitle').classList.toggle('hidden', !box.children.length);
}

const GROUP_LABELS = {
  'Starting Items': 'Старт',
  'Core Build': 'Ядро (предметы 1–3)',
  'Item 4': '4-й предмет',
  'Item 5': '5-й предмет',
  'Item 6': '6-й предмет (альтернатива)',
};
const GROUP_ORDER = ['Starting Items', 'Core Build', 'Item 4', 'Item 5', 'Item 6'];

// имя с lolalytics («Aurelion Sol») -> наш чемпион по alias («AurelionSol»)
function champByEnName(name) {
  const norm = (s) => String(s || '').toLowerCase().replace(/[^a-z]/g, '');
  const key = norm(name);
  return state.catalog.champions.find((c) => norm(c.alias) === key) || null;
}

function renderCounters(counters) {
  const box = $('counters');
  const title = $('countersTitle');
  if (!box || !title) return;
  const groups = [
    ['Хорошие матчапы', (counters && counters.strong) || [], 'good'],
    ['Плохие матчапы', (counters && counters.weak) || [], 'bad'],
  ].filter(([, list]) => list.length);
  title.classList.toggle('hidden', !groups.length);
  box.innerHTML = groups.map(([label, list, cls]) => `
    <div class="counter-group">
      <div class="counter-label ${cls}">${label}</div>
      <div class="row">
        ${list.map((row) => {
          const en = typeof row === 'string' ? row : row.name;
          const wr = typeof row === 'string' ? null : row.wr;
          const eff = typeof row === 'string' ? null : row.effect;
          const c = champByEnName(en);
          const name = c ? c.name : en;
          const icon = c ? `<img class="icon small round" src="${champIcon(c.alias)}" alt="">` : '';
          const pick = c ? ` data-pick="champ:${c.id}" data-name="${c.name}"` : '';
          const pct = wr ? `<span class="counter-wr">${Math.round(wr)}%</span>` : '';
          const effHtml = eff === null || eff === undefined ? ''
            : `<span class="counter-eff ${eff >= 0 ? 'up' : 'down'}">${eff >= 0 ? '+' : ''}${eff.toFixed(1)}</span>`;
          return `<span class="counter-champ"${pick} title="${eff !== null && eff !== undefined ? `факт ${wr}% против ожидания` : ''}">${icon}<b>${name}</b>${pct}${effHtml}</span>`;
        }).join('')}
      </div>
    </div>`).join('');
}

async function renderBuild(build) {
  currentBuild = build;
  setBuildVisible(true);
  const champ = state.catalog.champions.find((c) => c.alias === build.championKey) || { name: build.championKey, id: 0 };

  $('champName').textContent = champ.name;
  $('champIcon').src = champIcon(build.championKey);
  const plate = $('plateChamp');
  if (plate) plate.textContent = champ.name;
  const roleLabel = state.pick.mayhem && build.role === 'aram'
    ? 'ARAM Mayhem'
    : (ROLES.find(([k]) => k === build.role) || [, build.role])[1];
  $('buildMeta').textContent = `${roleLabel} · патч ${build.patch} · данные от ${String(build.sourceDate).slice(0, 10)}`;

  // статистика по миру (тир, винрейт, пикрейт) — как в Blitz, только бесплатно
  const statsBox = $('worldStats');
  if (statsBox) {
    const st = build.stats || {};
    const chip = (label, value, cls) => value === null || value === undefined ? '' : `<div class="wstat ${cls || ''}"><b>${value}</b><span>${label}</span></div>`;
    statsBox.innerHTML = [
      chip('тир', st.tier, 'tier'),
      chip('винрейт', st.winrate !== null ? st.winrate + ' %' : null),
      chip('Δ винрейта', st.wrDelta !== null ? (st.wrDelta > 0 ? '+' : '') + st.wrDelta + ' %' : null, st.wrDelta > 0 ? 'good' : 'bad'),
      chip('пикрейт', st.pickrate !== null ? st.pickrate + ' %' : null),
      chip('банрейт', st.banrate !== null ? st.banrate + ' %' : null),
    ].join('');
  }

  const runes = $('runes');
  runes.innerHTML = '';
  const runeBtn = $('btnRunes');
  if (runeBtn) runeBtn.disabled = !build.runes;
  const runeIds = build.runes && Array.isArray(build.runes.selectedPerkIds) ? build.runes.selectedPerkIds : [];
  for (const id of runeIds) {
    const perk = perkById(id);
    const shard = STAT_MODS[id];
    if (!perk && !shard) continue;
    const img = document.createElement('img');
    img.className = 'icon round' + (perk ? '' : ' shard');
    img.src = perkBase + (perk ? perk.icon : shard.icon);
    img.title = perk ? perk.name : shard.name;
    img.dataset.pick = (perk ? 'rune:' : 'shard:') + id;
    img.dataset.name = perk ? perk.name : shard.name;
    runes.appendChild(img);
  }

  // порядок покупки как в Blitz: старт, затем финальные предметы по очереди,
  // а под каждым — его компоненты. Альтернативы убраны в свёрнутый блок.
  const items = $('items');
  items.innerHTML = '';
  const it = build.items || {};
  const itemName = (id) => (state.catalog.items[String(id)] || {}).name || 'предмет ' + id;
  const itemImg = (id, cls = '') => {
    const name = itemName(id);
    return `<img class="icon small ${cls}" src="${itemIcon(id)}" title="${name}" alt="${name}" data-pick="item:${id}" data-name="${name}">`;
  };
  const startItems = it.start || [];
  const finals = [...(it.core || []), ...(it.later || [])]
    .filter((id, i, all) => all.indexOf(id) === i);

  if (startItems.length) {
    items.insertAdjacentHTML('beforeend', `
      <div class="build-line">
        <span class="build-line-label">Старт</span>
        <div class="row">${startItems.map((id) => itemImg(id)).join('')}</div>
      </div>`);
  }
  if (finals.length) {
    const slots = finals.map((id, i) => {
      const parts = ((state.catalog.items[String(id)] || {}).from || [])
        .filter((cid) => state.catalog.items[String(cid)]);
      return `<div class="build-slot">
        <div class="build-slot-head"><span class="build-slot-num">${i + 1}</span>${itemImg(id, 'build-slot-final')}</div>
        <div class="build-slot-parts">${parts.map((cid) => itemImg(cid, 'build-slot-part')).join('')}</div>
        <div class="build-slot-name">${itemName(id)}</div>
      </div>`;
    }).join('');
    items.insertAdjacentHTML('beforeend', `
      <div class="build-line">
        <span class="build-line-label">Сборка</span>
        <div class="build-track">${slots}</div>
      </div>`);
  }
  if ((it.alternatives || []).length) {
    items.insertAdjacentHTML('beforeend', `
      <details class="build-alts">
        <summary>Альтернативы — если не хватает золота или нужен другой стиль</summary>
        <div class="row">${it.alternatives.map((id) => itemImg(id)).join('')}</div>
      </details>`);
  }

  // порядок покупки и ситуативные предметы — как в клиенте
  const order = [...(it.core || []), ...(it.later || [])]
    .filter((id, i, all) => all.indexOf(id) === i);
  const orderBox2 = $('buildOrder');
  orderBox2.innerHTML = order.length
    ? `<div class="build-line"><span class="build-line-label">Порядок</span><div class="build-order-row">${order.map((id) => itemImg(id, 'build-order-icon')).join('<span class="build-order-arrow">›</span>')}</div></div>`
    : '';
  const sit = it.situational || [];
  const sitBox = $('situational');
  sitBox.classList.toggle('hidden', !sit.length);
  sitBox.innerHTML = sit.length
    ? `<div class="build-line"><span class="build-line-label">Ситуативные</span><div class="row">${sit.map((id) => itemImg(id)).join('')}</div></div>`
    : '';

  // про-игры: реальные сборки про-игроков с ником, командой и датой (Leaguepedia)
  const idByName = new Map(
    Object.entries(state.catalog.items || {}).map(([id, item]) => [String(item.name || '').toLowerCase(), Number(id)])
  );
  const proRows = (build.proBuilds || [])
    .map((pro) => ({
      player: pro.player || '',
      team: pro.team || '',
      when: String(pro.date || '').slice(0, 10),
      ids: (pro.items || []).map((name) => idByName.get(String(name).toLowerCase())).filter(Boolean),
    }))
    .filter((pro) => pro.ids.length);
  const proBox = $('proBuilds');
  proBox.classList.toggle('hidden', !proRows.length);
  proBox.innerHTML = proRows.length
    ? `<div class="build-line">
        <span class="build-line-label">Про-игры</span>
        <div class="pro-list">
          ${proRows.map((pro) => `
            <div class="pro-row">
              <div class="pro-who">
                <span class="pro-player">${escapeHtml(pro.player)}</span>
                <span class="muted small">${escapeHtml([pro.team, pro.when].filter(Boolean).join(' · '))}</span>
              </div>
              <div class="row">${pro.ids.map((id) => itemImg(id)).join('')}</div>
            </div>`).join('')}
          <a class="pro-link" data-url="https://pros.lol/champion/${build.championKey.toLowerCase()}/probuilds/">Ещё про-сборки →</a>
        </div>
      </div>`
    : '';
  const proLink = proBox.querySelector('.pro-link');
  if (proLink) proLink.onclick = () => ipcRenderer.invoke('open:external', proLink.dataset.url);

  $('build').style.backgroundImage = `linear-gradient(180deg, rgba(22,16,34,0.93), rgba(16,12,26,0.96)), url("https://ddragon.leagueoflegends.com/cdn/img/champion/splash/${build.championKey}_0.jpg")`;
  $('build').style.backgroundSize = 'cover';
  $('build').style.backgroundPosition = 'center top';

  // сборки по собственным матчам: какие первые предметы реально работают у неё
  const myBox = $('myBuilds');
  myBox.innerHTML = '';
  const champForBuild = state.catalog.champions.find((c) => c.alias === build.championKey);
  if (champForBuild) {
    const mb = await ipcRenderer.invoke('mybuilds:get', champForBuild.id).catch(() => null);
    if (mb && mb.ok && mb.builds.length) {
      const rows = mb.builds.map((b) => `
        <div class="mybuild">
          <div class="row">${b.items.map((id) => `<img class="icon small" src="${itemIcon(id)}" alt="">`).join('')}</div>
          <div class="muted small">${b.games} игр · <span class="${b.winrate >= 55 ? 'good' : b.winrate < 45 ? 'bad' : ''}">${b.winrate} %</span></div>
        </div>`).join('');
      myBox.innerHTML = `<h2 style="margin-top:18px">Твои сборки на этом чемпионе</h2><div class="mybuilds-row">${rows}</div>`;
    }
  }

  // эффективность предметов по своим матчам
  const itemBox = $('itemStats');
  itemBox.innerHTML = '';
  if (champForBuild) {
    const is = await ipcRenderer.invoke('itemstats:get', champForBuild.id).catch(() => null);
    if (is && is.ok && is.items.length) {
      const rows = is.items.slice(0, 10).map((it) => `
        <div class="istat">
          <img class="icon small" src="${itemIcon(it.id)}" alt="">
          <div class="istat-name">${(state.catalog.items[String(it.id)] || {}).name || it.id}</div>
          <div class="istat-num">${it.games}</div>
          <div class="istat-num">${it.winrate} %</div>
          <div class="istat-delta ${it.delta > 0 ? 'good' : it.delta < 0 ? 'bad' : ''}">${it.delta > 0 ? '+' : ''}${it.delta} %</div>
        </div>`).join('');
      itemBox.innerHTML = `
        <h2 style="margin-top:18px">Эффективность предметов</h2>
        <div class="muted small" style="margin-bottom:8px">По твоим матчам на этом чемпионе. Твой средний винрейт — ${is.baseline} %.</div>
        <div class="istat-head"><span></span><span>предмет</span><span>игр</span><span>винрейт</span><span>Δ</span></div>
        ${rows}`;
    }
  }

  const skills = $('skills');
  skills.innerHTML = '';
  (build.skills || []).forEach((letter, i) => {
    if (i) {
      const arrow = document.createElement('span');
      arrow.className = 'arrow';
      arrow.textContent = '›';
      skills.appendChild(arrow);
    }
    const s = document.createElement('div');
    s.className = 'skill';
    s.textContent = letter.toUpperCase();
    skills.appendChild(s);
  });

  // порядок прокачки по уровням, как в справочниках: строки Q/W/E/R и клетки уровней
  const orderBox = $('skillOrder');
  orderBox.innerHTML = '';
  const rows = build.skillRows || [];
  if (rows.length) {
    const cols = 18; // уровни 1–18, как в клиенте
    orderBox.innerHTML = rows.map((row) => `
      <div class="skill-row">
        <span class="skill-name ${row.skill}">${row.skill}</span>
        ${Array.from({ length: cols }, (_, i) => {
          const on = row.points.includes(i + 1);
          return `<div class="skill-cell ${row.skill} ${on ? 'on' : ''}">${on ? i + 1 : ''}</div>`;
        }).join('')}
      </div>`).join('');
  }

  renderCounters(build.counters);
  $('buildNote').textContent = build.role === 'mayhem'
    ? 'Билд ARAM Mayhem: предметы с OP.GG Mayhem, руны и умения с lolalytics ARAM.' + (build.runes ? '' : ' Руны сайт не отдал.')
    : build.role === 'aram'
      ? 'Билд для ARAM: предметы и порядок умений с lolalytics ARAM.' + (build.runes ? '' : ' Руны сайт не отдал.')
      : 'Порядок покупки — слева направо. Мелкие иконки под предметом — из чего он собирается.';
  renderMayhemAugments(build);
  $('notice').textContent = '';

  const jungleBox = $('jungle');
  const jungleTitle = $('jungleTitle');
  if (build.role === 'jungle') {
    const route = await ipcRenderer.invoke('jungle:get', champ.id);
    jungleTitle.classList.remove('hidden');
    jungleBox.classList.remove('hidden');
    jungleBox.innerHTML = `<div class="row">${(route.path || [])
      .map((step) => `<span class="skill" style="min-width:auto;padding:0 10px;font-size:13px">${step}</span>`)
      .join('<span class="arrow">›</span>')}</div>
      ${route.note ? `<div class="muted" style="margin-top:8px">${route.note}</div>` : ''}`;
  } else {
    jungleTitle.classList.add('hidden');
    jungleBox.classList.add('hidden');
  }
}

async function renderMayhemAugments(build) {
  const box = $('mayhemAugments');
  const list = $('mayhemAugmentsList');
  const meta = $('mayhemAugmentsMeta');
  if (!box || !list) return;
  const show = build.role === 'mayhem' || (build.role === 'aram' && state.pick.mayhem);
  box.classList.toggle('hidden', !show);
  if (!show) {
    list.innerHTML = '';
    return;
  }
  list.innerHTML = '<div class="muted small">Загружаю аугменты…</div>';
  meta.textContent = '';
  const res = await ipcRenderer.invoke('augments:mayhem', build.championKey).catch(() => null);
  if (!currentBuild || currentBuild.championKey !== build.championKey) return;
  if (!res || !res.ok || !Array.isArray(res.augments) || !res.augments.length) {
    list.innerHTML = '';
    meta.textContent = res && res.error ? 'Не удалось получить аугменты: ' + res.error : 'Нет данных по аугментам.';
    return;
  }
  meta.textContent = `источник: arammayhem.com · обновлено ${String(res.updatedAt || '').slice(0, 10)}`;
  list.innerHTML = res.augments.slice(0, 12).map((a) => {
    const tier = String(a.tier || '').toUpperCase();
    const tierClass = tier ? tier.toLowerCase().replace('+', 'p') : 'none';
    return `<div class="mayhem-augment">
      ${a.image ? `<img src="${a.image}" alt="" loading="lazy" onerror="this.style.visibility='hidden'">` : ''}
      <div class="mayhem-augment-body">
        <div class="mayhem-augment-name">${escapeHtml(a.name)}</div>
        <div class="mayhem-augment-meta">
          <span class="mayhem-tier mayhem-tier-${tierClass}">${escapeHtml(tier || '—')}</span>
          <span class="muted small">${escapeHtml(a.rarity || '')}${a.appearance === null ? '' : ' · ' + a.appearance + '%'}</span>
        </div>
      </div>
    </div>`;
  }).join('');
}

async function loadBuild(options = {}) {
  const champ = state.catalog.champions.find((c) => c.name === $('champSearch').value.trim());
  if (!champ) return;
  const prevAlias = state.pick.alias;
  state.pick.alias = champ.alias;
  // Роль из клиента (или ARAM) важнее «типовой» роли чемпиона.
  const inAram = Boolean(lastState && lastState.champSelect && lastState.champSelect.isAram);
  const keepAram = (state.pick.role === 'aram' || state.pick.role === 'mayhem') && inAram;
  if (prevAlias !== champ.alias && !options.keepRole && !keepAram) {
    const roleRes = await ipcRenderer.invoke('wiki:default-role', champ.alias).catch(() => null);
    if (roleRes && roleRes.ok && roleRes.role) {
      state.pick.role = roleRes.role;
      renderCatalog();
    }
  }
  savePick();
  $('notice').textContent = 'Загружаю билд…';
  setBuildVisible(true);
  const res = await ipcRenderer.invoke('build:get', { alias: champ.alias, role: state.pick.role });
  if (res.error || !res.build) {
    setBuildVisible(false);
    $('overviewHint').textContent = res.error || 'Нет данных по этому чемпиону.';
    return;
  }
  renderBuild(res.build);
}

$('champSearch').addEventListener('change', loadBuild);

// поиск чемпиона: свой список вместо нативного datalist — тот светится белым на тёмном фоне
function renderChampSuggest() {
  const box = $('champSuggest');
  const q = $('champSearch').value.trim().toLowerCase();
  if (!q) return box.classList.add('hidden');
  const list = state.catalog.champions
    .filter((c) => c.name.toLowerCase().includes(q) || String(c.alias).toLowerCase().includes(q))
    .slice(0, 8);
  if (!list.length) return box.classList.add('hidden');
  box.innerHTML = list.map((c) =>
    `<button class="champ-suggest-item" data-name="${c.name}"><img src="${champIcon(c.alias)}" alt=""><span>${c.name}</span></button>`).join('');
  box.classList.remove('hidden');
}

function pickSuggestion(name) {
  $('champSearch').value = name;
  $('champSuggest').classList.add('hidden');
  loadBuild();
}

$('champSearch').addEventListener('input', renderChampSuggest);
$('champSearch').addEventListener('focus', () => { if ($('champSearch').value.trim()) renderChampSuggest(); });
$('champSearch').addEventListener('blur', () => setTimeout(() => $('champSuggest').classList.add('hidden'), 120));
$('champSearch').addEventListener('keydown', (e) => {
  if (e.key !== 'Enter') return;
  const first = $('champSuggest').querySelector('.champ-suggest-item');
  if (first) {
    e.preventDefault();
    pickSuggestion(first.dataset.name);
  }
});
$('champSuggest').addEventListener('mousedown', (e) => {
  const btn = e.target.closest('.champ-suggest-item');
  if (!btn) return;
  e.preventDefault();
  pickSuggestion(btn.dataset.name);
});

$('btnRunes').onclick = async () => {
  if (!currentBuild) return;
  const res = await ipcRenderer.invoke('apply:runes', {
    championName: $('champName').textContent,
    runes: currentBuild.runes,
  });
  $('notice').textContent = res.ok ? 'Руны вставлены в клиент.' : 'Ошибка: ' + res.error;
};

$('btnItems').onclick = async () => {
  if (!currentBuild) return;
  const champ = state.catalog.champions.find((c) => c.alias === currentBuild.championKey);
  const bi = currentBuild.items || {};
  const core = expandItemComponents(bi.core);
  const later = expandItemComponents(bi.later).filter((id) => !core.includes(id));
  const chunk = (type, ids) => {
    const out = [];
    for (let i = 0; i < ids.length; i += 6) {
      out.push({ type: i ? type + ' ' + (i / 6 + 1) : type, items: ids.slice(i, i + 6).map((id) => ({ id, count: 1 })) });
    }
    return out;
  };
  const blocks = [
    ...chunk('Старт', bi.start || []),
    ...chunk('Ядро', core),
    ...chunk('Дальше', later),
    ...chunk('Альтернативы', bi.alternatives || []),
  ].filter((b) => b.items.length);
  const res = await ipcRenderer.invoke('apply:items', {
    championId: champ ? champ.id : 0,
    name: 'STELLARIA · ' + (champ ? champ.name : currentBuild.championKey),
    blocks,
  });
  $('notice').textContent = res.ok
    ? 'Сборка записана в клиент. В магазине она появится со следующей игры: наборы он читает на старте матча.'
    : 'Ошибка: ' + res.error;
};

// Лобби говорит за игрока: позиция и выбранный чемпион подтягиваются из клиента сами.
function savePick() {
  try {
    localStorage.setItem('stellaria:pick', JSON.stringify({ alias: state.pick.alias, role: state.pick.role, mayhem: state.pick.mayhem }));
  } catch {}
}

// После перезапуска приложения чемпион не должен теряться: последний пик лежит в localStorage
function restorePick() {
  let saved = null;
  try {
    saved = JSON.parse(localStorage.getItem('stellaria:pick') || 'null');
  } catch {}
  if (!saved || !saved.alias) return;
  const champ = state.catalog.champions.find((c) => c.alias === saved.alias);
  if (!champ) return;
  state.pick.alias = champ.alias;
  // ARAM — состояние текущего матча, а не постоянная роль для билда
  if (saved.role && saved.role !== 'aram' && saved.role !== 'mayhem') state.pick.role = saved.role;
  state.pick.mayhem = saved.mayhem === true;
  $('champSearch').value = champ.name;
  renderCatalog();
  loadBuild();
}

function syncFromClient(s) {
  if (!s) return;
  const cs = s.champSelect || {};
  if (!cs.active) return;
  let changed = false;
  const clientRole = cs.myRole || (cs.isAram ? 'aram' : null);
  if (clientRole && clientRole !== state.pick.role) {
    state.pick.role = clientRole;
    changed = true;
  }
  const mayhem = Boolean(cs.isMayhem);
  if (mayhem !== state.pick.mayhem) {
    state.pick.mayhem = mayhem;
    changed = true;
  }
  if (cs.myChampionId) {
    const champ = champById(cs.myChampionId);
    if (champ && champ.alias !== state.pick.alias) {
      state.pick.alias = champ.alias;
      $('champSearch').value = champ.name;
      changed = true;
      if (typeof showToast === 'function') showToast('Пик: ' + champ.name + ' — загружаю билд', 'good');
      // пик должен открыть билд, даже если сейчас открыта другая вкладка
      if ($('viewBuild').classList.contains('hidden')) showTab('build');
    }
  }
  if (changed) {
    savePick();
    renderCatalog();
    // роль из клиента не должна перебиваться «типовой» ролью чемпиона
    if (state.pick.alias) loadBuild({ keepRole: Boolean(clientRole) });
  }
}

ipcRenderer.on('catalog', (_e, catalog) => {
  if (!catalog || !catalog.champions) return;
  state.catalog = catalog;
  renderCatalog();
});

ipcRenderer.on('state', (_e, s) => {
  lastState = s;
  pluginWidgets = Array.isArray(s.plugins) ? s.plugins : [];
  syncPluginRail();
  broadcastPluginState();
  renderStatus(s);
  renderChampSelect(s);
  syncFromClient(s);
  if (typeof wikiSelectPicked === 'function' && !$('wikiOverlay').classList.contains('hidden')) wikiSelectPicked();
});

(async () => {
  const s = await ipcRenderer.invoke('state:get');
  lastState = s;
  pluginWidgets = Array.isArray(s.plugins) ? s.plugins : [];
  syncPluginRail();
  state.catalog = s.catalog;
  renderCatalog();
  renderStatus(s);
  syncFromClient(s); // если приложение запустили прямо во время пика
  if (!state.pick.alias) restorePick(); // иначе поднимаем последний пик — он не должен теряться при перезапуске
})();

// ——— вкладки
const TABS = {
  home: ['viewHome', 'tabHome'],
  build: ['viewBuild', 'tabBuild'],
  matches: ['viewMatches', 'tabMatches'],
  pool: ['viewPool', 'tabPool'],
  ranks: ['viewRanks', 'tabRanks'],
  review: ['viewReview', 'tabReview'],
  aram: ['viewAram', 'tabAram'],
  tft: ['viewTft', 'tabTft'],
  tier: ['viewTier', 'tabTier'],
};

function showTab(which) {
  currentTab = which;
  for (const [key, [view, tab]] of Object.entries(TABS)) {
    $(view).classList.toggle('hidden', key !== which);
    $(tab).classList.toggle('active', key === which);
  }
  renderRail(which);
  if (which === 'home') renderDashboard();
  if (which === 'matches') loadMatches();
  if (which === 'pool') loadPool();
  if (which === 'ranks') loadRanks();
  if (which === 'review') loadReview();
  if (which === 'aram') loadAram();
  if (which === 'tft') loadTft();
  if (which === 'tier') loadTier();
}

$('tabHome').onclick = () => showTab('home');
$('tabBuild').onclick = () => showTab('build');
$('tabMatches').onclick = () => showTab('matches');
$('tabPool').onclick = () => showTab('pool');
$('tabRanks').onclick = () => showTab('ranks');
$('tabReview').onclick = () => showTab('review');
$('tabAram').onclick = () => showTab('aram');
$('tabTft').onclick = () => showTab('tft');
$('tabTier').onclick = () => showTab('tier');
$('profileLink').onclick = () => ipcRenderer.invoke('open:profile');

// ——— дашборд: первая вкладка, сетка 1–4 колонок
function pluginDashboardItems() {
  const items = [];
  for (const p of pluginWidgets) {
    if (!p || typeof p.id !== 'string') continue;
    const seen = new Set();
    for (const w of p.dashboard || []) {
      if (!w || typeof w.id !== 'string' || !WIDGET_ID.test(w.id) || seen.has(w.id)) continue;
      seen.add(w.id);
      items.push({
        key: p.id + ':' + w.id,
        plugin: p,
        widget: w,
        version: p.version || '',
        title: typeof w.title === 'string' && w.title.trim() ? w.title : t('plugins_widget_frame'),
        w: clampSize(w.w, 1, 4, 1),
        h: clampSize(w.h, 80, 800, 220),
        entry: typeof w.entry === 'string' ? w.entry : '',
      });
    }
  }
  return items;
}

function dashboardChampion() {
  const champs = (state.catalog && state.catalog.champions) || [];
  if (!champs.length) return null;
  const day = Math.floor(Date.now() / 86400000);
  return champs[day % champs.length];
}

function dashboardPluginCard(item, cols) {
  const card = document.createElement('section');
  card.className = 'card dash-card plugin-card';
  card.dataset.widget = 'dash:' + item.key;
  card.dataset.dashId = 'plugin:' + item.key;
  card.dataset.dashW = String(item.w);
  const title = document.createElement('h2');
  title.className = 'plugin-card-title';
  title.textContent = item.title;
  card.appendChild(title);
  const frame = document.createElement('iframe');
  frame.className = 'plugin-frame';
  frame.setAttribute('sandbox', 'allow-scripts');
  frame.title = item.title;
  frame.style.height = item.h + 'px';
  frame.addEventListener('load', () => postPluginState(frame));
  frame.src = pluginFileUrl(item.plugin.id, item.entry);
  card.appendChild(frame);
  return card;
}

let dashEditing = false;
let dashDraft = null;

function dashView() {
  if (dashDraft) return dashDraft;
  return {
    layout: Array.isArray(state.cfg.dashboardLayout) ? state.cfg.dashboardLayout : [],
    hidden: Array.isArray(state.cfg.dashboardHidden) ? state.cfg.dashboardHidden : [],
  };
}

function dashWidgetCatalog() {
  const items = [
    { id: 'champ', title: 'Чемпион дня' },
    { id: 'data', title: 'Патч и данные' },
    { id: 'links', title: 'Быстрый доступ' },
    { id: 'plugins', title: 'Плагины' },
  ];
  for (const p of pluginDashboardItems()) items.push({ id: 'plugin:' + p.key, title: p.title });
  return items;
}

function renderDashToolbar(view) {
  const bar = $('dashToolbar');
  if (!bar) return;
  if (!dashEditing) {
    bar.classList.remove('editing');
    bar.innerHTML = '<button id="dashEdit" class="dash-gear" title="Редактировать главную">⚙</button>';
    $('dashEdit').onclick = () => {
      dashDraft = {
        layout: JSON.parse(JSON.stringify(state.cfg.dashboardLayout || [])),
        hidden: [...(state.cfg.dashboardHidden || [])],
      };
      dashEditing = true;
      renderDashboard();
    };
    return;
  }
  bar.classList.add('editing');
  bar.innerHTML = `<span class="dash-mode">Режим редактирования</span>
    <button id="dashAdd" class="ghost">+ Виджет</button>
    <button id="dashSave" class="primary">Сохранить</button>
    <button id="dashCancel" class="ghost">Отмена</button>
    <div class="dash-add-list hidden" id="dashAddList"></div>`;
  const hidden = new Set(view.hidden || []);
  const avail = dashWidgetCatalog().filter((w) => hidden.has(w.id));
  const list = $('dashAddList');
  if (!avail.length) {
    const empty = document.createElement('div');
    empty.className = 'muted small';
    empty.textContent = 'Все виджеты на месте';
    list.appendChild(empty);
  } else {
    for (const w of avail) {
      const b = document.createElement('button');
      b.textContent = w.title;
      b.onclick = () => {
        if (!dashDraft) return;
        dashDraft.hidden = (dashDraft.hidden || []).filter((x) => x !== w.id);
        renderDashboard();
      };
      list.appendChild(b);
    }
  }
  $('dashAdd').onclick = () => list.classList.toggle('hidden');
  $('dashSave').onclick = () => {
    if (!dashDraft) return;
    const layout = [...$('dashboard').children]
      .filter((c) => c.dataset && c.dataset.dashId)
      .map((c) => {
        const item = { id: c.dataset.dashId };
        const w = Number(c.dataset.dashW);
        const h = Number(c.dataset.dashH);
        if (w) item.w = w;
        if (h) item.h = h;
        return item;
      });
    state.cfg.dashboardLayout = layout;
    state.cfg.dashboardHidden = [...dashDraft.hidden];
    ipcRenderer.invoke('config:set', { dashboardLayout: layout, dashboardHidden: state.cfg.dashboardHidden });
    dashEditing = false;
    dashDraft = null;
    renderDashboard();
  };
  $('dashCancel').onclick = () => {
    dashEditing = false;
    dashDraft = null;
    renderDashboard();
  };
}

function renderDashboard() {
  const box = $('dashboard');
  if (!box) return;
  const cols = [1, 2, 3, 4].includes(Number(state.cfg.dashboardColumns)) ? Number(state.cfg.dashboardColumns) : 3;
  const champ = dashboardChampion();
  const patch = (state.catalog && state.catalog.patch) || '—';
  const plugins = pluginDashboardItems();
  const view = dashView();
  const sig = JSON.stringify([cols, patch, champ && champ.alias, plugins.map((p) => [p.key, p.w, p.h, p.title, p.version, p.entry]), view.layout, view.hidden, dashEditing]);
  renderDashToolbar(view);
  if (box.dataset.sig === sig) return;
  box.dataset.sig = sig;
  box.dataset.cols = String(cols);
  const art = champ
    ? `<section class="card dash-card dash-champ" data-dash-id="champ" data-dash-w="1">
        <div class="dash-champ-art" style="background-image:url('https://ddragon.leagueoflegends.com/cdn/img/champion/splash/${champ.alias}_0.jpg')"></div>
        <div class="dash-champ-body">
          <div class="dash-kicker">Чемпион дня</div>
          <div class="dash-title">${champ.name}</div>
          <div class="muted small">${(champ.tags || []).join(' · ')}</div>
          <button class="primary" id="dashOpenWiki">Открыть в вики</button>
        </div>
      </section>`
    : '';
  box.innerHTML = `
    ${art}
    <section class="card dash-card" data-dash-id="data" data-dash-w="1">
      <h2>Патч и данные</h2>
      <div class="mini">Патч: <b>${patch}</b></div>
      <div class="mini">Билды и винрейты: <b>lolalytics</b></div>
      <div class="mini">Видео способностей: <b>Riot CDN</b></div>
      <div class="mini">Гайды: <b>stellaria-guides</b></div>
    </section>
    <section class="card dash-card" data-dash-id="links" data-dash-w="1">
      <h2>Быстрый доступ</h2>
      <div class="dash-links">
        <button data-go="tier">Тир-лист</button>
        <button data-go="matches">Мои матчи</button>
        <button data-go="pool">Пул</button>
        <button data-go="wiki">Вики</button>
      </div>
    </section>
    <section class="card dash-card" data-dash-id="plugins" data-dash-w="1">
      <h2>Плагины</h2>
      <div class="muted small">Виджеты плагинов встают сюда, постоянные живут в рельсе слева, оверлейные — поверх игры. Карточки можно двигать и растягивать.</div>
    </section>`;
  if (champ) {
    const btn = $('dashOpenWiki');
    if (btn) {
      btn.onclick = () => {
        document.getElementById('wikiOverlay').classList.remove('hidden');
        wikiSetTab('champions');
        openWikiEntry(champ.alias, champ.name);
      };
    }
  }
  for (const b of box.querySelectorAll('[data-go]')) {
    b.onclick = () => {
      const go = b.dataset.go;
      if (go === 'wiki') {
        document.getElementById('wikiOverlay').classList.remove('hidden');
        wikiSetTab('champions');
      } else showTab(go);
    };
  }
  for (const item of plugins) box.appendChild(dashboardPluginCard(item, cols));
  applyDashboardLayout(box, cols, view);
  if (dashEditing) wireDashboardCards(box, cols);
}

function applyDashboardLayout(box, cols, view) {
  const layout = (view && view.layout) || [];
  const hidden = new Set((view && view.hidden) || []);
  const cards = [...box.children].filter((c) => c.dataset && c.dataset.dashId);
  for (const c of cards) if (hidden.has(c.dataset.dashId)) c.remove();
  const visible = [...box.children].filter((c) => c.dataset && c.dataset.dashId);
  const byId = new Map(visible.map((c) => [c.dataset.dashId, c]));
  const order = [];
  for (const e of layout) {
    const card = byId.get(e.id);
    if (card && !order.includes(card)) order.push(card);
  }
  for (const c of visible) if (!order.includes(c)) order.push(c);
  for (const c of order) box.appendChild(c);
  const sizes = new Map(layout.map((e) => [e.id, e]));
  for (const card of order) {
    const e = sizes.get(card.dataset.dashId) || {};
    const w = Math.min(cols, Math.max(1, Number(e.w || card.dataset.dashW) || 1));
    card.dataset.dashW = String(w);
    card.style.gridColumn = 'span ' + w;
    if (e.h) {
      card.style.height = e.h + 'px';
      card.dataset.dashH = String(e.h);
      card.classList.add('dash-fixed');
    }
  }
}

function saveDashboardLayout() {
  const layout = [...$('dashboard').children]
    .filter((c) => c.dataset && c.dataset.dashId)
    .map((c) => {
      const item = { id: c.dataset.dashId };
      const w = Number(c.dataset.dashW);
      const h = Number(c.dataset.dashH);
      if (w) item.w = w;
      if (h) item.h = h;
      return item;
    });
  if (dashDraft) {
    dashDraft.layout = layout;
    return;
  }
  state.cfg.dashboardLayout = layout;
  ipcRenderer.invoke('config:set', { dashboardLayout: layout });
}

function wireDashboardCards(box, cols) {
  let dragCard = null;
  for (const card of box.children) {
    if (!card.dataset || !card.dataset.dashId) continue;
    card.classList.add('dash-edit');
    const del = document.createElement('button');
    del.type = 'button';
    del.className = 'dash-delete';
    del.title = 'Убрать виджет';
    del.textContent = '✕';
    del.addEventListener('click', (e) => {
      e.stopPropagation();
      if (!dashDraft) return;
      const id = card.dataset.dashId;
      dashDraft.hidden = [...new Set([...(dashDraft.hidden || []), id])];
      dashDraft.layout = (dashDraft.layout || []).filter((x) => x.id !== id);
      renderDashboard();
    });
    card.appendChild(del);

    const drag = document.createElement('button');
    drag.type = 'button';
    drag.className = 'dash-drag';
    drag.title = 'Перетащить';
    drag.textContent = '⠿';
    drag.addEventListener('mousedown', () => { card.draggable = true; });
    drag.addEventListener('mouseup', () => { card.draggable = false; });
    card.appendChild(drag);

    const resize = document.createElement('span');
    resize.className = 'dash-resize';
    resize.title = 'Изменить размер';
    card.appendChild(resize);

    card.addEventListener('dragstart', (e) => {
      if (!card.draggable) { e.preventDefault(); return; }
      dragCard = card;
      card.classList.add('dragging');
      e.dataTransfer.effectAllowed = 'move';
      e.dataTransfer.setData('text/plain', card.dataset.dashId);
    });
    card.addEventListener('dragend', () => {
      card.classList.remove('dragging');
      card.draggable = false;
      dragCard = null;
    });
    card.addEventListener('dragover', (e) => {
      if (!dragCard || dragCard === card) return;
      e.preventDefault();
      card.classList.add('drag-over');
    });
    card.addEventListener('dragleave', () => card.classList.remove('drag-over'));
    card.addEventListener('drop', (e) => {
      e.preventDefault();
      card.classList.remove('drag-over');
      if (!dragCard || dragCard === card) return;
      const r = card.getBoundingClientRect();
      const after = e.clientX - r.left > r.width / 2;
      box.insertBefore(dragCard, after ? card.nextSibling : card);
      saveDashboardLayout();
    });

    resize.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      e.stopPropagation();
      resize.setPointerCapture(e.pointerId);
      const startX = e.clientX;
      const startY = e.clientY;
      const startW = card.offsetWidth;
      const startH = card.offsetHeight;
      const colW = (box.clientWidth - 14 * (cols - 1)) / cols;
      const move = (ev) => {
        const span = Math.min(cols, Math.max(1, Math.round((startW + (ev.clientX - startX)) / (colW + 14))));
        card.dataset.dashW = String(span);
        card.style.gridColumn = 'span ' + span;
        const h = Math.max(120, Math.round(startH + (ev.clientY - startY)));
        card.dataset.dashH = String(h);
        card.style.height = h + 'px';
        card.classList.add('dash-fixed');
      };
      const up = () => {
        resize.removeEventListener('pointermove', move);
        resize.removeEventListener('pointerup', up);
        saveDashboardLayout();
      };
      resize.addEventListener('pointermove', move);
      resize.addEventListener('pointerup', up);
    });
  }
}


function floatingItems() {
  const items = [];
  for (const p of pluginWidgets) {
    if (!p || typeof p.id !== 'string') continue;
    const seen = new Set();
    for (const w of p.floating || []) {
      if (!w || typeof w.id !== 'string' || !WIDGET_ID.test(w.id) || seen.has(w.id)) continue;
      seen.add(w.id);
      items.push({
        key: p.id + ':' + w.id,
        plugin: p,
        title: w.title || p.name || 'Плагин',
        icon: typeof w.icon === 'string' ? w.icon : '✦',
        action: w.action === 'link' ? 'link' : 'panel',
        entry: typeof w.entry === 'string' ? w.entry : '',
        url: typeof w.url === 'string' ? w.url : '',
        w: clampSize(w.w, 200, 900, 340),
        h: clampSize(w.h, 160, 900, 420),
      });
    }
  }
  return items;
}

let floatSig = '';
let floatOpenKey = '';

function renderFloating() {
  const dock = $('floatingDock');
  if (!dock) return;
  const items = floatingItems();
  const sig = JSON.stringify(items.map((i) => [i.key, i.title, i.icon, i.action, i.entry, i.url, i.w, i.h]));
  if (sig === floatSig) return;
  floatSig = sig;
  for (const el of [...dock.children]) el.remove();
  closeFloatPanel();
  const pos = state.cfg.floatingPositions || {};
  items.forEach((item, idx) => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'float-btn';
    btn.title = item.title;
    btn.dataset.key = item.key;
    if (/[\/\\.]/.test(item.icon)) {
      const img = document.createElement('img');
      img.src = pluginFileUrl(item.plugin.id, item.icon);
      img.alt = '';
      img.draggable = false;
      btn.appendChild(img);
    } else {
      btn.textContent = item.icon;
    }
    const p = pos[item.key] || { x: window.innerWidth - 62, y: window.innerHeight - 84 - idx * 54 };
    btn.style.left = Math.max(8, Math.min(window.innerWidth - 56, p.x)) + 'px';
    btn.style.top = Math.max(8, Math.min(window.innerHeight - 56, p.y)) + 'px';
    dock.appendChild(btn);
    wireFloatButton(btn, item);
  });
}

function saveFloatPositions() {
  const pos = {};
  for (const b of $('floatingDock').children) {
    pos[b.dataset.key] = { x: Math.round(parseFloat(b.style.left) || 0), y: Math.round(parseFloat(b.style.top) || 0) };
  }
  state.cfg.floatingPositions = pos;
  ipcRenderer.invoke('config:set', { floatingPositions: pos });
}

function wireFloatButton(btn, item) {
  let moved = false;
  btn.addEventListener('pointerdown', (e) => {
    if (e.button !== 0) return;
    e.preventDefault();
    const start = { x: e.clientX, y: e.clientY, left: parseFloat(btn.style.left) || 0, top: parseFloat(btn.style.top) || 0 };
    moved = false;
    const move = (ev) => {
      const dx = ev.clientX - start.x;
      const dy = ev.clientY - start.y;
      if (Math.abs(dx) + Math.abs(dy) > 3) moved = true;
      if (!moved) return;
      btn.style.left = Math.max(8, Math.min(window.innerWidth - 56, start.left + dx)) + 'px';
      btn.style.top = Math.max(8, Math.min(window.innerHeight - 56, start.top + dy)) + 'px';
    };
    const up = () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      if (moved) {
        saveFloatPositions();
        btn.dataset.skipClick = '1';
        setTimeout(() => delete btn.dataset.skipClick, 0);
      }
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
  });
  btn.addEventListener('click', () => {
    if (btn.dataset.skipClick) return;
    if (item.action === 'link') ipcRenderer.invoke('open:external', item.url);
    else openFloatPanel(item, btn);
  });
}

function openFloatPanel(item, btn) {
  const panel = $('floatPanel');
  const iframe = panel.querySelector('iframe');
  if (panel.classList.contains('on') && floatOpenKey === item.key) {
    closeFloatPanel();
    return;
  }
  floatOpenKey = item.key;
  panel.style.width = item.w + 'px';
  panel.style.height = item.h + 'px';
  panel.querySelector('.float-panel-title').textContent = item.title;
  iframe.src = pluginFileUrl(item.plugin.id, item.entry);
  iframe.onload = () => postPluginState(iframe);
  const r = btn.getBoundingClientRect();
  let x = r.left - item.w - 12;
  if (x < 8) x = r.right + 12;
  x = Math.max(8, Math.min(x, window.innerWidth - item.w - 8));
  const y = Math.max(8, Math.min(r.top, window.innerHeight - item.h - 8));
  panel.style.left = x + 'px';
  panel.style.top = y + 'px';
  panel.classList.add('on');
}

function closeFloatPanel() {
  const panel = $('floatPanel');
  if (!panel) return;
  panel.classList.remove('on');
  const iframe = panel.querySelector('iframe');
  if (iframe) iframe.src = 'about:blank';
  floatOpenKey = '';
}

$('floatPanel').querySelector('.float-panel-close').onclick = closeFloatPanel;
document.addEventListener('click', (e) => {
  const panel = $('floatPanel');
  if (!panel.classList.contains('on')) return;
  if (e.target.closest('#floatPanel') || e.target.closest('.float-btn')) return;
  closeFloatPanel();
});
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') closeFloatPanel();
});
window.addEventListener('resize', () => {
  for (const b of $('floatingDock').children) {
    b.style.left = Math.max(8, Math.min(window.innerWidth - 56, parseFloat(b.style.left) || 0)) + 'px';
    b.style.top = Math.max(8, Math.min(window.innerHeight - 56, parseFloat(b.style.top) || 0)) + 'px';
  }
});

// ——— мои матчи
const QUEUE_NAME = {
  400: 'Обычная',
  420: 'Ранкед соло',
  430: 'Обычная (слепой)',
  440: 'Ранкед гибкая',
  450: 'ARAM',
  700: 'Clash',
  720: 'ARAM Clash',
  900: 'URF',
  1020: 'Один на один',
  1090: 'TFT',
  1100: 'TFT ранкед',
  1700: 'Арена',
  1750: 'Арена',
  1900: 'URF',
  2400: 'ARAM Mayhem',
  3140: 'Своя игра',
  4310: 'Своя игра',
};

function queueName(id) {
  return QUEUE_NAME[id] || (id ? 'режим ' + id : 'режим');
}

function timeAgo(ts) {
  const diff = Date.now() - ts;
  const h = Math.round(diff / 3600e3);
  if (h < 1) return 'только что';
  if (h < 24) return `${h} ч назад`;
  const d = Math.round(h / 24);
  return d === 1 ? 'вчера' : `${d} дн назад`;
}

function mmss(sec) {
  const s = Math.max(0, Math.round(sec));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

function championName(id) {
  const c = champById(id);
  return c ? c.name : `#${id}`;
}

function championAlias(id) {
  const c = champById(id);
  return c ? c.alias : null;
}

function renderSession(session, ok, error) {
  const box = $('session');
  if (!ok) {
    box.innerHTML = `<div class="muted">Клиент не отдал историю: ${error || 'нет данных'}. Открой Лигу и обнови вкладку.</div>`;
    return;
  }
  const parts = [
    `<b>${session.gamesToday}</b> матчей сегодня`,
    `<b>${session.hoursToday}</b> ч в клиенте`,
    session.lossStreak >= 2 ? `серия поражений: <b>${session.lossStreak}</b>` : 'серия поражений: нет',
  ];
  box.innerHTML =
    `<div class="row session-stats">${parts.map((p) => `<span>${p}</span>`).join('')}</div>` +
    (session.advice ? `<div class="tip"><b>Хватит</b> — ${session.advice}</div>` : '');
}

function renderSummary(stats) {
  const box = $('summary');
  if (!stats.games) {
    box.innerHTML = '<div class="muted">Матчей пока нет — клиент хранит историю с момента установки.</div>';
    return;
  }
  const cells = [
    ['Матчей', stats.games],
    ['Винрейт', stats.winrate + ' %'],
    ['KDA', stats.kda],
    ['CS/мин', stats.csPerMin],
  ];
  box.innerHTML = cells.map(([k, v]) => `<div class="stat"><div class="stat-value">${v}</div><div class="muted">${k}</div></div>`).join('');
}

function matchRow(m) {
  const row = document.createElement('div');
  row.className = 'match ' + (m.win ? 'win' : 'lose');
  const alias = championAlias(m.championId);
  row.innerHTML = `
    <div class="match-champ">
      ${alias ? `<img class="icon small" src="${champIcon(alias)}" alt="">` : ''}
      <div>
        <div class="match-result">${m.win ? 'Победа' : 'Поражение'}</div>
        <div class="muted">${championName(m.championId)} · ${queueName(m.queueId)} · ${mmss(m.durationSec)} · ${timeAgo(m.createdAt)}</div>
      </div>
    </div>
    <div class="match-kda"><b>${m.kills}/${m.deaths}/${m.assists}</b><div class="muted">KDA</div></div>
    <div class="match-cs"><b>${m.cs}</b><div class="muted">CS · ${m.csPerMin}/мин</div></div>
    <div class="match-vision"><b>${m.vision}</b><div class="muted">обзор</div></div>
    <button class="ask-game" title="Спросить про эту игру" data-game="${m.gameId}">✦</button>
  `;
  row.onclick = (e) => {
    if (e.target.closest('.ask-game')) return;
    openMatchDetail(m.gameId);
  };
  return row;
}

function renderMatchList(matches) {
  const box = $('matchList');
  if (!matches.length) {
    box.innerHTML = '<div class="muted">Пусто. Сыграй матч — и он появится здесь.</div>';
    return;
  }
  box.innerHTML = '';
  for (const m of matches.slice(0, 12)) box.appendChild(matchRow(m));
}

let lastMatches = [];
function renderOverview(matches) {
  const box = $('overviewList');
  if (!box) return;
  if (!matches.length) {
    box.innerHTML = '<div class="muted">История пуста — клиент хранит только сыгранные матчи.</div>';
    $('overviewHint').textContent = '';
    return;
  }
  box.innerHTML = '';
  for (const m of matches.slice(0, 8)) box.appendChild(matchRow(m));
}

function setBuildVisible(visible) {
  $('build').classList.toggle('hidden', !visible);
  const overview = $('overview');
  if (overview) overview.classList.toggle('hidden', visible);
}

function renderPool(stats) {
  const box = $('pool');
  if (!stats.byChampion.length) {
    box.innerHTML = '<div class="muted">Пул соберётся сам, когда наберётся история.</div>';
    return;
  }
  box.innerHTML = '';
  for (const c of stats.byChampion.slice(0, 10)) {
    const alias = championAlias(c.championId);
    const card = document.createElement('div');
    card.className = 'pool-card';
    card.innerHTML = `
      ${alias ? `<img class="icon small" src="${champIcon(alias)}" alt="">` : ''}
      <div class="pool-name">${championName(c.championId)}</div>
      <div class="pool-wr">${c.winrate} % · ${c.wins}П–${c.games - c.wins}П</div>
      <div class="muted">${c.kda} KDA</div>
    `;
    box.appendChild(card);
  }
}

let matchesLoading = false;
async function loadMatches() {
  if (matchesLoading) return;
  matchesLoading = true;
  try {
    const res = await ipcRenderer.invoke('matches:get');
    lastMatches = res.matches || [];
    renderSession(res.session, res.ok, res.error);
    renderSummary(res.stats);
    renderMatchList(lastMatches);
    renderPool(res.stats);
    renderMiniSession(res.session, res.ok, res.stats);
    renderOverview(lastMatches);
    loadPostGame();
  } finally {
    matchesLoading = false;
  }
}

function renderMiniSession(session, ok, stats) {
  const box = $('miniSessionBody');
  const card = $('miniSession');
  card.dataset.ready = ok ? '1' : '';
  if (!ok) {
    syncRail();
    return;
  }
  box.innerHTML = `
    <div>сегодня: <b>${session.gamesToday}</b> матчей · <b>${session.hoursToday}</b> ч</div>
    <div class="muted">винрейт <b>${stats.winrate === null ? '—' : stats.winrate + ' %'}</b> · KDA <b>${stats.kda === null ? '—' : stats.kda}</b></div>
    ${session.advice ? `<div class="tip" style="margin-top:10px"><b>Хватит</b> — ${session.advice}</div>` : ''}
  `;
  syncRail();
}

loadMatches();

// ——— пул чемпионов
const ROLE_LABEL = { top: 'Топ', jungle: 'Лес', middle: 'Мид', bottom: 'Бот', support: 'Саппорт', aram: 'ARAM и прочие режимы' };
const ROLE_FILE = { top: 'top', jungle: 'jungle', middle: 'middle', bottom: 'bottom', support: 'utility', aram: 'fill' };
let poolLoaded = false;

async function loadPool() {
  if (poolLoaded) return;
  poolLoaded = true;
  const res = await ipcRenderer.invoke('pool:get');
  const box = $('viewPool');
  if (!res.ok) {
    box.innerHTML = `<section class="card"><div class="muted">Не получилось собрать пул: ${res.error}</div></section>`;
    poolLoaded = false;
    return;
  }
  if (!res.roles.length) {
    box.innerHTML = '<section class="card"><div class="muted">Пул соберётся, когда появятся матчи с ролями.' +
      (res.warning ? ' (' + res.warning + ')' : '') + '</div></section>';
    poolLoaded = false;
    return;
  }
  box.innerHTML = '';
  for (const role of res.roles) {
    const section = document.createElement('section');
    section.className = 'card';
    const cards = role.champions
      .map((c) => {
        const good = c.winrate >= 55;
        const bad = c.winrate < 45;
        return `<div class="champ-card">
          <img src="${champIcon(championAlias(c.championId) || '')}" alt="" />
          <div class="champ-card-name">${championName(c.championId)}</div>
          <div class="wr ${good ? 'good' : bad ? 'bad' : ''}">${c.winrate} % · ${c.wins}П–${c.games - c.wins}П</div>
          <div class="muted small">${c.kda} KDA</div>
          ${c.masteryLevel ? `<div class="muted small">мастерство ${c.masteryLevel}</div>` : ''}
        </div>`;
      })
      .join('');
    section.innerHTML = `
      <div class="pool-head">
        <img class="role-icon" src="../assets/positions/${ROLE_FILE[role.role]}.png" alt="" />
        <div>
          <div class="pool-role">${ROLE_LABEL[role.role]}</div>
          <div class="muted small">${role.games} матчей</div>
        </div>
      </div>
      <div class="pool-grid">${cards}</div>`;
    box.appendChild(section);
  }
}

// ——— ранги
const QUEUE_NAMES = { RANKED_SOLO_5x5: 'Ранговая одиночная', RANKED_FLEX_SR: 'Ранговая гибкая' };
let ranksLoaded = false;

async function loadRanks() {
  if (ranksLoaded) return;
  ranksLoaded = true;
  const res = await ipcRenderer.invoke('ranks:get');
  const box = $('viewRanks');
  if (!res.ok) {
    box.innerHTML = `<section class="card"><div class="muted">Клиент не отдал ранги: ${res.error}</div></section>`;
    return;
  }
  const rankedTypes = ['RANKED_SOLO_5x5', 'RANKED_FLEX_SR'];
  const queues = ((res.stats && res.stats.queues) || []).filter((q) =>
    rankedTypes.some((t) => (q.queueType || '').includes(t))
  );
  const cards = queues.map((q) => {
    const rated = q.tier && q.tier !== 'NONE' && q.tier !== '';
    const name = (q.queueType || '').includes('SOLO') ? 'Ранговая одиночная' : 'Ранговая гибкая';
    return `<div class="rank-card">
      <div class="muted small">${name}</div>
      <div class="rank-tier">${rated ? `${q.tier} ${q.division || ''}` : 'Без ранга'}</div>
      ${rated ? `<div class="muted small">${q.leaguePoints} LP · ${q.wins}П–${q.losses}П</div>` : ''}
    </div>`;
  }).join('');

  const matchesHtml = res.ranked.length
    ? res.ranked.slice(0, 10).map((m) => `
        <div class="match ${m.win ? 'win' : 'lose'}">
          <div class="match-champ">
            <img class="icon small" src="${champIcon(championAlias(m.championId) || '')}" alt="">
            <div>
              <div class="match-result">${m.win ? 'Победа' : 'Поражение'}</div>
              <div class="muted">${championName(m.championId)} · ${mmss(m.durationSec)} · ${timeAgo(m.createdAt)}</div>
            </div>
          </div>
          <div class="match-kda"><b>${m.kills}/${m.deaths}/${m.assists}</b><div class="muted">KDA</div></div>
          <div class="match-cs"><b>${m.cs}</b><div class="muted">CS</div></div>
          <div class="match-vision"><b>${m.vision}</b><div class="muted">обзор</div></div>
        </div>`).join('')
    : '<div class="muted">В ранкеде пока нет игр — когда сыграешь, они появятся здесь. Изменение LP клиент наружу не отдаёт, так что график сделаем позже.</div>';

  box.innerHTML = `
    <section class="card">
      <h2>Текущие ранги</h2>
      <div class="rank-grid">${cards || '<div class="muted">Ранговые данные недоступны.</div>'}</div>
    </section>
    <section class="card">
      <h2>Ранговые матчи</h2>
      ${matchesHtml}
    </section>`;
}

// ——— ревью
let reviewLoaded = false;

function metricCard(label, value) {
  return `<div class="metric"><div class="metric-value">${value}</div><div class="muted small">${label}</div></div>`;
}

async function loadReview() {
  if (reviewLoaded) return;
  reviewLoaded = true;
  const res = await ipcRenderer.invoke('review:get');
  const box = $('viewReview');
  if (!res.ok || !res.review.overall) {
    box.innerHTML = `<section class="card"><div class="muted">${res.ok ? 'Матчей пока нет — ревью появится после первых игр.' : 'Клиент не отдал историю: ' + res.error}</div></section>`;
    return;
  }
  const r = res.review;
  const o = r.overall;

  const roleRows = r.byRole.map((x) => `
    <div class="role-row">
      <img class="role-icon" src="../assets/positions/${ROLE_FILE[x.role] || 'fill'}.png" alt="">
      <div class="role-row-name">${x.name}<div class="muted small">${x.games} игр · ${x.winrate} %</div></div>
      <div class="role-bar"><span style="width:${Math.min(100, x.winrate)}%"></span></div>
      <div class="role-row-kda">${x.kda} KDA<div class="muted small">${x.csPerMin} CS/мин</div></div>
    </div>`).join('');

  const findings = r.findings.map((f) => `
    <div class="finding ${f.tone}">
      <div class="finding-title">${f.title}</div>
      <div class="small">${f.text}</div>
    </div>`).join('');

  const items = r.topItems.map((it) => `
    <div class="item-row">
      <img class="icon small" src="${itemIcon(it.id)}" alt="" onerror="this.style.display='none'">
      <div class="item-row-name">${(state.catalog.items[String(it.id)] || {}).name || it.id}</div>
      <div class="role-bar"><span style="width:${it.share}%"></span></div>
      <div class="muted small">${it.share} % игр</div>
    </div>`).join('');

  box.innerHTML = `
    <section class="card">
      <h2>Общая картина</h2>
      <div class="review-metrics">
        ${metricCard('матчей', o.games)}
        ${metricCard('винрейт', o.winrate + ' %')}
        ${metricCard('KDA', o.kda)}
        ${metricCard('смертей за игру', o.deaths)}
        ${metricCard('CS в минуту', o.csPerMin)}
        ${metricCard('обзор за игру', o.vision)}
        ${metricCard('участие в убийствах', o.kp === null ? '—' : o.kp + ' %')}
        ${metricCard('урон по чемпионам', Math.round(o.damage / 1000) + 'k')}
      </div>
      <div class="muted small" style="margin-top:10px">Общая картина — по всем режимам, включая ARAM. Позиции, фарм и обзор ниже считаются только по Ущелью.</div>
      </div>
    </section>
    <section class="card">
      <h2>По позициям</h2>
      ${roleRows || '<div class="muted">Нужно минимум две игры на позицию.</div>'}
    </section>
    <section class="card">
      <h2>Что видно</h2>
      ${findings || '<div class="muted">Пока мало данных для выводов.</div>'}
    </section>
    <section class="card">
      <h2>Что покупаешь</h2>
      ${items || '<div class="muted">Данных о предметах пока нет.</div>'}
      <div class="muted small" style="margin-top:12px">Видео и клипы из матчей Riot наружу не отдаёт — разбор строится только на цифрах игры.</div>
    </section>`;
}

// ——— ARAM
let aramLoaded = false;

async function loadAram() {
  if (aramLoaded) return;
  aramLoaded = true;
  const res = await ipcRenderer.invoke('aram:get');
  const box = $('viewAram');
  if (!res.ok || !res.stats) {
    box.innerHTML = `<section class="card"><div class="muted">${res.ok ? 'В ARAM ещё нет игр — сыграешь, появится статистика.' : 'Клиент не отдал историю: ' + res.error}</div></section>`;
    return;
  }
  const s = res.stats;
  const champs = s.champions.slice(0, 12).map((c) => `
    <div class="champ-card">
      <img src="${champIcon(championAlias(c.championId) || '')}" alt="">
      <div class="champ-card-name">${championName(c.championId)}</div>
      <div class="wr ${c.winrate >= 55 ? 'good' : c.winrate < 45 ? 'bad' : ''}">${c.winrate} % · ${c.wins}П–${c.games - c.wins}П</div>
      <div class="muted small">${c.kda} KDA</div>
    </div>`).join('');
  const items = s.items.map((it) => `
    <div class="item-row">
      <img class="icon small" src="${itemIcon(it.id)}" alt="" onerror="this.style.display='none'">
      <div class="item-row-name">${(state.catalog.items[String(it.id)] || {}).name || it.id}</div>
      <div class="role-bar"><span style="width:${it.share}%"></span></div>
      <div class="muted small">${it.share} %</div>
    </div>`).join('');

  box.innerHTML = `
    <section class="card">
      <h2>ARAM и майхем</h2>
      <div class="review-metrics">
        ${metricCard('игр', s.games)}
        ${metricCard('винрейт', s.winrate + ' %')}
        ${metricCard('KDA', s.kda)}
        ${metricCard('смертей за игру', s.deaths)}
        ${metricCard('урон по чемпионам', Math.round(s.damage / 1000) + 'k')}
        ${metricCard('получено урона', Math.round(s.damageTaken / 1000) + 'k')}
        ${metricCard('длительность', s.durationMin + ' мин')}
      </div>
    </section>
    <section class="card">
      <h2>Чемпионы в ARAM</h2>
      <div class="pool-grid">${champs}</div>
    </section>
    <section class="card">
      <h2>Что покупаешь в ARAM</h2>
      ${items}
    </section>`;
}

// ——— TFT
let tftLoaded = false;

async function loadTft() {
  if (tftLoaded) return;
  tftLoaded = true;
  const res = await ipcRenderer.invoke('tft:get');
  const box = $('viewTft');
  if (!res.ok) {
    box.innerHTML = `<section class="card"><div class="muted">Клиент не отдал TFT: ${res.error}</div></section>`;
    return;
  }
  if (!res.games) {
    box.innerHTML = `<section class="card">
      <h2>TFT</h2>
      <div class="muted">Клиент хранит только те TFT-игры, что сыграны на этой машине, и сейчас их нет.
      Как только сыграешь — здесь появятся места, композиции и предметы. Полную историю TFT можно взять
      только через Riot API, но для этого нужен свой ключ.</div>
    </section>`;
    return;
  }
  const rows = res.recent.map((g, i) => `
    <div class="match ${(g.placement && g.placement <= 4) ? 'win' : 'lose'}">
      <div class="match-champ"><div><div class="match-result">${g.placement ? 'Место ' + g.placement : 'Игра ' + (i + 1)}</div>
      <div class="muted">${g.createdAt ? new Date(g.createdAt).toLocaleDateString('ru-RU') : ''}</div></div></div>
      <div class="match-kda"><b>${g.level || '—'}</b><div class="muted">уровень</div></div>
      <div class="match-cs"><b>${g.lastRound || '—'}</b><div class="muted">раунд</div></div>
      <div class="match-vision"><b>${g.playersEliminated || '—'}</b><div class="muted">выбито</div></div>
    </div>`).join('');
  box.innerHTML = `<section class="card"><h2>TFT · последние игры</h2>${rows}</section>`;
}

// ——— тир-лист: цифры и буквы тиров — со страницы чемпиона на lolalytics,
// фильтры уходят в query (lane/tier/region), поэтому одна комбинация = один кэш.
let tierLane = 'all';
let tierRank = 'emerald';
let tierRegion = 'world';
let tierQuery = '';
let tierFilter = 'all';
let tierTimer = null;
let tierData = null;

const TIER_LANES_UI = [
  ['all', 'Любая'], ['top', 'Топ'], ['jungle', 'Лес'], ['middle', 'Мид'], ['bottom', 'Бот'], ['support', 'Саппорт'],
];
const TIER_RANKS_UI = [
  ['all', 'Все ранги'], ['gold', 'Золото+'], ['platinum', 'Платина+'], ['emerald', 'Изумруд+'],
  ['diamond', 'Алмаз+'], ['master', 'Мастер+'], ['grandmaster', 'Грандмастер+'], ['challenger', 'Челленджер'],
];
const TIER_REGIONS_UI = [
  ['world', 'Мир'], ['na', 'NA'], ['euw', 'EUW'], ['eune', 'EUNE'], ['kr', 'KR'], ['br', 'BR'], ['jp', 'JP'],
  ['lan', 'LAN'], ['las', 'LAS'], ['oce', 'OCE'], ['tr', 'TR'], ['ru', 'RU'], ['vn', 'VN'], ['tw', 'TW'], ['sg', 'SG'],
];

function tierSelect(id, items, current) {
  return `<select id="${id}">${items
    .map(([key, label]) => `<option value="${key}"${key === current ? ' selected' : ''}>${label}</option>`)
    .join('')}</select>`;
}

function tierSourceLine() {
  const rank = (TIER_RANKS_UI.find((x) => x[0] === tierRank) || [])[1];
  const region = (TIER_REGIONS_UI.find((x) => x[0] === tierRegion) || [])[1];
  return `lolalytics · ${rank} · ${region} · ранкед-соло · патч ${state.catalog.patch || '—'}`;
}

function tierControls(allTiers) {
  const laneButtons = TIER_LANES_UI
    .map(([key, label]) => `<button class="mode ${key === tierLane ? 'active' : ''}" data-lane="${key}">${label}</button>`)
    .join('');

  const tierButtons = [['all', 'все'], ...allTiers.map((x) => [x, x])]
    .map(([key, label]) => `<button class="tier-filter ${tierFilter === key ? 'active' : ''}" data-tier="${key}">${label}</button>`)
    .join('');

  return `
    <div class="mode-switch">${laneButtons}</div>
    <div class="tier-tools">
      <input id="tierSearch" placeholder="Поиск по чемпиону" value="${tierQuery.replace(/"/g, '&quot;')}" />
      ${tierSelect('tierRank', TIER_RANKS_UI, tierRank)}
      ${tierSelect('tierRegion', TIER_REGIONS_UI, tierRegion)}
    </div>
    ${allTiers.length ? `<div class="tier-filters">${tierButtons}</div>` : ''}`;
}

function bindTierControls() {
  for (const b of document.querySelectorAll('#viewTier .mode')) {
    b.onclick = () => {
      tierLane = b.dataset.lane;
      tierFilter = 'all';
      tierQuery = '';
      tierData = null;
      loadTier();
    };
  }
  for (const b of document.querySelectorAll('#viewTier .tier-filter')) {
    b.onclick = () => {
      tierFilter = b.dataset.tier;
      renderTierBody();
    };
  }
  for (const [id, apply] of [['tierRank', (v) => { tierRank = v; }], ['tierRegion', (v) => { tierRegion = v; }]]) {
    const sel = document.getElementById(id);
    if (!sel) continue;
    sel.onchange = () => {
      apply(sel.value);
      tierFilter = 'all';
      tierData = null;
      loadTier();
    };
  }
  const input = document.getElementById('tierSearch');
  if (input) {
    input.oninput = () => {
      tierQuery = input.value;
      renderTierBody(input.value.length);
    };
  }
}

function renderTierBody(caret) {
  const box = $('viewTier');
  const groups = tierData || [];
  const allTiers = groups.map((g) => g.tier);
  const q = tierQuery.trim().toLowerCase();

  const filtered = groups
    .filter((g) => tierFilter === 'all' || g.tier === tierFilter)
    .map((g) => ({
      tier: g.tier,
      champions: g.champions.filter((c) => !q || c.name.toLowerCase().includes(q)),
    }))
    .filter((g) => g.champions.length);

  const rows = filtered
    .map((g) => `
      <div class="tier-row">
        <div class="tier-badge ${/^S/.test(g.tier) ? 's' : /^A/.test(g.tier) ? 'a' : /^B/.test(g.tier) ? 'b' : 'c'}">${g.tier}</div>
        <div class="tier-champs">
          ${g.champions.map((c) => `
            <div class="tier-champ" title="${c.name} · ${c.winrate} % побед">
              <img src="${champIcon(c.alias)}" alt="">
              <span>${c.name}</span>
              <b>${c.winrate === null ? '—' : c.winrate + ' %'}</b>
            </div>`).join('')}
        </div>
      </div>`).join('');

  box.innerHTML = `
    <section class="card">
      <h2>Тиры${tierLane === 'all' ? ' · любая позиция' : ' · ' + (TIER_LANES_UI.find((x) => x[0] === tierLane) || [])[1]}</h2>
      ${tierControls(allTiers)}
      <div class="muted small" style="margin:6px 0 4px">${tierSourceLine()}</div>
      ${rows || '<div class="muted" style="margin-top:14px">Никого не нашлось — очисти поиск или выбери другой тир.</div>'}
    </section>`;

  bindTierControls();
  if (caret) {
    const input = document.getElementById('tierSearch');
    if (input) {
      input.focus();
      input.setSelectionRange(caret, caret);
    }
  }
}

function renderTier(res) {
  const box = $('viewTier');
  if (!res.ok) {
    box.innerHTML = `<section class="card"><div class="muted">Не получилось: ${res.error || 'нет данных'}</div></section>`;
    return;
  }
  if (res.building) {
    const p = res.progress || { done: 0, total: 0 };
    const pct = p.total ? Math.round((p.done / p.total) * 100) : 0;
    box.innerHTML = `
      <section class="card">
        <h2>Тиры${tierLane === 'all' ? ' · любая позиция' : ' · ' + (TIER_LANES_UI.find((x) => x[0] === tierLane) || [])[1]}</h2>
        ${tierControls([])}
        <div class="muted small" style="margin:6px 0 4px">${tierSourceLine()}</div>
        <div class="muted">Собираю статистику: ${p.done} из ${p.total} (${pct} %). Первый раз для новой комбинации — секунд двадцать.</div>
        <div class="role-bar" style="margin-top:10px"><span style="width:${pct}%"></span></div>
      </section>`;
    bindTierControls();
    clearTimeout(tierTimer);
    tierTimer = setTimeout(loadTier, 4000);
    return;
  }
  tierData = res.groups || [];
  renderTierBody();
}

async function loadTier() {
  clearTimeout(tierTimer);
  if (!tierData) {
    $('viewTier').innerHTML = '<section class="card"><div class="muted">Загружаю тир-лист…</div></section>';
  }
  const res = await ipcRenderer.invoke('tierlist:get', { lane: tierLane, rank: tierRank, region: tierRegion });
  renderTier(res);
}

// ——— настройки
let settingsTab = 'general';
let themesCache = [];
let themeDraft = null; // что сейчас в редакторе: файл, имя, цвета
let settingsThemeSaved = ''; // тема до открытия настроек — к ней возвращаемся по «Закрыть»
let settingsThemeSnapshot = null;

function showSettingsTab(name) {
  settingsTab = name;
  for (const btn of document.querySelectorAll('.set-tab')) btn.classList.toggle('active', btn.dataset.tab === name);
  for (const pane of document.querySelectorAll('.set-pane')) pane.classList.toggle('active', pane.dataset.pane === name);
  if (name === 'themes') renderThemePane();
}
for (const btn of document.querySelectorAll('.set-tab')) btn.onclick = () => showSettingsTab(btn.dataset.tab);

// ——— темы: список, редактор и предпросмотр
function themeColorInputs() {
  return $('themeColors').querySelectorAll('input[data-color]');
}

function fullHex(value, fallback) {
  const v = String(value || '').trim().toLowerCase();
  if (/^#[0-9a-f]{6}$/.test(v)) return v;
  if (/^#[0-9a-f]{3}$/.test(v)) return '#' + v[1] + v[1] + v[2] + v[2] + v[3] + v[3];
  return fallback;
}

// цвета той темы, что сейчас стоит на странице: девять CSS-переменных
function currentThemeColors() {
  const cs = getComputedStyle(document.documentElement);
  const colors = {};
  for (const input of themeColorInputs()) colors[input.dataset.color] = fullHex(cs.getPropertyValue('--' + input.dataset.color), '#000000');
  return colors;
}

function themeAppearanceFromEditor() {
  return {
    radius: Number($('apRadius').value),
    fontScale: Number($('apScale').value) / 100,
    density: $('apDensity').value,
    bgDim: Number($('apDim').value) / 100,
    bgBlur: Number($('apBlur').value),
    motion: {
      particles: $('apParticles').checked,
      chat: $('apChat').checked,
      glow: $('apGlow').checked,
    },
  };
}

function themeFromEditor() {
  const colors = {};
  for (const input of themeColorInputs()) colors[input.dataset.color] = input.value;
  return {
    file: themeDraft ? themeDraft.file : null,
    name: $('themeName').value.trim(),
    colors,
    background: (themeDraft && themeDraft.background) || [],
    css: $('themeCss').value,
    appearance: themeAppearanceFromEditor(),
  };
}

function fillAppearanceEditor(appearance) {
  const a = appearance || {};
  const motion = a.motion || {};
  $('apRadius').value = String(a.radius === undefined ? 12 : a.radius);
  $('apScale').value = String(Math.round((a.fontScale === undefined ? 1 : a.fontScale) * 100));
  $('apDensity').value = a.density || 'normal';
  $('apDim').value = String(Math.round((a.bgDim === undefined ? 0 : a.bgDim) * 100));
  $('apBlur').value = String(a.bgBlur === undefined ? 0 : a.bgBlur);
  $('apParticles').checked = motion.particles !== false;
  $('apChat').checked = motion.chat !== false;
  $('apGlow').checked = motion.glow !== false;
  syncAppearanceLabels();
}

function syncAppearanceLabels() {
  $('apRadiusVal').textContent = $('apRadius').value + ' px';
  $('apScaleVal').textContent = $('apScale').value + ' %';
  $('apDimVal').textContent = $('apDim').value + ' %';
  $('apBlurVal').textContent = $('apBlur').value + ' px';
}

function fillThemeEditor(theme) {
  $('themeName').value = (theme && theme.name) || '';
  $('themeCss').value = (theme && theme.css) || '';
  for (const input of themeColorInputs()) input.value = fullHex((theme.colors || {})[input.dataset.color], '#000000');
  fillAppearanceEditor(theme && theme.appearance);
}

function loadThemesCache() {
  return ipcRenderer.invoke('themes:list').then((list) => {
    themesCache = list || [];
    return themesCache;
  });
}

function fillThemeSelect() {
  $('setTheme').innerHTML = `<option value="">${escapeHtml(t('theme_builtin'))}</option>` +
    themesCache.map((th) => `<option value="${escapeHtml(th.file)}">` +
      escapeHtml(th.broken ? `${th.file} · ${t('theme_broken')}` : th.name) + '</option>').join('');
}

function fillThemeList() {
  const list = $('themeList');
  list.innerHTML = '';
  const rows = [{ file: '', name: t('theme_builtin') }, ...themesCache];
  for (const th of rows) {
    const row = document.createElement('div');
    row.className = 'theme-row' +
      (!(themeDraft && themeDraft.isNew) && th.file === $('setTheme').value ? ' active' : '') +
      (th.broken ? ' broken' : '');
    const pick = document.createElement('button');
    pick.type = 'button';
    pick.className = 'theme-pick';
    pick.textContent = th.broken ? `${th.file} · ${t('theme_broken')}` : th.name;
    pick.disabled = Boolean(th.broken);
    pick.onclick = () => selectTheme(th.file);
    row.appendChild(pick);
    if (th.file) {
      const del = document.createElement('button');
      del.type = 'button';
      del.className = 'theme-del';
      del.title = t('theme_delete');
      del.textContent = '×';
      del.onclick = () => deleteThemeFile(th.file);
      row.appendChild(del);
    }
    list.appendChild(row);
  }
}

// выбор темы = предпросмотр: применяем сразу, сохранение выбора — кнопкой «Сохранить» в настройках
function selectTheme(file) {
  const theme = loadTheme(file, themesCache);
  $('setTheme').value = theme ? file : '';
  applyTheme(theme);
  themeDraft = theme
    ? { file, name: theme.name, colors: { ...theme.colors }, background: theme.background, css: theme.css || '', appearance: theme.appearance }
    : { file: null, name: '', colors: currentThemeColors(), background: [], css: '', appearance: themeAppearanceFromEditor() };
  fillThemeEditor(themeDraft);
  fillThemeList();
  $('themeHint').textContent = '';
}

async function renderThemePane() {
  const current = (themeDraft && themeDraft.file) || '';
  await loadThemesCache();
  fillThemeSelect();
  $('setTheme').value = current;
  fillThemeList();
}

async function deleteThemeFile(file) {
  if (!window.confirm(`${t('theme_delete_ask')}: ${file}?`)) return;
  const res = await ipcRenderer.invoke('themes:delete', file);
  if (!res.ok) {
    $('themeHint').textContent = res.error || t('theme_delete');
    return;
  }
  const current = $('setTheme').value;
  await loadThemesCache();
  fillThemeSelect();
  // удалили ту тему, что стояла до открытия настроек — откатываться некуда
  if (current === file) {
    settingsThemeSaved = '';
    settingsThemeSnapshot = null;
  }
  selectTheme(current === file ? '' : current);
}

$('themeNew').onclick = () => {
  const base = themeDraft || { name: '', colors: currentThemeColors(), background: [], css: '' };
  themeDraft = {
    file: null, // копия текущей темы, имя файла даст main по названию
    isNew: true,
    name: (base.name || t('theme_builtin')) + ' — ' + t('theme_copy'),
    colors: { ...base.colors },
    background: base.background || [],
    css: base.css || '',
    appearance: themeAppearanceFromEditor(),
  };
  $('setTheme').value = '';
  fillThemeEditor(themeDraft);
  fillThemeList();
  $('themeHint').textContent = '';
  $('themeName').focus();
  $('themeName').select();
};

$('themeSave').onclick = async () => {
  const draft = themeFromEditor();
  if (!draft.name) {
    $('themeHint').textContent = t('theme_name');
    $('themeName').focus();
    return;
  }
  const res = await ipcRenderer.invoke('themes:save', {
    file: draft.file || undefined,
    name: draft.name,
    colors: draft.colors,
    background: draft.background,
    css: draft.css,
    appearance: draft.appearance,
  });
  if (!res.ok) {
    $('themeHint').textContent = res.error;
    return;
  }
  await loadThemesCache();
  fillThemeSelect();
  const file = res.file && themesCache.some((th) => th.file === res.file)
    ? res.file
    : ((themesCache.find((th) => th.name === draft.name) || {}).file || '');
  selectTheme(file);
  // «Сохранить» в редакторе = сохранить и сделать активной: следующий «Закрыть» не откатит выбор.
  await ipcRenderer.invoke('config:set', { theme: file });
  $('setTheme').value = file;
  settingsThemeSaved = file;
  settingsThemeSnapshot = loadTheme(file, themesCache);
  $('themeHint').textContent = t('theme_saved');
};

$('themeCancel').onclick = () => selectTheme($('setTheme').value);
$('themeOpenFolder').onclick = async () => {
  const res = await ipcRenderer.invoke('themes:openFolder');
  if (!res.ok) $('themeHint').textContent = res.error || t('theme_open_folder');
};

for (const input of themeColorInputs()) {
  input.oninput = () => {
    themeDraft = themeFromEditor();
    applyTheme(themeDraft); // цвет виден сразу, на диск — только по «Сохранить»
  };
}

// внешний вид тоже виден сразу
for (const id of ['apRadius', 'apScale', 'apDensity', 'apDim', 'apBlur', 'apParticles', 'apChat', 'apGlow']) {
  $(id).addEventListener('input', () => {
    themeDraft = themeFromEditor();
    syncAppearanceLabels();
    applyTheme(themeDraft);
  });
}

$('themeCss').addEventListener('input', () => {
  themeDraft = themeFromEditor();
  applyTheme(themeDraft);
});

const OVERLAY_DEFAULTS = {
  w: 640,
  h: 480,
  widgets: [
    { id: 'clock', x: 16, y: 16, w: 120, h: 48 },
    { id: 'stats', x: 16, y: 72, w: 260, h: 40 },
    { id: 'items', x: 16, y: 120, w: 320, h: 40 },
    { id: 'timers', x: 16, y: 168, w: 280, h: 180 },
  ],
};

let overlayEditLayout = null;

function overlayWidgetTitle(id) {
  const names = { clock: 'Часы', stats: 'Статы', items: 'Предметы', timers: 'Таймеры' };
  if (names[id]) return names[id];
  const [pluginId, widgetId] = String(id).split(':');
  const plugin = (state.plugins || []).find((p) => p && p.id === pluginId);
  const widget = plugin && (plugin.overlay || []).find((w) => w && w.id === widgetId);
  return (widget && widget.title) || String(id);
}

async function renderOverlayEditor() {
  const stage = $('overlayStage');
  if (!stage) return;
  // размер и виджеты берём у main: в состоянии окна их может не быть
  const saved = await ipcRenderer.invoke('overlay:getLayout').catch(() => null);
  if (saved) state.overlayLayout = saved;
  const src = state.overlayLayout && Array.isArray(state.overlayLayout.widgets) ? state.overlayLayout : OVERLAY_DEFAULTS;
  overlayEditLayout = JSON.parse(JSON.stringify(src));
  // Размер холста задаёт сама раскладка: поля в настройках её только показывают,
  // иначе превью, редактор и игра показывают три разных размера.
  $('setOverlayW').value = overlayEditLayout.w;
  $('setOverlayH').value = overlayEditLayout.h;
  syncOverlayPreset();
  stage.style.aspectRatio = overlayEditLayout.w + ' / ' + overlayEditLayout.h;
  $('overlayEditorHint').textContent = '';
  ipcRenderer.invoke('overlay:bgGet').then((res) => { if (res && res.ok) applyOverlayBg(res.dataUrl); });
  drawOverlayWidgets();
}

function scaleOverlayLayout(w, h) {
  if (!overlayEditLayout) return;
  const oldW = overlayEditLayout.w;
  const oldH = overlayEditLayout.h;
  if (!oldW || !oldH) return;
  const sx = w / oldW;
  const sy = h / oldH;
  for (const wd of overlayEditLayout.widgets) {
    wd.x = Math.round(wd.x * sx);
    wd.y = Math.round(wd.y * sy);
    wd.w = Math.max(20, Math.round(wd.w * sx));
    wd.h = Math.max(16, Math.round(wd.h * sy));
  }
  overlayEditLayout.w = w;
  overlayEditLayout.h = h;
}

function resizeOverlayPreview() {
  if (!overlayEditLayout) return;
  const w = Number($('setOverlayW').value);
  const h = Number($('setOverlayH').value);
  if (!w || !h) return;
  if (w === overlayEditLayout.w && h === overlayEditLayout.h) return;
  scaleOverlayLayout(w, h);
  const stage = $('overlayStage');
  stage.style.aspectRatio = w + ' / ' + h;
  drawOverlayWidgets();
}

function applyOverlayBg(dataUrl) {
  const scene = document.querySelector('.overlay-scene');
  if (!scene) return;
  scene.style.backgroundImage = 'url("' + dataUrl + '")';
  scene.style.backgroundSize = 'contain';
  scene.style.backgroundRepeat = 'no-repeat';
  scene.style.backgroundColor = '#0b0714';
}

function clearOverlayBg() {
  const scene = document.querySelector('.overlay-scene');
  if (!scene) return;
  scene.style.backgroundImage = '';
  scene.style.backgroundSize = '';
  scene.style.backgroundRepeat = '';
  scene.style.backgroundColor = '';
}

function drawOverlayWidgets() {
  const stage = $('overlayStage');
  const box = $('overlayStageWidgets');
  if (!stage || !box || !overlayEditLayout) return;
  const layout = overlayEditLayout;
  const scale = Math.max(0.1, stage.clientWidth / layout.w);
  box.innerHTML = '';
  for (const w of layout.widgets) {
    const el = document.createElement('div');
    el.className = 'overlay-widget';
    el.style.left = w.x * scale + 'px';
    el.style.top = w.y * scale + 'px';
    el.style.width = w.w * scale + 'px';
    el.style.height = w.h * scale + 'px';
    const pct = Math.round((w.opacity === undefined || w.opacity === null ? 1 : w.opacity) * 100);
    el.style.opacity = String(pct / 100);
    const label = document.createElement('span');
    label.className = 'overlay-widget-label';
    label.textContent = overlayWidgetTitle(w.id) + (pct < 100 ? ' · ' + pct + '%' : '');
    el.appendChild(label);
    box.appendChild(el);
  }
}

function wireOverlayWidget(el, w, grip, scale) {
  const layout = overlayEditLayout;
  const currentScale = () => {
    const stage = $('overlayStage');
    return stage && layout ? Math.max(0.1, stage.clientWidth / layout.w) : scale;
  };
  const clamp = () => {
    w.w = Math.max(20, Math.round(w.w));
    w.h = Math.max(16, Math.round(w.h));
    w.x = Math.round(Math.max(0, Math.min(w.x, layout.w - w.w)));
    w.y = Math.round(Math.max(0, Math.min(w.y, layout.h - w.h)));
    const s = currentScale();
    el.style.left = w.x * s + 'px';
    el.style.top = w.y * s + 'px';
    el.style.width = w.w * s + 'px';
    el.style.height = w.h * s + 'px';
  };
  el.addEventListener('pointerdown', (e) => {
    if (e.target.closest('.overlay-widget-resize')) return;
    e.preventDefault();
    const start = { x: e.clientX, y: e.clientY, wx: w.x, wy: w.y };
    const move = (ev) => {
      const s = currentScale();
      w.x = Math.round(start.wx + (ev.clientX - start.x) / s);
      w.y = Math.round(start.wy + (ev.clientY - start.y) / s);
      clamp();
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
    const start = { x: e.clientX, y: e.clientY, ww: w.w, wh: w.h };
    const move = (ev) => {
      const s = currentScale();
      w.w = Math.round(start.ww + (ev.clientX - start.x) / s);
      w.h = Math.round(start.wh + (ev.clientY - start.y) / s);
      clamp();
    };
    const up = () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
  });
}

async function openSettings() {
  const cfg = await ipcRenderer.invoke('config:get');
  $('setAnim').value = cfg.animations ? 'on' : 'off';
  $('setDashboardColumns').value = String(cfg.dashboardColumns || 3);
  $('setRiotKey').value = '';
  $('setRiotKey').placeholder = cfg.riotKey ? 'ключ сохранён (…' + cfg.riotKeyTail + '), введи новый чтобы заменить' : 'RGAPI-...';
  $('riotKeyState').textContent = cfg.riotKey ? 'сохранён' : 'не задан';
  $('setAiKey').value = '';
  $('setAiKey').placeholder = cfg.hasAiKey ? 'ключ сохранён, введи новый чтобы заменить' : 'ключ провайдера';
  $('setAiUrl').value = cfg.aiBaseUrl || '';
  $('setAiModel').value = cfg.aiModel || '';
  $('setStatsSource').value = 'lolalytics';
  $('setOverlayEnabled').checked = cfg.overlayEnabled;
  $('setOverlayW').value = cfg.overlayW;
  $('setOverlayH').value = cfg.overlayH;
  syncOverlayPreset();

  await loadThemesCache();
  fillThemeSelect();
  settingsThemeSaved = cfg.theme || '';
  settingsThemeSnapshot = loadTheme(settingsThemeSaved, themesCache);
  selectTheme(settingsThemeSaved);
  $('setTheme').onchange = () => selectTheme($('setTheme').value);
  $('setAutoRunes').checked = cfg.autoRunes;
  $('setPickMod').value = pickModifier;
  $('setAutoItems').checked = cfg.autoItems;
  $('setAutoIngame').checked = cfg.autoIngame;
  $('settingsHint').textContent = '';
  showSettingsTab(settingsTab);
  $('settingsModal').classList.remove('hidden');
  requestAnimationFrame(() => renderOverlayEditor());
}

function applyAnimations(on) {
  document.body.classList.toggle('no-motion', !on);
}

const AI_PRESETS = {
  openai: { url: 'https://api.openai.com/v1', model: 'gpt-4o-mini' },
  gemini: { url: 'https://generativelanguage.googleapis.com/v1beta/openai', model: 'gemini-2.0-flash' },
  openrouter: { url: 'https://openrouter.ai/api/v1', model: 'openai/gpt-4o-mini' },
  groq: { url: 'https://api.groq.com/openai/v1', model: 'llama-3.3-70b-versatile' },
  deepseek: { url: 'https://api.deepseek.com/v1', model: 'deepseek-chat' },
  ollama: { url: 'http://127.0.0.1:11434/v1', model: 'llama3.1' },
  custom: { url: '', model: '' },
};

$('btnSettings').onclick = openSettings;
$('btnOverlay').onclick = () => ipcRenderer.invoke('overlay:editorOpen');
$('btnThemes').onclick = () => {
  settingsTab = 'themes';
  openSettings();
};
$('loadModels').onclick = async () => {
  const status = $('modelState');
  status.textContent = 'загружаю…';
  const patch = {};
  if ($('setAiKey').value.trim()) patch.aiApiKey = $('setAiKey').value.trim();
  if ($('setAiUrl').value.trim()) patch.aiBaseUrl = $('setAiUrl').value.trim();
  if (Object.keys(patch).length) await ipcRenderer.invoke('config:set', patch);
  const res = await ipcRenderer.invoke('ai:models');
  if (!res.ok) {
    status.textContent = res.error;
    return;
  }
  const dl = $('aiModels');
  dl.innerHTML = res.models.map((m) => `<option value="${m}"></option>`).join('');
  status.textContent = 'доступно моделей: ' + res.models.length;
};

$('setAiPreset').onchange = () => {
  const preset = AI_PRESETS[$('setAiPreset').value];
  if (!preset) return;
  if (preset.url) $('setAiUrl').value = preset.url;
  if (preset.model) $('setAiModel').value = preset.model;
};
// «Закрыть» без сохранения возвращает тему, что была до открытия настроек
function closeSettings() {
  $('setTheme').value = settingsThemeSaved;
  applyTheme(settingsThemeSnapshot);
  themeDraft = null;
  $('themeHint').textContent = '';
  $('settingsModal').classList.add('hidden');
  ipcRenderer.invoke('overlay:editMode', false).catch(() => {});
}
$('settingsClose').onclick = closeSettings;
$('settingsModal').onclick = (e) => {
  if (e.target === $('settingsModal')) closeSettings();
};

$('overlayResetLayout').onclick = async () => {
  const w = (overlayEditLayout && overlayEditLayout.w) || OVERLAY_DEFAULTS.w;
  const h = (overlayEditLayout && overlayEditLayout.h) || OVERLAY_DEFAULTS.h;
  overlayEditLayout = JSON.parse(JSON.stringify(OVERLAY_DEFAULTS));
  scaleOverlayLayout(w, h);
  drawOverlayWidgets();
  const res = await ipcRenderer.invoke('overlay:layoutSave', {
    replace: true,
    w: overlayEditLayout.w,
    h: overlayEditLayout.h,
    widgets: overlayEditLayout.widgets,
  });
  if (res && res.ok) {
    state.overlayLayout = res.layout;
    $('overlayEditorHint').textContent = 'Сброшено и сохранено';
  } else {
    $('overlayEditorHint').textContent = 'Не удалось сохранить';
  }
};

$('overlayPickBg').onclick = async () => {  const res = await ipcRenderer.invoke('overlay:pickBg').catch(() => null);
  if (res && res.ok) {
    applyOverlayBg(res.dataUrl);
    $('overlayEditorHint').textContent = 'Фон загружен';
  } else {
    $('overlayEditorHint').textContent = 'Фон не выбран';
  }
};

$('overlayClearBg').onclick = async () => {
  await ipcRenderer.invoke('overlay:bgClear').catch(() => null);
  clearOverlayBg();
  $('overlayEditorHint').textContent = 'Фон сброшен';
};

$('overlayOpenEditor').onclick = () => ipcRenderer.invoke('overlay:editorOpen');

ipcRenderer.on('overlay:editorClosed', async () => {
  const layout = await ipcRenderer.invoke('overlay:getLayout').catch(() => null);
  if (layout) state.overlayLayout = layout;
  if (!$('settingsModal').classList.contains('hidden')) {
    // превью должно показать ровно то, что сохранили в редакторе
    requestAnimationFrame(() => renderOverlayEditor());
  }
});

$('setOverlayW').addEventListener('input', () => {
  syncOverlayPreset();
  resizeOverlayPreview();
});
$('setOverlayH').addEventListener('input', () => {
  syncOverlayPreset();
  resizeOverlayPreview();
});

$('setOverlayPreset').onchange = () => {
  const value = $('setOverlayPreset').value;
  if (!value) return;
  const parts = value.split('x').map(Number);
  if (!parts[0] || !parts[1]) return;
  $('setOverlayW').value = parts[0];
  $('setOverlayH').value = parts[1];
  resizeOverlayPreview();
};

function syncOverlayPreset() {
  const value = $('setOverlayW').value + 'x' + $('setOverlayH').value;
  const known = [...$('setOverlayPreset').options].some((opt) => opt.value === value);
  $('setOverlayPreset').value = known ? value : '';
}

let updateRemoteCommit = '';

$('updateLater').onclick = () => {
  $('updateBanner').classList.add('hidden');
  $('updateBanner').dataset.dismissed = updateRemoteCommit;
};

document.addEventListener('keydown', (e) => {
  if (e.ctrlKey && e.shiftKey && e.key.toLowerCase() === 'd') {
    e.preventDefault();
    ipcRenderer.invoke('debug:open');
  }
});

function showUpdateBanner(res, force) {
  if (!res || !res.ok || !res.available) return false;
  updateRemoteCommit = res.remote || '';
  if (!force && $('updateBanner').dataset.dismissed === updateRemoteCommit) return false;
  const when = res.updatedAt ? new Date(res.updatedAt).toLocaleString('ru-RU') : '';
  const version = res.version ? ' ' + res.version : '';
  $('updateText').textContent = 'Доступна новая тестовая сборка' + version + (when ? ' от ' + when : '');
  $('updateStatus').textContent = 'Доступна версия' + version;
  $('updateStatus').className = 'version-status good';
  $('versionUpdateBtn').classList.remove('hidden');
  $('updateBanner').classList.remove('hidden');
  return true;
}

// Всегда видно, что происходит: «последняя версия», «доступна 0.1.9» или «dev-сборка»
function setUpdateStatus(text, cls) {
  $('updateStatus').textContent = text;
  $('updateStatus').className = 'version-status' + (cls ? ' ' + cls : '');
}

async function checkUpdates() {
  // прошлая попытка обновиться не дала нового коммита — не делаем вид, что всё хорошо
  if (state.updateFailed) return setUpdateStatus('обновление не встало — качай zip вручную', 'warn');
  const res = await ipcRenderer.invoke('update:check').catch(() => null);
  if (showUpdateBanner(res, false)) return;
  if (!res) return setUpdateStatus('нет связи', 'warn');
  if (res.reason === 'not-nightly') return setUpdateStatus('dev-сборка', '');
  if (!res.ok) return setUpdateStatus('не удалось проверить', 'warn');
  setUpdateStatus('последняя версия', 'good');
}

$('checkUpdatesBtn').onclick = async () => {
  const btn = $('checkUpdatesBtn');
  const label = btn.textContent;
  btn.disabled = true;
  btn.textContent = 'Проверяю…';
  const res = await ipcRenderer.invoke('update:check').catch(() => null);
  if (showUpdateBanner(res, true)) {
    btn.textContent = 'Есть обновление';
  } else if (res && res.ok && !res.available) {
    btn.textContent = 'Последняя версия';
    $('updateStatus').textContent = 'Установлена последняя версия';
    $('updateStatus').className = 'version-status good';
    $('versionUpdateBtn').classList.add('hidden');
  } else if (res && res.reason === 'not-nightly') {
    btn.textContent = 'Только в nightly';
    $('updateStatus').textContent = 'Стабильная сборка';
    $('updateStatus').className = 'version-status';
    $('versionUpdateBtn').classList.add('hidden');
  } else {
    btn.textContent = 'Не удалось';
    $('updateStatus').textContent = 'Не удалось проверить';
    $('updateStatus').className = 'version-status warn';
  }
  setTimeout(() => {
    btn.textContent = label;
    btn.disabled = false;
  }, 2500);
};

$('openDebugBtn').onclick = () => ipcRenderer.invoke('debug:open');
$('versionUpdateBtn').onclick = () => $('updateApply').click();

checkUpdates();
setInterval(checkUpdates, 30 * 60 * 1000);

const UPDATE_MB = (n) => (Number(n || 0) / 1048576).toFixed(1);

ipcRenderer.on('update:progress', (_e, p) => {
  if (!p) return;
  const part = `${UPDATE_MB(p.received)} из ${UPDATE_MB(p.total)} МБ`;
  const pct = p.total ? ` · ${Math.min(100, Math.round((p.received / p.total) * 100))} %` : '';
  $('updateText').textContent = `Скачиваю обновление… ${part}${pct}`;
});

$('updateApply').onclick = async () => {
  const btn = $('updateApply');
  btn.disabled = true;
  btn.textContent = 'Скачиваю…';
  $('updateText').textContent = 'Скачиваю обновление… не закрывай приложение';
  const res = await ipcRenderer.invoke('update:apply').catch((e) => ({ ok: false, error: e.message }));
  if (res && res.ok) {
    btn.textContent = 'Перезапускаю…';
    $('updateText').textContent = 'Готово, перезапускаюсь…';
  } else {
    btn.disabled = false;
    btn.textContent = 'Обновить';
    $('updateText').textContent = 'Не удалось обновить: ' + ((res && res.error) || 'ошибка');
  }
};

$('settingsSave').onclick = async () => {  const patch = {
    animations: $('setAnim').value === 'on',
    autoRunes: $('setAutoRunes').checked,
    autoItems: $('setAutoItems').checked,
    autoIngame: $('setAutoIngame').checked,
    overlayEnabled: $('setOverlayEnabled').checked,
    theme: $('setTheme').value,
    aiBaseUrl: $('setAiUrl').value,
    aiModel: $('setAiModel').value,
    dashboardColumns: Number($('setDashboardColumns').value),
  };
  const overlayW = Number($('setOverlayW').value);
  const overlayH = Number($('setOverlayH').value);
  if (overlayW > 0) patch.overlayW = overlayW;
  if (overlayH > 0) patch.overlayH = overlayH;
  pickModifier = $('setPickMod').value;
  localStorage.setItem('pickModifier', pickModifier);
  if ($('setRiotKey').value.trim()) patch.riotApiKey = $('setRiotKey').value.trim();
  if ($('setAiKey').value.trim()) patch.aiApiKey = $('setAiKey').value.trim();

  const res = await ipcRenderer.invoke('config:set', patch);
  applyAnimations(patch.animations);
  const applied = loadTheme(patch.theme, themesCache);
  applyTheme(applied);
  if (res.ok) {
    // выбор сохранён — «Закрыть» после этого не должен откатывать тему
    settingsThemeSaved = patch.theme;
    settingsThemeSnapshot = applied;
    themeDraft = null;
    state.cfg.dashboardColumns = patch.dashboardColumns;
    renderDashboard();
    ipcRenderer.invoke('overlay:editMode', false).catch(() => {});
  }
  $('settingsHint').textContent = res.ok ? 'Сохранено.' : 'Не удалось сохранить.';
  // настройки после сохранения не закрываем: человек обычно сохраняет и продолжает смотреть
  if (res.ok) {
    const layout = await ipcRenderer.invoke('overlay:getLayout').catch(() => null);
    if (layout) state.overlayLayout = layout;
    requestAnimationFrame(() => renderOverlayEditor());
  }
};

// применяем сохранённые настройки при старте
ipcRenderer.invoke('config:get').then(async (cfg) => {
  applyAnimations(cfg.animations);
  state.cfg = cfg;
  renderRail(currentTab);
  renderDashboard();
  renderFloating();
  if (!cfg.theme) return;
  const themes = (await ipcRenderer.invoke('themes:list')) || [];
  themesCache = themes;
  const saved = themes.find((th) => th.file === cfg.theme);
  if (saved) applyTheme(loadTheme(cfg.theme, themes));
  else await ipcRenderer.invoke('config:set', { theme: '' }); // файл темы удалили — не висим на битой настройке
});

// ——— плагины: список, установка, обновление, удаление
// Имена и источники приходят из чужого JSON (манифест плагина) — в разметку только textContent.
let pluginsCache = [];
let pluginsBusy = false;

function pluginsHint(text, isError) {
  const hint = $('pluginsHint');
  hint.textContent = text || '';
  hint.classList.toggle('error', Boolean(isError));
}

function setPluginsBusy(busy) {
  pluginsBusy = busy;
  $('pluginsInstall').disabled = busy || !$('pluginsTrust').checked;
  $('pluginsOpenFolder').disabled = busy;
  // canUpdate — свойство плагина, а не занятости: «Обновить» не включается после снятия busy
  for (const btn of $('pluginsList').querySelectorAll('button')) btn.disabled = busy || btn.dataset.canUpdate === '0';
}

function pluginMetaText(p) {
  const parts = [p.source || t('plugins_manual')];
  if (p.branch) parts.push(p.branch);
  if (p.subdir) parts.push(p.subdir);
  return parts.join(' · ');
}

function renderPlugins(list) {
  pluginsCache = Array.isArray(list) ? list : [];
  const box = $('pluginsList');
  box.innerHTML = '';
  for (const p of pluginsCache) {
    const row = document.createElement('div');
    row.className = 'plugin-row' + (p.broken ? ' broken' : '');
    row.dataset.id = p.id;

    const main = document.createElement('div');
    main.className = 'plugin-main';
    const name = document.createElement('b');
    name.textContent = p.name || p.id;
    main.appendChild(name);
    if (p.version) {
      const ver = document.createElement('span');
      ver.className = 'plugin-version';
      ver.textContent = 'v' + p.version;
      main.appendChild(ver);
    }
    const meta = document.createElement('small');
    meta.className = 'plugin-meta';
    meta.textContent = pluginMetaText(p);
    main.appendChild(meta);
    if (p.broken) {
      const broken = document.createElement('small');
      broken.className = 'plugin-broken';
      broken.textContent = t('plugins_broken') + ': ' + p.broken;
      main.appendChild(broken);
    }

    const actions = document.createElement('div');
    actions.className = 'plugin-actions';

    const toggle = document.createElement('input');
    toggle.type = 'checkbox';
    toggle.className = 'switch';
    toggle.checked = p.enabled !== false;
    toggle.onchange = () => togglePlugin(p.id, toggle.checked);
    actions.appendChild(toggle);

    const upd = document.createElement('button');
    upd.type = 'button';
    upd.textContent = t('plugins_update');
    upd.disabled = pluginsBusy || !p.canUpdate;
    upd.dataset.canUpdate = p.canUpdate ? '1' : '0';
    if (!p.canUpdate) upd.title = t('plugins_update_hint');
    upd.onclick = () => updatePlugin(p.id);
    actions.appendChild(upd);

    const del = document.createElement('button');
    del.type = 'button';
    del.textContent = t('plugins_remove');
    del.disabled = pluginsBusy;
    del.onclick = () => removePlugin(p.id);
    actions.appendChild(del);

    row.appendChild(main);
    row.appendChild(actions);
    box.appendChild(row);
  }
  // Пустой список — это и «ничего не стоит», и «папка не читается»: текст нейтральный, про установку
  const empty = $('pluginsEmpty');
  empty.textContent = pluginsCache.length ? '' : t('plugins_empty');
  empty.classList.toggle('hidden', pluginsCache.length > 0);
}

async function refreshPlugins() {
  try {
    renderPlugins(await ipcRenderer.invoke('plugins:list'));
  } catch (err) {
    pluginsHint(t('plugins_failed') + err.message, true);
  }
}

async function openPlugins() {
  pluginsHint('');
  // доверие даётся на одну установку — каждое открытие начинается с пустого чекбокса
  $('pluginsTrust').checked = false;
  $('pluginsInstall').disabled = true;
  $('pluginsModal').classList.remove('hidden');
  await refreshPlugins();
}

async function installPluginFromForm() {
  if (pluginsBusy) return;
  const url = $('pluginsUrl').value.trim();
  if (!url) return pluginsHint(t('plugins_need_url'), true);
  if (!$('pluginsTrust').checked) return pluginsHint(t('plugins_need_trust'), true);
  setPluginsBusy(true);
  pluginsHint(t('plugins_installing'));
  const res = await ipcRenderer.invoke('plugins:install', { url })
    .catch((err) => ({ ok: false, error: err.message }));
  setPluginsBusy(false);
  if (!res || !res.ok) return pluginsHint(t('plugins_failed') + ((res && res.error) || '—'), true);
  $('pluginsUrl').value = '';
  $('pluginsTrust').checked = false;
  $('pluginsInstall').disabled = true;
  await refreshPlugins();
  pluginsHint(t('plugins_installed_ok') + (res.version ? ' v' + res.version : '') + (res.replaced ? ' ' + t('plugins_replaced') : ''));
}

async function updatePlugin(id) {
  if (pluginsBusy) return;
  setPluginsBusy(true);
  pluginsHint(t('plugins_updating'));
  const res = await ipcRenderer.invoke('plugins:update', id)
    .catch((err) => ({ ok: false, error: err.message }));
  setPluginsBusy(false);
  if (!res || !res.ok) return pluginsHint(t('plugins_failed') + ((res && res.error) || '—'), true);
  await refreshPlugins();
  pluginsHint(
    res.unchanged
      ? t('plugins_unchanged')
      : t('plugins_updated') + (res.version ? ' v' + res.version : '') + (res.replaced ? ' ' + t('plugins_replaced') : ''),
  );
}

async function removePlugin(id) {
  if (pluginsBusy) return;
  if (!window.confirm(t('plugins_remove_ask') + ': ' + id + '?')) return;
  setPluginsBusy(true);
  pluginsHint(t('plugins_removing'));
  const res = await ipcRenderer.invoke('plugins:remove', id)
    .catch((err) => ({ ok: false, error: err.message }));
  setPluginsBusy(false);
  if (!res || !res.ok) return pluginsHint(t('plugins_failed') + ((res && res.error) || '—'), true);
  await refreshPlugins();
  pluginsHint(t('plugins_removed'));
}

// После включения/выключения состав рельса мог измениться — перечитываем список и рисуем заново.
async function togglePlugin(id, enabled) {
  const res = await ipcRenderer.invoke('plugins:toggle', id, enabled)
    .catch((err) => ({ ok: false, error: err.message }));
  if (!res || !res.ok) pluginsHint(t('plugins_failed') + ((res && res.error) || '—'), true);
  await refreshPlugins();
}

$('btnPlugins').onclick = openPlugins;
$('pluginsClose').onclick = () => $('pluginsModal').classList.add('hidden');
$('pluginsModal').onclick = (e) => {
  if (e.target === $('pluginsModal')) $('pluginsModal').classList.add('hidden');
};
$('pluginsTrust').onchange = () => {
  $('pluginsInstall').disabled = pluginsBusy || !$('pluginsTrust').checked;
};
$('pluginsInstall').onclick = installPluginFromForm;
$('pluginsOpenFolder').onclick = async () => {
  const res = await ipcRenderer.invoke('plugins:openFolder')
    .catch((err) => ({ ok: false, error: err.message }));
  if (!res || !res.ok) pluginsHint(t('plugins_failed') + ((res && res.error) || '—'), true);
};

// ——— чат-ассистент
const chatHistory = [];

function chatBubble(text, kind) {
  const div = document.createElement('div');
  div.className = 'msg ' + kind;
  if (kind === 'ai' && typeof renderMarkdown === 'function') div.innerHTML = renderMarkdown(text);
  else div.textContent = text;
  $('chatLog').appendChild(div);
  $('chatLog').scrollTop = $('chatLog').scrollHeight;
  return div;
}

function openChat() {
  $('chatPanel').classList.add('open');
  if (!chatHistory.length) {
    chatBubble('Привет, я Стелла. Смотрю твои матчи и статистику. Спроси: «на чём мне играть?», «почему я проигрываю?», «что качать на Люкс?»', 'sys');
  }
  $('chatInput').focus();
}

$('chatFab').onclick = () => $('chatPanel').classList.contains('open') ? $('chatPanel').classList.remove('open') : openChat();
$('chatClose').onclick = () => $('chatPanel').classList.remove('open');

// Стелла моргает: два кадра одного рисунка, раз в 2.5–6.5 с, иногда двойное моргание
(() => {
  const stella = $('stellaMascot');
  if (!stella) return;
  const open = '../img/stella_open.png';
  const shut = '../img/stella_close.png';
  new Image().src = shut; // прогреть кадр, иначе первое моргание мигнёт пустотой
  const schedule = () => setTimeout(() => {
    stella.src = shut;
    setTimeout(() => {
      stella.src = open;
      if (Math.random() < 0.25) {
        setTimeout(() => {
          stella.src = shut;
          setTimeout(() => { stella.src = open; }, 110);
        }, 160);
      }
    }, 120);
    schedule();
  }, 2400 + Math.random() * 4200);
  schedule();
})();

async function sendChat(fromPick) {
  if (!fromPick) {
    const input = $('chatInput');
    const text = input.value.trim();
    if (!text) return;
    input.value = '';
    chatHistory.push({ role: 'user', content: text });
    chatBubble(text, 'user');
  }

  const wait = chatBubble('думаю…', 'sys');
  $('chatSend').disabled = true;
  const res = await ipcRenderer.invoke('ai:chat', chatHistory).catch((e) => ({ ok: false, error: e.message }));
  $('chatSend').disabled = false;
  wait.remove();

  if (!res.ok) {
    chatBubble(res.error || 'Не получилось получить ответ.', 'sys');
    if (/ключ|настройк/i.test(res.error || '')) {
      $('chatSub').textContent = 'ключ AI не задан — открой настройки';
    }
    return;
  }
  chatHistory.push({ role: 'assistant', content: res.text });
  chatBubble(res.text, 'ai');
  renderQuickReplies(res.text);
}

$('chatEmoji').onclick = (e) => {
  e.stopPropagation();
  const open = document.getElementById('emojiPop');
  if (open) {
    open.remove(); // повторное нажатие закрывает полосу
    return;
  }
  const emojis = ['✦', '🌸', '😊', '😅', '🔥', '💀', '👀', '🎯', '🩷', '🌙'];
  const box = document.createElement('div');
  box.id = 'emojiPop';
  box.className = 'emoji-pop';
  box.innerHTML = emojis.map((e) => `<button type="button">${e}</button>`).join('');
  box.onclick = (ev) => {
    ev.stopPropagation();
    const b = ev.target.closest('button');
    if (!b) return;
    const input = $('chatInput');
    input.value += b.textContent;
    box.remove();
    input.focus();
  };
  document.body.appendChild(box);
  // клик мимо закрывает, как обычное меню
  setTimeout(() => document.addEventListener('click', () => box.remove(), { once: true }), 0);
};

$('chatSend').onclick = sendChat;
$('chatInput').addEventListener('keydown', (e) => {
  if (e.key === 'Enter' && !e.shiftKey) {
    e.preventDefault();
    sendChat();
  }
});

// ——— Ctrl+ЛКМ по предмету/руне → вопрос Стелле
let pickModifier = localStorage.getItem('pickModifier') || 'Control';

function pickQuestion(kind, name, id) {
  if (kind === 'item') {
    const item = state.catalog.items[String(id)] || {};
    const desc = String(item.description || item.plaintext || '')
      .replace(/<[^>]+>/g, ' ')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, 400);
    return 'Предмет «' + name + '».' + (desc ? ' Описание: ' + desc : '') +
      ' Расскажи, кому и когда он нужен и стоит ли мне его брать.';
  }
  const map = {
    rune: 'Руна «' + name + '»: когда её берут и почему.',
    shard: 'Осколок «' + name + '»: когда его стоит ставить.',
  };
  return map[kind] || ('Расскажи про «' + name + '».');
}

document.addEventListener('click', (e) => {
  const el = e.target.closest && e.target.closest('[data-pick]');
  if (!el) return;
  const keyName = pickModifier === 'Control' ? 'ctrlKey' : pickModifier === 'Shift' ? 'shiftKey' : 'altKey';
  if (!e[keyName]) return;
  e.preventDefault();
  e.stopPropagation();
  const [kind, id] = el.dataset.pick.split(':');
  const name = el.dataset.name || el.title || 'этот предмет';
  const question = pickQuestion(kind, name, id);
  openChat();
  chatHistory.push({ role: 'user', content: question });
  chatBubble(question, 'user');
  sendChat(true);
});

// ——— разбор последней игры
async function loadPostGame() {
  const box = $('postGame');
  if (!box) return;
  box.innerHTML = '<div class="muted">Собираю таймлайн…</div>';
  const res = await ipcRenderer.invoke('postgame:get');
  if (!res.ok) {
    box.innerHTML = '<div class="muted">' + res.error + '</div>';
    return;
  }
  const p = res.post;
  if (res.pending) setTimeout(() => loadPostGame(), 60000);
  const pendingNote = res.pending
    ? '<div class="muted small" style="margin-bottom:10px">Последняя игра ещё не проиндексирована Riot API — показываю предыдущий матч. Обнови через пару минут.</div>'
    : '';
  const cp = (m) => p.checkpoints[m] ? `${p.checkpoints[m].cs} CS · ${(p.checkpoints[m].gold / 1000).toFixed(1)}k золота` : '—';
  const deaths = p.deaths.length
    ? p.deaths.map((d) => d.minute + '′').join(', ')
    : 'ни одной';

  box.innerHTML = `
    ${pendingNote}
    <div class="row" style="gap:18px; margin-bottom:12px">
      <div class="metric"><div class="metric-value">${p.win ? 'победа' : 'поражение'}</div><div class="muted small">${queueName(p.queueId)} · ${p.durationMin} мин</div></div>
      <div class="metric"><div class="metric-value">${p.kda.kills}/${p.kda.deaths}/${p.kda.assists}</div><div class="muted small">KDA</div></div>
      <div class="metric"><div class="metric-value">${cp(10)}</div><div class="muted small">к 10-й минуте</div></div>
      <div class="metric"><div class="metric-value">${cp(15)}</div><div class="muted small">к 15-й</div></div>
    </div>
    <div class="row" style="gap:16px; margin:10px 0 4px">
      <div class="muted small">золото/мин <b>${p.goldPerMin}</b></div>
      <div class="muted small">урон по чемпионам <b>${(p.damage / 1000).toFixed(1)}k</b>${p.damageShare !== null ? ' (' + p.damageShare + ' % команды)' : ''}</div>
      <div class="muted small">участие <b>${p.kp === null ? '—' : p.kp + ' %'}</b></div>
      <div class="muted small">объективы <b>${p.objectivesTaken}</b> / у врага ${p.objectivesLost}</div>
    </div>
    <div class="muted small" style="margin-bottom:10px">Смерти по минутам: ${deaths}</div>
    ${p.findings.map((f) => `<div class="finding ${f.tone}"><div class="small">${f.text}</div></div>`).join('')}
    <button id="askAboutGame" style="margin-top:10px">Спросить Стеллу про эту игру</button>
  `;

  const btn = document.getElementById('askAboutGame');
  if (btn) {
    btn.onclick = () => {
      openChat();
      const q = 'Разбери мою последнюю игру подробнее: где я потеряла темп и что исправить в следующей.';
      chatHistory.push({ role: 'user', content: q });
      chatBubble(q, 'user');
      sendChat(true);
    };
  }
}

// ——— подробный разбор выбранной игры

const MONSTER_NAMES = {
  DRAGON: 'дракон',
  ELDER_DRAGON: 'старейший дракон',
  BARON_NASHOR: 'барон',
  RIFTHERALD: 'глашатай',
  HORDE: 'грифы',
  ATAKHAN: 'Атакан',
};

function postChart(series, key, color, label) {
  const pts = (series || []).filter((p) => Number.isFinite(p[key]));
  if (pts.length < 2) return '<div class="chart"><div class="muted small">Нет данных для графика</div></div>';
  const maxX = Math.max(pts[pts.length - 1].minute, 1);
  const maxY = Math.max(...pts.map((p) => p[key]), 1);
  const x = (m) => 8 + (m / maxX) * 304;
  const y = (v) => 78 - (v / maxY) * 66;
  const line = pts.map((p) => `${x(p.minute).toFixed(1)},${y(p[key]).toFixed(1)}`).join(' ');
  const area = `${x(pts[0].minute).toFixed(1)},84 ${line} ${x(pts[pts.length - 1].minute).toFixed(1)},84`;
  return `<div class="chart">
    <div class="chart-head"><span>${label}</span><b>${pts[pts.length - 1][key]}</b></div>
    <svg viewBox="0 0 320 90" preserveAspectRatio="none">
      <polygon points="${area}" fill="${color}22"></polygon>
      <polyline points="${line}" fill="none" stroke="${color}" stroke-width="2"></polyline>
    </svg>
    <div class="chart-axis"><span>0 мин</span><span>${maxX} мин</span></div>
  </div>`;
}

function renderMatchDetail(p) {
  const champ = championName(p.championId);
  const alias = championAlias(p.championId);
  $('matchSheetTitle').textContent = 'Разбор · ' + champ;
  const deaths = p.deaths || [];
  const purchases = (p.purchases || []).filter((x) => x.itemId);
  const cp = (m) => p.checkpoints[m] ? `${p.checkpoints[m].cs} CS · ${(p.checkpoints[m].gold / 1000).toFixed(1)}k` : '—';

  const timeline = [
    ...deaths.map((d) => ({ minute: d.minute, html: `<div class="tl-row"><span class="tl-min">${d.minute}′</span><span class="tl-bad">смерть</span><span class="muted small">от ${d.by ? championName(d.by) : 'неизвестно'}</span></div>` })),
    ...(p.objectives || []).map((o) => ({
      minute: o.minute,
      html: `<div class="tl-row"><span class="tl-min">${o.minute}′</span><span class="${o.team === p.teamId ? 'tl-good' : 'tl-bad'}">${MONSTER_NAMES[o.monster] || o.monster}</span><span class="muted small">${o.team === p.teamId ? 'наш' : 'врага'}</span></div>`,
    })),
  ].sort((a, b) => a.minute - b.minute).map((x) => x.html);

  $('matchSheetBody').innerHTML = `
    <div class="match-detail-hero">
      ${alias ? `<img class="champ-icon" src="${champIcon(alias)}" alt="">` : ''}
      <div>
        <div class="wiki-name">${champ}</div>
        <div class="muted small">${p.win ? 'победа' : 'поражение'} · ${queueName(p.queueId)} · ${p.durationMin} мин · ${p.kda.kills}/${p.kda.deaths}/${p.kda.assists}</div>
      </div>
    </div>

    <div class="match-detail-stats">
      <div class="stat"><div class="stat-value">${p.kda.kills}/${p.kda.deaths}/${p.kda.assists}</div><div class="muted">KDA</div></div>
      <div class="stat"><div class="stat-value">${p.goldPerMin}</div><div class="muted">золото/мин</div></div>
      <div class="stat"><div class="stat-value">${p.kp === null ? '—' : p.kp + ' %'}</div><div class="muted">участие</div></div>
      <div class="stat"><div class="stat-value">${p.damageShare === null ? '—' : p.damageShare + ' %'}</div><div class="muted">урон команды</div></div>
      <div class="stat"><div class="stat-value">${p.objectivesTaken} / ${p.objectivesLost}</div><div class="muted">объективы</div></div>
    </div>

    <div class="match-charts">
      ${postChart(p.series, 'gold', '#e8c396', 'Золото')}
      ${postChart(p.series, 'cs', '#5ce1e6', 'CS')}
    </div>

    <div class="wiki-section">Контрольные точки</div>
    <div class="row" style="gap:14px;flex-wrap:wrap">
      ${[10, 15, 20].map((m) => `<div class="metric"><div class="metric-value">${cp(m)}</div><div class="muted small">${m}-я минута</div></div>`).join('')}
    </div>

    <div class="wiki-section">Хронология</div>
    <div class="match-timeline">${timeline.join('') || '<div class="muted small">Событий по таймлайну нет.</div>'}</div>

    <div class="wiki-section">Закупки</div>
    <div class="match-purchases">
      ${purchases.map((x) => `<div class="purchase"><span class="muted small">${x.minute}′</span><img class="icon small" src="${itemIcon(x.itemId)}" title="${(state.catalog.items[String(x.itemId)] || {}).name || x.itemId}"></div>`).join('') || '<div class="muted small">Нет данных о покупках.</div>'}
    </div>

    <div class="wiki-section">Что видно</div>
    ${(p.findings || []).map((f) => `<div class="finding ${f.tone}"><div class="small">${f.text}</div></div>`).join('')}
  `;
}

let matchDetailId = null;
async function openMatchDetail(gameId) {
  if (!gameId) return;
  matchDetailId = gameId;
  $('matchOverlay').classList.remove('hidden');
  const body = $('matchSheetBody');
  body.innerHTML = '<div class="muted">Собираю таймлайн — несколько секунд.</div>';
  const res = await ipcRenderer.invoke('postgame:match', gameId).catch((e) => ({ ok: false, error: e.message }));
  if (matchDetailId !== gameId) return;
  if (!res.ok) {
    body.innerHTML = '<div class="muted">' + (res.error || 'Не удалось разобрать игру') + '</div>';
    return;
  }
  renderMatchDetail(res.post);
}

$('matchSheetClose').onclick = () => $('matchOverlay').classList.add('hidden');
$('matchOverlay').onclick = (e) => {
  if (e.target === $('matchOverlay')) $('matchOverlay').classList.add('hidden');
};

// ——— «спросить про эту игру» из списка матчей
document.addEventListener('click', async (e) => {
  const btn = e.target.closest && e.target.closest('.ask-game');
  if (!btn) return;
  e.stopPropagation();
  const gameId = Number(btn.dataset.game);
  const m = (lastMatches || []).find((x) => x.gameId === gameId);
  if (!m) return;

  const champ = championName(m.championId);
  const base = [
    'Разбери мою игру: ' + (m.win ? 'победа' : 'поражение') + ' на ' + champ + ', режим — ' + queueName(m.queueId) + '.',
    'Длительность ' + Math.round(m.durationSec / 60) + ' мин, KDA ' + m.kills + '/' + m.deaths + '/' + m.assists +
      ', CS ' + m.cs + ' (' + m.csPerMin + '/мин), обзор ' + m.vision + '.',
  ];

  btn.disabled = true;
  try {
    const pg = await ipcRenderer.invoke('postgame:match', gameId).catch(() => null);
    if (pg && pg.ok && pg.post) {
      const p = pg.post;
      const cp = (mm) => p.checkpoints[mm] ? (p.checkpoints[mm].cs + ' CS, ' + (p.checkpoints[mm].gold / 1000).toFixed(1) + 'k золота к ' + mm + '-й') : '';
      base.push([cp(10), cp(15), cp(20)].filter(Boolean).join('; ') + '.');
      if (p.deaths.length) base.push('Смерти по минутам: ' + p.deaths.map((d) => d.minute + '′').join(', ') + '.');
      if (p.findings.length) base.push('Что видно: ' + p.findings.map((f) => f.text).join(' '));
    }
  } finally {
    btn.disabled = false;
  }

  const question = base.filter(Boolean).join(' ');
  openChat();
  chatHistory.push({ role: 'user', content: question });
  chatBubble(question, 'user');
  sendChat(true);
});

// ——— ширина окна чата
const CHAT_MIN = 320;
const CHAT_MAX = 720;
let chatWidth = Number(localStorage.getItem('chatWidth')) || 400;
$('chatPanel').style.width = chatWidth + 'px';

(function makeChatResizable() {
  const handle = $('chatResize');
  if (!handle) return;
  let startX = 0;
  let startWidth = 0;

  const onMove = (e) => {
    const next = Math.min(CHAT_MAX, Math.max(CHAT_MIN, startWidth + (startX - e.clientX)));
    chatWidth = next;
    $('chatPanel').style.width = next + 'px';
  };
  const onUp = () => {
    document.removeEventListener('mousemove', onMove);
    document.removeEventListener('mouseup', onUp);
    localStorage.setItem('chatWidth', String(chatWidth));
  };
  handle.addEventListener('mousedown', (e) => {
    e.preventDefault();
    startX = e.clientX;
    startWidth = chatWidth;
    document.addEventListener('mousemove', onMove);
    document.addEventListener('mouseup', onUp);
  });
})();

// ——— быстрые ответы под ответом ассистента
function renderQuickReplies(answer) {
  const box = $('chatQuick');
  if (!box) return;
  const text = String(answer || '').toLowerCase();
  const picks = [];

  if (/aram/.test(text)) picks.push('Как играть в ARAM лучше?');
  if (/фарм|cs/.test(text)) picks.push('Как поднять CS?');
  if (/смерт/.test(text)) picks.push('Как меньше умирать?');
  if (/обзор|вард/.test(text)) picks.push('Куда ставить варды?');
  if (/предмет|сборк/.test(text)) picks.push('Что покупать первым?');
  if (/кда|kda/.test(text)) picks.push('Как улучшить KDA?');

  picks.push('Разбери подробнее', 'Что исправить в первую очередь?', 'План на 3 игры');

  const unique = [...new Set(picks)].slice(0, 4);
  box.innerHTML = unique.map((q) => '<button type="button" class="quick-reply">' + q + '</button>').join('');
  box.onclick = (e) => {
    const b = e.target.closest('.quick-reply');
    if (!b) return;
    const q = b.textContent;
    box.innerHTML = '';
    chatHistory.push({ role: 'user', content: q });
    chatBubble(q, 'user');
    sendChat(true);
  };
}


// ——— универсальный Ctrl+ЛКМ: любой информационный элемент → вопрос Стелле
function pickTarget(el) {
  const pick = el.closest('[data-pick]');
  if (pick) return null; // предметы и руны обрабатывает обработчик выше

  const champ = el.closest('.champ-card, .tier-champ');
  if (champ) {
    const nameEl = champ.querySelector('.champ-card-name, span');
    const name = ((nameEl && nameEl.textContent) || champ.title || '').split('·')[0].trim();
    if (name) return { kind: 'champion', name };
  }
  const badge = el.closest('.tier-badge');
  if (badge) return { kind: 'tier', name: badge.textContent.trim() };

  const rank = el.closest('.rank-card');
  if (rank) {
    const q = rank.querySelector('.muted');
    const v = rank.querySelector('.rank-tier');
    const name = [(q && q.textContent || 'ранг').trim(), (v && v.textContent || '').trim()].filter(Boolean).join(': ');
    return { kind: 'rank', name };
  }
  const stat = el.closest('.wstat, .metric');
  if (stat) {
    const label = (stat.querySelector('span, .muted') || stat).textContent.trim();
    return { kind: 'stat', name: label };
  }
  const itemRow = el.closest('.item-row, .istat');
  if (itemRow) {
    const el2 = itemRow.querySelector('.item-row-name, .istat-name');
    if (el2) return { kind: 'item', name: el2.textContent.trim() };
  }
  return null;
}

function questionFor(target) {
  const n = target.name;
  if (target.kind === 'champion') return 'Чемпион «' + n + '»: сильные стороны, слабые места и на что смотреть, когда я за него играю?';
  if (target.kind === 'tier') return 'Что значит тир «' + n + '» в тир-листе: как он считается и как этим пользоваться?';
  if (target.kind === 'rank') return 'Что означает «' + n + '» в рангах League of Legends?';
  if (target.kind === 'stat') return 'Объясни простыми словами показатель «' + n + '» и как его читать в моей статистике.';
  if (target.kind === 'item') return 'Предмет «' + n + '»: кому и когда он нужен, стоит ли мне его брать?';
  return 'Расскажи про «' + n + '».';
}

document.addEventListener('click', (e) => {
  const keyName = pickModifier === 'Control' ? 'ctrlKey' : pickModifier === 'Shift' ? 'shiftKey' : 'altKey';
  if (!e[keyName]) return;
  const target = pickTarget(e.target);
  if (!target) return;
  e.preventDefault();
  e.stopPropagation();
  const question = questionFor(target);
  openChat();
  chatHistory.push({ role: 'user', content: question });
  chatBubble(question, 'user');
  sendChat(true);
});

// подсветка кликабельного, пока зажат модификатор
document.addEventListener('keydown', (e) => {
  if (e.key === pickModifier) document.body.classList.add('ctrl-hint');
});
document.addEventListener('keyup', (e) => {
  if (e.key === pickModifier) document.body.classList.remove('ctrl-hint');
});
window.addEventListener('blur', () => document.body.classList.remove('ctrl-hint'));


// ——— каталог чемпионов: догружаем, если старт был раньше, чем пришли данные
let catalogRetryStarted = false;
(function ensureCatalog() {
  if (catalogRetryStarted) return;
  catalogRetryStarted = true;
  let tries = 0;
  const tick = async () => {
    if (state.catalog && state.catalog.champions && state.catalog.champions.length) return;
    const catalog = await ipcRenderer.invoke('catalog:get').catch(() => null);
    if (catalog && catalog.champions && catalog.champions.length) {
      state.catalog = catalog;
      renderCatalog();
      return;
    }
    if (++tries < 30) setTimeout(tick, 500);
  };
  tick();
})();


// ——— уведомление о авто-импорте
let lastNotice = null;
function showToast(text, tone) {
  let box = document.getElementById('toast');
  if (!box) {
    box = document.createElement('div');
    box.id = 'toast';
    document.body.appendChild(box);
  }
  box.textContent = text;
  box.className = 'toast ' + (tone || '');
  box.classList.add('show');
  clearTimeout(box._t);
  box._t = setTimeout(() => box.classList.remove('show'), 6000);
}

ipcRenderer.on('state', (_e, s) => {
  if (s.importNotice && s.importNotice !== lastNotice) {
    lastNotice = s.importNotice;
    showToast(s.importNotice, /не сработал|Не смогла/.test(s.importNotice) ? 'bad' : 'good');
  }
});


// после догрузки каталога — синк пика, если он ждал именно каталога
(function syncAfterCatalog() {
  const original = renderCatalog;
  let tries = 0;
  const tick = () => {
    if (state.catalog && state.catalog.champions && state.catalog.champions.length && lastState) {
      syncFromClient(lastState);
      return;
    }
    if (++tries < 40) setTimeout(tick, 500);
  };
  tick();
})();


// ——— локализация
(function initI18n() {
  if (typeof applyI18n !== 'function') return;
  applyI18n();
  const sel = document.getElementById('setLang');
  if (!sel) return;
  sel.innerHTML = Object.entries(LANG_NAMES)
    .map(([code, name]) => '<option value="' + code + '">' + name + '</option>')
    .join('');
  sel.value = currentLang();
  sel.onchange = async () => {
    localStorage.setItem('lang', sel.value);
    await ipcRenderer.invoke('config:set', { lang: sel.value }).catch(() => null);
    location.reload();
  };
  // сообщаем язык в main, чтобы ассистент отвечал на нём же
  ipcRenderer.invoke('config:set', { lang: currentLang() }).catch(() => null);
})();




// прокрутка страницы блокируется, пока открыто вики или настройки
const lockObserver = new MutationObserver(() => {
  const modalOpen = !$('settingsModal').classList.contains('hidden');
  const pluginsOpen = !$('pluginsModal').classList.contains('hidden');
  const wikiOpen = !$('wikiOverlay').classList.contains('hidden');
  const matchOpen = !$('matchOverlay').classList.contains('hidden');
  document.body.classList.toggle('locked', modalOpen || pluginsOpen || wikiOpen || matchOpen);
});
lockObserver.observe($('settingsModal'), { attributes: true, attributeFilter: ['class'] });
lockObserver.observe($('pluginsModal'), { attributes: true, attributeFilter: ['class'] });
lockObserver.observe($('wikiOverlay'), { attributes: true, attributeFilter: ['class'] });
lockObserver.observe($('matchOverlay'), { attributes: true, attributeFilter: ['class'] });
