# Stellaria: темы, виджеты, плагины и вкладки настроек — план

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Разложить настройки по вкладкам, дать темы как JSON, вынести левый рельс в перетаскиваемые виджеты, сделать оверлей раскладываемым холстом и добавить установку плагинов по GitHub-ссылке в песочнице iframe.

**Architecture:** Вся логика, которую можно проверить без Electron, живёт в `src/*.js` как чистые функции и тестируется `node:test`. Главный процесс (`main.js`) держит файлы в `%APPDATA%\stellaria` (`themes/`, `plugins/`) и отдаёт их по IPC. Рендерер (`ui/panel.js`, `ui/ingame.js`) только рисует и шлёт действия обратно; плагинный код исполняется исключительно внутри `iframe sandbox="allow-scripts"`.

**Tech Stack:** Electron 39, ванильный JS, CSS-переменные, `node:test`, `node:fs`, `Expand-Archive` через `child_process` для zip, GitHub API без токена.

**Spec:** `docs/superpowers/specs/2026-12-06-stellaria-extensibility-design.md`

## Global Constraints

- Зависимостей не добавляем: только Electron и стандартная библиотека Node.
- Плагинный код — только в `iframe sandbox="allow-scripts"`, без `allow-same-origin` и `allow-top-navigation`.
- Ничего, что читает память игры, инжектит, эмулирует ввод: только LCU, Live Client Data, Riot API, публичные страницы.
- Файлы пользователя: `%APPDATA%\stellaria\themes\*.json`, `%APPDATA%\stellaria\plugins\<id>\`.
- Новые строки интерфейса — во все четыре языка (`ru`, `en`, `uk`, `sv`) в `ui/i18n.js`.
- Тесты: `npm test` (node:test), зелёные на каждом шаге.
- Коммит после каждой задачи, сообщение по-русски.

## Review Focus

- Тема с битым цветом не должна оставить интерфейс полуперекрашенным: проверка идёт до применения, при ошибке остаётся текущая тема.
- `entry` плагина не может выйти за пределы папки плагина (`../`, абсолютные пути) — иначе плагин читает чужие файлы.
- Старый конфиг без `overlayLayout` не должен спрятать таймеры и статы при первом запуске.
- Ссылки вида `https://github.com/o/r/`, `https://github.com/o/r.git`, `o/r/tree/main/sub` разбираются одинаково корректно.
- Порядок рельса со ссылкой на удалённый плагин не ломает рендер и чистится при сохранении.

---

## Phase 1. Вкладки настроек

### Task 1: Модалка настроек по вкладкам

**Files:**
- Modify: `ui/panel.html:178-286` (модалка `#settingsModal`)
- Modify: `ui/panel.js` (`openSettings`, `$('settingsSave')`, добавить переключение вкладок)
- Modify: `ui/panel.css` (стили `.set-tabs`, `.set-pane`)
- Modify: `ui/i18n.js` (ключи `set_tab_*`)

**Interfaces:**
- Produces: разметка `<nav class="set-tabs">` с кнопками `data-tab="general|client|ingame|data|assistant|themes"` и панели `<div class="set-pane" data-pane="...">`; функция `showSettingsTab(name: string)` в `ui/panel.js`.

- [ ] **Step 1:** Разложить существующие поля модалки по панелям: `general` — язык, тема, анимации, модификатор; `client` — авто-руны, авто-предметы, авто-оверлей; `ingame` — включить оверлей, таймеры, статы (пояснение про оверлей остаётся здесь); `data` — источник статистики, Riot-ключ; `assistant` — AI-пресет, ключ, URL, модель, «загрузить»; `themes` — пустой контейнер `#themePane` (наполнит Task 5).
- [ ] **Step 2:** Добавить `showSettingsTab(name)`: снимает `active` со всех кнопок и панелей, ставит на выбранную, запоминает в переменной модуля `let settingsTab = 'general'`.
- [ ] **Step 3:** Кнопка «Сохранить» и хинт вынести под панели, вне скролла: `.modal-card` становится flex-колонкой с прокручиваемым `.set-body` внутри.
- [ ] **Step 4:** Проверить типы: `node --check ui/panel.js && node --check ui/i18n.js`.
- [ ] **Step 5:** Запустить приложение, открыть шестерёнку, пройтись по вкладкам, убедиться, что все прежние поля на месте и сохраняются.
- [ ] **Step 6:** Commit: `feat: настройки по вкладкам`.

