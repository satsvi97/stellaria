# Stellaria Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Локальное Electron-приложение, заменяющее Blitz: вставляет руны и сборку в клиент Лиги, показывает билд, скилл-ордер, путь по лесу, подсказки в пике, таймеры и статистику в игре.

**Architecture:** Electron main-процесс держит всё сетевое и файловое состояние (LCU на 127.0.0.1, live client data на 2999, ddragon, статистика билдов с кэшем). Renderer — два окна без фреймворка, общаются с main по IPC. Вся логика, которую можно проверить без Electron, лежит в `src/` отдельными модулями и тестируется `node --test`.

**Tech Stack:** Node.js 24, Electron (единственная зависимость), чистый HTML/CSS/JS, `node:test` для тестов.

**Spec:** `H:\AI\Taverna\EXT\stellaria\docs\superpowers\specs\2026-12-04-stellaria-design.md`

## Global Constraints

- **Никакого инжекта в игру, чтения памяти игры, оверлея поверх игры, синтетического ввода.** Только локальные HTTP-интерфейсы клиента и публичные данные. Нарушение = провал проекта.
- Только `127.0.0.1` для клиента: LCU (`https://127.0.0.1:<port>` из `lockfile`, basic-auth `riot:<пароль>`) и live client data (`https://127.0.0.1:2999`).
- Зависимости: только `electron`. Тесты — встроенный `node:test`.
- Окно в игре: `alwaysOnTop`, `frame:false`, `focusable:false`, `setIgnoreMouseEvents(true)`.
- Игра должна идти в режиме «Оконный без рамки» — это инструкция пользователю, а не то, что обходится кодом.
- Название в интерфейсе — **Stellaria**. Страница рун называется `stellaria: <чемпион>`.
- Вид: тёмно-фиолетовый фон, розовый/бирюзовый акцент, золото, звёзды; иконки — из Data Dragon, крупные (48–64 px).
- Данные, которых нет, показываются как «нет данных». Выдумывать значения запрещено.
- `summonerId` берётся из `/lol-summoner/v1/current-summoner`, не хардкодится.

## Review Focus

- **Клиент Лиги не запущен / `lockfile` отсутствует:** панель открывается, чемпионы и иконки из кэша ddragon, кнопки неактивны с подсказкой «клиент не запущен», приложение не падает.
- **Лимит 25 страниц рун:** повторный запуск не плодит страницы — своя страница находится по префиксу `stellaria:` и обновляется.
- **Объектив не убит / убит давно:** таймер показывает «убит, респавн через N» от события убийства, а не по сетке; без события таймер скрыт, отрицательных значений нет.
- **Враг в пике ещё не выбран / пик отменён:** подсказки не показываются, панель возвращается в обычный режим без ошибок.
- **Источник статистики недоступен:** показывается кэш с датой, а без кэша — «нет данных» и неактивные кнопки.

---

### Task 1: Каркас проекта и клиент LCU

**Files:**
- Create: `package.json`, `.gitignore`, `src/lcu.js`
- Test: `test/lcu.test.js`

**Interfaces:**
- Consumes: ничего.
- Produces: `parseLockfile(text: string) -> { processName, pid, port, password, protocol }`, `LcuClient` с `constructor(lockfilePath: string)`, `async get(path) -> unknown`, `async post(path, body) -> unknown`, `async put(path, body) -> unknown`, `async request(method, path, body) -> unknown`.

- [ ] **Step 1: Создать `package.json` и `.gitignore`**

```json
{
  "name": "stellaria",
  "version": "0.1.0",
  "private": true,
  "main": "main.js",
  "scripts": { "start": "electron .", "test": "node --test test/" },
  "dependencies": { "electron": "^39.0.0" }
}
```

`.gitignore`: `node_modules/`, `cache/`, `*.log`.

- [ ] **Step 2: Написать падающий тест `test/lcu.test.js`**

```js
const test = require('node:test');
const assert = require('node:assert');
const { parseLockfile } = require('../src/lcu');

test('parses riot lockfile', () => {
  const lock = parseLockfile('LeagueClient:16512:50578:jrjkINVtoYsoh_4K8vmgMw:https');
  assert.deepStrictEqual(lock, { processName: 'LeagueClient', pid: 16512, port: 50578, password: 'jrjkINVtoYsoh_4K8vmgMw', protocol: 'https' });
});

test('rejects malformed lockfile', () => {
  assert.throws(() => parseLockfile('garbage'), /lockfile/);
});
```

