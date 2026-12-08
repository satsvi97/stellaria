const path = require('node:path');
const fs = require('node:fs');
const os = require('node:os');
const { execFileSync } = require('node:child_process');
const { app, BrowserWindow, Tray, Menu, ipcMain, nativeImage, shell, protocol, dialog, clipboard, globalShortcut, screen } = require('electron');

const { LcuClient, findLeagueLockfile } = require('./src/lcu');
const { applyRunes } = require('./src/apply');
const { applyItemSet, expandComponents } = require('./src/item-set');
const { fetchBuild, fetchChampionStats, cachedBuild } = require('./src/stats-source');
const { shouldShowIngame, normalizeIngame } = require('./src/ingame');
const { parseSession } = require('./src/champselect');
const { counterTip } = require('./src/counters');
const { liveGet } = require('./src/live');
const ddragon = require('./src/ddragon');
const { fetchMatches } = require('./src/matches');
const { summarize } = require('./src/stats');
const { sessionAdvice } = require('./src/session');
const { poolByRole } = require('./src/pool');
const { fetchMayhemAugments } = require('./src/mayhem');
const { buildReview } = require('./src/review');
const { aramStats } = require('./src/aram');
const { myBuilds } = require('./src/mybuilds');
const { itemStats } = require('./src/itemstats');
const { groupByLolTier, normalizeTierFilters, championQuery } = require('./src/tierlist');
const { analyzePostGame } = require('./src/postgame');
const { RiotApi, loadMatches, mapTftMatch, withCache } = require('./src/riot');
const { validateTheme, slugFromName, readThemes, writeTheme, deleteTheme } = require('./src/themes');
const { BUILTIN_RAIL, mergeRailOrder } = require('./src/rail');
const { migrateLayout, clampWidget, clampCanvasSize } = require('./src/overlay-layout');
const { scanPlugins, mergePluginConfig, parseGithubUrl } = require('./src/plugins');
const { pluginFilePath } = require('./src/plugin-file');
const { installPlugin, targetDir, githubUrl } = require('./src/plugin-install');
const { normalizeGuides, guidesFor } = require('./src/guides');
const { checkForUpdate, prepareUpdate, launchHelper } = require('./src/updater');
const logger = require('./src/logger');
logger.install();

// Схема для файлов плагинов: без привилегии standard iframe не отрисует её содержимое.
// Регистрация — строго до app.whenReady.
protocol.registerSchemesAsPrivileged([
  { scheme: 'plugin-file', privileges: { standard: true, secure: true, supportFetchAPI: true, stream: true } },
]);

let jungleRoute = () => null;
let defaultRoute = () => null;
try {
  const jungle = require('./src/jungle');
  jungleRoute = jungle.jungleRoute;
  defaultRoute = jungle.defaultRoute;
} catch {
  // модуль появится позже
}

const lcu = new LcuClient(findLeagueLockfile);

const APP_ICON = path.join(__dirname, 'assets', 'icon.png');
const cacheDir = path.join(app.getPath('userData'), 'cache');
const themesDir = path.join(app.getPath('userData'), 'themes');
const pluginsDir = path.join(app.getPath('userData'), 'plugins');

// Включённые плагины с их виджетами — берутся из папки, а не из конфига.
// Опрос каждую секунду не должен читать диск: кэш обновляют только IPC плагинов и старт.
let pluginWidgets = [];
// id виджетов всех найденных плагинов, включая выключенные: их места в config.rail
// должны переживать выключение и следующий drag&drop.
let pluginRailAllIds = [];

function copyPluginDir(src, dst) {
  fs.mkdirSync(dst, { recursive: true });
  for (const entry of fs.readdirSync(src, { withFileTypes: true })) {
    const from = path.join(src, entry.name);
    const to = path.join(dst, entry.name);
    if (entry.isDirectory()) copyPluginDir(from, to);
    else fs.writeFileSync(to, fs.readFileSync(from));
  }
}

function setPluginWidgets(scanned) {
  if (!scanned) return; // папка не читается — оставляем прошлое состояние
  pluginWidgets = scanned
    .filter((item) => item.manifest && !item.broken && ((appConfig.plugins || {})[item.id] || {}).enabled !== false)
    .map((item) => ({
      id: item.id,
      name: item.manifest.name,
      version: item.manifest.version,
      rail: item.manifest.rail,
      overlay: item.manifest.overlay,
      dashboard: item.manifest.dashboard,
      floating: item.manifest.floating,
    }));
  pluginRailAllIds = scanned
    .filter((item) => item.manifest && Array.isArray(item.manifest.rail))
    .reduce((ids, item) => ids.concat(item.manifest.rail.map((w) => item.id + ':' + w.id)), []);
}

function refreshPluginWidgets() {
  setPluginWidgets(scanPlugins(pluginsDir));
}

function pluginOverlayIds() {
  return pluginWidgets.reduce((ids, p) => ids.concat((p.overlay || []).map((w) => p.id + ':' + w.id)), []);
}

async function handlePluginFile(request) {
  const found = pluginFilePath(pluginsDir, request.url);
  if (found.status !== 200) {
    return new Response(found.status === 403 ? 'Forbidden' : 'Not found', {
      status: found.status,
      headers: { 'content-type': 'text/plain; charset=utf-8' },
    });
  }
  try {
    const body = await fs.promises.readFile(found.path);
    return new Response(body, { status: 200, headers: { 'content-type': found.mime, 'cache-control': 'no-cache' } });
  } catch {
    return new Response('Not found', { status: 404, headers: { 'content-type': 'text/plain; charset=utf-8' } });
  }
}

// Riot API подключается, если в конфиге лежит ключ. Без него приложение живёт на локальном клиенте.
let riot = null;
let riotPuuid = null;
let appConfig = {};
const CONFIG_PATH = path.join(app.getPath('userData'), 'config.json');

// Холст оверлея по умолчанию — размер экрана: в игре оверлей лежит поверх
// «Оконного без рамки», и 640×480 там занимает угол.
function screenCanvas() {
  try {
    const s = screen.getPrimaryDisplay().size;
    return { w: s.width, h: s.height };
  } catch {
    return null;
  }
}
// Сбой чтения (EBUSY, права, битый JSON) не должен превращаться в пустой конфиг,
// которым мы затрём рабочий файл при первом же saveConfig.
let configLoaded = false;
let configError = null;
try {
  const cfg = JSON.parse(fs.readFileSync(CONFIG_PATH, 'utf8').replace(/^\uFEFF/, ''));
  appConfig = cfg;
  configLoaded = true;
  console.log('[riot] config:', CONFIG_PATH, 'key:', cfg.riotApiKey ? 'задан' : 'нет');
  if (cfg.riotApiKey) riot = new RiotApi({ apiKey: cfg.riotApiKey, platform: cfg.platform, region: cfg.region });
  try {
    fs.copyFileSync(CONFIG_PATH, CONFIG_PATH + '.bak');
  } catch {}
} catch (e) {
  // Файла нет — это первый запуск, а не сбой: пишем конфиг как обычно.
  // Любая другая ошибка (битый JSON, EBUSY, права) по-прежнему запрещает запись.
  if (e.code === 'ENOENT') {
    configLoaded = true;
    console.log('[riot] config:', CONFIG_PATH, 'ещё нет — создадим при первом сохранении');
  } else {
    console.log('[riot] config не прочитан:', e.message);
    configError = 'config.json не прочитан — настройки не перезаписываю, файл оставлен как есть: ' + e.message;
    riot = null;
  }
}

const matchCache = riot ? withCache(path.join(app.getPath('userData'), 'cache', 'riot-matches.json')) : null;
const postCache = riot ? withCache(path.join(app.getPath('userData'), 'cache', 'postgame.json')) : null;

async function ensureRiotPuuid() {
  if (riotPuuid) return riotPuuid;
  if (!riot || !state.summoner) throw new Error('Riot API или клиент недоступны');
  console.log('[riot] ищу аккаунт по', JSON.stringify(state.summoner.gameName), JSON.stringify(state.summoner.tagLine));
  const acc = await riot.accountByRiotId(state.summoner.gameName, state.summoner.tagLine);
  riotPuuid = acc.puuid;
  return riotPuuid;
}

let refreshing = false;
let lastRefresh = 0;

async function refreshMatches() {
  if (refreshing || !riot) return;
  refreshing = true;
  try {
    const puuid = await ensureRiotPuuid();
    await loadMatches(riot, puuid, 300, matchCache);
    lastRefresh = Date.now();
  } catch (err) {
    console.error('[riot] догрузка истории не удалась:', err.message);
  } finally {
    refreshing = false;
  }
}

// Riot даёт глубокую историю, клиент — недавнюю ARAM/ивенты, которой в Riot может не быть.
async function mergeWithClient(riotList) {
  let clientList = [];
  try {
    clientList = await fetchMatches(lcu, 100);
  } catch {
    return riotList;
  }
  const seen = new Set(riotList.map((m) => m.createdAt + '-' + m.championId));
  const extra = clientList.filter((m) => !seen.has(m.createdAt + '-' + m.championId));
  return [...riotList, ...extra].sort((a, b) => b.createdAt - a.createdAt);
}

async function getMatches() {
  if (!(riot && state.summoner)) return fetchMatches(lcu, 100);
  const cached = matchCache
    .values()
    .filter((m) => m && typeof m.gameId === 'number' && typeof m.championId === 'number')
    .sort((a, b) => b.createdAt - a.createdAt);
  if (cached.length) {
    if (Date.now() - lastRefresh > 10 * 60 * 1000) refreshMatches(); // фоном, ответ не ждёт
    return mergeWithClient(cached);
  }
  try {
    const puuid = await ensureRiotPuuid();
    const fresh = await loadMatches(riot, puuid, 300, matchCache);
    lastRefresh = Date.now();
    return mergeWithClient(fresh);
  } catch (err) {
    console.error('[riot] история не получена, откат на клиент:', err.message);
    return fetchMatches(lcu, 100);
  }
}
const state = {
  clientConnected: false,
  appVersion: null,
  appPackaged: false,
  title: null,
  summoner: null,
  champSelect: { active: false, enemies: [], myRole: null, banned: [] },
  ingame: null,
  overlayLayout: null,
  catalog: { patch: null, champions: [], runeTrees: [], items: {} },
  error: configError || null,
};

let panel = null;
let ingameWin = null;
let debugWin = null;
let overlayEditorWin = null;
let tray = null;
let splashWin = null;
let lastGameAt = 0;
let liveDumpWritten = false;
let ingameManual = null; // null — показом управляет опрос, true/false — выбор игрока
let ingameIgnoreMouse = true; // текущая клики-сквозность окна оверлея
let editModePrev = null; // режим раскладки: { visible, ignoreMouse, until }
let editModeTimer = null;
const EDIT_MODE_MS = 180000;

function slimState() {
  const { catalog, ...rest } = state;
  return { ...rest, plugins: pluginWidgets };
}

function sendCatalog() {
  if (panel && !panel.isDestroyed()) panel.webContents.send('catalog', state.catalog);
}

function send(channel, payload) {
  if (panel && !panel.isDestroyed()) panel.webContents.send(channel, payload);
  if (ingameWin && !ingameWin.isDestroyed()) ingameWin.webContents.send(channel, payload);
}

function holdOnTop() {
  if (!ingameWin || ingameWin.isDestroyed()) return;
  ingameWin.setAlwaysOnTop(true, 'screen-saver', 1);
  ingameWin.setVisibleOnAllWorkspaces(true);
}