---

## Phase 2. Темы

### Task 2: Валидация и хранение темы (чистые функции)

**Files:**
- Create: `src/themes.js`
- Test: `test/themes.test.js`

**Interfaces:**
- Produces:
  - `THEME_COLORS: string[]` — девять имён: `bg, panel, panel-2, line, pink, teal, gold, text, muted`.
  - `validateTheme(raw: unknown): { ok: true, theme: Theme } | { ok: false, error: string }`, где `Theme = { name: string, colors: Record<string,string>, background: string[] }`.
  - `slugFromName(name: string): string` — `[a-z0-9-]`, латиница из `name`, иначе `theme-<hash>`.
  - `readThemes(dir: string): ThemeFile[]`, `writeTheme(dir: string, theme: Theme, file: string): void`, `deleteTheme(dir: string, file: string): void`, где `ThemeFile = Theme & { file: string, broken?: boolean }`.

- [ ] **Step 1:** Написать падающие тесты

```js
test('принимает полную тему и нормализует #rgb', () => {
  const r = validateTheme({ name: 'Ночь', colors: { bg: '#fff', panel: '#161022', 'panel-2': '#1d1430', line: '#3a2450', pink: '#ff7bc6', teal: '#5ce1e6', gold: '#e8c396', text: '#ece6f7', muted: '#9d8fb8' } });
  assert.strictEqual(r.ok, true);
  assert.strictEqual(r.theme.colors.bg, '#ffffff');
});
test('отклоняет тему с битым цветом и без имени', () => {
  assert.strictEqual(validateTheme({ name: '', colors: {} }).ok, false);
  assert.strictEqual(validateTheme({ name: 'x', colors: { bg: 'red' } }).ok, false);
});
test('читает папку тем и помечает битые файлы', () => { /* tmp dir: один валидный, один мусор */ });
```

- [ ] **Step 2:** `node --test test/themes.test.js` — падает.
- [ ] **Step 3:** Реализовать в `src/themes.js`: regex `^#([0-9a-f]{3}|[0-9a-f]{6})$` и приведение к шестизначному, проверка всех девяти ключей, `background` — массив строк, фильтр по `^(linear|radial|conic)-gradient\(` или `#hex`; `readThemes` возвращает `broken: true` для файлов, не прошедших `validateTheme`.
- [ ] **Step 4:** `node --test test/themes.test.js` — зелёное.
- [ ] **Step 5:** Commit: `feat: темы — формат и хранение`.

### Task 3: IPC тем

**Files:**
- Modify: `main.js` (заменить заглушку `themes:list`, добавить `themes:save`, `themes:delete`, `themes:openFolder`; импорт `src/themes.js`)
- Modify: `main.js` (`config:get` отдаёт `theme`)

**Interfaces:**
- Consumes: `readThemes`, `writeTheme`, `deleteTheme`, `slugFromName` из Task 2.
- Produces: IPC `themes:list` → `ThemeFile[]`; `themes:save({ file?: string, name, colors, background })` → `{ ok, file }`; `themes:delete(file)` → `{ ok }`; `themes:openFolder` → `{ ok }`.

- [ ] **Step 1:** `const themesDir = path.join(app.getPath('userData'), 'themes')` рядом с `configPath`; `themes:openFolder` — `shell.openPath(themesDir)` после `fs.mkdirSync(..., { recursive: true })`.
- [ ] **Step 2:** `themes:save` валидирует через `validateTheme`, пишет файл (имя файла — `slugFromName(name)` если не передан), возвращает ошибку текстом при невалидной теме.
- [ ] **Step 3:** Запустить `npm test` (регресс не должен ломаться) и `node --check main.js`.
- [ ] **Step 4:** Commit: `feat: IPC тем`.