- [ ] **Step 3: Запустить тест, убедиться что падает**

Run: `npm test`
Expected: FAIL — `Cannot find module '../src/lcu'`.

- [ ] **Step 4: Реализовать `src/lcu.js`**

`parseLockfile` режет строку по `:` на 5 частей, проверяет `port`/`pid` числом, иначе `throw new Error('Некорректный lockfile')`.
`LcuClient` при каждом запросе перечитывает `lockfile` (порт и пароль меняются при перезапуске клиента), собирает `Authorization: Basic base64('riot:'+password)`, делает запрос через `https.request` с `rejectUnauthorized: false` (самоподписанный сертификат клиента) и `timeout: 5000`, парсит JSON, на не-2xx кидает ошибку с кодом. Если `lockfile` нет — `throw new Error('Клиент Лиги не запущен')`.

- [ ] **Step 5: Прогнать тесты и проверить вживую**

Run: `npm test` → PASS.
Run: `node -e "const {LcuClient}=require('./src/lcu');new LcuClient('H:\\Game\\Riot Games\\League of Legends\\lockfile').get('/lol-summoner/v1/current-summoner').then(s=>console.log(s.summonerId))"`
Expected: печатает `summonerId` (сейчас `13211605`), а не ошибку.

- [ ] **Step 6: Проверить право записи (спайк, результат записать в `docs/NOTES.md`)**

Run: создать временную страницу рун и удалить её:

```
curl.exe -k -u riot:<пароль> -X POST -H "Content-Type: application/json" -d "{\"name\":\"stellaria: test\",\"primaryStyleId\":8000,\"subStyleId\":8400,\"selectedPerkIds\":[8008,9111,9104,8017,8473,8451,5005,5008,5011]}" https://127.0.0.1:<port>/lol-perks/v1/pages
```

Expected: 200 и объект страницы с `id`. Затем `DELETE /lol-perks/v1/pages/<id>`.
Записать в `docs/NOTES.md`: работают ли `POST /lol-perks/v1/pages`, `PUT /lol-perks/v1/pages/<id>`, `POST /lol-item-sets/v1/item-sets/<summonerId>/sets`. Если набор предметов записать нельзя — остановиться и сообщить пользователю: цель «сборка в магазине» заменяется на «список покупок в панели».

- [ ] **Step 7: Коммит**

```bash
git init && git add -A && git commit -m "feat: scaffold + LCU client"
```

---

### Task 2: Руны — выбор и вставка страницы

**Files:**
- Create: `src/apply.js`
- Test: `test/apply.test.js`

**Interfaces:**
- Consumes: `LcuClient` из Task 1.
- Produces: `pickPageToUpdate(pages, championName) -> page|null` (страница с `name === 'stellaria: ' + championName` или первая с префиксом `stellaria:`), `buildPagePayload(championName, runes) -> { name, primaryStyleId, subStyleId, selectedPerkIds }`, `async applyRunes(lcu, championName, runes) -> { pageId, created }`.

- [ ] **Step 1: Падающие тесты `test/apply.test.js`**

```js
const test = require('node:test');
const assert = require('node:assert');
const { pickPageToUpdate, buildPagePayload } = require('../src/apply');

test('reuses own page with exact champion name', () => {
  const pages = [{ id: 1, name: 'Blitz: Тристана' }, { id: 2, name: 'stellaria: Тристана' }];
  assert.strictEqual(pickPageToUpdate(pages, 'Тристана').id, 2);
});

test('reuses any stellaria page when exact name missing', () => {
  const pages = [{ id: 3, name: 'stellaria: Гарен' }];
  assert.strictEqual(pickPageToUpdate(pages, 'Тристана').id, 3);
});

test('returns null when no own page', () => {
  assert.strictEqual(pickPageToUpdate([{ id: 4, name: 'Blitz: X' }], 'Тристана'), null);
});

test('builds payload with nine perk ids', () => {
  const runes = { primaryStyleId: 8000, subStyleId: 8400, selectedPerkIds: [8008,9111,9104,8017,8473,8451,5005,5008,5011] };
  const p = buildPagePayload('Тристана', runes);
  assert.strictEqual(p.name, 'stellaria: Тристана');
  assert.strictEqual(p.selectedPerkIds.length, 9);
});
```

- [ ] **Step 2: Запустить — FAIL** (`Cannot find module '../src/apply'`).

- [ ] **Step 3: Реализовать `src/apply.js`**