function setIngameIgnoreMouse(ignore) {
  ingameIgnoreMouse = Boolean(ignore);
  if (!ingameWin || ingameWin.isDestroyed()) return;
  // forward: окно остаётся сквозным, но renderer получает mousemove —
  // по нему понимаем, что курсор над интерактивным виджетом.
  if (ingameIgnoreMouse) ingameWin.setIgnoreMouseEvents(true, { forward: true });
  else ingameWin.setIgnoreMouseEvents(false);
}

// Окно оверлея не должно уезжать за экран: при 1920×1080 старые координаты 20,120
// обрезали правый и нижний край, и виджеты казались недоступными.
function clampIngameBounds() {
  if (!ingameWin || ingameWin.isDestroyed()) return;
  const b = ingameWin.getBounds();
  const area = screen.getDisplayMatching(b).bounds;
  const x = Math.min(Math.max(area.x, b.x), area.x + Math.max(0, area.width - b.width));
  const y = Math.min(Math.max(area.y, b.y), area.y + Math.max(0, area.height - b.height));
  if (x !== b.x || y !== b.y) ingameWin.setBounds({ x, y, width: b.width, height: b.height });
}

function showIngame() {
  if (!ingameWin || ingameWin.isDestroyed()) return;
  ingameWin.showInactive();
  // окно могли показать раньше первого опроса — досылаем раскладку и данные
  ingameWin.webContents.send('overlayLayout', appConfig.overlayLayout);
  ingameWin.webContents.send('state', slimState());
}

function syncIngameWindow(ingame) {
  if (!ingameWin) return;
  if (editModePrev) return; // режим раскладки сам держит окно на экране
  if (appConfig.overlayEnabled !== true) {
    if (ingameWin.isVisible()) ingameWin.hide();
    return;
  }
  holdOnTop();
  if (ingameManual !== null) {
    const want = ingameManual;
    if (want && !ingameWin.isVisible()) showIngame();
    if (!want && ingameWin.isVisible()) ingameWin.hide();
    return;
  }
  if (ingame) {
    if (appConfig.autoIngame === false) return;
    if (!ingameWin.isVisible()) showIngame();
  } else if (ingameWin.isVisible() && Date.now() - lastGameAt > 10000) {
    ingameWin.hide();
  }
}

async function loadCatalog() {
  try {
    const patch = await ddragon.latestPatch(cacheDir);
    const [champions, runeTrees, items] = await Promise.all([
      ddragon.championIndex(patch, cacheDir),
      ddragon.runeTrees(patch, cacheDir),
      ddragon.itemData(patch, cacheDir),
    ]);
    state.catalog = { patch, champions, runeTrees, items };
    sendCatalog();
  } catch (err) {
    state.error = 'Нет связи с Data Dragon — списки чемпионов и иконки недоступны: ' + err.message;
  }
}

let polling = false;
let lastAutoChampion = null;
async function poll() {
  if (polling) return;
  polling = true;
  try {
    const wasConnected = state.clientConnected;
    try {
      const summoner = await lcu.get('/lol-summoner/v1/current-summoner');
      state.summoner = summoner;
      state.clientConnected = true;
      state.error = configError || null;
      if (!wasConnected && summoner) {
        console.log('[lcu] профиль подключён:', summoner.gameName + '#' + summoner.tagLine, 'lockfile:', findLeagueLockfile());
      }
      if (!state.title) {
        try {
          const summary = await lcu.get('/lol-challenges/v1/summary-player-data/local-player');
          state.title = (summary && summary.title && summary.title.name) || null;
        } catch {
          state.title = null;
        }
      }
    } catch {
      if (state.clientConnected) console.log('[lcu] клиент отключён');
      state.clientConnected = false;
      state.summoner = null;
    }

    try {
      const session = await lcu.get('/lol-champ-select/v1/session');
      state.champSelect = parseSession(session);
      if (state.champSelect.active) {
        const tag = state.champSelect.myChampionId + '|' + state.champSelect.myRole;
        if (tag !== state.__lastPickTag) {
          state.__lastPickTag = tag;
          console.log('[champ-select] пик:', state.champSelect.myChampionId, 'роль:', state.champSelect.myRole);
        }
      }
      state.clientConnected = true;
    } catch (err) {
      // 404 «No active delegate» — просто нет пика, а не ошибка клиента
      if (!/404|No active delegate/.test(err.message)) {
        console.error('[champ-select]', err.message);
      }
      state.champSelect = { active: false, enemies: [], myRole: null, banned: [] };
    }

    let gamestats = null;
    try {
      gamestats = await liveGet('/liveclientdata/gamestats');
    } catch {
      gamestats = null;
    }

    if (shouldShowIngame(gamestats)) {
      const wasInGame = Boolean(state.ingame);
      const [playerlistRaw, eventdata] = await Promise.all([
        liveGet('/liveclientdata/playerlist').catch(() => null),
        liveGet('/liveclientdata/eventdata').catch(() => null),
      ]);
      // первый запрос в матче иногда не успевает за 1.5 с — один повтор лечит пустые виджеты
      const playerlist = playerlistRaw || await liveGet('/liveclientdata/playerlist').catch(() => null);
      state.ingame = normalizeIngame(gamestats, playerlist, (eventdata && eventdata.Events) || []);
      // в лог (Ctrl+Shift+D) — почему у своего игрока может не быть статов
      if (!state.ingame.me && playerlist && !liveDumpWritten) {
        liveDumpWritten = true;
        const active = playerlist.activePlayer || {};
        const first = (playerlist.allPlayers || [])[0] || {};
        console.log('[live] свой игрок не найден:', JSON.stringify({
          activeKeys: Object.keys(active),
          activeName: active.summonerName || active.riotId || active.riotIdGameName || '',
          players: (playerlist.allPlayers || []).length,
          playerKeys: Object.keys(first),
          playerName: first.summonerName || first.riotId || '',
        }));
        // сырой ответ кладём рядом с конфигом: по нему чиню сопоставление точно
        try {
          fs.writeFileSync(path.join(app.getPath('userData'), 'live-dump.json'), JSON.stringify({
            activePlayer: playerlist.activePlayer || null,
            playerCount: (playerlist.allPlayers || []).length,
            players: (playerlist.allPlayers || []).slice(0, 3),
            gamestats: gamestats || null,
          }, null, 2), 'utf8');
        } catch {}
      }
      lastGameAt = Date.now();
      if (!wasInGame) {
        ingameManual = null; // новый матч — снова показываем сами
        liveDumpWritten = false;
      }
      syncIngameWindow(state.ingame);
    } else {
      state.ingame = null;
      syncIngameWindow(null);
    }

    await autoImportForChampSelect();
    state.overlayLayout = appConfig.overlayLayout;
    send('state', slimState());
  if (overlayEditorWin && !overlayEditorWin.isDestroyed()) {
    overlayEditorWin.webContents.send('overlay:state', { ingame: state.ingame });
  }
  } finally {
    polling = false;
  }
}

function logRendererErrors(win, tag) {
  win.webContents.on('console-message', (event, ...args) => {
    const details = args[0] && typeof args[0] === 'object' ? args[0] : null;
    const level = details ? details.level : args[0];
    const message = details ? details.message : args[1];
    if (level === 'error' || level === 3) console.error(`[${tag}] ${message}`);
  });
  win.webContents.on('did-fail-load', (_e, code, desc) => console.error(`[${tag}] не загрузилось: ${code} ${desc}`));
}

function findCachedBuildForChampion(patch, alias) {
  try {
    const dir = path.join(cacheDir, patch);
    const file = fs.readdirSync(dir).find((f) => f.startsWith(alias + '-') && f.endsWith('.json'));
    if (!file) return null;
    const build = JSON.parse(fs.readFileSync(path.join(dir, file), 'utf8'));
    if (!build || !build.items || build.items.later === undefined) return null;
    return build;
  } catch {
    return null;
  }
}

async function autoImportForChampSelect() {
  const cs = state.champSelect || {};
  if (!cs.active || !cs.myChampionId || !state.clientConnected) return;
  if (cs.myChampionId === lastAutoChampion) return;

  const champ = (state.catalog.champions || []).find((c) => c.id === cs.myChampionId);
  const patch = state.catalog.patch;
  if (!champ || !patch) return; // каталог ещё не загрузился — попробуем на следующем тике
  lastAutoChampion = cs.myChampionId;
  // В быстрой игре роли нет: берём самую частую позицию чемпиона, а не «мид».
  const role = cs.myRole || (await defaultRoleFor(champ.alias)).role || 'middle';

  let build = null;
  try {
    build = cachedBuild(cacheDir, patch, champ.alias, role);
  } catch {}
  if (!build) {
    // на эту роль ещё нет кэша: пробуем любую сохранённую сборку чемпиона, потом грузим с сайта
    build = findCachedBuildForChampion(patch, champ.alias);
  }
  if (!build) {
    try {
      build = await fetchBuild(champ.alias, role, patch, cacheDir);
    } catch (err) {
      state.importNotice = 'Не смогла получить сборку для ' + champ.name + ': ' + err.message;
      console.error('[auto-import]', err.message);
      return;
    }
  }

  const problems = [];
  if (appConfig.autoRunes !== false && build.runes) {
    for (let attempt = 1; attempt <= 2; attempt++) {
      try {
        await applyRunes(lcu, champ.name, build.runes);
        break;
      } catch (err) {
        console.error('[auto-runes] попытка ' + attempt + ':', err.message);
        if (attempt === 2) problems.push('руны: ' + err.message);
        else await new Promise((r) => setTimeout(r, 1200));
      }
    }
  }

  if (appConfig.autoItems !== false && state.summoner && build.items) {
    const allItems = state.catalog.items || {};
    const core = expandComponents(build.items.core, allItems);
    const later = expandComponents(build.items.later, allItems).filter((id) => !core.includes(id));
    // клиент ужимает иконки, если в блоке больше шести предметов — режем на части
    const chunk = (type, ids) => {
      const out = [];
      for (let i = 0; i < ids.length; i += 6) {
        out.push({ type: i ? type + ' ' + (i / 6 + 1) : type, items: ids.slice(i, i + 6).map((id) => ({ id, count: 1 })) });
      }
      return out;
    };
    const blocks = [
      ...chunk('Старт', build.items.start || []),
      ...chunk('Ядро', core),
      ...chunk('Дальше', later),
      ...chunk('Альтернативы', build.items.alternatives || []),
    ].filter((b) => b.items.length);
    if (blocks.length) {
      for (let attempt = 1; attempt <= 2; attempt++) {
        try {
          await applyItemSet(lcu, state.summoner.summonerId, cs.myChampionId, 'STELLARIA · ' + champ.name, blocks);
          break;
        } catch (err) {
          console.error('[auto-items] попытка ' + attempt + ':', err.message);
          if (attempt === 2) problems.push('предметы: ' + err.message);
          else await new Promise((r) => setTimeout(r, 1200));
        }
      }
    }
  }

  state.importNotice = problems.length
    ? 'Авто-импорт не сработал — ' + problems.join('; ')
    : 'Авто-импорт: ' + champ.name + ' (' + role + ')';
}

function createPanel() {
  panel = new BrowserWindow({
    width: 1000,
    height: 840,
    minWidth: 820,
    minHeight: 640,
    title: 'Stellaria',
    icon: APP_ICON,
    backgroundColor: '#0d0914',
    autoHideMenuBar: true,
    webPreferences: { nodeIntegration: true, contextIsolation: false },
  });
  panel.loadFile(path.join(__dirname, 'ui', 'panel.html'));
  logRendererErrors(panel, 'panel');
  panel.on('closed', () => (panel = null));
}