### Task 4: Применение темы в интерфейсе

**Files:**
- Create: `ui/theme-apply.js`
- Modify: `ui/panel.html` (подключить `theme-apply.js` после `theme.css`)
- Modify: `ui/panel.js` (применять тему при старте и при смене `config.theme`)

**Interfaces:**
- Produces: `applyTheme(theme | null)` — ставит девять CSS-переменных на `document.documentElement`, фон — из `background`, `null` возвращает встроенную тему; `loadTheme(file, themes)` возвращает `Theme|null` по списку из `themes:list`.

- [ ] **Step 1:** `applyTheme`: для `null` — `style.removeProperty` по всем переменным и `body.style.background = ''`.
- [ ] **Step 2:** В `openSettings` заполнить `#setTheme` из `themes:list` (уже есть) и на `change` вызывать `applyTheme` выбранной темы немедленно (предпросмотр), а сохранение — в `settingsSave` через `config:set`.
- [ ] **Step 3:** При старте (`state:get`) прочитать `cfg.theme`, найти тему в списке и применить; если файла нет — сбросить `config.theme` в `''`.
- [ ] **Step 4:** `node --check ui/theme-apply.js ui/panel.js`; вручную: применить тему, перезапустить, проверить, что осталась.
- [ ] **Step 5:** Commit: `feat: применение темы`.

### Task 5: Вкладка «Темы»

**Files:**
- Modify: `ui/panel.html` (панель `themes`: список `#themeList`, форма `#themeEditor` с девятью `<input type="color">` + имя, кнопки «Новая», «Сохранить как», «Удалить», «Открыть папку»)
- Modify: `ui/panel.js` (`renderThemePane`, обработчики)
- Modify: `ui/i18n.js`
- Modify: `ui/panel.css` (сетка цветов)

**Interfaces:**
- Consumes: `themes:*` из Task 3, `applyTheme` из Task 4.
- Produces: `renderThemePane()` перерисовывает список; `#themeNew` создаёт тему-копию текущей; изменения цветов применяются к `document.documentElement` сразу, сохранение — по кнопке.

- [ ] **Step 1:** Список: имя, отметка «активна», кнопка удаления (кроме встроенной). Клик по теме — предпросмотр.
- [ ] **Step 2:** Редактор: девять цветовых инпутов с текущими значениями, поле имени, кнопки «Сохранить» (new/overwrite) и «Отменить».
- [ ] **Step 3:** Проверить: создать тему, поменять цвет, сохранить, перезапустить, удалить.
- [ ] **Step 4:** Commit: `feat: редактор тем`.

---

## Phase 3. Виджеты: рельс и оверлей

### Task 6: Модель рельса (чистые функции)

**Files:**
- Create: `src/rail.js`
- Test: `test/rail.test.js`

**Interfaces:**
- Produces:
  - `BUILTIN_RAIL: [{ id: 'profile', title: 'Профиль' }, { id: 'pick', title: 'Кем играешь' }, { id: 'session', title: 'Сессия' }]`
  - `mergeRail(order: string[] | undefined, available: string[]): string[]` — только известные id, в порядке `order`, затем недостающие известные в порядке `available`.
  - `widgetId('nord', 'notes') => 'nord:notes'`.

- [ ] **Step 1:** Тесты:

```js
test('неизвестные id выпадают, новые встраиваются в конец', () => {
  assert.deepStrictEqual(mergeRail(['profile', 'nord:notes', 'gone:x'], ['profile', 'pick', 'session']), ['profile', 'pick', 'session']);
  assert.deepStrictEqual(mergeRail(undefined, ['profile', 'pick']), ['profile', 'pick']);
  assert.deepStrictEqual(mergeRail(['pick', 'profile'], ['profile', 'pick', 'session']), ['pick', 'profile', 'session']);
});
```