`applyRunes`: читает `/lol-perks/v1/pages`, если `pickPageToUpdate` вернул страницу — `PUT /lol-perks/v1/pages/<id>` с `buildPagePayload`, иначе `POST /lol-perks/v1/pages`; затем `POST /lol-perks/v1/currentpage` с `{ id }`. Возвращает `{ pageId, created }`. Ошибку LCU не глотает.

- [ ] **Step 4: Проверить** — `npm test` PASS; вручную: `applyRunes` на клиенте создаёт страницу `stellaria: <чемпион>` и делает её активной (проверить в клиенте глазами).

- [ ] **Step 5: Коммит** — `git commit -m "feat: rune page apply"`

---

### Task 3: Набор предметов в магазин

**Files:**
- Create: `src/item-set.js`
- Test: `test/item-set.test.js`

**Interfaces:**
- Consumes: `LcuClient`.
- Produces: `buildItemSet(championId, name, blocks) -> { title, type:'custom', map:'any', mode:'any', associatedChampions:[championId], associatedMaps:[11], blocks }`, где `blocks = [{ type: string, items: [{ id: string, count: number }] }]`, `async applyItemSet(lcu, summonerId, championId, name, blocks) -> { setId, replaced }`.

- [ ] **Step 1: Падающий тест**

```js
const test = require('node:test');
const assert = require('node:assert');
const { buildItemSet } = require('../src/item-set');

test('builds item set for summoners rift', () => {
  const s = buildItemSet(18, 'stellaria: Тристана', [{ type: 'Старт', items: [{ id: '1055', count: 1 }] }]);
  assert.strictEqual(s.associatedChampions[0], 18);
  assert.deepStrictEqual(s.associatedMaps, [11]);
  assert.strictEqual(s.blocks[0].items[0].id, '1055');
});
```

- [ ] **Step 2: FAIL.**

- [ ] **Step 3: Реализовать `src/item-set.js`**

`applyItemSet`: `GET /lol-item-sets/v1/item-sets/<summonerId>/sets`, ищет набор с тем же `title`; если есть — заменяет его в массиве и делает `PUT /lol-item-sets/v1/item-sets/<summonerId>/sets` с полным массивом; иначе `POST` тем же путём. Идентификаторы предметов — строки.

- [ ] **Step 4: Проверить** — `npm test` PASS; вручную: набор появляется в магазине вкладкой с названием сборки.

- [ ] **Step 5: Коммит** — `git commit -m "feat: item set apply"`

---

### Task 4: Источник билдов и кэш

**Files:**
- Create: `src/stats-source.js`, `scripts/probe.js`
- Test: `test/stats-source.test.js`, fixtures `test/fixtures/lolalytics-tristana.html`

**Interfaces:**
- Consumes: ничего (сеть — через `https`).
- Produces: `parseBuild(html, championKey) -> { runes: { primaryStyleId, subStyleId, selectedPerkIds }, items: { start: string[], core: string[], situational: string[] }, skills: string, sourceDate: string }`, `async fetchBuild(championKey, role, patch) -> Build` (та же форма), `async cachedBuild(cacheDir, patch, championKey, role) -> Build|null`.

- [ ] **Step 1: Скачать один живой пример в фикстуру**

Run: `curl.exe -A "Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/140.0" -L -o test/fixtures/lolalytics-tristana.html "https://www.lolalytics.com/lol/tristana/build/?lane=middle"`
Expected: файл ~600 КБ, внутри есть `cdn5.lolalytics.com/rune68/8008.webp`.

- [ ] **Step 2: Падающий тест на парсер (по фикстуре, без сети)**

```js
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const { parseBuild } = require('../src/stats-source');
const html = fs.readFileSync('test/fixtures/lolalytics-tristana.html', 'utf8');

test('extracts nine perk ids from rune block', () => {
  const b = parseBuild(html, 'Tristana');
  assert.strictEqual(b.runes.selectedPerkIds.length, 9);
  assert.ok(b.runes.primaryStyleId > 0 && b.runes.subStyleId > 0);
});

test('extracts item groups and skill order', () => {
  const b = parseBuild(html, 'Tristana');
  assert.ok(b.items.start.length > 0);
  assert.ok(b.items.core.length > 0);
  assert.match(b.skills, /Q|W|E/);
});
```

- [ ] **Step 3: FAIL.**

- [ ] **Step 4: Реализовать парсер `parseBuild`**