function createIngameWindow() {
  const layout = migrateLayout(appConfig, screenCanvas());
  ingameWin = new BrowserWindow({
    width: layout.w,
    height: layout.h,
    x: (appConfig.ingameBounds && appConfig.ingameBounds.x) || 20,
    y: (appConfig.ingameBounds && appConfig.ingameBounds.y) || 120,
    frame: false,
    transparent: true,
    alwaysOnTop: true,
    focusable: false,
    skipTaskbar: true,
    resizable: false,
    icon: APP_ICON,
    show: false,
    webPreferences: { nodeIntegration: true, contextIsolation: false },
  });
  ingameWin.setAlwaysOnTop(true, 'screen-saver');
  setIngameIgnoreMouse(true);
  clampIngameBounds();
  ingameWin.loadFile(path.join(__dirname, 'ui', 'ingame.html'));
  logRendererErrors(ingameWin, 'ingame');
  ingameWin.on('closed', () => {
    clearTimeout(editModeTimer);
    editModeTimer = null;
    editModePrev = null;
    clearTimeout(movableTimer);
    movableTimer = null;
    movableUntil = 0;
    ingameWin = null;
  });
}

let movableTimer = null;
let movableUntil = 0; // когда закончится ручное перетаскивание окна

// Восстановление после ручного перетаскивания окна. Если в этот момент идёт
// режим раскладки — не трогаем клики, восстановление доиграет после выхода из режима.
function finishIngameMovable() {
  clearTimeout(movableTimer);
  movableTimer = null;
  if (!ingameWin || ingameWin.isDestroyed()) {
    movableUntil = 0;
    return;
  }
  if (editModePrev) return;
  movableUntil = 0;
  setIngameIgnoreMouse(true);
  if (!ingameWin.webContents.isDestroyed()) ingameWin.webContents.send('overlayMovable', false);
  ingameWin.setFocusable(false);
  const b = ingameWin.getBounds();
  appConfig.ingameBounds = b;
  saveConfig();
}

function scheduleIngameMovable(ms) {
  clearTimeout(movableTimer);
  movableTimer = setTimeout(finishIngameMovable, Math.max(0, ms));
}

function makeIngameMovable() {
  if (!ingameWin || ingameWin.isDestroyed()) return;
  if (editModePrev) return; // раскладка и перетаскивание окна друг друга не перебивают
  setIngameIgnoreMouse(false);
  ingameWin.setFocusable(true);
  ingameWin.showInactive();
  if (!ingameWin.webContents.isDestroyed()) ingameWin.webContents.send('overlayMovable', true);
  movableUntil = Date.now() + 15000;
  scheduleIngameMovable(15000);
}

// Режим раскладки: окно на 30 секунд даже вне матча, клики проходят,
// по Esc/повторному вызову с false/таймеру — всё как было.
function exitOverlayEdit() {
  clearTimeout(editModeTimer);
  editModeTimer = null;
  const prev = editModePrev;
  editModePrev = null;
  if (!ingameWin || ingameWin.isDestroyed()) return;
  if (!ingameWin.webContents.isDestroyed()) {
    ingameWin.webContents.send('overlayEdit', false);
    ingameWin.webContents.send('overlayMovable', false);
  }
  setIngameIgnoreMouse(prev ? prev.ignoreMouse : true);
  ingameWin.setFocusable(false);
  const visible = prev && prev.visible;
  if (visible) {
    if (!ingameWin.isVisible()) showIngame();
  } else if (ingameWin.isVisible()) {
    ingameWin.hide();
  }
  // ручное перетаскивание окна, пережившее режим раскладки, всё равно должно завершиться
  if (movableUntil) scheduleIngameMovable(movableUntil - Date.now());
}

function enterOverlayEdit() {
  if (!ingameWin || ingameWin.isDestroyed()) return { ok: false, error: 'no_window' };
  if (!editModePrev) {
    editModePrev = { visible: ingameWin.isVisible(), ignoreMouse: ingameIgnoreMouse };
  }
  const size = appConfig.overlayLayout || migrateLayout(appConfig, screenCanvas());
  const bounds = ingameWin.getBounds();
  if (bounds.width !== size.w || bounds.height !== size.h) {
    ingameWin.setBounds({ x: bounds.x, y: bounds.y, width: size.w, height: size.h });
  }
  clampIngameBounds();
  holdOnTop();
  setIngameIgnoreMouse(false);
  ingameWin.setFocusable(true);
  ingameWin.showInactive();
  ingameWin.focus(); // Esc в окне ловит только сфокусированное окно
  if (!ingameWin.webContents.isDestroyed()) {
    ingameWin.webContents.send('overlayEdit', true);
    ingameWin.webContents.send('overlayMovable', false);
    // окно могли показать раньше первого опроса — досылаем раскладку и данные
    ingameWin.webContents.send('overlayLayout', appConfig.overlayLayout);
    ingameWin.webContents.send('state', slimState());
  }
  clearTimeout(editModeTimer);
  const until = Date.now() + EDIT_MODE_MS;
  editModePrev.until = until;
  editModeTimer = setTimeout(exitOverlayEdit, EDIT_MODE_MS);
  console.log('[overlay] режим раскладки включён, окно', ingameWin.getBounds().width + '×' + ingameWin.getBounds().height);
  return { ok: true, until };
}

function setOverlayEditMode(on) {
  if (on) return enterOverlayEdit();
  if (editModePrev) exitOverlayEdit();
  return { ok: true, until: 0 };
}

function toggleIngame() {
  if (!ingameWin || appConfig.overlayEnabled !== true) return;
  if (editModePrev) return; // режим раскладки держит окно на экране
  // Ручное переключение не должно перебиваться опросом — до конца текущего матча/паузы.
  ingameManual = !ingameWin.isVisible();
  if (ingameManual) showIngame();
  else ingameWin.hide();
}

function overlayCatalog() {
  const items = [
    { id: 'clock', title: 'Часы', w: 120, h: 48 },
    { id: 'stats', title: 'Статы', w: 260, h: 40 },
    { id: 'items', title: 'Предметы', w: 320, h: 40 },
    { id: 'timers', title: 'Таймеры', w: 280, h: 180 },
  ];
  for (const p of pluginWidgets) {
    for (const w of p.overlay || []) {
      items.push({
        id: p.id + ':' + w.id,
        title: w.title || w.id,
        plugin: p.name,
        w: Number(w.w) || 240,
        h: Number(w.h) || 90,
      });
    }
  }
  return items;
}

function openOverlayEditor() {
  if (overlayEditorWin && !overlayEditorWin.isDestroyed()) {
    overlayEditorWin.setAlwaysOnTop(true, 'screen-saver');
    overlayEditorWin.show();
    overlayEditorWin.focus();
    try { overlayEditorWin.moveTop(); } catch {}
    return;
  }
  const display = screen.getPrimaryDisplay();
  overlayEditorWin = new BrowserWindow({
    x: display.bounds.x,
    y: display.bounds.y,
    width: display.bounds.width,
    height: display.bounds.height,
    frame: false,
    fullscreen: true,
    alwaysOnTop: true,
    backgroundColor: '#0b0712',
    show: false,
    webPreferences: { nodeIntegration: true, contextIsolation: false },
  });
  overlayEditorWin.setAlwaysOnTop(true, 'screen-saver');
  overlayEditorWin.setVisibleOnAllWorkspaces(true);
  overlayEditorWin.loadFile(path.join(__dirname, 'ui', 'overlay-editor.html'));
  overlayEditorWin.once('ready-to-show', () => {
    overlayEditorWin.setAlwaysOnTop(true, 'screen-saver');
    overlayEditorWin.show();
    overlayEditorWin.focus();
    overlayEditorWin.webContents.send('overlay:state', { ingame: state.ingame });
  });
  overlayEditorWin.on('closed', () => {
    overlayEditorWin = null;
    if (panel && !panel.isDestroyed()) panel.webContents.send('overlay:editorClosed');
  });
}

ipcMain.handle('overlay:editorOpen', () => {
  openOverlayEditor();
  return { ok: true };
});
ipcMain.handle('overlay:editorClose', () => {
  if (overlayEditorWin && !overlayEditorWin.isDestroyed()) overlayEditorWin.close();
  return { ok: true };
});
ipcMain.handle('overlay:editorData', () => {
  const bg = appConfig.overlayBgPath ? overlayBgDataUrl(appConfig.overlayBgPath) : '';
  return {
    ok: true,
    layout: appConfig.overlayLayout || migrateLayout(appConfig, screenCanvas()),
    catalog: overlayCatalog(),
    bg: bg || '',
    ingame: state.ingame,
  };
});
ipcMain.handle('overlay:getLayout', () => appConfig.overlayLayout || migrateLayout(appConfig, screenCanvas()));

function openDebugWindow() {  if (debugWin && !debugWin.isDestroyed()) {
    debugWin.show();
    debugWin.focus();
    return;
  }
  debugWin = new BrowserWindow({
    width: 980,
    height: 640,
    title: 'Stellaria — лог',
    icon: APP_ICON,
    autoHideMenuBar: true,
    webPreferences: { nodeIntegration: true, contextIsolation: false },
  });
  debugWin.loadFile(path.join(__dirname, 'ui', 'debug.html'));
  debugWin.on('closed', () => (debugWin = null));
}

function debugInfo() {
  const lockfile = findLeagueLockfile();
  return {
    version: app.getVersion(),
    packaged: app.isPackaged,
    build: localBuildInfo(),
    userData: app.getPath('userData'),
    plugins: pluginWidgets.length,
    lockfile,
    lockfileExists: fs.existsSync(lockfile),
    summoner: state.summoner
      ? { name: state.summoner.gameName, tag: state.summoner.tagLine, level: state.summoner.summonerLevel }
      : null,
    phase: state.ingame ? 'в игре' : state.champSelect.active ? 'выбор чемпиона' : state.clientConnected ? 'клиент подключён' : 'нет связи',
  };
}

logger.onEntry((entry) => {
  if (debugWin && !debugWin.isDestroyed()) debugWin.webContents.send('debug:log', entry);
});

ipcMain.handle('debug:open', () => {
  openDebugWindow();
  return { ok: true };
});
ipcMain.handle('debug:logs', () => logger.entries());
ipcMain.handle('debug:info', () => debugInfo());
ipcMain.handle('debug:clear', () => {
  logger.clear();
  return { ok: true };
});

function createSplash() {
  splashWin = new BrowserWindow({
    width: 420,
    height: 260,
    frame: false,
    resizable: false,
    skipTaskbar: true,
    alwaysOnTop: true,
    show: false,
    center: true,
    backgroundColor: '#0b0712',
    icon: APP_ICON,
    webPreferences: { nodeIntegration: false, contextIsolation: true },
  });
  splashWin.loadFile(path.join(__dirname, 'ui', 'splash.html'));
  splashWin.once('ready-to-show', () => {
    if (splashWin && !splashWin.isDestroyed()) splashWin.show();
  });
  splashWin.on('closed', () => (splashWin = null));
  setTimeout(closeSplash, 20000);
}

function closeSplash() {
  if (splashWin && !splashWin.isDestroyed()) splashWin.close();
  splashWin = null;
}

