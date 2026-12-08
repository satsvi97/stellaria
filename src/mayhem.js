const fs = require('node:fs');
const path = require('node:path');
const { httpGet } = require('./stats-source');

const HOST = 'https://arammayhem.com';
const TTL_MS = 6 * 60 * 60 * 1000;

// Data Dragon местами зовёт чемпиона иначе, чем сайт.
function mayhemSlug(championKey) {
  const key = String(championKey || '').trim();
  if (!key) return '';
  if (key === 'MonkeyKing') return 'wukong';
  return key.toLowerCase();
}

function parseAugmentCards(html) {
  const out = [];
  const cards = String(html || '').matchAll(/<a href="\/augments\/([^"/]+)\/"[^>]*>([\s\S]*?)<\/a>/g);
  for (const card of cards) {
    const slug = card[1];
    const body = card[2];
    const name = (body.match(/alt="([^"]+)"/) || body.match(/title="([^"]+)"/) || [])[1];
    if (!name) continue;
    const ranks = [...body.matchAll(/data-recommendation-rank="([^"]+)"[^>]*>([^<]*)</g)];
    const rankText = (kind) => (ranks.find((r) => r[1] === kind) || [])[2] || '';
    // между тиром и номером бывает «·» в разной кодировке/виде
    const overall = rankText('overall').match(/Overall\s+([SABCF]\+?)[^#]*#(\d+)/i);
    const rarityRank = rankText('rarity').match(/([SABCF]\+?)[^#]*#(\d+)/i);
    const rarity = (body.match(/text-rarity-([a-z]+)/i) || [])[1] || '';
    const appearance = (body.match(/Appearance rate:[\s\S]*?([\d.]+)\s*%/) || [])[1];
    const src = (body.match(/<img[^>]+src="([^"]+)"/) || [])[1];
    out.push({
      slug,
      name: name.trim(),
      rarity,
      tier: overall ? overall[1].toUpperCase() : (rarityRank ? rarityRank[1].toUpperCase() : ''),
      rank: overall ? Number(overall[2]) : (rarityRank ? Number(rarityRank[2]) : 0),
      rarityTier: rarityRank ? rarityRank[1].toUpperCase() : '',
      appearance: appearance === undefined ? null : Number(appearance),
      image: src ? (/^https?:/i.test(src) ? src : HOST + src) : '',
    });
  }
  const seen = new Set();
  return out
    .filter((a) => {
      if (seen.has(a.slug)) return false;
      seen.add(a.slug);
      return true;
    })
    .sort((a, b) => (a.rank || 999) - (b.rank || 999));
}

function cacheFile(cacheDir, slug) {
  return path.join(cacheDir, 'mayhem', slug + '.json');
}

async function fetchMayhemAugments(championKey, cacheDir) {
  const slug = mayhemSlug(championKey);
  if (!slug) throw new Error('не выбран чемпион');
  const file = cacheFile(cacheDir, slug);
  try {
    const st = fs.statSync(file);
    if (Date.now() - st.mtimeMs < TTL_MS) return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch {}

  const url = `${HOST}/build/${encodeURIComponent(slug)}/`;
  const html = await httpGet(url);
  const augments = parseAugmentCards(html);
  if (!augments.length) throw new Error('на странице чемпиона нет аугментов');

  const result = {
    ok: true,
    championKey,
    slug,
    source: 'arammayhem.com',
    sourceUrl: url,
    attribution: 'Data: arammayhem.com (CC BY 4.0)',
    updatedAt: new Date().toISOString(),
    augments,
  };
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, JSON.stringify(result, null, 2), 'utf8');
  return result;
}

module.exports = { mayhemSlug, parseAugmentCards, fetchMayhemAugments };
