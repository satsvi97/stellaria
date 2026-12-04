const PAGE_PREFIX = 'stellaria:';

function buildPagePayload(championName, runes) {
  return {
    name: `${PAGE_PREFIX} ${championName}`,
    primaryStyleId: runes.primaryStyleId,
    subStyleId: runes.subStyleId,
    selectedPerkIds: runes.selectedPerkIds,
  };
}

// В клиенте лимит 25 страниц рун, поэтому свою страницу переиспользуем, а не создаём новую.
function pickPageToUpdate(pages, championName) {
  const list = Array.isArray(pages) ? pages : [];
  const exact = list.find((p) => p.name === `${PAGE_PREFIX} ${championName}`);
  if (exact) return exact;
  return list.find((p) => typeof p.name === 'string' && p.name.startsWith(PAGE_PREFIX)) || null;
}

async function applyRunes(lcu, championName, runes) {
  const pages = await lcu.get('/lol-perks/v1/pages');
  const existing = pickPageToUpdate(pages, championName);
  const payload = buildPagePayload(championName, runes);

  let page;
  if (existing) {
    page = await lcu.put(`/lol-perks/v1/pages/${existing.id}`, payload);
  } else {
    page = await lcu.post('/lol-perks/v1/pages', payload);
  }
  const id = (page && page.id) || (existing && existing.id);
  await lcu.put('/lol-perks/v1/currentpage', id);
  return { pageId: id, created: !existing };
}

module.exports = { pickPageToUpdate, buildPagePayload, applyRunes };