function createTray() {
  const iconPath = path.join(__dirname, 'assets', 'tray.png');
  const icon = nativeImage.createFromPath(iconPath);
  tray = new Tray(icon.isEmpty() ? nativeImage.createEmpty() : icon);
  tray.setToolTip('Stellaria');
  const rebuild = () =>
    tray.setContextMenu(
      Menu.buildFromTemplate([
        { label: 'Показать Stellaria', click: () => (panel ? panel.show() : createPanel()) },
        {
          label: 'Отладка',
          submenu: [
            { label: 'Открыть лог', click: openDebugWindow },
            { label: 'Скопировать диагностику', click: () => clipboard.writeText(JSON.stringify(debugInfo(), null, 2)) },
            { label: 'Разложить оверлей (в игре) · Ctrl+Alt+O', click: () => setOverlayEditMode(true) },
            { label: 'Редактор оверлея · Ctrl+Alt+E', click: openOverlayEditor },
          ],
        },
        { label: 'Окно в игре', click: toggleIngame },
        { label: 'Двигать окно в игре (15 сек)', click: makeIngameMovable },
        { type: 'separator' },
        {
          label: 'Запускать с Windows',
          type: 'checkbox',
          checked: app.getLoginItemSettings().openAtLogin,
          click: (item) => app.setLoginItemSettings({ openAtLogin: item.checked }),
        },
        { type: 'separator' },
        { label: 'Выход', click: () => app.quit() },
      ])
    );
  rebuild();
  tray.on('click', () => (panel ? panel.show() : createPanel()));
}

ipcMain.handle('state:get', () => ({ ...state, plugins: pluginWidgets }));

ipcMain.handle('augments:mayhem', async (_e, championKey) => {
  try {
    return await fetchMayhemAugments(championKey, cacheDir);
  } catch (err) {
    return { ok: false, error: err.message };
  }
});

ipcMain.handle('build:get', async (_e, { alias, role }) => {
  const patch = state.catalog.patch;
  if (!patch) return { build: null, error: 'Нет патча Data Dragon' };
  const cached = cachedBuild(cacheDir, patch, alias, role);
  if (cached) return { build: cached, error: null };
  try {
    return { build: await fetchBuild(alias, role, patch, cacheDir), error: null };
  } catch (err) {
    return { build: null, error: 'Не удалось получить билд: ' + err.message };
  }
});

ipcMain.handle('apply:runes', async (_e, { championName, runes }) => {
  try {
    const r = await applyRunes(lcu, championName, runes);
    return { ok: true, ...r };
  } catch (err) {
    return { ok: false, error: err.message };
  }
});

ipcMain.handle('apply:items', async (_e, { championId, name, blocks }) => {
  try {
    if (!state.summoner) throw new Error('Клиент не запущен');
    const r = await applyItemSet(lcu, state.summoner.summonerId, championId, name, blocks);
    return { ok: true, ...r };
  } catch (err) {
    return { ok: false, error: err.message };
  }
});

ipcMain.handle('counter:tip', (_e, championName) => counterTip(championName));

ipcMain.handle('jungle:get', (_e, championId) => jungleRoute(championId) || defaultRoute());

ipcMain.handle('matches:get', async () => {
  try {
    const matches = await getMatches();
    return {
      ok: true,
      matches,
      stats: summarize(matches),
      session: sessionAdvice(matches),
    };
  } catch (err) {
    return { ok: false, error: err.message, matches: [], stats: summarize([]), session: sessionAdvice([]) };
  }
});

ipcMain.handle('pool:get', async () => {
  let matches = [];
  let mastery = [];
  let warning = null;

  try {
    matches = await getMatches();
  } catch (err) {
    warning = 'история недоступна: ' + err.message;
  }

  try {
    mastery = await lcu.get('/lol-champion-mastery/v1/local-player/champion-mastery');
  } catch (err) {
    // без мастерства пул всё равно можно собрать по матчам
    warning = warning || 'мастерство недоступно (клиент закрыт?)';
  }

  const roles = poolByRole(matches, mastery);
  return { ok: true, roles, warning: roles.length ? warning : (warning || 'нет данных') };
});

ipcMain.handle('ranks:get', async () => {
  try {
    let stats = null;
    if (riot && state.summoner) {
      try {
        const puuid = await ensureRiotPuuid();
        const entries = await riot.leagueEntries(puuid);
        stats = {
          queues: (entries || []).map((e) => ({
            queueType: e.queueType, tier: e.tier, division: e.rank,
            leaguePoints: e.leaguePoints, wins: e.wins, losses: e.losses,
          })),
        };
      } catch { stats = null; }
    }
    if (!stats) stats = await lcu.get('/lol-ranked/v1/current-ranked-stats');
    const matches = await getMatches();
    const ranked = matches.filter((m) => m.queueId === 420 || m.queueId === 440);
    return { ok: true, stats, ranked };
  } catch (err) {
    return { ok: false, error: err.message, stats: null, ranked: [] };
  }
});

ipcMain.handle('review:get', async () => {
  try {
    const matches = await getMatches();
    return { ok: true, review: buildReview(matches) };
  } catch (err) {
    return { ok: false, error: err.message };
  }
});

// ——— тир-лист: считаем сами, обходя страницы чемпионов в фоне
const tierJobs = new Map();
const tierAttempts = new Map();

function tierCachePath(patch, filters) {
  return path.join(app.getPath('userData'), 'cache', `tierlist-${patch}-${filters.key}.json`);
}

function readTierCache(patch, filters) {
  try {
    return JSON.parse(fs.readFileSync(tierCachePath(patch, filters), 'utf8'));
  } catch {
    return null;
  }
}

// Раньше обходили страницы чемпионов по одной с паузой 250 мс — минута на роль.
// Теперь только цифры (без билда и рун), четыре запроса разом: ~170 чемпионов за ~15 секунд.
async function buildTierList(filters) {
  const patch = state.catalog.patch;
  if (!patch) return;
  const champions = [...(state.catalog.champions || [])];
  const query = championQuery(filters);
  const job = { done: 0, total: champions.length, entries: [] };
  tierJobs.set(filters.key, job);

  // недособранный список пишем в .partial: иначе приложение однажды покажет 80 чемпионов как весь тир-лист
  const save = (final) => {
    try {
      const file = tierCachePath(patch, filters);
      fs.writeFileSync(final ? file : file + '.partial', JSON.stringify(job.entries), 'utf8');
      if (final) fs.unlinkSync(file + '.partial');
    } catch {}
  };

  const worker = async () => {
    while (champions.length) {
      const champ = champions.shift();
      try {
        const st = await fetchChampionStats(champ.alias, query);
        job.entries.push({
          alias: champ.alias,
          name: champ.name,
          championId: champ.id,
          winrate: st.winrate,
          pickrate: st.pickrate,
          banrate: st.banrate,
          tier: st.tier,
        });
      } catch {
        // чемпион без данных просто выпадает из тир-листа
      }
      job.done += 1;
      if (job.done % 40 === 0) save(false);
      await new Promise((r) => setTimeout(r, 120));
    }
  };

  await Promise.all([worker(), worker(), worker(), worker()]);
  save(true);
  tierJobs.delete(filters.key);
}

// Конфиг, который не прочитался, не пишем никогда: appConfig пуст, и запись съест ключи
// и порядок рельса в рабочем файле. Живём в памяти до конца сессии, configError висит в UI.
function saveConfig() {
  if (!configLoaded) {
    console.warn('[config] не сохраняю: файл не прочитан —', configError);
    return false;
  }
  try {
    const body = JSON.stringify(appConfig, null, 2);
    const tmp = CONFIG_PATH + '.tmp';
    fs.writeFileSync(tmp, body, 'utf8');
    try {
      fs.renameSync(tmp, CONFIG_PATH);
    } catch {
      // на Windows rename поверх существующего файла иногда не проходит — пишем напрямую
      fs.writeFileSync(CONFIG_PATH, body, 'utf8');
      try { fs.unlinkSync(tmp); } catch {}
    }
    configLoaded = true;
    configError = null;
    return true;
  } catch (e) {
    console.error('[config] не сохранился:', e.message);
    return false;
  }
}

function httpsPostJson(url, headers, body) {
  return new Promise((resolve, reject) => {
    const u = new URL(url);
    const payload = JSON.stringify(body);
    const req = require('node:https').request(
      {
        host: u.host, path: u.pathname + u.search, method: 'POST', timeout: 60000,
        headers: { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(payload), ...headers },
      },
      (res) => {
        let data = '';
        res.setEncoding('utf8');
        res.on('data', (c) => (data += c));
        res.on('end', () => {
          if (res.statusCode >= 400) return reject(new Error('AI ' + res.statusCode + ': ' + data.slice(0, 200)));
          try { resolve(JSON.parse(data)); } catch (e) { reject(e); }
        });
      }
    );
    req.on('timeout', () => req.destroy(new Error('AI: таймаут')));
    req.on('error', reject);
    req.write(payload);
    req.end();
  });
}

// ——— знания приложения для ассистента: вики, глоссарий, тактики, тир-лист.
// Без векторов и сети: слова вопроса сверяем с названиями и текстами — этого хватает,
// чтобы Стелла не отвечала «нет информации» на «что такое S+» или «кто такой Экко».
const appDataCache = {};

function readAppData(name) {
  if (appDataCache[name] !== undefined) return appDataCache[name];
  try {
    appDataCache[name] = JSON.parse(fs.readFileSync(path.join(__dirname, 'data', name + '.json'), 'utf8'));
  } catch {
    appDataCache[name] = null;
  }
  return appDataCache[name];
}

// Слова, которые есть в любом тексте и только шумят при поиске
const QUESTION_STOP = new Set([
  'что', 'как', 'кто', 'где', 'когда', 'зачем', 'почему', 'значит', 'значит', 'это', 'этот', 'эта',
  'мне', 'про', 'для', 'чем', 'или', 'если', 'есть', 'нет', 'надо', 'можно', 'был', 'была', 'было',
  'будет', 'чтобы', 'него', 'неё', 'они', 'она', 'оно', 'его', 'все', 'всё', 'ещё', 'уже', 'такой',
  'такая', 'такое', 'играть', 'игра', 'игре', 'игры',
]);