- [ ] **Step 2:** `node --test test/rail.test.js` — падает.
- [ ] **Step 3:** Реализовать `mergeRail` и `widgetId`.
- [ ] **Step 4:** Зелёное.
- [ ] **Step 5:** Commit: `feat: модель рельса`.

### Task 7: Рельс в интерфейсе и встроенные карточки

**Files:**
- Modify: `ui/panel.html` (колонка Билда становится `<aside id="rail" class="rail">`; остальные вкладки получают такую же колонку через `renderRail` в обёртке)
- Modify: `ui/panel.js` (`renderRail`, `railHtml`)
- Modify: `main.js` (`config:get` отдаёт `rail`; запись — только через `rail:save` из Task 8, чтобы не было двух путей записи)
- Modify: `ui/panel.css` (`.rail`, `.rail-card`, `.rail-handle`)

**Interfaces:**
- Consumes: `mergeRail`, `BUILTIN_RAIL` (Task 6), `config.rail`.
- Produces: `renderRail(view: string)` заполняет `#rail`; карточки: `.rail-card[data-widget="profile|pick|session|<plugin>:<id>"]`.

- [ ] **Step 1:** Перенести разметку профиля, поиска чемпиона и сессии в функции `railCardProfile()`, `railCardPick()`, `railCardSession()` (возвращают HTML), сохранив все id (`#avatar`, `#nick`, `#lvl`, `#title`, `#champSearch`, `#roles`, `#chipInfo`, `#source`, `#miniSession`).
- [ ] **Step 2:** `renderRail(view)`: берёт `mergeRail(state.cfg.rail, ids)`, фильтрует по `view` (профиль везде, `pick`/`session` только на билде), рисует карточки.
- [ ] **Step 3:** В `index` рендера каждой вкладки (билд, матчи, пул, ранги, ревью) обернуть контент в `<div class="layout"><aside class="rail" id="rail"></aside><div class="col">…</div></div>` и вызвать `renderRail('<view>')`.
- [ ] **Step 4:** Проверить, что билд, авто-пик и «сессия» работают как раньше (для этого id внутри карточек не менялись).
- [ ] **Step 5:** Commit: `feat: рельс с встроенными карточками`.

### Task 8: Перетаскивание карточек рельса

**Files:**
- Modify: `ui/panel.js` (drag-and-drop)
- Modify: `ui/panel.css` (индикатор вставки)

**Interfaces:**
- Consumes: `renderRail` (Task 7), IPC `rail:save(order)`.
- Produces: `rail:save` в `main.js` пишет `appConfig.rail`; `state.cfg.rail` обновляется.

- [ ] **Step 1:** На карточку — `draggable="true"`, обработчики `dragstart` (запомнить id), `dragover` (подсветить место), `drop` (переставить в `state.cfg.rail`, вызвать `renderRail` и `rail:save`).
- [ ] **Step 2:** `rail:save` в main валидирует массив строк через `mergeRail` и сохраняет.
- [ ] **Step 3:** Проверить: перетащить «Кем играешь» ниже профиля, перезапустить, порядок сохранён.
- [ ] **Step 4:** Commit: `feat: перетаскивание в рельсе`.

### Task 9: Модель раскладки оверлея (чистые функции)

**Files:**
- Create: `src/overlay-layout.js`
- Test: `test/overlay-layout.test.js`

**Interfaces:**
- Produces:
  - `DEFAULT_LAYOUT = { w: 640, h: 480, widgets: [ {id:'clock', x:16,y:16,w:120,h:48}, {id:'stats', x:16,y:72,w:260,h:40}, {id:'items', x:16,y:120,w:320,h:40}, {id:'timers', x:16,y:168,w:280,h:180} ] }`
  - `migrateLayout(cfg): Layout` — если `overlayLayout` нет, собирает из старых флагов `overlayTimers`/`overlayStats` (false → виджет не включается), иначе дефолт.
  - `clampWidget(widget, layout): Widget` — `x ∈ [0, w - widget.w]`, `y ∈ [0, h - widget.h]`, минимум 10×10.
  - `upsertWidget(layout, widget): Layout`, `removeWidget(layout, id): Layout`.

