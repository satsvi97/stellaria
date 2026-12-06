const VIDEO_ID = /^[A-Za-z0-9_-]{11}$/;
const YOUTUBE_URL = /^https?:\/\/(www\.)?(youtube\.com|youtu\.be)\//i;

function clean(value, max) {
  return String(value == null ? '' : value)
    .replace(/<[^>]*>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, max);
}

function normalizeGuide(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const videoId = String(raw.videoId || '');
  if (!VIDEO_ID.test(videoId)) return null;
  const champion = clean(raw.champion, 60);
  const title = clean(raw.title, 160);
  if (!champion || !title) return null;
  const channelUrl = String(raw.channelUrl || '');
  return {
    id: clean(raw.id, 80) || videoId,
    champion,
    role: clean(raw.role, 20).toLowerCase(),
    topic: clean(raw.topic, 30),
    title,
    author: clean(raw.author, 80),
    channelUrl: YOUTUBE_URL.test(channelUrl) ? channelUrl : 'https://www.youtube.com',
    videoId,
    summary: clean(raw.summary, 300),
  };
}

function normalizeGuides(payload) {
  const list = Array.isArray(payload)
    ? payload
    : payload && Array.isArray(payload.guides) ? payload.guides : [];
  return list.map(normalizeGuide).filter(Boolean);
}

function guidesFor(guides, champion, role) {
  const alias = String(champion || '').toLowerCase();
  return (guides || [])
    .filter((g) => String(g.champion || '').toLowerCase() === alias)
    .sort((a, b) => {
      const roleDelta = (b.role === role) - (a.role === role);
      return roleDelta || a.title.localeCompare(b.title, 'ru');
    });
}

module.exports = { normalizeGuides, guidesFor };