function questionWords(text) {
  return [...new Set(String(text || '').toLowerCase()
    .replace(/[^\p{L}\p{N}+#\s-]/gu, ' ')
    .split(/\s+/)
    .filter((w) => w.length >= 3 && !QUESTION_STOP.has(w)))];
}

// Совпадение по смыслу: обычные слова + большой бонус, если название прямо упомянуто в вопросе.
function bestMatches(items, toText, toName, words, limit, question) {
  const q = String(question || '').toLowerCase();
  const scored = [];
  for (const item of items) {
    const hay = toText(item).toLowerCase();
    if (!hay) continue;
    let score = 0;
    for (const w of words) if (hay.includes(w)) score += 1;
    const name = String(toName ? toName(item) : '').toLowerCase();
    if (name && name.length >= 3 && q.includes(name)) score += 5;
    if (score > 0) scored.push({ item, score });
  }
  return scored.sort((a, b) => b.score - a.score).slice(0, limit).map((x) => x.item);
}

function buildAppKnowledge(question) {
  const words = questionWords(question);
  if (!words.length) return {};
  const out = {};

  const glossary = readAppData('glossary');
  out.glossary = bestMatches((glossary && glossary.terms) || [],
    (t) => [t.term, (t.aliases || []).join(' '), t.short, t.text].join(' '),
    (t) => t.term, words, 2, question)
    .map((t) => ({ term: t.term, text: String(t.text || t.short || '').slice(0, 600) }));

  const tactics = readAppData('wiki-tactics') || {};
  out.tactics = bestMatches(Object.entries(tactics).map(([title, text]) => ({ title, text: String(text) })),
    (x) => x.title + ' ' + x.text, (x) => x.title, words, 2, question)
    .map((x) => ({ title: x.title, text: x.text.slice(0, 600) }));

  const details = readAppData('tactics-details');
  out.champions = bestMatches(Object.entries((details && details.champions) || {}).map(([name, v]) => ({ name, ...v })),
    (c) => [c.name, c.summary, (c.strengths || []).join(' '), (c.weaknesses || []).join(' ')].join(' '),
    (c) => c.name, words, 2, question)
    .map((c) => ({ name: c.name, summary: String(c.summary || '').slice(0, 500) }));

  const guides = readAppData('text-guides');
  out.guides = bestMatches((guides && guides.guides) || [],
    (g) => [g.champion, g.title, g.summary, g.text].join(' '),
    (g) => g.champion + ' ' + g.title, words, 2, question)
    .map((g) => ({ title: g.title, champion: g.champion, text: String(g.text || g.summary || '').slice(0, 600) }));

  // тир-лист подмешиваем только к вопросам про тиры — иначе он съедает весь бюджет контекста
  try {
    if (/(тир|тиер|tier|винрейт|winrate|мета|имба|рейтинг|s\+)/i.test(String(question || ''))) {
      const dir = path.join(app.getPath('userData'), 'cache');
      const files = fs.readdirSync(dir)
        .filter((f) => f.startsWith('tierlist-') && f.endsWith('.json'))
        .map((f) => ({ f, t: fs.statSync(path.join(dir, f)).mtimeMs }))
        .sort((a, b) => b.t - a.t);
      if (files.length) {
        const rows = JSON.parse(fs.readFileSync(path.join(dir, files[0].f), 'utf8'));
        const byTier = {};
        for (const r of rows) {
          if (!r || !r.tier || typeof r.winrate !== 'number') continue;
          (byTier[r.tier] = byTier[r.tier] || []).push(r.name + ' ' + r.winrate + '%');
        }
        out.tierList = {
          cache: files[0].f.replace(/^tierlist-|\.json$/g, ''),
          tiers: Object.fromEntries(Object.entries(byTier).map(([tier, list]) => [tier, list.slice(0, 6)])),
        };
      }
    }
  } catch {}

  if (state.pick && state.pick.alias) out.currentPick = { champion: state.pick.alias, role: state.pick.role };
  // порядок важен: контекст обрезается, и точные совпадения должны попасть первыми
  const ordered = {};
  for (const key of ['champions', 'guides', 'tierList', 'glossary', 'tactics', 'currentPick']) {
    const value = out[key];
    if (!value) continue;
    if (Array.isArray(value) && !value.length) continue;
    ordered[key] = value;
  }
  return ordered;
}

async function buildCoachContext() {
  const matches = await getMatches();
  const summary = summarize(matches);
  const review = buildReview(matches);
  const pool = poolByRole(matches, []).slice(0, 3);
  const champName = (id) => {
    const c = (state.catalog.champions || []).find((x) => x.id === Number(id));
    return c ? c.name : 'чемпион ' + id;
  };
  const recent = matches.slice(0, 10).map((m) =>
    `${m.win ? 'победа' : 'поражение'} на ${champName(m.championId)}, KDA ${m.kills}/${m.deaths}/${m.assists}, CS ${m.cs}, ${Math.round(m.durationSec / 60)} мин`
  );
  return {
    summary,
    findings: review.findings.map((f) => f.title + ': ' + f.text),
    pool: pool.map((r) => r.role + ': ' + r.champions.slice(0, 5).map((c) => champName(c.championId) + ' (' + c.games + ' игр, ' + c.winrate + '%)').join(', ')),
    recent,
    lastGame: await getPostGame().then((r) => (r.ok ? r.post : null)).catch(() => null),
  };
}

async function getPostGame() {
  if (!riot || !state.summoner) return { ok: false, error: 'Нужен ключ Riot API — разбор строится по таймлайну матча.' };
  const puuid = await ensureRiotPuuid();

  // Самая свежая игра может быть ещё не проиндексирована Riot API, поэтому берём её
  // из общего списка (там клиентские данные) и собираем matchId как <платформа>_<gameId>.
  const matches = await getMatches().catch(() => []);
  const newest = matches.find((m) => m && m.gameId);
  const platform = (riot.platform || 'ru').toUpperCase();
  const candidates = [];
  if (newest) candidates.push(platform + '_' + newest.gameId);
  try {
    const ids = await riot.matchIds(puuid, 3);
    for (const id of ids || []) if (!candidates.includes(id)) candidates.push(id);
  } catch {}

  for (const id of candidates.slice(0, 4)) {
    const cached = postCache.get(id);
    if (cached && cached.series) return { ok: true, post: cached };
    try {
      const [match, timeline] = await Promise.all([riot.matchById(id), riot.timelineById(id)]);
      const post = analyzePostGame(match, timeline, puuid);
      if (!post) continue;
      postCache.set(id, post);
      postCache.save();
      const newestId = candidates[0];
      return { ok: true, post, pending: id !== newestId, newestId, shownId: id };
    } catch {
      // матч ещё не доступен — пробуем следующий
    }
  }
  return { ok: false, error: 'Не удалось разобрать последний матч — Riot ещё не отдал таймлайн.' };
}

ipcMain.handle('postgame:match', async (_e, gameId) => {
  if (!riot || !state.summoner || !gameId) return { ok: false, error: 'нет данных' };
  try {
    const puuid = await ensureRiotPuuid();
    const id = (riot.platform || 'ru').toUpperCase() + '_' + gameId;
    const cached = postCache.get(id);
    if (cached && cached.series) return { ok: true, post: cached };
    const [match, timeline] = await Promise.all([riot.matchById(id), riot.timelineById(id)]);
    const post = analyzePostGame(match, timeline, puuid);
    if (!post) return { ok: false, error: 'не разобрался' };
    postCache.set(id, post);
    postCache.save();
    return { ok: true, post };
  } catch (err) {
    const msg = /401|Unknown apikey/i.test(err.message)
      ? 'Ключ Riot API истёк — обнови его в настройках.'
      : err.message;
    return { ok: false, error: msg };
  }
});

ipcMain.handle('postgame:get', async () => {
  try {
    return await getPostGame();
  } catch (err) {
    return { ok: false, error: err.message };
  }
});

ipcMain.handle('ai:models', async () => {
  if (!appConfig.aiBaseUrl) return { ok: false, error: 'Не указан адрес API.' };
  try {
    const url = appConfig.aiBaseUrl.replace(/\/$/, '') + '/models';
    const res = await new Promise((resolve, reject) => {
      require('node:https').get(url, { headers: { Authorization: 'Bearer ' + (appConfig.aiApiKey || '') }, timeout: 15000 }, (r) => {
        let d = '';
        r.setEncoding('utf8');
        r.on('data', (c) => (d += c));
        r.on('end', () => {
          if (r.statusCode >= 400) return reject(new Error('AI ' + r.statusCode + ': ' + d.slice(0, 120)));
          try { resolve(JSON.parse(d)); } catch (e) { reject(e); }
        });
      }).on('error', reject);
    });
    const ids = (res.data || res.models || []).map((m) => m.id).filter(Boolean).sort();
    return { ok: true, models: ids };
  } catch (err) {
    return { ok: false, error: err.message };
  }
});

ipcMain.handle('ai:chat', async (_e, messages) => {
  if (!appConfig.aiApiKey) return { ok: false, error: 'Нет ключа AI — открой настройки.' };
  if (!appConfig.aiBaseUrl) return { ok: false, error: 'Не указан адрес API в настройках.' };
  try {
    const ctx = await buildCoachContext();
    const lastUser = [...messages].reverse().find((m) => m && m.role === 'user');
    const knowledge = buildAppKnowledge(lastUser && lastUser.content);
    const system = [
      'Ты — Стелла, персональный тренер по League of Legends. Отвечай кратко, по делу.',
      'Язык ответа: ' + ({ ru: 'русский', en: 'English', uk: 'українська', sv: 'svenska' }[appConfig.lang] || 'русский') + '.',
      'Сначала ищи ответ в данных ниже: статистика игрока, вики, глоссарий, тактики, тир-лист. Цифры бери только оттуда.',
      'Если в данных ответа нет — ответь общими знаниями о League of Legends и коротко отметь, что это общая информация, а не твои данные. Не отвечай «у меня нет информации», если вопрос про игру в целом.',
      'Если просят разобрать игру, отвечай строго по структуре: «Итог» (1–2 строки), «Где потеряла темп» (2–3 пункта с цифрами), «Ошибки» (2–3 пункта), «Что делать в следующей игре» (2–3 конкретных шага). Никаких общих фраз вроде «играй аккуратнее» — только то, что видно из данных.',
      'Если в данных lastGame.isAram = true, игра была в ARAM: не применяй нормы Ущелья — фарм, линии, ранние смерти как «провал линии». Для ARAM важны участие в драках, урон и выживаемость.',
      'Данные игрока:',
      JSON.stringify(ctx).slice(0, 6000),
      'Вики, глоссарий, тир-лист (найдено по вопросу):',
      JSON.stringify(knowledge).slice(0, 6000),
    ].join('\n');
    const res = await httpsPostJson(
      appConfig.aiBaseUrl.replace(/\/$/, '') + '/chat/completions',
      { Authorization: 'Bearer ' + appConfig.aiApiKey },
      { model: appConfig.aiModel || 'gpt-4o-mini', messages: [{ role: 'system', content: system }, ...messages], temperature: 0.6 }
    );
    const text = res && res.choices && res.choices[0] && res.choices[0].message && res.choices[0].message.content;
    return text ? { ok: true, text } : { ok: false, error: 'Пустой ответ модели.' };
  } catch (err) {
    const msg = /503|overload|high demand/i.test(err.message)
      ? 'Модель сейчас перегружена — попробуй ещё раз через минуту или выбери другую в настройках.'
      : err.message;
    return { ok: false, error: msg };
  }
});

ipcMain.handle('catalog:get', () => state.catalog);

// Регалии профиля из клиента: 3 жетона-челленджа, уровень челленджей, знамя и рамка.
ipcMain.handle('profile:regalia', async () => {
  try {
    const s = await lcu.get('/lol-challenges/v1/summary-player-data/local-player');
    // регалии: чем игрок украсил профиль (знамя, рамка иконки)
    const regalia = await lcu.get('/lol-regalia/v2/current-summoner/regalia').catch(() => null);
    const tokens = ((s && s.topChallenges) || []).slice(0, 3).map((c) => ({
      id: c.id,
      name: c.name || c.descriptionShort || c.description || '',
      level: c.currentLevel,
      icon: (c.levelToIconPath && c.levelToIconPath[c.currentLevel]) || '',
    }));
    return {
      ok: true,
      tokens,
      overallLevel: (s && s.overallChallengeLevel) || '',
      bannerId: s && s.bannerId,
      crestId: s && s.crestId,
      bannerType: (regalia && regalia.bannerType) || '',
      crestType: (regalia && regalia.crestType) || '',
      prestigeCrestBorderLevel: (s && s.prestigeCrestBorderLevel) || 0,
    };
  } catch (err) {
    return { ok: false, error: err.message };
  }
});

// Иконки челленджей лежат в клиенте и требуют его авторизации
ipcMain.handle('lcu:asset', async (_e, assetPath) => {
  if (typeof assetPath !== 'string' || !assetPath.startsWith('/lol-game-data/assets/')) return { ok: false };
  try {
    const b64 = await lcu.getBinary(assetPath);
    return { ok: true, dataUrl: 'data:image/png;base64,' + b64 };
  } catch (err) {
    return { ok: false, error: err.message };
  }
});
// отладка: что ассистент видит по вопросу
ipcMain.handle('ai:knowledge', (_e, q) => buildAppKnowledge(q));

// ——— локальная вики по Data Dragon
async function wikiChampion(alias) {
  const patch = state.catalog.patch;
  if (!patch || !alias) return null;
  const file = path.join(cacheDir, 'wiki', patch, alias + '.json');
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch {}
  const url = `https://ddragon.leagueoflegends.com/cdn/${patch}/data/ru_RU/champion/${encodeURIComponent(alias)}.json`;
  const body = await new Promise((resolve, reject) => {
    require('node:https').get(url, { timeout: 15000 }, (res) => {
      let d = '';
      res.setEncoding('utf8');
      res.on('data', (c) => (d += c));
      res.on('end', () => {
        if (res.statusCode >= 400) return reject(new Error('ddragon ' + res.statusCode));
        try { resolve(JSON.parse(d)); } catch (e) { reject(e); }
      });
    }).on('error', reject);
  });
  const champ = body && body.data && body.data[alias];
  if (!champ) return null;
  const slim = {
    id: champ.id,
    key: champ.key,
    name: champ.name,
    title: champ.title,
    lore: champ.lore,
    tags: champ.tags,
    stats: champ.stats,
    passive: { name: champ.passive && champ.passive.name, description: champ.passive && champ.passive.description, image: champ.passive && champ.passive.image && champ.passive.image.full },
    spells: (champ.spells || []).map((s) => ({ name: s.name, description: s.description, cooldown: s.cooldown, cost: s.cost, image: s.image && s.image.full })),
    allytips: champ.allytips || [],
    enemytips: champ.enemytips || [],
  };
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, JSON.stringify(slim), 'utf8');
  return slim;
}

// Руны с описаниями: Data Dragon их не отдаёт, берём из Community Dragon
async function wikiRunes() {
  const file = path.join(cacheDir, 'wiki', 'perks.json');
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch {}
  const url = 'https://raw.communitydragon.org/latest/plugins/rcp-be-lol-game-data/global/default/v1/perks.json';
  const body = await new Promise((resolve, reject) => {
    require('node:https').get(url, { timeout: 20000 }, (res) => {
      let d = '';
      res.setEncoding('utf8');
      res.on('data', (c) => (d += c));
      res.on('end', () => {
        if (res.statusCode >= 400) return reject(new Error('perks ' + res.statusCode));
        try { resolve(JSON.parse(d)); } catch (e) { reject(e); }
      });
    }).on('error', reject);
  });
  const slim = (body || [])
    .filter((p2) => p2 && p2.id && p2.name && p2.iconPath)
    .map((p2) => ({ id: p2.id, name: p2.name, desc: p2.shortDesc || '', long: p2.longDesc || '', icon: p2.iconPath }));
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, JSON.stringify(slim), 'utf8');
  return slim;
}

