const test = require('node:test');
const assert = require('node:assert');
const { normalizeGuides, guidesFor } = require('../src/guides');

const valid = {
  id: 'akali-mid-1',
  champion: 'Akali',
  role: 'middle',
  topic: 'positioning',
  title: 'Как играть Акали в миде',
  author: 'Канал',
  channelUrl: 'https://www.youtube.com/@channel',
  videoId: 'dQw4w9WgXcQ',
  summary: 'Коротко о видео.',
};

test('normalizeGuides сохраняет валидный гайд', () => {
  const out = normalizeGuides({ guides: [valid] });
  assert.equal(out.length, 1);
  assert.equal(out[0].champion, 'Akali');
  assert.equal(out[0].videoId, 'dQw4w9WgXcQ');
});

test('normalizeGuides отбрасывает плохой videoId и пустые поля', () => {
  const out = normalizeGuides([
    { ...valid, videoId: 'dQw4w9WgXcQ<script>' },
    { ...valid, videoId: 'short' },
    { ...valid, title: '' },
    null,
  ]);
  assert.deepEqual(out, []);
});

test('normalizeGuides заменяет не-youtube ссылку канала', () => {
  const out = normalizeGuides([{ ...valid, channelUrl: 'javascript:alert(1)' }]);
  assert.equal(out[0].channelUrl, 'https://www.youtube.com');
});

test('normalizeGuides переживает мусорный payload', () => {
  assert.deepEqual(normalizeGuides(null), []);
  assert.deepEqual(normalizeGuides({ guides: 'x' }), []);
  assert.deepEqual(normalizeGuides('x'), []);
});

test('normalizeGuides вычищает теги из текста', () => {
  const out = normalizeGuides([{ ...valid, title: 'Акали <b>гайд</b>' }]);
  assert.equal(out[0].title, 'Акали гайд');
});

test('guidesFor фильтрует по чемпиону и ставит нужную роль первой', () => {
  const list = normalizeGuides([
    { ...valid, id: 'top', role: 'top', title: 'Топ' },
    { ...valid, id: 'mid', role: 'middle', title: 'Мид' },
    { ...valid, id: 'other', champion: 'Ahri', title: 'Ари' },
  ]);
  const out = guidesFor(list, 'akali', 'middle');
  assert.deepEqual(out.map((g) => g.id), ['mid', 'top']);
});

test('guidesFor без гайдов возвращает пустой массив', () => {
  assert.deepEqual(guidesFor([], 'Akali', 'middle'), []);
});