- [ ] **Step 1:** Тесты:

```js
test('старый конфиг без раскладки не теряет таймеры', () => {
  const l = migrateLayout({ overlayTimers: true, overlayStats: true });
  assert.deepStrictEqual(l.widgets.map((w) => w.id), ['clock', 'stats', 'items', 'timers']);
});
test('выключенные статы не попадают в раскладку', () => {
  assert.ok(!migrateLayout({ overlayTimers: true, overlayStats: false }).widgets.some((w) => w.id === 'stats'));
});
test('координаты клампятся в холст', () => {
  const l = { w: 640, h: 480, widgets: [] };
  assert.deepStrictEqual(clampWidget({ id: 'x', x: 700, y: -20, w: 100, h: 40 }, l), { id: 'x', x: 540, y: 0, w: 100, h: 40 });
});
```

- [ ] **Step 2:** Красное → реализовать → зелёное.
- [ ] **Step 3:** Commit: `feat: модель раскладки оверлея`.

### Task 10: Оверлей-холст

**Files:**
- Modify: `main.js` (`createIngameWindow` берёт размер из `migrateLayout(appConfig)`, `state` отдаёт `overlayLayout` и `overlay` без старых флагов)
- Modify: `ui/ingame.html` (контейнер `#canvas`, четыре блока вместо одного столбца)
- Modify: `ui/ingame.css` (абсолютное позиционирование, `.widget`)
- Modify: `ui/ingame.js` (рендер по `layout.widgets` и `state.overlayLayout`)

**Interfaces:**
- Consumes: `migrateLayout`, `clampWidget` (Task 9).
- Produces: `renderWidgets(layout, state)` — расставляет блоки по `x/y/w/h`; `ipcRenderer.on('overlayLayout')` обновляет раскладку на лету.

- [ ] **Step 1:** В `ingame.js` рисовать `clock`, `stats`, `items`, `timers` в отдельные `div.widget` с `style.left/top/width/height`.
- [ ] **Step 2:** В `main.js` при старте: `appConfig.overlayLayout = migrateLayout(appConfig); saveConfig();`.
- [ ] **Step 3:** `syncIngameWindow` при показе окна шлёт `overlayLayout` и данные.
- [ ] **Step 4:** Проверить в лобби с эмуляцией `state` (CDP): блоки на местах, ничего не наезжает.
- [ ] **Step 5:** Commit: `feat: холст оверлея`.

### Task 11: Режим раскладки

**Files:**
- Modify: `main.js` (`overlay:editMode` — показать окно на 30 секунд принудительно, `setIgnoreMouseEvents(false)`, `overlay:layoutSave`, возврат состояния)
- Modify: `ui/panel.html` (кнопка «Разложить оверлей» на вкладке «В игре»)
- Modify: `ui/ingame.js` + `ingame.css` (перетаскивание виджетов внутри окна, Esc, сохранение на `pointerup`)

**Interfaces:**
- Consumes: `clampWidget`, `upsertWidget` (Task 9), `overlay:layoutSave`.
- Produces: `overlay:editMode(true|false)` → `{ ok, until }`; в окне `window.overlayEdit = true` включает `pointerdown` на `.widget`.

- [ ] **Step 1:** В main: `editMode` запоминает `prevVisible = ingameWin.isVisible()`, показывает окно, ставит таймер 30 с, по истечении возвращает видимость и клики-сквозность.
- [ ] **Step 2:** В окне: `pointerdown` на виджете — `setPointerCapture`, `pointermove` двигает с клампом, `pointerup` шлёт `overlay:layoutSave`.
- [ ] **Step 3:** Проверить: включить раскладку вне матча, подвинуть таймеры, Esc, перезапуск — позиции сохранены.
- [ ] **Step 4:** Commit: `feat: режим раскладки оверлея`.

---

## Phase 4. Плагины

### Task 12: Разбор ссылки и манифеста (чистые функции)