ipcMain.handle('wiki:runes', async () => {
  try {
    return { ok: true, runes: await wikiRunes() };
  } catch (err) {
    return { ok: false, error: err.message, runes: [] };
  }
});

ipcMain.handle('wiki:tactics', () => {
  try {
    const general = JSON.parse(fs.readFileSync(path.join(__dirname, 'data', 'wiki-tactics.json'), 'utf8').replace(/^\uFEFF/, ''));
    return { ok: true, general };
  } catch (err) {
    return { ok: false, error: err.message, general: {} };
  }
});

ipcMain.handle('wiki:counters', () => {
  try {
    return { ok: true, counters: JSON.parse(fs.readFileSync(path.join(__dirname, 'data', 'counters.json'), 'utf8')) };
  } catch (err) {
    return { ok: false, error: err.message, counters: {} };
  }
});

ipcMain.handle('wiki:glossary', () => {
  try {
    return { ok: true, terms: JSON.parse(fs.readFileSync(path.join(__dirname, 'data', 'glossary.json'), 'utf8')).terms || [] };
  } catch (err) {
    return { ok: false, error: err.message, terms: [] };
  }
});

ipcMain.handle('wiki:tactics-details', () => {
  try {
    return { ok: true, champions: JSON.parse(fs.readFileSync(path.join(__dirname, 'data', 'tactics-details.json'), 'utf8')).champions || {} };
  } catch (err) {
    return { ok: false, error: err.message, champions: {} };
  }
});

ipcMain.handle('wiki:text-guides', () => {
  try {
    return { ok: true, guides: JSON.parse(fs.readFileSync(path.join(__dirname, 'data', 'text-guides.json'), 'utf8')).guides || [] };
  } catch (err) {
    return { ok: false, error: err.message, guides: [] };
  }
});

ipcMain.handle('wiki:champion', async (_e, alias) => {
  try {
    return { ok: true, champion: await wikiChampion(alias) };
  } catch (err) {
    return { ok: false, error: err.message };
  }
});

// Роль по умолчанию — самая частая позиция чемпиона (Meraki), а не всегда «мид».
const ROLE_KEYS = { TOP: 'top', JUNGLE: 'jungle', MIDDLE: 'middle', BOTTOM: 'bottom', SUPPORT: 'support', UTILITY: 'support' };

async function defaultRoleFor(alias) {
  if (!alias) return { ok: false, role: 'middle' };
  const dir = path.join(cacheDir, 'roles');
  const file = path.join(dir, alias + '.json');
  try {
    const st = fs.statSync(file);
    if (Date.now() - st.mtimeMs < 7 * 24 * 60 * 60 * 1000) {
      return { ok: true, role: JSON.parse(fs.readFileSync(file, 'utf8')).role || 'middle' };
    }
  } catch {}
  try {
    const url = 'https://cdn.merakianalytics.com/riot/lol/resources/latest/en-US/champions/' + encodeURIComponent(alias) + '.json';
    const body = await new Promise((resolve, reject) => {
      require('node:https').get(url, { timeout: 10000 }, (res) => {
        let d = '';
        res.setEncoding('utf8');
        res.on('data', (c) => (d += c));
        res.on('end', () => {
          if (res.statusCode >= 400) return reject(new Error('meraki ' + res.statusCode));
          resolve(d);
        });
      }).on('error', reject);
    });
    const role = ROLE_KEYS[(JSON.parse(body).positions || [])[0]] || 'middle';
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(file, JSON.stringify({ role }), 'utf8');
    return { ok: true, role };
  } catch {
    return { ok: false, role: 'middle' };
  }
}

ipcMain.handle('wiki:default-role', (_e, alias) => defaultRoleFor(alias));

const GUIDES_URL = 'https://raw.githubusercontent.com/satsvi97/stellaria-guides/main/guides.json';
const GUIDES_TTL_MS = 6 * 60 * 60 * 1000;

async function loadGuides() {
  const cacheFile = path.join(cacheDir, 'guides-cache.json');
  let cached = null;
  try { cached = JSON.parse(fs.readFileSync(cacheFile, 'utf8')); } catch {}
  if (cached && cached.savedAt && Date.now() - cached.savedAt < GUIDES_TTL_MS) {
    return { guides: normalizeGuides(cached), source: 'cache' };
  }
  try {
    const body = await new Promise((resolve, reject) => {
      require('node:https').get(GUIDES_URL, { timeout: 10000 }, (res) => {
        let d = '';
        res.setEncoding('utf8');
        res.on('data', (c) => (d += c));
        res.on('end', () => {
          if (res.statusCode >= 400) return reject(new Error('guides ' + res.statusCode));
          resolve(d);
        });
      }).on('error', reject);
    });
    const guides = normalizeGuides(JSON.parse(body));
    fs.mkdirSync(cacheDir, { recursive: true });
    fs.writeFileSync(cacheFile, JSON.stringify({ savedAt: Date.now(), guides }), 'utf8');
    return { guides, source: 'remote' };
  } catch {}
  if (cached) return { guides: normalizeGuides(cached), source: 'cache' };
  try {
    const bundled = fs.readFileSync(path.join(__dirname, 'data', 'guides.json'), 'utf8');
    return { guides: normalizeGuides(JSON.parse(bundled)), source: 'bundled' };
  } catch {
    return { guides: [], source: 'bundled' };
  }
}

ipcMain.handle('guides:get', async (_e, args) => {
  try {
    const { guides } = await loadGuides();
    const alias = args && args.alias;
    return { ok: true, guides: alias ? guidesFor(guides, alias, args.role) : guides };
  } catch (err) {
    return { ok: false, error: err.message, guides: [] };
  }
});

// Темы лежат JSON-файлами в userData/themes; битые файлы readThemes помечает флагом broken.
ipcMain.handle('themes:list', () => readThemes(themesDir));

ipcMain.handle('themes:save', (_e, raw) => {
  try {
    const result = validateTheme(raw);
    if (!result.ok) return { ok: false, error: result.error };
    const file = raw.file ? String(raw.file) : slugFromName(result.theme.name) + '.json';
    writeTheme(themesDir, result.theme, file);
    return { ok: true, file };
  } catch (err) {
    return { ok: false, error: err.message };
  }
});

ipcMain.handle('themes:delete', (_e, file) => {
  try {
    deleteTheme(themesDir, String(file));
    return { ok: true };
  } catch (err) {
    return { ok: false, error: err.message };
  }
});

ipcMain.handle('themes:openFolder', async () => {
  try {
    fs.mkdirSync(themesDir, { recursive: true });
    // openPath отдаёт строку ошибки вместо исключения
    const error = await shell.openPath(themesDir);
    return error ? { ok: false, error } : { ok: true };
  } catch (err) {
    return { ok: false, error: err.message };
  }
});

// Плагины: папка — источник правды о том, что установлено, конфиг хранит enabled и источник.
ipcMain.handle('plugins:list', () => {
  const scanned = scanPlugins(pluginsDir);
  if (!scanned) return [];
  appConfig.plugins = mergePluginConfig(scanned, appConfig.plugins);
  setPluginWidgets(scanned);
  saveConfig();
  return scanned.map((item) => {
    const cfg = appConfig.plugins[item.id] || {};
    return {
      id: item.id,
      name: item.manifest ? item.manifest.name : path.basename(item.dir),
      version: item.manifest ? item.manifest.version : '',
      enabled: cfg.enabled !== false,
      source: typeof cfg.source === 'string' ? cfg.source : '',
      branch: typeof cfg.branch === 'string' ? cfg.branch : '',
      subdir: typeof cfg.subdir === 'string' ? cfg.subdir : '',
      canUpdate: typeof cfg.source === 'string' && Boolean(cfg.source),
      broken: item.broken ? String(item.broken) : '',
    };
  });
});

ipcMain.handle('plugins:install', async (_e, payload) => {
  const url = payload && payload.url;
  const ref = parseGithubUrl(url);
  const slug = (ref ? ref.repo : 'plugin').replace(/[^a-z0-9-]/gi, '').toLowerCase().slice(0, 32) || 'plugin';
  // Случайный хвост: параллельная установка не должна снести чужую рабочую папку.
  const suffix = Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
  const result = await installPlugin({
    url,
    rootDir: pluginsDir,
    tmpDir: path.join(app.getPath('temp'), `stellaria-plugin-${slug}-${suffix}`),
    fetchFn: fetch,
  });
  if (!result.ok) return result;
  appConfig.plugins = appConfig.plugins || {};
  const prev = appConfig.plugins[result.id];
  appConfig.plugins[result.id] = {
    source: result.source,
    version: result.version,
    branch: result.branch,
    subdir: result.subdir,
    url: result.url,
    // Переустановка не включает выключенный плагин.
    enabled: prev ? prev.enabled !== false : true,
  };
  saveConfig();
  refreshPluginWidgets();
  return { ok: true, id: result.id, version: result.version, replaced: result.replaced };
});

