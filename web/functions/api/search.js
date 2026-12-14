// Aggregate song / artist search over publicly callable sources only.
// No cookies, no unofficial platform APIs, no scraping, no audio extraction.
//  - Apple iTunes Search API (public, no key): metadata + cover + official embed/preview
//  - Deezer public API (no key): metadata + cover + 30s preview
//  - MusicBrainz (open): metadata only, no audio
//  - Internet Archive advancedsearch (public): official embed player
// Bilibili's search API answers 412 without cookies, and NetEase/QQ/Kugou/Kuwo/Qishui
// have no confirmed official public search API, so those are "search on the platform"
// links in the UI, never proxied here.

const UA = 'SmallMusicLibrary/0.2 ( https://small-music-library.pages.dev )';

async function fetchJSON(url, ms = 6000) {
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), ms);
  try {
    const r = await fetch(url, {
      headers: { 'User-Agent': UA, 'Accept': 'application/json' },
      signal: ctl.signal,
    });
    if (!r.ok) throw new Error('HTTP ' + r.status);
    return await r.json();
  } finally { clearTimeout(t); }
}

async function fetchJSONRetry(url, ms) {
  try { return await fetchJSON(url, ms); }
  catch (e) {
    // iTunes / MusicBrainz rate-limit shared egress IPs in bursts; one short retry.
    if (!/HTTP (429|503)/.test(String(e && e.message))) throw e;
    await new Promise(r => setTimeout(r, 900));
    return fetchJSON(url, ms);
  }
}

async function deezer(q) {
  const u = 'https://api.deezer.com/search?' + new URLSearchParams({ q, limit: '10' });
  const d = await fetchJSONRetry(u);
  return (d.data || []).map(r => ({
    platform: 'deezer', label: 'Deezer', sourceId: String(r.id),
    title: r.title, artist: (r.artist && r.artist.name) || '',
    album: (r.album && r.album.title) || '', duration: r.duration || null,
    cover: (r.album && (r.album.cover_medium || r.album.cover)) || null,
    url: r.link || '', embedUrl: null, audioUrl: r.preview || null,
    playable: !!r.preview, note: 'Deezer 官方 30 秒试听'
  }));
}

async function archive(q) {
  const esc = q.replace(/["()[\]{}^~*?:\\/]/g, ' ');
  const p = new URLSearchParams({
    q: `mediatype:audio AND (title:(${esc}) OR creator:(${esc}))`,
    rows: '8', page: '1', output: 'json'
  });
  for (const f of ['identifier', 'title', 'creator', 'licenseurl']) p.append('fl[]', f);
  p.append('sort[]', 'downloads desc');
  const d = await fetchJSONRetry('https://archive.org/advancedsearch.php?' + p, 8000);
  return (((d.response || {}).docs) || []).filter(r => r.identifier).map(r => ({
    platform: 'archive', label: 'Internet Archive', sourceId: r.identifier,
    title: Array.isArray(r.title) ? r.title[0] : (r.title || r.identifier),
    artist: Array.isArray(r.creator) ? r.creator.join(' / ') : (r.creator || ''),
    album: '', duration: null,
    cover: 'https://archive.org/services/img/' + encodeURIComponent(r.identifier),
    url: 'https://archive.org/details/' + encodeURIComponent(r.identifier),
    embedUrl: 'https://archive.org/embed/' + encodeURIComponent(r.identifier) + '?autoplay=1',
    audioUrl: null, playable: true,
    note: '官方嵌入播放器' + (r.licenseurl ? '；条目带许可证标注' : '；许可证未标注，只在线听')
  }));
}

// Apple and MusicBrainz allow CORS and rate-limit shared Cloudflare egress IPs
// (429/503 in production tests), so the browser calls them directly with the
// user's own IP. This Function only proxies the no-CORS / heavy sources.
const SOURCES = [
  ['deezer', 'Deezer', deezer],
  ['archive', 'Internet Archive', archive]
];

export async function onRequestGet({ request }) {
  const q = (new URL(request.url).searchParams.get('q') || '').trim().slice(0, 80);
  const json = (obj, status = 200) => new Response(JSON.stringify(obj), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'public, max-age=300' }
  });
  if (!q) return json({ error: 'missing q' }, 400);
  const settled = await Promise.allSettled(SOURCES.map(([, , fn]) => fn(q)));
  const groups = SOURCES.map(([id, label], i) => {
    const s = settled[i];
    return s.status === 'fulfilled'
      ? { id, label, ok: true, results: s.value }
      : { id, label, ok: false, error: String((s.reason && s.reason.message) || s.reason || 'failed').slice(0, 120), results: [] };
  });
  return json({ q, groups });
}
