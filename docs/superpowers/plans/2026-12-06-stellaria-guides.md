# Гайды и видео в вики — план

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Показать в карточке чемпиона курируемые видео-гайды с встроенным YouTube-плеером и авторством.

**Architecture:** Данные — JSON (встроенный + удалённый, с кэшем). Валидация и выборка — чистые функции в `src/guides.js`, IPC `guides:get` в `main.js`. Рендер — в `ui/wiki.js`, стили — `ui/panel.css`. Плеер — iframe `youtube-nocookie` в существующей модалке.

**Tech Stack:** Electron, vanilla JS, node:test.

**Spec:** `docs/superpowers/specs/2026-12-06-stellaria-guides-design.md`

## Global Constraints

- `videoId` — только `[A-Za-z0-9_-]{11}`. Всё остальное отбрасывается.
- Ссылки — только `youtube.com` / `youtu.be`. Текст экранируется.
- Видео не скачиваются, только embed и ссылка на автора.
- Встроенный `data/guides.json` — запасной вариант; удалённый перекрывает его.
- Без аккаунтов, сервера и публикации из приложения (шаг 2 — Discord).

## Review Focus

- Битый удалённый JSON (не массив, пустые поля) — приложение не падает, показывает встроенные гайды.
- Офлайн — блок работает на кэше/встроенном файле, превью не ломает верстку.
- Чужой `videoId` с инъекцией — отбрасывается до попадания в HTML.
- Чемпион без гайдов — секция скрыта, а не пустая рамка.
- Роль без гайдов, но с гайдами для другой роли — показываем все с фильтром по роли.

---

### Task 1: Валидация и выборка гайдов

**Files:**
- Create: `src/guides.js`
- Test: `test/guides.test.js`

**Interfaces:**
- Produces: `normalizeGuides(payload) -> Guide[]`, `guidesFor(guides, alias, role) -> Guide[]`
- Guide: `{ id, champion, role, topic, title, author, channelUrl, videoId, summary }`

- [ ] **Step 1: Написать падающий тест**

Проверить: валидный гайд сохраняется; `videoId` с `<script>` отбрасывается; не-youtube `channelUrl` заменяется на `https://www.youtube.com`; `guidesFor('Akali','middle')` возвращает только её и сортирует по `role` совпадению.

- [ ] **Step 2: Запустить тест — падает**

Run: `node --test test/guides.test.js`
Expected: FAIL `normalizeGuides is not a function`

- [ ] **Step 3: Реализовать `src/guides.js`**

`normalizeGuides` принимает `{ guides: [...] }` или массив, отбрасывает невалидное, обрезает строки до 300 символов. `guidesFor` фильтрует по `champion` (case-insensitive) и сортирует: сначала `role === role`, потом остальные.

- [ ] **Step 4: Тест зелёный**

Run: `node --test test/guides.test.js`
Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add src/guides.js test/guides.test.js
git commit -m "feat(guides): валидация и выборка гайдов"
```

### Task 2: Загрузка с кэшем и IPC

**Files:**
- Create: `data/guides.json`
- Modify: `main.js` (рядом с другими IPC)
- Test: `test/guides.test.js` (дополнить `normalizeGuides` битым JSON)

**Interfaces:**
- Produces: IPC `guides:get` → `{ ok, guides, source: 'remote'|'cache'|'bundled' }`
- Uses: `normalizeGuides` из Task 1.

- [ ] **Step 1: Тест на битый payload**

`normalizeGuides(null)`, `normalizeGuides({guides:'x'})` → `[]`.

- [ ] **Step 2: Реализовать загрузчик**

`main.js`: `guides:get` читает `userData/guides-cache.json` (TTL 6 ч), иначе `https://raw.githubusercontent.com/satsvi97/stellaria-guides/main/guides.json`, при ошибке — `data/guides.json` через `fs`. Результат прогоняется через `normalizeGuides`. Кэш пишется только при успехе.

- [ ] **Step 3: Встроенный `data/guides.json`**

Пустой каркас `{ "updatedAt": "...", "guides": [] }` — наполним отдельно.

- [ ] **Step 4: Тесты и ручная проверка**

Run: `node --test test/guides.test.js` — PASS. Запустить приложение, вызвать вики — ошибок в консоли нет.

- [ ] **Step 5: Commit**

```bash
git add main.js data/guides.json test/guides.test.js
git commit -m "feat(guides): загрузка, кэш и IPC"
```

### Task 3: Секция в карточке чемпиона

**Files:**
- Modify: `ui/wiki.js`
- Modify: `ui/panel.css`

**Interfaces:**
- Uses: `ipcRenderer.invoke('guides:get')`, `guidesFor`.
- Produces: DOM `.wiki-guides` в `#wikiDetail`.

- [ ] **Step 1: Загрузка и рендер**

В `wikiChampion` после способностей: `loadGuides(alias)` → если пусто, ничего; иначе заголовок «Гайды и видео», чипы ролей (если есть), сетка карточек (превью `i.ytimg.com/vi/<id>/hqdefault.jpg`, заголовок, канал, тема).

- [ ] **Step 2: Плеер**

Клик по карточке открывает модалку с iframe `https://www.youtube-nocookie.com/embed/<id>?autoplay=1&rel=0`, кнопка «Открыть на YouTube», закрытие по фону/Esc. Переиспользовать `wikiCloseVideoModal` (научить её чистить iframe).

- [ ] **Step 3: Стили**

Карточки в токенах вики, 16:9 превью, hover-подсветка, адаптив: 3 колонки → 2 → 1.

- [ ] **Step 4: Проверка**

`node --check ui/wiki.js`; превью в браузере на тестовом JSON; чемпион без гайдов — секции нет.

- [ ] **Step 5: Commit**

```bash
git add ui/wiki.js ui/panel.css
git commit -m "feat(guides): секция гайдов и встроенный плеер"
```

### Task 4: Репозиторий `stellaria-guides` и наполнение

**Files:**
- Create (GitHub): `satsvi97/stellaria-guides` с `guides.json`

- [ ] **Step 1:** Создать публичный репозиторий с README (как присылать гайды) и `guides.json`.
- [ ] **Step 2:** Добавить 3–5 проверенных видео по Акали/Ари/Амбессе (title, channel, videoId, summary), проверить, что превью открывается.
- [ ] **Step 3:** Проверить в приложении: удалённый источник перекрывает встроенный, кэш обновляется.

### Task 5: Проверка и релиз

- [ ] `npm test` — зелёный.
- [ ] Пройтись по чек-листу Review Focus.
- [ ] Обновить релиз (сборка + ассет) после подтверждения.