Из HTML берутся: главная ветка и руны по `cdn5.lolalytics.com/rune68/<id>.webp` (первая девятка слотов), деревья — по странице рун (`rune68/<styleId>` в блоке стилей), предметы — по `cdn5.lolalytics.com/item/<id>.webp` в блоках «старт/кор/конец», скилл-ордер — из текста порядка умений. Всё, чего найти не удалось, — `null`/пусто, не выдумывается. `sourceDate` — дата скачивания ISO.

- [ ] **Step 5: `fetchBuild` и кэш**

`fetchBuild` делает тот же запрос с UA, парсит, пишет `cache/<patch>/<championKey>-<role>.json`. `cachedBuild` читает файл, возвращает `null`, если нет. `scripts/probe.js` печатает разобранный билд для чемпиона из `process.argv` — ручная проверка.

- [ ] **Step 6: Проверить** — `npm test` PASS; `node scripts/probe.js Tristana middle` печатает руны, 3 группы предметов и скилл-ордер.

- [ ] **Step 7: Коммит** — `git commit -m "feat: build source + cache"`

---

### Task 5: Таймеры объектов

**Files:**
- Create: `src/timers.js`
- Test: `test/timers.test.js`

**Interfaces:**
- Consumes: ничего.
- Produces: `computeTimers({ gameTime, events }) -> Array<{ key, label, spawnAt: number, state: 'alive'|'dead'|'upcoming', killer?: string }>`, где `events = [{ EventName, EventTime, KillerName?, DragonType? }]`.

- [ ] **Step 1: Падающие тесты**

```js
const test = require('node:test');
const assert = require('node:assert');
const { computeTimers } = require('../src/timers');

test('dragon respawns 5 minutes after kill, not on a fixed grid', () => {
  const t = computeTimers({ gameTime: 360, events: [{ EventName: 'DragonKill', EventTime: 310, KillerName: 'A' }] });
  const d = t.find(x => x.key === 'dragon');
  assert.strictEqual(d.spawnAt, 610);
  assert.strictEqual(d.state, 'dead');
});

test('no negative timers before spawn', () => {
  const t = computeTimers({ gameTime: 10, events: [] });
  for (const x of t) assert.ok(x.spawnAt === null || x.spawnAt >= 0);
});

test('baron timer only after kill', () => {
  const t = computeTimers({ gameTime: 1600, events: [{ EventName: 'BaronKill', EventTime: 1500 }] });
  assert.strictEqual(t.find(x => x.key === 'baron').spawnAt, 1860);
});
```

- [ ] **Step 2: FAIL.**

- [ ] **Step 3: Реализовать `computeTimers`**

Константы: дракон первый 5:00, респавн +5:00 от убийства; барон первый 25:00, респавн +6:00 от убийства; глашатай 14:00, +6:00; грифы 6:00; баффы 1:30, +5:00. Если события убийства нет и время до первого спавна прошло — считать по сетке только для тех объектов, чей респавн от времени (баффы), остальные показывать `alive` без таймера. Никаких отрицательных значений.

- [ ] **Step 4: PASS, коммит** — `git commit -m "feat: objective timers"`

---

### Task 6: Живые данные матча

**Files:**
- Create: `src/ingame.js`
- Test: `test/ingame.test.js`

**Interfaces:**
- Consumes: `computeTimers` из Task 5.
- Produces: `shouldShowIngame(gamestats) -> boolean`, `normalizeIngame(gamestats, playerlist) -> { gameTime, gameMode, me: { kills, deaths, assists, cs, level, itemIds: number[] }, timers }`.

- [ ] **Step 1: Падающие тесты**

```js
const test = require('node:test');
const assert = require('node:assert');
const { shouldShowIngame, normalizeIngame } = require('../src/ingame');

test('hides window outside a game', () => {
  assert.strictEqual(shouldShowIngame(null), false);
  assert.strictEqual(shouldShowIngame({ gameTime: 0 }), false);
});

test('normalizes own stats', () => {
  const gs = { gameTime: 420, gameMode: 'CLASSIC' };
  const pl = { activePlayer: { summonerName: 'Тристана' }, allPlayers: [{ summonerName: 'Тристана', scores: { kills: 2, deaths: 1, assists: 3, creepScore: 55 }, level: 7, items: [{ itemID: 1055, count: 1 }] }] };
  const r = normalizeIngame(gs, pl);
  assert.strictEqual(r.me.cs, 55);
  assert.strictEqual(r.me.itemIds[0], 1055);
  assert.strictEqual(r.gameMode, 'CLASSIC');
});

test('non-rift mode keeps stats but drops role data', () => {
  const r = normalizeIngame({ gameTime: 60, gameMode: 'ARAM' }, { activePlayer: { summonerName: 'X' }, allPlayers: [{ summonerName: 'X', scores: {}, level: 1, items: [] }] });
  assert.strictEqual(r.gameMode, 'ARAM');
  assert.strictEqual(r.timers.length, 0);
});
```