ipcMain.handle('plugins:update', async (_e, id) => {
  const target = targetDir(pluginsDir, id);
  if (!target) return { ok: false, error: 'неверный id плагина' };
  const cfg = (appConfig.plugins && appConfig.plugins[id]) || null;
  if (!cfg || typeof cfg.source !== 'string' || !cfg.source) {
    return { ok: false, error: 'источник неизвестен: плагин поставлен вручную, обновите его сами' };
  }
  const [owner, repo] = cfg.source.split('/');
  const url = (typeof cfg.url === 'string' && cfg.url) || (owner && repo ? githubUrl({ owner, repo, subdir: cfg.subdir }, cfg.branch) : '');
  if (!url) return { ok: false, error: 'источник неизвестен: в конфиге нет ссылки на репозиторий' };

  const result = await installPlugin({
    url,
    rootDir: pluginsDir,
    tmpDir: path.join(app.getPath('temp'), `stellaria-plugin-${id}-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`),
    fetchFn: fetch,
    // Подмена id на стороне репозитория не должна оставить старую папку с новым содержимым.
    expectedId: id,
  });
  if (!result.ok) return result;
  appConfig.plugins = appConfig.plugins || {};
  appConfig.plugins[result.id] = {
    source: result.source,
    version: result.version,
    branch: result.branch,
    subdir: result.subdir,
    url: result.url,
    enabled: cfg.enabled !== false,
  };
  saveConfig();
  refreshPluginWidgets();
  return { ok: true, id: result.id, version: result.version, unchanged: cfg.version === result.version, replaced: result.replaced };
});

ipcMain.handle('plugins:remove', (_e, id) => {
  const target = targetDir(pluginsDir, id);
  if (!target) return { ok: false, error: 'неверный id плагина' };
  try {
    fs.rmSync(target, { recursive: true, force: true });
  } catch (err) {
    return { ok: false, error: 'папка плагина не удаляется: ' + err.message };
  }
  if (appConfig.plugins) delete appConfig.plugins[id];
  saveConfig();
  refreshPluginWidgets();
  return { ok: true };
});

ipcMain.handle('plugins:toggle', (_e, id, enabled) => {
  const target = targetDir(pluginsDir, id);
  if (!target || !fs.existsSync(target)) return { ok: false, error: 'плагин не установлен' };
  const on = enabled === true;
  appConfig.plugins = appConfig.plugins || {};
  appConfig.plugins[id] = { ...(appConfig.plugins[id] || {}), enabled: on };
  saveConfig();
  refreshPluginWidgets();
  return { ok: true, enabled: on };
});

ipcMain.handle('plugins:openFolder', async () => {
  try {
    fs.mkdirSync(pluginsDir, { recursive: true });
    const error = await shell.openPath(pluginsDir);
    return error ? { ok: false, error } : { ok: true };
  } catch (err) {
    return { ok: false, error: err.message };
  }
});

ipcMain.handle('config:get', () => {
  const layout = migrateLayout(appConfig, screenCanvas());
  return {
    theme: appConfig.theme || '',
    overlayEnabled: appConfig.overlayEnabled === true,
    overlayW: layout.w,
    overlayH: layout.h,
    overlayTimers: appConfig.overlayTimers !== false,
    overlayStats: appConfig.overlayStats !== false,
    autoRunes: appConfig.autoRunes !== false,
    autoItems: appConfig.autoItems !== false,
    autoIngame: appConfig.autoIngame !== false,
    riotKey: Boolean(appConfig.riotApiKey),
    riotKeyTail: appConfig.riotApiKey ? appConfig.riotApiKey.slice(-4) : '',
    aiBaseUrl: appConfig.aiBaseUrl || '',
    aiModel: appConfig.aiModel || '',
    hasAiKey: Boolean(appConfig.aiApiKey),
    animations: appConfig.animations !== false,
    rail: appConfig.rail || [],
    dashboardColumns: [1, 2, 3, 4].includes(appConfig.dashboardColumns) ? appConfig.dashboardColumns : 3,
    dashboardLayout: Array.isArray(appConfig.dashboardLayout) ? appConfig.dashboardLayout : [],
    dashboardHidden: Array.isArray(appConfig.dashboardHidden) ? appConfig.dashboardHidden.filter((x) => typeof x === 'string').slice(0, 100) : [],
    floatingPositions: appConfig.floatingPositions && typeof appConfig.floatingPositions === 'object' ? appConfig.floatingPositions : {},
  };
});

ipcMain.handle('config:set', (_e, patch) => {
  if (typeof patch.riotApiKey === 'string') {
    appConfig.riotApiKey = patch.riotApiKey.trim();
    riot = appConfig.riotApiKey ? new RiotApi({ apiKey: appConfig.riotApiKey, platform: appConfig.platform || 'ru', region: appConfig.region || 'europe' }) : null;
    riotPuuid = null;
  }
  if (typeof patch.aiApiKey === 'string') appConfig.aiApiKey = patch.aiApiKey.trim();
  if (typeof patch.aiBaseUrl === 'string') appConfig.aiBaseUrl = patch.aiBaseUrl.trim();
  if (typeof patch.aiModel === 'string') appConfig.aiModel = patch.aiModel.trim();
  if (typeof patch.animations === 'boolean') appConfig.animations = patch.animations;
  if (typeof patch.theme === 'string') appConfig.theme = patch.theme;
  if (typeof patch.lang === 'string') appConfig.lang = patch.lang;
  if (typeof patch.overlayEnabled === 'boolean') {
    appConfig.overlayEnabled = patch.overlayEnabled;
    if (!patch.overlayEnabled && ingameWin && !editModePrev) ingameWin.hide();
  }
  if (typeof patch.overlayTimers === 'boolean') appConfig.overlayTimers = patch.overlayTimers;
  if (typeof patch.overlayStats === 'boolean') appConfig.overlayStats = patch.overlayStats;
  if (patch.overlayW !== undefined || patch.overlayH !== undefined) {
    const base = migrateLayout(appConfig, screenCanvas());
    const size = clampCanvasSize(
      patch.overlayW !== undefined ? patch.overlayW : base.w,
      patch.overlayH !== undefined ? patch.overlayH : base.h
    );
    const sx = base.w > 0 ? size.w / base.w : 1;
    const sy = base.h > 0 ? size.h / base.h : 1;
    const scaled = (base.widgets || []).map((w) => clampWidget({
      ...w,
      x: Math.round(w.x * sx),
      y: Math.round(w.y * sy),
      w: Math.max(10, Math.round(w.w * sx)),
      h: Math.max(10, Math.round(w.h * sy)),
    }, { w: size.w, h: size.h }));
    appConfig.overlayLayout = { w: size.w, h: size.h, widgets: scaled };
    state.overlayLayout = appConfig.overlayLayout;
    if (ingameWin && !ingameWin.isDestroyed()) {
      const b = ingameWin.getBounds();
      ingameWin.setBounds({ x: b.x, y: b.y, width: size.w, height: size.h });
      clampIngameBounds();
      ingameWin.webContents.send('overlayLayout', appConfig.overlayLayout);
    }
  }
  if (typeof patch.autoRunes === 'boolean') appConfig.autoRunes = patch.autoRunes;
  if (typeof patch.autoItems === 'boolean') appConfig.autoItems = patch.autoItems;
  if (typeof patch.autoIngame === 'boolean') appConfig.autoIngame = patch.autoIngame;
  if ([1, 2, 3, 4].includes(patch.dashboardColumns)) appConfig.dashboardColumns = patch.dashboardColumns;
  if (Array.isArray(patch.dashboardLayout)) {
    appConfig.dashboardLayout = patch.dashboardLayout
      .filter((x) => x && typeof x.id === 'string' && x.id.length <= 120)
      .map((x) => {
        const out = { id: x.id };
        if ([1, 2, 3, 4].includes(x.w)) out.w = x.w;
        if (Number.isFinite(x.h) && x.h >= 120 && x.h <= 2000) out.h = Math.round(x.h);
        return out;
      });
  }
  if (Array.isArray(patch.dashboardHidden)) {
    appConfig.dashboardHidden = patch.dashboardHidden
      .filter((x) => typeof x === 'string' && x.length <= 120)
      .slice(0, 100);
  }
  if (patch.floatingPositions && typeof patch.floatingPositions === 'object') {
    const clean = {};
    for (const [key, pos] of Object.entries(patch.floatingPositions)) {
      if (typeof key !== 'string' || key.length > 120 || !pos || typeof pos !== 'object') continue;
      if (!Number.isFinite(pos.x) || !Number.isFinite(pos.y)) continue;
      clean[key] = { x: Math.round(pos.x), y: Math.round(pos.y) };
    }
    appConfig.floatingPositions = clean;
  }
  // Конфиг не прочитан — писать нечего: говорим «не сохранилось», а не «Сохранено».
  const saved = saveConfig();
  if (!saved) return { ok: false, error: configError || 'config.json не записался' };
  return { ok: true };
});

// порядок карточек рельса: принимаем только известные id, остальное выбрасываем
ipcMain.handle('rail:save', (_e, order) => {
  if (!Array.isArray(order)) return { ok: false, error: 'rail: ожидался массив' };
  const available = BUILTIN_RAIL.map((w) => w.id).concat(pluginRailAllIds);
  appConfig.rail = mergeRailOrder(order, appConfig.rail || [], available);
  saveConfig();
  return { ok: true, rail: appConfig.rail };
});

ipcMain.handle('tierlist:get', async (_e, input) => {
  const patch = state.catalog.patch;
  if (!patch) return { ok: false, error: 'нет патча' };
  const filters = normalizeTierFilters(input);
  const cached = readTierCache(patch, filters);
  if (cached && cached.length) {
    return { ok: true, building: false, filters, groups: groupByLolTier(cached) };
  }

  // пустой кэш — значит сборка уже провалилась; второй раз ломимся, третий — нет
  if (cached) {
    const tries = (tierAttempts.get(filters.key) || 0) + 1;
    tierAttempts.set(filters.key, tries);
    if (tries > 1) return { ok: false, filters, error: 'lolalytics не отдал данные — попробуй позже' };
  }

  const job = tierJobs.get(filters.key);
  if (job) return { ok: true, building: true, filters, progress: { done: job.done, total: job.total } };
  buildTierList(filters);
  return { ok: true, building: true, filters, progress: { done: 0, total: (state.catalog.champions || []).length } };
});

ipcMain.handle('itemstats:get', async (_e, championId) => {
  try {
    const matches = await getMatches();
    return { ok: true, ...itemStats(matches, championId) };
  } catch (err) {
    return { ok: false, error: err.message, baseline: null, items: [] };
  }
});

ipcMain.handle('mybuilds:get', async (_e, championId) => {
  try {
    const matches = await getMatches();
    return { ok: true, builds: myBuilds(matches, championId) };
  } catch (err) {
    return { ok: false, error: err.message, builds: [] };
  }
});

ipcMain.handle('aram:get', async () => {
  try {
    const matches = await getMatches();
    return { ok: true, stats: aramStats(matches) };
  } catch (err) {
    return { ok: false, error: err.message, stats: null };
  }
});

ipcMain.handle('tft:get', async () => {
  try {
    if (riot && state.summoner) {
      const puuid = await ensureRiotPuuid();
      const ids = await riot.tftMatchIds(puuid, 10);
      const recent = [];
      for (const id of ids) {
        try { recent.push(mapTftMatch(await riot.tftMatchById(id), puuid)); } catch {}
      }
      return { ok: true, games: recent.filter(Boolean).length, recent: recent.filter(Boolean), source: 'riot' };
    }
    const summoner = await lcu.get('/lol-summoner/v1/current-summoner');
    const res = await lcu.get(`/lol-match-history/v1/products/tft/${summoner.puuid}/matches?count=20`);
    const games = (res && res.games) || [];
    return { ok: true, games: games.length, recent: games.slice(0, 10), source: 'client' };
  } catch (err) {
    return { ok: false, error: err.message, games: 0, recent: [] };
  }
});