**Files:**
- Create: `src/plugins.js`
- Test: `test/plugins.test.js`

**Interfaces:**
- Produces:
  - `parseGithubUrl(input: string): { owner, repo, branch?, subdir? } | null` — понимает `o/r`, `https://github.com/o/r`, трейлинг `/`, `.git`, `/tree/<branch>[/<subdir>]`.
  - `validateManifest(raw, dirFiles: string[]): { ok: true, manifest } | { ok: false, error }` — `id` `/^[a-z0-9-]{2,32}$/`, `api === 1`, `rail`/`overlay` массивы, каждый `entry` — относительный путь без `..` и без абсолютного, файл существует в `dirFiles`.
  - `resolvePluginRoot(files: string[]): string | null` — корень с `plugin.json` (корень, единственная подпапка, либо заданная `subdir`).

- [ ] **Step 1:** Тесты: ссылки (`o/r`, `/tree/main/plugins/nord`, `.git`, трейлинг слэш), манифест с `entry: "../../secret"` → ошибка, `id: "NORD"` → ошибка, отсутствующий entry-файл → ошибка.
- [ ] **Step 2:** Красное → реализовать → зелёное.
- [ ] **Step 3:** Commit: `feat: разбор GitHub-ссылок и манифестов`.

### Task 13: Скан установленных плагинов

**Files:**
- Modify: `src/plugins.js` (`scanPlugins(dir): InstalledPlugin[]`)
- Test: `test/plugins.test.js` (дополнить)

**Interfaces:**
- Produces: `scanPlugins(dir)` → `[{ id, manifest, dir, broken?: string }]`; `mergePluginConfig(scanned, cfg)` → конфиг, где новые получают `enabled: true`, удалённые выпадают, битые помечаются.

- [ ] **Step 1:** Тест на временной папке: валидный плагин + папка без манифеста + битый JSON.
- [ ] **Step 2:** Реализовать, зелёное.
- [ ] **Step 3:** В `main.js` на старте: `appConfig.plugins = mergePluginConfig(scanPlugins(pluginsDir), appConfig.plugins)`, `saveConfig()`.
- [ ] **Step 4:** Commit: `feat: скан папки плагинов`.

### Task 14: Установка, обновление, удаление

**Files:**
- Modify: `main.js` (`plugins:list|install|update|remove|toggle|openFolder`)
- Create: `src/plugin-install.js` (скачивание zip, распаковка, копирование)
- Test: `test/plugin-install.test.js`

**Interfaces:**
- Consumes: `parseGithubUrl`, `validateManifest`, `resolvePluginRoot`, `scanPlugins`.
- Produces: `installPlugin({ url, rootDir, tmpDir, fetchFn }): Promise<{ ok, id } | { ok:false, error }>`; `downloadZip(url, dest, fetchImpl)`; `extractZip(zipPath, dest)` через `Expand-Archive`; `zipTopDir(entries: string[]): string | null` — единственная корневая папка архива; лимиты: архив ≤ 30 МБ, файл ≤ 5 МБ.

- [ ] **Step 1:** Тест разбора zip-имён и целевого пути (`zipTopDir`), лимита размера, отказа при `entry` вне папки.
- [ ] **Step 2:** Реализовать `plugin-install.js`; `fetchImpl` инжектится ради тестов.
- [ ] **Step 3:** IPC: `plugins:install` скачивает в `%TEMP%\stellaria-plugin-<id>`, распаковывает, валидирует, копирует в `plugins/<id>`, пишет `config.plugins[id] = { source, version, branch, subdir, enabled: true }`.
- [ ] **Step 4:** Проверить на реальном репозитории с `plugin.json` в подпапке.
- [ ] **Step 5:** Commit: `feat: установка плагинов из GitHub`.

### Task 15: Модалка «Плагины»

**Files:**
- Modify: `ui/panel.html` (кнопка `#btnPlugins` в шапке, модалка `#pluginsModal`)
- Modify: `ui/panel.js` (`openPlugins`, список, установка, обновление, удаление, переключатель, окно доверия)
- Modify: `ui/i18n.js`
- Modify: `ui/panel.css`

