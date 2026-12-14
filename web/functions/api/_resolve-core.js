// Public short-link expansion for links the user pastes or shares.
// Only allowlisted music hosts, only HTTP redirects, no cookies, no platform
// search APIs, no audio; public page meta only for title/artist/cover. Every redirect hop is re-checked.
export const ALLOWED = [
  'b23.tv', 'bilibili.com',
  '163cn.tv', 'music.163.com',
  'youtu.be', 'youtube.com', 'youtube-nocookie.com',
  'open.spotify.com', 'spotify.link',
  'music.apple.com', 'apple.co',
  'soundcloud.com',
  'y.qq.com', 'kugou.com', 'kuwo.cn', 'douyin.com'
];
const UA = 'Mozilla/5.0 (compatible; SmallMusicLibrary/0.4; +https://small-music-library.pages.dev/)';

export function allowedUrl(raw) {
  let u;
  try { u = new URL(String(raw || '')); } catch { return null; }
  if (!['http:', 'https:'].includes(u.protocol)) return null;
  if (u.username || u.password || u.port) return null;
  const h = u.hostname.toLowerCase().replace(/\.$/, '');
  if (!ALLOWED.some(d => h === d || h.endsWith('.' + d))) return null;
  u.hostname = h;
  u.hash = u.hash || '';
  return u;
}

async function timed(fetchImpl, url, init, ms = 5000) {
  const c = new AbortController();
  const t = setTimeout(() => c.abort(), ms);
  try { return await fetchImpl(url, { ...init, signal: c.signal }); }
  finally { clearTimeout(t); }
}
async function discard(r) { try { if (r.body) await r.body.cancel(); } catch {} }

