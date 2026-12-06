const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');

const file = path.join(__dirname, '..', 'data', 'text-guides.json');
const data = JSON.parse(fs.readFileSync(file, 'utf8'));

test('текстовые гайды: 8 гайдов с уникальными id', () => {
  assert.equal(data.guides.length, 8);
  assert.equal(new Set(data.guides.map((g) => g.id)).size, 8);
});

test('текстовые гайды: у каждого 6+ секций с заголовком и текстом', () => {
  for (const guide of data.guides) {
    assert.ok(guide.champion, guide.id);
    assert.ok(guide.title, guide.id);
    assert.ok(guide.sections.length >= 6, guide.id);
    for (const section of guide.sections) {
      assert.ok(section.h, guide.id);
      assert.ok(section.p && section.p.length > 40, guide.id);
    }
  }
});
