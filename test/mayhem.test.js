const test = require('node:test');
const assert = require('node:assert');
const { mayhemSlug, parseAugmentCards } = require('../src/mayhem');

const html = `
<a href="/augments/bees/" class="x"><img src="/augments/bees.webp" alt="BEES!!!"><div>
<span class="text-tier-s" data-recommendation-rank="rarity">S · #2</span>
<span class="text-tier-s" data-recommendation-rank="overall">Overall S+ · #2</span>
<span>Appearance rate: <b>9.39%</b></span>
</div></a>
<a href="/augments/archmage/" class="x"><img src="/augments/Archmage_mayhem_augment.webp" alt="Archmage"><div>
<span>Appearance rate: <b>8.99%</b></span>
</div></a>
`;

test('mayhem slug maps Data Dragon MonkeyKing to wukong', () => {
  assert.strictEqual(mayhemSlug('MonkeyKing'), 'wukong');
  assert.strictEqual(mayhemSlug('Ashe'), 'ashe');
  assert.strictEqual(mayhemSlug(''), '');
});

test('parseAugmentCards читает тир, редкость и появление', () => {
  const list = parseAugmentCards(html);
  assert.strictEqual(list.length, 2);
  assert.deepStrictEqual(
    { name: list[0].name, tier: list[0].tier, rank: list[0].rank, rarity: list[0].rarity, appearance: list[0].appearance },
    { name: 'BEES!!!', tier: 'S+', rank: 2, rarity: '', appearance: 9.39 }
  );
  assert.strictEqual(list[0].image, 'https://arammayhem.com/augments/bees.webp');
  assert.strictEqual(list[1].tier, '');
  assert.strictEqual(list[1].rank, 0);
});
