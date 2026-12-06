const test = require('node:test');
const assert = require('node:assert');
const { escapeHtml } = require('../ui/i18n');

// Имя темы приходит из JSON, который можно прислать друг другу: в разметку только экранированным.
test('escapeHtml обезвреживает имя темы с тегом', () => {
  const evil = '<img src=x onerror=alert(1)>';
  const out = escapeHtml(evil);
  assert.strictEqual(out, '&lt;img src=x onerror=alert(1)&gt;');
  assert.ok(!out.includes('<'));
  assert.ok(!out.includes('>'));
});

test('escapeHtml закрывает кавычки, амперсанд и пустые значения', () => {
  assert.strictEqual(escapeHtml(`" onmouseover='x'&`), '&quot; onmouseover=&#39;x&#39;&amp;');
  assert.strictEqual(escapeHtml(undefined), '');
  assert.strictEqual(escapeHtml(null), '');
  assert.strictEqual(escapeHtml('Ночь'), 'Ночь');
});
