// Разовый спайк: проверяет, что клиент принимает запись рун и наборов предметов.
// Запуск: node scripts/spike-write.js
const { LcuClient } = require('../src/lcu');

const lockPath = 'H:\\Game\\Riot Games\\League of Legends\\lockfile';
const lcu = new LcuClient(lockPath);

const page = {
  name: 'stellaria: test',
  primaryStyleId: 8000,
  subStyleId: 8400,
  selectedPerkIds: [8008, 9111, 9104, 8017, 8473, 8451, 5005, 5008, 5011],
};

async function spikeRunes() {
  const created = await lcu.post('/lol-perks/v1/pages', page);
  console.log('runes POST ok, id =', created && created.id);
  const updated = await lcu.put('/lol-perks/v1/pages/' + created.id, { ...page, name: 'stellaria: test 2' });
  console.log('runes PUT ok, name =', updated && updated.name);
  await lcu.del('/lol-perks/v1/pages/' + created.id);
  console.log('runes DELETE ok');
}

async function spikeItemSets() {
  const summoner = await lcu.get('/lol-summoner/v1/current-summoner');
  const path = '/lol-item-sets/v1/item-sets/' + summoner.summonerId + '/sets';
  const before = await lcu.get(path);
  const original = (before && before.itemSets) || [];
  const testSet = {
    title: 'stellaria: test',
    type: 'custom',
    map: 'any',
    mode: 'any',
    associatedChampions: [18],
    associatedMaps: [11],
    blocks: [{ type: 'Старт', items: [{ id: '1055', count: 1 }] }],
  };
  const posted = await lcu.post(path, testSet);
  console.log('item sets POST ok, sets =', posted && posted.itemSets && posted.itemSets.length);
  const restored = await lcu.put(path, original);
  console.log('item sets PUT (restore) ok, sets =', restored && restored.itemSets && restored.itemSets.length);
}

(async () => {
  try {
    await spikeRunes();
  } catch (e) {
    console.log('runes FAILED:', e.message);
  }
  try {
    await spikeItemSets();
  } catch (e) {
    console.log('item sets FAILED:', e.message);
  }
})();