- [ ] **Step 2: FAIL.**

- [ ] **Step 3: Реализовать `src/ingame.js`**

`shouldShowIngame` — `gamestats && gamestats.gameTime > 2`. `normalizeIngame` находит себя в `allPlayers` по `activePlayer.summonerName`, `timers` считает только при `gameMode === 'CLASSIC'`. Запросы (`https.request` на 2999, `rejectUnauthorized:false`) и авто-открытие/закрытие окна с задержкой ~10 с живут в main (Task 8), здесь их нет.

- [ ] **Step 4: PASS, коммит** — `git commit -m "feat: ingame data"`

---

### Task 7: Пик и советы против чемпионов

**Files:**
- Create: `src/champselect.js`, `src/counters.js`, `data/counters.json`
- Test: `test/champselect.test.js`

**Interfaces:**
- Consumes: `cachedBuild` из Task 4.
- Produces: `parseSession(session) -> { active: boolean, myRole: string|null, enemies: number[], banned: number[] }`, `suggestPicks(enemies, candidates) -> Array<{ championId, winrate, vs }>` (сортировка по среднему винрейту против врагов, максимум 5), `counterTip(championName) -> string|null`.

- [ ] **Step 1: Падающие тесты**

```js
const test = require('node:test');
const assert = require('node:assert');
const { parseSession, suggestPicks } = require('../src/champselect');

test('reads enemies from champ select session', () => {
  const s = parseSession({ myTeam: [{ championId: 0, assignedPosition: 'middle' }], theirTeam: [{ championId: 18 }, { championId: 0 }], actions: [] });
  assert.deepStrictEqual(s.enemies, [18]);
  assert.strictEqual(s.active, true);
});

test('no enemies -> no suggestions', () => {
  assert.deepStrictEqual(suggestPicks([], []), []);
});

test('sorts by winrate and caps at five', () => {
  const cands = Array.from({ length: 7 }, (_, i) => ({ championId: i + 1, winrate: 50 + i }));
  const r = suggestPicks([18], cands);
  assert.strictEqual(r.length, 5);
  assert.strictEqual(r[0].championId, 7);
});
```

- [ ] **Step 2: FAIL.**

- [ ] **Step 3: Реализовать**