async function hop(fetchImpl, url) {
  const base = { redirect: 'manual', headers: { 'User-Agent': UA, 'Accept': '*/*' } };
  let r = await timed(fetchImpl, url, { ...base, method: 'HEAD' });
  // Some shorteners do not implement HEAD (b23.tv answers 200 without a
  // Location). For known short hosts, fall back to a normal GET and read only
  // headers. A block (403/412/429) is never retried.
  const shortHost = ['b23.tv','163cn.tv','spotify.link','apple.co','on.soundcloud.com','youtu.be'].includes(new URL(url).hostname);
  if ([405, 500, 501].includes(r.status) || (shortHost && r.status === 200 && !r.headers.get('location'))) {
    await discard(r);
    r = await timed(fetchImpl, url, { ...base, method: 'GET', headers: base.headers });
  }
  const out = { status: r.status, location: r.headers.get('location') };
  // Some shorteners serve a tiny public interstitial instead of an HTTP
  // redirect. Read at most 64 KB and take only its declared destination:
  // meta refresh, canonical, og:url, or a literal location assignment.
  if (!out.location && out.status === 200 &&
      ['b23.tv','163cn.tv','spotify.link','apple.co','on.soundcloud.com'].includes(new URL(url).hostname)) {
    try {
      const html = (await r.text()).slice(0, 65536);
      const unesc = x => x && x.replace(/&amp;/g, '&').replace(/\\\//g, '/');
      out.location = unesc(
        (html.match(/<meta[^>]+http-equiv=["']?refresh["']?[^>]+content=["'][^"']*url=([^"']+)/i) || [])[1] ||
        (html.match(/<link[^>]+rel=["']?canonical["']?[^>]+href=["']([^"']+)/i) || [])[1] ||
        (html.match(/<meta[^>]+property=["']?og:url["']?[^>]+content=["']([^"']+)/i) || [])[1] ||
        (html.match(/location\.(?:href|replace)\s*(?:=|\()\s*["']([^"']+)/i) || [])[1] ||
        (html.match(/https:\/\/(?:www\.)?bilibili\.com\/video\/BV[0-9A-Za-z]{10}[^\s"'<>]*/) || [])[0] ||
        (html.match(/https:\/\/music\.163\.com\/[^\s"'<>]*song[^\s"'<>]*/) || [])[0]);
      if (out.location) out.status = 302;
    } catch {}
    return out;
  }
  await discard(r);
  return out;
}

async function oembed(fetchImpl, finalUrl) {
  const h = new URL(finalUrl).hostname;
  let endpoint = null;
  if (h === 'youtu.be' || h.endsWith('youtube.com'))
    endpoint = 'https://www.youtube.com/oembed?format=json&url=' + encodeURIComponent(finalUrl);
  else if (h === 'open.spotify.com')
    endpoint = 'https://open.spotify.com/oembed?url=' + encodeURIComponent(finalUrl);
  else if (h === 'soundcloud.com' || h.endsWith('.soundcloud.com'))
    endpoint = 'https://soundcloud.com/oembed?format=json&url=' + encodeURIComponent(finalUrl);
  if (!endpoint) return {};
  try {
    const r = await timed(fetchImpl, endpoint, { headers: { 'User-Agent': UA, Accept: 'application/json' } }, 4000);
    if (!r.ok) { await discard(r); return {}; }
    const text = (await r.text()).slice(0, 65536);
    const d = JSON.parse(text);
    return {
      title: typeof d.title === 'string' ? d.title.slice(0, 160) : '',
      author: typeof d.author_name === 'string' ? d.author_name.slice(0, 100) : ''
    };
  } catch { return {}; }
}

const decodeHtml = x => String(x||'').replace(/&amp;/g,'&').replace(/&quot;/g,'"')
  .replace(/&#0?39;/g,"'").replace(/&lt;/g,'<').replace(/&gt;/g,'>').replace(/\s+/g,' ').trim();
export function parsePageMeta(html, host) {
  // QQ's public ryqq_v2 song page server-renders schema.org MusicRecording
  // (name / byArtist / inAlbum / image); the old ryqq SPA shell has empty meta.
  for (const b of html.matchAll(/<script[^>]+application\/ld\+json[^>]*>([\s\S]*?)<\/script>/gi)) {
    try {
      const d = JSON.parse(b[1]);
      const nodes = d['@graph'] || [d];
      const rec = nodes.find(x => x && x['@type'] === 'MusicRecording' && x.name);
      if (rec) return {
        title: String(rec.name).slice(0,160),
        author: (Array.isArray(rec.byArtist) ? rec.byArtist : [rec.byArtist])
          .filter(Boolean).map(x => x.name || x).join(' / ').slice(0,100),
        album: String((rec.inAlbum && rec.inAlbum.name) || '').slice(0,160),
        cover: /^https:\/\//.test(rec.image || '') ? rec.image : null
      };
    } catch {}
  }
  const pick = re => decodeHtml((html.match(re)||[])[1]||'');
  const og = k => pick(new RegExp(`<meta[^>]+(?:property|name)=["']?${k}["']?[^>]+content=["']([^"']+)`,'i')) ||
                  pick(new RegExp(`<meta[^>]+content=["']([^"']+)["'][^>]+(?:property|name)=["']?${k}`,'i'));
  let title = og('og:title') || pick(/<title[^>]*>([^<]+)/i);
  let cover = og('og:image'); if (cover && (!/^https:\/\//.test(cover) || /favicon/i.test(cover))) cover='';
  let author='';
  let m;
  if ((m=title.match(/^(.+?)_歌词_(.+?)的歌曲/))) { title=m[1]; author=m[2]; }
  else if ((m=title.match(/^(.+?)_(.+?)_(?:高音质|在线试听|歌词)/))) { title=m[1]; author=m[2]; }
  else if ((m=title.match(/^(.+?)\s*[-_]\s*(.+?)\s*[-_]\s*(?:QQ音乐|酷我|酷狗|汽水)/))) { title=m[1]; author=m[2]; }
  else title = title.replace(/\s*[-_|]\s*(QQ音乐|酷狗音乐|酷我音乐|汽水音乐).*$/,'').trim();
  if (/^(QQ音乐|酷狗|酷我|汽水|抖音)/.test(title)) title='';
  return { title:title.slice(0,160), author:author.slice(0,100), album:'', cover:cover||null };
}
async function pageMeta(fetchImpl, finalUrl) {
  const h=new URL(finalUrl).hostname;
  if (!['y.qq.com','kugou.com','kuwo.cn','douyin.com'].some(d=>h===d||h.endsWith('.'+d))) return {};
  // Old QQ SPA URLs (ryqq / playsong / song.html) return an empty shell; the
  // canonical public song page is ryqq_v2, which carries og + JSON-LD meta.
  let target = finalUrl;
  if (h === 'y.qq.com' || h.endsWith('.y.qq.com')) {
    const u = new URL(finalUrl);
    const id = u.searchParams.get('songmid') || u.searchParams.get('mid') ||
      (u.pathname.match(/songDetail\/([A-Za-z0-9]+)/) || [])[1] ||
      (u.pathname.match(/\/song\/([A-Za-z0-9]+)(?:\.html)?/) || [])[1];
    if (id) target = 'https://y.qq.com/n/ryqq_v2/songDetail/' + id;
  }
  try {
    const r=await timed(fetchImpl, target, {headers:{'User-Agent':UA,Accept:'text/html'}}, 6000);
    if (!r.ok) { await discard(r); return {}; }
    return parsePageMeta((await r.text()).slice(0,262144), h);
  } catch { return {}; }
}

export async function resolveUrl(raw, fetchImpl = fetch) {
  let current = allowedUrl(raw);
  if (!current) return { ok: false, error: 'unsupported_or_unsafe_url' };
  let hops = 0, status = 0;
  while (hops <= 5) {
    let r;
    try { r = await hop(fetchImpl, current.toString()); }
    catch (e) { return { ok: false, error: 'request_failed', detail: String(e && e.name || 'error').slice(0, 40), hops }; }
    status = r.status;
    if (![301, 302, 303, 307, 308].includes(status) || !r.location) break;
    if (hops === 5) return { ok: false, error: 'too_many_redirects', hops, status };
    const next = allowedUrl(new URL(r.location, current).toString());
    if (next && next.toString() === current.toString()) break;
    if (!next) return { ok: false, error: 'redirect_outside_allowlist', hops, status };
    current = next; hops++;
  }
  if ([403, 412, 429].includes(status))
    return { ok: false, error: 'platform_blocked', status, hops, finalUrl: current.toString() };
  // A short link that already redirected to a song URL is useful even if the
  // landing SPA answers 404/500 to a server fetch (QQ share links do this).
  if (status >= 400 && hops === 0)
    return { ok: false, error: 'http_' + status, status, hops, finalUrl: current.toString() };
  const meta = { ...(await pageMeta(fetchImpl, current.toString())), ...(await oembed(fetchImpl, current.toString())) };
  return { ok: true, finalUrl: current.toString(), hops, status, ...meta };
}
