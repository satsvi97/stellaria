const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');

const data = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'data', 'tactics-details.json'), 'utf8'));
const champs = data.champions;

test('подробные тактики: 25 чемпионов', () => {
  assert.equal(Object.keys(champs).length, 25);
});

test('тактики: заполнены обязательные разделы', () => {
  for (const [name, d] of Object.entries(champs)) {
    assert.ok(d.summary && d.summary.length > 30, name);
    assert.ok(d.lane && d.lane.length > 80, name);
    assert.ok(d.teamfight && d.teamfight.length > 60, name);
    assert.ok(Array.isArray(d.strengths) && d.strengths.length >= 3, name);
    assert.ok(Array.isArray(d.weaknesses) && d.weaknesses.length >= 3, name);
    assert.ok(Array.isArray(d.tips) && d.tips.length >= 4, name);
  }
});

test('тактика против Люксы упоминает Q и союзников', () => {
  const lux = champs['Люкс'];
  const all = JSON.stringify(lux).toLowerCase();
  assert.ok(all.includes('q'));
  assert.ok(all.includes('союзник'));
});