`parseSession` защищён от пустых/битых полей (нет `theirTeam` → `enemies: []`). `counterTip` читает `data/counters.json` (`{ "Гарен": "Не стой в кустах у его Q..." }`), ищет по имени, возвращает `null` если нет. Наполнить `counters.json` 15–20 чемпионами, которых она встречает (Тристана, Гарен, Дариус, Акали, Ёне, Кай'Са, Люкс, Мальфит, Насус, Ривен, Триндамир, Вейгар, Ведьма, Зед, Ясуо, Блицкранк, Моргана, Леблан).

- [ ] **Step 4: PASS, коммит** — `git commit -m "feat: champ select suggestions + counter tips"`

---

### Task 8: Electron main — окна, трей, IPC

**Files:**
- Create: `main.js`
- Modify: `package.json` (`main` уже указан)

**Interfaces:**
- Consumes: `LcuClient`, `applyRunes`, `applyItemSet`, `fetchBuild`, `cachedBuild`, `computeTimers`, `normalizeIngame`, `parseSession`, `suggestPicks`, `counterTip`.
- Produces: IPC-каналы `panel:state` (main→renderer), `apply:runes`, `apply:items`, `build:get`, `ingame:state`, `champselect:state`, `window:toggle-ingame`.

- [ ] **Step 1: Написать `main.js`**

App без `BrowserWindow` при старте не создаём раньше `app.whenReady()`. Два окна: `panel` (900×640, `alwaysOnTop:false`) и `ingame` (320×420, `frame:false`, `focusable:false`, `alwaysOnTop:true`, `transparent:true`, `skipTaskbar:true`, скрыто по умолчанию; после показа — `win.setIgnoreMouseEvents(true)`). Трей: показать панель, показать окно в игре, автозапуск (`app.setLoginItemSettings`), выход. Опрос одним интервалом 1000 мс: LCU (`/lol-summoner/v1/current-summoner`, `/lol-champ-select/v1/session`) и live client data; ошибки глушатся в состояние «клиент не запущен»/«нет матча», не в краш. Состояние пушится в renderer через `webContents.send('panel:state', state)`.

- [ ] **Step 2: Проверить запуском**

Run: `npm start`
Expected: открывается окно панели, в трее звёздочка, в консоли нет необработанных исключений; при запущенном клиенте в состоянии `clientConnected: true`.

- [ ] **Step 3: Коммит** — `git commit -m "feat: electron shell, tray, polling"`

---

### Task 9: Интерфейс панели и окна в игре

**Files:**
- Create: `ui/panel.html`, `ui/panel.js`, `ui/panel.css`, `ui/ingame.html`, `ui/ingame.js`, `ui/ingame.css`, `ui/theme.css`
- Modify: `main.js` (пути загрузки окон)

**Interfaces:**
- Consumes: IPC из Task 8.
- Produces: пользовательский интерфейс.

- [ ] **Step 1: Тема `ui/theme.css`**

Тёмно-фиолетовый фон (`#0d0914`), панели `#161022` с розовой рамкой, акцент `#ff7bc6` и бирюза `#5ce1e6`, золотой текст `#e8c396`, звёздный фон через `radial-gradient`. Иконки чемпионов и предметов — `<img>` из `https://ddragon.leagueoflegends.com/cdn/<patch>/img/...`, 48–64 px, скругление.

- [ ] **Step 2: Панель**

Сверху: выбор чемпиона (поиск по списку из ddragon) и роли. Основной блок: руны (дерево + 9 иконок), предметы (3 группы с иконками и подписями), порядок скиллов (`Q>W>E`), путь по лесу (если роль `JUNGLE`), советы против (если есть), источник и дата данных. Две кнопки: «Вставить руны», «Собрать в магазин». Если `clientConnected:false` — кнопки `disabled` и подпись «клиент не запущен». Режим пика: как только `champselect.active` — показывается блок врагов, рекомендованные свои чемпионы с винрейтами и совет «как стоять».

- [ ] **Step 3: Окно в игре**

Таймеры списком (`Дракон 3:12`, `Барон — через 4:05`), строка статов `K/D/A · CS · уровень`, иконки предметов. Прозрачный фон, ничего не перекрывает мышью.

- [ ] **Step 4: Проверить вручную**

Run: `npm start`; проверить: панель с чемпионом Тристана показывает руны/предметы/скиллы; «Вставить руны» меняет страницу в клиенте; при закрытом клиенте кнопки неактивны.

- [ ] **Step 5: Коммит** — `git commit -m "feat: Star Guardian UI"`

---

### Task 10: Проходка по лесу и README

**Files:**
- Create: `data/jungle.json`, `src/jungle.js`, `README.md`
- Test: `test/jungle.test.js`

**Interfaces:**
- Consumes: ничего.
- Produces: `jungleRoute(championId) -> { path: string[], note: string }|null` с общим вариантом `defaultRoute()`.

- [ ] **Step 1: Падающий тест**

```js
const test = require('node:test');
const assert = require('node:assert');
const { jungleRoute, defaultRoute } = require('../src/jungle');

test('unknown champion falls back to default route', () => {
  const r = jungleRoute(99999) || defaultRoute();
  assert.ok(r.path.length >= 4);
});
```

- [ ] **Step 2: FAIL → реализовать → PASS**

`data/jungle.json`: `{ "121": { "path": ["Красный", "Големы", "Рапторы", "Волки", "Синий", "Жаба", "Краб"], "note": "Уровень 3 к 3:15" } }` — заполнить для 5–8 популярных лесников (Ка'Зикс/121, Ви/254, Ли Син/64, Хищник/203, Амуму/32). `defaultRoute()` — стандартный маршрут с рекой.

- [ ] **Step 3: README**

Установка (`npm install`, `npm start`), ярлык на рабочий стол, требование «Оконный без рамки», объяснение, что приложение не инжектит в игру и потому безопасно для Vanguard, как обновляются билды и советы.

- [ ] **Step 4: Финальная проверка**

Run: `npm test` → все тесты PASS. Run: `npm start` → панель, пик (если идёт), окно в игре (если матч).

- [ ] **Step 5: Коммит** — `git commit -m "feat: jungle routes + docs"`