ipcMain.handle('open:profile', () => {  const s = state.summoner;
  if (!s) return false;
  shell.openExternal(`https://www.op.gg/summoners/ru/${encodeURIComponent(s.gameName + '-' + s.tagLine)}`);
  return true;
});

ipcMain.handle('open:external', (_e, raw) => {
  try {
    const url = new URL(String(raw));
    if (url.protocol !== 'http:' && url.protocol !== 'https:') return { ok: false };
    shell.openExternal(url.toString());
    return { ok: true };
  } catch {
    return { ok: false };
  }
});

ipcMain.handle('window:ingame', () => {
  toggleIngame();
  return true;
});

ipcMain.handle('overlay:editMode', (_e, on) => setOverlayEditMode(on === true));
// курсор над интерактивным виджетом: включаем мышь только на это время
ipcMain.handle('overlay:interactive', (_e, on) => {
  if (!ingameWin || ingameWin.isDestroyed()) return { ok: false };
  if (editModePrev || movableUntil) return { ok: true };
  setIngameIgnoreMouse(on !== true);
  return { ok: true, interactive: on === true };
});
ipcMain.handle('overlay:pin', () => {
  if (editModePrev) exitOverlayEdit();
  setIngameIgnoreMouse(true);
  return { ok: true };
});

// Раскладку присылает окно оверлея: холст не меняем, известные виджеты мержим
// (пропавший в запросе виджет остаётся на месте), чужие id и лишние поля отбрасываем.
ipcMain.handle('overlay:layoutSave', (_e, raw) => {
  const base = appConfig.overlayLayout || migrateLayout(appConfig, screenCanvas());
  if (!raw || !Array.isArray(raw.widgets)) return { ok: false, error: 'bad_layout' };
  const size = clampCanvasSize(
    raw.w !== undefined ? raw.w : base.w,
    raw.h !== undefined ? raw.h : base.h
  );
  const layout = { w: size.w, h: size.h };
  const sent = new Map();
  for (const w of raw.widgets) {
    if (w && typeof w.id === 'string' && !sent.has(w.id)) sent.set(w.id, w);
  }
  const opacityOf = (w, fallback) => (Number.isFinite(Number(w.opacity))
    ? Math.max(0.1, Math.min(1, Number(w.opacity)))
    : fallback);
  let widgets;
  if (raw.replace === true) {
    // редактор прислал полный список: удалённые виджеты не воскресают
    const allowed = new Set(['clock', 'stats', 'items', 'timers'].concat(pluginOverlayIds()));
    // выключенный плагин не в каталоге, но его сохранённое место должно пережить сохранение
    for (const w of base.widgets || []) if (w && typeof w.id === 'string') allowed.add(w.id);
    widgets = [];
    for (const [id, w] of sent) {
      if (!allowed.has(id)) continue;
      const opacity = opacityOf(w, undefined);
      widgets.push(clampWidget({ id, x: w.x, y: w.y, w: w.w, h: w.h, ...(opacity === undefined ? {} : { opacity }) }, layout));
    }
  } else {
    widgets = base.widgets.map((b) => {
      const w = sent.get(b.id);
      if (!w) return b;
      // не присланная прозрачность не должна затирать уже сохранённую
      const opacity = opacityOf(w, b.opacity);
      return clampWidget({ id: b.id, x: w.x, y: w.y, w: w.w, h: w.h, ...(opacity === undefined ? {} : { opacity }) }, layout);
    });
    // Позиции виджетов плагинов хранятся в той же раскладке; новые id дописываем,
    // известные уже обновлены выше. Выключенный плагин запись не удаляет — вернётся на место.
    for (const id of pluginOverlayIds()) {
      const w = sent.get(id);
      if (!w || widgets.some((x) => x.id === id)) continue;
      const opacity = opacityOf(w, undefined);
      widgets.push(clampWidget({ id, x: w.x, y: w.y, w: w.w, h: w.h, ...(opacity === undefined ? {} : { opacity }) }, layout));
    }
  }
  appConfig.overlayLayout = { w: size.w, h: size.h, widgets };
  state.overlayLayout = appConfig.overlayLayout;
  saveConfig();
  if (ingameWin && !ingameWin.isDestroyed()) {
    const b = ingameWin.getBounds();
    if (b.width !== size.w || b.height !== size.h) {
      ingameWin.setBounds({ x: b.x, y: b.y, width: size.w, height: size.h });
    }
    clampIngameBounds();
  }
  send('overlayLayout', appConfig.overlayLayout);
  return { ok: true, layout: appConfig.overlayLayout };
});

const BG_MIME = { '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp' };
function overlayBgDataUrl(file) {
  const mime = BG_MIME[path.extname(String(file || '')).toLowerCase()];
  if (!mime) return null;
  try {
    return 'data:' + mime + ';base64,' + fs.readFileSync(file).toString('base64');
  } catch {
    return null;
  }
}

ipcMain.handle('overlay:bgGet', () => {
  const dataUrl = appConfig.overlayBgPath ? overlayBgDataUrl(appConfig.overlayBgPath) : null;
  return dataUrl ? { ok: true, dataUrl } : { ok: false };
});

ipcMain.handle('overlay:pickBg', async () => {
  const res = await dialog.showOpenDialog(panel, {
    title: 'Фон редактора оверлея',
    properties: ['openFile'],
    filters: [{ name: 'Изображения', extensions: ['png', 'jpg', 'jpeg', 'webp'] }],
  });
  if (res.canceled || !res.filePaths[0]) return { ok: false };
  const dataUrl = overlayBgDataUrl(res.filePaths[0]);
  if (!dataUrl) return { ok: false };
  appConfig.overlayBgPath = res.filePaths[0];
  saveConfig();
  return { ok: true, dataUrl };
});

ipcMain.handle('overlay:bgClear', () => {
  delete appConfig.overlayBgPath;
  saveConfig();
  return { ok: true };
});

function localBuildInfo() {
  try {
    return JSON.parse(fs.readFileSync(path.join(__dirname, 'build.json'), 'utf8'));
  } catch {
    return { channel: 'dev', commit: 'dev' };
  }
}

ipcMain.handle('update:check', async () => {
  const build = localBuildInfo();
  if (!app.isPackaged || build.channel !== 'nightly' || !build.commit) {
    return { ok: false, reason: 'not-nightly' };
  }
  const res = await checkForUpdate({ localCommit: build.commit });
  console.log('[update] проверка:', res.ok, 'доступно:', res.available, 'remote:', res.remote || '-');
  return res;
});

ipcMain.handle('update:apply', async () => {
  const build = localBuildInfo();
  if (!app.isPackaged || build.channel !== 'nightly' || !build.commit) {
    return { ok: false, error: 'not-nightly' };
  }
  const check = await checkForUpdate({ localCommit: build.commit });
  if (!check.ok || !check.available) return { ok: false, error: 'no-update' };
  const tmpRoot = path.join(os.tmpdir(), 'stellaria-update-' + Date.now());
  try {
    const prepared = await prepareUpdate({
      url: check.url,
      digest: check.digest,
      tmpRoot,
      execFileSync,
      onProgress: (received, total) => {
        if (panel && !panel.isDestroyed()) panel.webContents.send('update:progress', { received, total });
      },
    });
    launchHelper({
      helper: prepared.helper,
      stage: prepared.stage,
      dest: path.dirname(process.execPath),
      exe: process.execPath,
      pid: process.pid,
    });
    // метка: если после перезапуска коммит тот же — обновление не встало, скажем об этом в шапке
    appConfig.updateAttempt = { commit: build.commit, at: new Date().toISOString() };
    saveConfig();
    console.log('[update] скачано, запускаю helper и выхожу');
    setTimeout(() => app.quit(), 2500);
    return { ok: true };
  } catch (err) {
    return { ok: false, error: err.message };
  }
});

app.on('will-quit', () => {
  globalShortcut.unregisterAll();
});

app.whenReady().then(async () => {  app.setAppUserModelId('com.stellaria.app');
  state.appVersion = app.getVersion();
  state.appPackaged = app.isPackaged;
  // прошлый запуск пытался обновиться, а коммит остался прежним — значит копирование не прошло
  const buildNow = localBuildInfo();
  if (app.isPackaged && appConfig.updateAttempt && buildNow.commit && appConfig.updateAttempt.commit === buildNow.commit) {
    state.updateFailed = true;
  } else if (appConfig.updateAttempt) {
    appConfig.updateAttempt = null;
  }
  // раскладка оверлея: без сохранённой — под размер экрана
  appConfig.overlayLayout = migrateLayout(appConfig, screenCanvas());
  // папка плагинов — источник правды о том, что установлено; конфиг лишь хранит enabled
  try {
    fs.mkdirSync(pluginsDir, { recursive: true });
  } catch {}
  // встроенные плагины: копируем один раз, если такого id у пользователя ещё нет.
  // Читаем/пишем файлы, а не cpSync: так одинаково работает и из asar, и из папки.
  const bundledPlugins = path.join(__dirname, 'data', 'plugins');
  if (fs.existsSync(bundledPlugins)) {
    for (const id of fs.readdirSync(bundledPlugins)) {
      const src = path.join(bundledPlugins, id);
      const dst = path.join(pluginsDir, id);
      try {
        if (!fs.statSync(src).isDirectory() || fs.existsSync(dst)) continue;
        copyPluginDir(src, dst);
      } catch (err) {
        console.log('[plugins] встроенный плагин не установился:', id, err.message);
      }
    }
  }
  const scanned = scanPlugins(pluginsDir);
  if (scanned) appConfig.plugins = mergePluginConfig(scanned, appConfig.plugins);
  // scanned === null — папка не читается: config.plugins не трогаем, иначе потеряем enabled/source
  else console.log('[plugins] папка не читается, конфиг плагинов оставляю как есть');
  setPluginWidgets(scanned);
  saveConfig();
  state.overlayLayout = appConfig.overlayLayout;
  protocol.handle('plugin-file', handlePluginFile);
  createSplash();
  createPanel();
  createIngameWindow();
  createTray();
  await loadCatalog();
  await new Promise((resolve) => setTimeout(resolve, 350));
  closeSplash();
  poll();
  setInterval(poll, 1000);
  setInterval(() => {
    if (ingameWin && ingameWin.isVisible()) holdOnTop();
  }, 3000);
  // Быстрое открытие раскладки оверлея прямо в игре.
  const toggleOverlayEdit = () => {
    if (!ingameWin || ingameWin.isDestroyed()) return;
    if (editModePrev) exitOverlayEdit();
    else enterOverlayEdit();
  };
  for (const accel of ['Control+Alt+O', 'Control+Shift+O']) {
    if (!globalShortcut.register(accel, toggleOverlayEdit)) {
      console.log('[overlay] не удалось занять хоткей ' + accel);
    }
  }
  // Полный редактор с удалением виджетов и одной кнопкой сохранения.
  for (const accel of ['Control+Alt+E', 'Control+Shift+E', 'Control+F8']) {
    if (!globalShortcut.register(accel, () => {
      if (overlayEditorWin && !overlayEditorWin.isDestroyed()) {
        overlayEditorWin.show();
        overlayEditorWin.focus();
      } else {
        openOverlayEditor();
      }
    })) {
      console.log('[overlay] не удалось занять хоткей ' + accel);
    }
  }
  // Лог должен открываться и когда фокус в игре, а не в окне приложения.
  if (!globalShortcut.register('Control+Shift+D', () => openDebugWindow())) {
    console.log('[debug] не удалось занять хоткей Ctrl+Shift+D');
  }
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});