**Interfaces:**
- Consumes: IPC из Task 14.
- Produces: `renderPlugins(list)`; установка через форму с чекбоксом «я доверяю этому репозиторию» (без него кнопка `disabled`).

- [ ] **Step 1:** Разметка: список карточек (имя, версия, источник, тумблер, «Обновить», «Удалить»), поле ссылки, кнопка установки, «Открыть папку», блок с предупреждением про iframe-песочницу.
- [ ] **Step 2:** Обработчики вызывают IPC и перерисовывают список; ошибки — текстом в модалке.
- [ ] **Step 3:** Проверить: поставить, выключить (карточка исчезает из рельса), включить, обновить, удалить.
- [ ] **Step 4:** Commit: `feat: страница плагинов`.

### Task 16: Виджеты плагинов в iframe

**Files:**
- Modify: `ui/panel.js` (`railCardPlugin`), `ui/ingame.js` (`overlayWidgetPlugin`)
- Modify: `ui/panel.html` / `ui/ingame.html` (контейнеры)
- Modify: `main.js` (раздача файлов плагина: `plugin-file://<id>/<path>` через `protocol.handle`, отказ при выходе за папку; проброс `state` в окна)

**Interfaces:**
- Consumes: `manifest.rail[]`, `manifest.overlay[]` (Task 12), `state` из основного окна.
- Produces: `<iframe sandbox="allow-scripts" src="plugin-file://nord/rail/notes.html">`; сообщения `postMessage({ type: 'state', state })` внутрь, от плагина — ничего, кроме `console`.

- [ ] **Step 1:** `protocol.handle('plugin-file', ...)`: id → папка плагина, нормализация пути, 403 при `..`.
- [ ] **Step 2:** В рельсе и оверлее рисовать iframe с `h` из манифеста (рельс) и координатами из раскладки (оверлей).
- [ ] **Step 3:** Пробрасывать `state` через `contentWindow.postMessage` при каждом обновлении.
- [ ] **Step 4:** Проверить: тестовый плагин показывает таймер и текст, песочница не даёт ему `window.require` (проверить в консоли iframe).
- [ ] **Step 5:** Commit: `feat: виджеты плагинов в песочнице`.

### Task 17: Документация и локализация

**Files:**
- Create: `docs/PLUGINS.md` (формат `plugin.json`, как поставить, что доступно, чего нет)
- Create: `examples/plugin-hello/` (`plugin.json`, `rail/hello.html`, `overlay/hello.html`)
- Modify: `README.md` (раздел «Плагины и темы»)
- Modify: `ui/i18n.js` (все новые ключи в четырёх языках)

**Interfaces:**
- Produces: пример плагина, который можно поставить прямо из папки и проверить Task 16.

- [ ] **Step 1:** Написать `docs/PLUGINS.md`: манифест, ограничения песочницы, лимиты, установка по ссылке и вручную.
- [ ] **Step 2:** Собрать `examples/plugin-hello` (минимальный: одна карточка в рельсе и один виджет оверлея).
- [ ] **Step 3:** Пройтись по всем новым строкам, вынести в `ui/i18n.js` на четыре языка, проверить переключением языка.
- [ ] **Step 4:** `npm test`, `node --check` по изменённым файлам, запуск приложения.
- [ ] **Step 5:** Commit: `docs: плагины и темы`.

---

## Проверка перед сдачей

- `npm test` — все тесты зелёные.
- Тема создаётся, применяется, переживает перезапуск, удаляется.
- Рельс таскается и сохраняет порядок; удалённый плагин не ломает рендер.
- Оверлей раскладывается мышью, позиции переживают перезапуск, старый конфиг не теряет таймеры.
- Плагин ставится по ссылке, его виджеты рисуются, обновляются и удаляются; выключение убирает их из рельса.
- В песочнице плагина нет `require`, `process`, `fs`; `entry` не выходит за папку.
