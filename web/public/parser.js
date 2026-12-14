// Official-embed link parser. No unofficial APIs, no cookies, no audio extraction.
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.MusicParser = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';
  const hostIs = (h, d) => h === d || h.endsWith('.' + d);
  function parse(input) {
    let text = String(input || '').trim();
    const m = text.match(/https?:\/\/[^\s<>"'，。；）)]+/i);
    if (m) text = m[0];
    // Bare Bilibili BV id
    if (/^BV[0-9A-Za-z]{10}$/.test(text)) text = 'https://www.bilibili.com/video/' + text;
    let u;
    try { u = new URL(text); } catch { return null; }
    if (!/^https?:$/.test(u.protocol)) return null;
    const h = u.hostname.toLowerCase(), path = decodeURIComponent(u.pathname);
    const q = u.searchParams;
    const make = (platform, label, sourceId, embedUrl, note) => ({
      platform, label, sourceId, url: u.toString(),
      embedUrl: embedUrl || null, playable: !!embedUrl, note: note || ''
    });

    if (hostIs(h, 'bilibili.com') || h === 'b23.tv') {
      const bv = (path.match(/(BV[0-9A-Za-z]{10})/) || [])[1] || q.get('bvid');
      if (bv && /^BV[0-9A-Za-z]{10}$/.test(bv)) {
        const p = Math.max(1, parseInt(q.get('p') || '1', 10) || 1);
        return make('bilibili', 'B站', bv,
          `https://player.bilibili.com/player.html?bvid=${bv}&p=${p}&autoplay=1&danmaku=0`,
          '普通公开视频可完整播放；播完后请手动点下一首');
      }
      return { ...make('bilibili', 'B站', path, null, '短链接正在等待自动展开'), pending: true };
    }
    if (hostIs(h, 'music.163.com') || h === '163cn.tv') {
      // id may be in query, path, or hash route (#/song?id=123)
      let id = q.get('id');
      if (!id) id = (path.match(/\/song\/(\d+)/) || [])[1];
      if (!id) id = (u.hash.match(/[?&]id=(\d+)/) || u.hash.match(/\/song\/(\d+)/) || [])[1];
      if (id && /^\d+$/.test(id)) return make('netease', '网易云', id,
        `https://music.163.com/outchain/player?type=2&id=${id}&auto=1&height=86`,
        '官网外链播放器；版权/VIP 曲目可能拒绝播放');
      return { ...make('netease', '网易云', path, null, '短链接正在等待自动展开'), pending: true };
    }
    if (hostIs(h, 'youtube.com') || h === 'youtu.be' || hostIs(h, 'youtube-nocookie.com')) {
      let id = q.get('v');
      if (!id && h === 'youtu.be') id = path.slice(1).split('/')[0];
      if (!id) id = (path.match(/\/(?:shorts|embed|live)\/([\w-]{6,20})/) || [])[1];
      if (id && /^[\w-]{6,20}$/.test(id)) return make('youtube', h.startsWith('music.') ? 'YouTube Music' : 'YouTube', id,
        `https://www.youtube-nocookie.com/embed/${id}?autoplay=1&rel=0`,
        '允许嵌入的公开视频可完整播放');
      return null;
    }
    if (h === 'music.apple.com' || h === 'embed.music.apple.com') {
      if (/^\/[a-z]{2}\/(album|song|playlist|music-video)\//i.test(path)) {
        const embed = 'https://embed.music.apple.com' + u.pathname + (u.search || '');
        return make('apple', 'Apple Music', path + u.search, embed,
          '未登录通常 30 秒试听；登录后可完整播放');
      }
      return null;
    }
    if (h === 'open.spotify.com') {
      const mm = path.match(/^\/(?:intl-[a-z]+\/)?(track|album|playlist|episode)\/([A-Za-z0-9]+)/);
      if (mm) return make('spotify', 'Spotify', mm[2],
        `https://open.spotify.com/embed/${mm[1]}/${mm[2]}?utm_source=generator`,
        '非 Premium 通常是试听；登录 Premium 后更完整');
      return null;
    }
    if (hostIs(h, 'soundcloud.com')) {
      if (path.split('/').filter(Boolean).length >= 2) return make('soundcloud', 'SoundCloud', path,
        'https://w.soundcloud.com/player/?url=' + encodeURIComponent(u.origin + u.pathname) +
        '&color=%23b03060&auto_play=true&hide_related=true&show_comments=false&show_user=true&show_reposts=false&show_teaser=false',
        '官方 Widget；个别曲目可能禁止嵌入');
      return { ...make('soundcloud', 'SoundCloud', path, null, '短链接正在等待自动展开'), pending: true };
    }
    if (h === 'spotify.link')
      return { ...make('spotify', 'Spotify', path, null, '短链接正在等待自动展开'), pending: true };
    if (h === 'apple.co' || h === 'geo.music.apple.com')
      return { ...make('apple', 'Apple Music', path + u.search, null, '短链接正在等待自动展开'), pending: true };
    if (h === 'on.soundcloud.com' || h === 'm.soundcloud.com')
      return { ...make('soundcloud', 'SoundCloud', path, null, '短链接正在等待自动展开'), pending: true };
    // QQ / Kugou / Kuwo / Qishui: no official embed, but parse the song id so
    // the library can show it and match a playable source by title+artist.
    const cn = (platform,label,id) => id
      ? make(platform,label,String(id),null,'已解析歌曲信息；这家没有官方内嵌播放器，可一键找可播来源')
      : { ...make(platform,label,path+u.search,null,'短链接正在等待自动展开'), pending:true };
    if (hostIs(h,'y.qq.com')) {
      const id = q.get('songmid')||q.get('songid')||q.get('mid')||
        (path.match(/songDetail\/([A-Za-z0-9]+)/)||[])[1]||
        (path.match(/\/song\/([A-Za-z0-9]+)(?:\.html)?/)||[])[1];
      return cn('qq','QQ音乐',id);
    }
    if (hostIs(h,'kugou.com')) {
      const frag = new URLSearchParams(u.hash.replace(/^#\/?/,''));
      const id = q.get('hash')||frag.get('hash')||q.get('encode_album_audio_id')||q.get('album_audio_id')||
        (path.match(/mixsong\/([^/.]+)/)||[])[1]||
        (path.match(/song(?:-\d+)?\/([^/.]+)(?:\.html)?/)||[])[1];
      return cn('kugou','酷狗',id && id!=='song' ? id : null);
    }
    if (hostIs(h,'kuwo.cn')) {
      const id = (path.match(/(?:play_detail|yinyue)\/(\d+)/)||[])[1]||q.get('rid')||q.get('id');
      return cn('kuwo','酷我',id);
    }
    if (hostIs(h,'douyin.com')) {
      const id = (path.match(/(?:qishui\/)?(?:song|track)\/(\d+)/)||[])[1]||q.get('track_id')||q.get('song_id');
      if (id || h==='v.douyin.com' || h.includes('qishui') || path.includes('qishui')) return cn('qishui','汽水音乐',id);
      return null;
    }
    return null;
  }
  // Web Share Target payload: {title, text, url}. Android apps put the link
  // in any of the three fields, often inside share text. We only extract a
  // URL / BV id in the payload. The app may expand an allowlisted short link
  // through /api/resolve (public redirects only, no cookies or search APIs).
  function cleanTitle(raw) {
    let t = String(raw || '')
      .replace(/https?:\/\/[^\s<>"'，。；）)]+/gi, ' ')
      .replace(/\s+/g, ' ').trim();
    // Common Bilibili share shapes: 【标题-哔哩哔哩】 / 标题_哔哩哔哩_bilibili
    t = t.replace(/^[【\[]/, '').replace(/[】\]]$/, '');
    t = t.replace(/[-_]\s*哔哩哔哩\s*[-_]\s*bilibili\s*$/i, '');
    t = t.replace(/[-_·|]\s*(哔哩哔哩|bilibili|Bilibili|网易云音乐|QQ音乐|酷狗音乐|酷我音乐|汽水音乐|YouTube)\s*$/i, '');
    t = t.replace(/^(分享|推荐|快来听|一起来听)[:：]?\s*/, '').trim();
    if (!t || /^BV[0-9A-Za-z]{10}$/.test(t)) return '';
    return t.slice(0, 120);
  }
  function parseShare(share) {
    const s = share || {};
    const title = String(s.title || ''), text = String(s.text || ''), url = String(s.url || '');
    if (!title && !text && !url) return null;
    // Prefer an explicit url, then a URL inside text/title, then a bare BV.
    let p = null;
    for (const candidate of [url, text, title]) {
      if (!candidate) continue;
      p = parse(candidate);
      if (p) break;
      const bv = (candidate.match(/BV[0-9A-Za-z]{10}/) || [])[0];
      if (bv) { p = parse(bv); if (p) break; }
    }
    if (!p) return null;
    // If the shared link is a BV-less short link but the text carries a BV, use it.
    if (p.platform === 'bilibili' && !p.playable) {
      const bv = ((title + ' ' + text).match(/BV[0-9A-Za-z]{10}/) || [])[0];
      if (bv) p = parse(bv) || p;
    }
    if (p.pending) p = { ...p, note: '短链接正在等待自动展开' };
    const raw = (title + ' ' + text).replace(/https?:\/\/[^\s<>\"'，。；）)]+/gi,' ');
    let artist='', song='';
    let mm = raw.match(/分享\s*([^，。《]{1,30}?)的单曲《([^》]+)》/) ||
             raw.match(/(?:^|\s)([^\s，。《]{1,30})《([^》]+)》/);
    if (mm) { artist=mm[1].trim(); song=mm[2].trim(); }
    else if ((mm=raw.match(/^\s*([^-\n]{1,30}?)\s*[-—]\s*([^\n]{1,60})$/)) && ['qq','kugou','kuwo','qishui'].includes(p.platform)) {
      artist=mm[1].trim(); song=mm[2].replace(/\s*(真的很好听|推荐给你们|@.*)$/,'').trim();
    }
    return { ...p, title: song || cleanTitle(title) || cleanTitle(text) || '', artist: artist || p.artist || '' };
  }
  return { parse, parseShare, cleanTitle };
});
