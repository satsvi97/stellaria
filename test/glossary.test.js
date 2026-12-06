const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');

const data = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'data', 'glossary.json'), 'utf8'));
const terms = data.terms;
const ids = new Set(terms.map((t) => t.id));
const CATEGORIES = ['основы', 'лейн', 'макро', 'команда', 'статы и предметы', 'сленг', 'психология'];

test('словарь: не меньше 200 терминов с уникальными id', () => {
  assert.ok(terms.length >= 200);
  assert.equal(ids.size, terms.length);
});

test('словарь: у каждого термина заполнены поля', () => {
  for (const t of terms) {
    assert.match(t.id, /^[a-z0-9-]+$/, t.id);
    assert.ok(t.term && t.term.length > 1, t.id);
    assert.ok(t.short && t.short.length > 5, t.id);
    assert.ok(t.text && t.text.length > 20, t.id);
    assert.ok(t.example && t.example.length > 10, t.id);
    assert.ok(Array.isArray(t.aliases), t.id);
    assert.ok(CATEGORIES.includes(t.category), `${t.id}: ${t.category}`);
  }
});

test('словарь: related ссылается только на существующие термины', () => {
  for (const t of terms) {
    for (const r of t.related || []) assert.ok(ids.has(r), `${t.id} -> ${r}`);
  }
});

test('словарь: есть базовые термины для новичка', () => {
  for (const id of ['tilt', 'adc', 'baron', 'cc', 'otp']) assert.ok(ids.has(id), id);
});
