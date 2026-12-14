import { resolveUrl } from './_resolve-core.js';

const json = (obj, status = 200) => new Response(JSON.stringify(obj), {
  status,
  headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'private, max-age=300' }
});

export async function onRequestPost({ request }) {
  let body;
  try { body = await request.json(); } catch { return json({ ok: false, error: 'bad_json' }, 400); }
  const url = String(body && body.url || '').trim();
  if (!url || url.length > 2048) return json({ ok: false, error: 'missing_or_long_url' }, 400);
  const r = await resolveUrl(url);
  return json(r, r.ok ? 200 : (r.error === 'unsupported_or_unsafe_url' ? 400 : 200));
}

export async function onRequestGet({ request }) {
  const url = (new URL(request.url).searchParams.get('url') || '').trim();
  if (!url || url.length > 2048) return json({ ok: false, error: 'missing_or_long_url' }, 400);
  const r = await resolveUrl(url);
  return json(r, r.ok ? 200 : (r.error === 'unsupported_or_unsafe_url' ? 400 : 200));
}
