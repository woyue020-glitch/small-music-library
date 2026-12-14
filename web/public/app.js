'use strict';
const $=id=>document.getElementById(id);
const KEY='inori-small-music-library-v1';
let tracks=[]; try{tracks=JSON.parse(localStorage.getItem(KEY)||'[]')}catch{}
let current=-1, objectUrl=null;
const save=()=>localStorage.setItem(KEY,JSON.stringify(tracks));
const uid=()=>Date.now().toString(36)+Math.random().toString(36).slice(2,8);
function msg(t,ok){$('msg').textContent=t;$('msg').className=ok?'ok':'err'}

// IndexedDB for local audio blobs
function db(){return new Promise((res,rej)=>{const r=indexedDB.open('inori-music',1);r.onupgradeneeded=()=>r.result.createObjectStore('files');r.onsuccess=()=>res(r.result);r.onerror=()=>rej(r.error)})}
async function idb(mode,fn){const d=await db();return new Promise((res,rej)=>{const tx=d.transaction('files',mode);const req=fn(tx.objectStore('files'));tx.oncomplete=()=>res(req&&req.result);tx.onerror=()=>rej(tx.error)})}

const genericTitle=t=>!t.title||t.title.startsWith((t.label||'')+' · ');
function openEditor(t,host,after){
  host=host||$('stage');
  host.querySelectorAll('.editor').forEach(x=>x.remove());
  const d=document.createElement('div');d.className='editor';
  d.innerHTML='<div class="hint" style="margin:0 0 8px">平台没给这首的歌名歌手。你填一下，我存回这条歌，以后不用再填。</div>';
  const ti=document.createElement('input');ti.type='text';ti.placeholder='歌名';ti.value=genericTitle(t)?'':t.title;
  const ar=document.createElement('input');ar.type='text';ar.placeholder='歌手（可不填）';ar.value=t.artist||'';
  const b=document.createElement('button');b.type='button';b.className='findbtn primary';b.textContent='保存并找可播';
  b.onclick=e=>{e.stopPropagation();if(!ti.value.trim()&&!ar.value.trim()){ti.focus();return}
    if(ti.value.trim())t.title=ti.value.trim();t.artist=ar.value.trim();save();render();
    if(current>=0&&tracks[current]===t)$('nowTitle').textContent=t.title;
    (after||matchPlayable)(t)};
  d.onclick=e=>e.stopPropagation();d.append(ti,ar,b);host.append(d);ti.focus();
  d.scrollIntoView({behavior:'smooth',block:'nearest'});
}
function matchPlayable(t,host){
  const query=[genericTitle(t)?'':t.title,t.artist].filter(Boolean).join(' ').trim();
  if(!query){openEditor(t,host);return}
  $('q').scrollIntoView({behavior:'smooth',block:'start'});
  $('q').value=query; aggregateSearch();
}
function findPlayableButton(t,label){
  const b=document.createElement('button');
  b.type='button'; b.className='findbtn primary'; b.textContent=label||'🔎 找可播';
  b.setAttribute('aria-label','找可播来源：'+(t.title||t.label||'这首歌'));
  b.onclick=e=>{e.preventDefault();e.stopPropagation();matchPlayable(t,b.parentElement)};
  return b;
}
function render(){
  const q=$('search').value.trim().toLowerCase(), list=$('list'); list.innerHTML='';
  const shown=tracks.map((t,i)=>[t,i]).filter(([t])=>!q||(t.title+' '+t.label+' '+(t.artist||'')+' '+(t.album||'')).toLowerCase().includes(q));
  if(!shown.length){list.innerHTML=tracks.length
    ?'<div class="hint">歌单里没搜到这一首。清空上面的搜索，就能看到全部歌曲。</div>'
    :'<div class="hint"><strong>歌单还是空的，所以这里暂时没有「找可播」按钮。</strong><br>先在上面贴一条 QQ音乐、酷狗、酷我、汽水链接，或分享一条待处理短链接；加入后，每首不能直接播的歌下面都会出现一整行大按钮「🔎 找可播」。</div>';return}
  for(const [t,i] of shown){
    const d=document.createElement('div');d.className='track'+(i===current?' active':'');
    const b=document.createElement('span');b.className='badge'+(t.playable?'':' off');b.textContent=t.label+(t.playable?'':t.pending?' · 待处理':' · 不可内嵌');
    const info=document.createElement('div');info.className='tinfo';
    const ti=document.createElement('div');ti.className='ttitle';ti.textContent=t.title;
    const no=document.createElement('div');no.className='tnote';no.textContent=[t.artist,t.album,t.note].filter(Boolean).join(' · ');
    info.append(ti,no);
    const del=document.createElement('button');del.className='del';del.textContent='删除';del.title='删除';
    del.onclick=async e=>{e.stopPropagation();if(t.platform==='local')try{await idb('readwrite',s=>s.delete(t.id))}catch{}
      tracks.splice(i,1);if(current===i)current=-1;else if(current>i)current--;save();render()};
    if(t.cover){const im=document.createElement('img');im.className='cover';im.src=t.cover;im.alt='';im.loading='lazy';im.onerror=()=>im.remove();d.append(im)}
    d.append(b,info,del);
    // Every track that cannot play in-page gets an unmistakable full-width
    // action, including pending short links. Do not gate this by platform:
    // older/imported entries and pending entries were exactly what got lost.
    if(!t.playable||t.pending){
      d.append(findPlayableButton(t));
      const ed=document.createElement('button');ed.type='button';ed.className='del';ed.textContent='✏️ 补歌名歌手';
      ed.onclick=e=>{e.stopPropagation();openEditor(t,d)};d.append(ed);
    }
    d.onclick=()=>play(i);list.append(d);
  }
}

// Short-link expansion via /api/resolve: allowlisted public redirects only,
// no cookies, no platform search, no audio. oEmbed fills titles where public.
async function expandParsed(p,wantedTitle){
  if(!p||!p.url)return p;
  const need=p.pending||['qq','kugou','kuwo','qishui'].includes(p.platform)||(!wantedTitle&&p.playable&&['youtube','spotify','soundcloud'].includes(p.platform));
  if(!need)return p;
  try{
    const c=new AbortController(),t=setTimeout(()=>c.abort(),15000);
    const r=await fetch('/api/resolve',{method:'POST',headers:{'Content-Type':'application/json'},
      body:JSON.stringify({url:p.url}),signal:c.signal}).finally(()=>clearTimeout(t));
    const d=await r.json();
    if(!d.ok||!d.finalUrl)return {...p,resolveError:d.error||'failed'};
    const q=MusicParser.parse(d.finalUrl);
    if(!q)return p;
    if(p.pending&&q.pending)return {...p,url:d.finalUrl};
    return {...q,titleHint:d.title||'',artist:p.artist||d.author||q.artist||'',album:d.album||q.album||'',cover:d.cover||q.cover||null};
  }catch{return p}
}
async function tryResolveTrack(i){
  const t=tracks[i]; if(!t||(!t.pending&&!['qq','kugou','kuwo','qishui'].includes(t.platform)))return false;
  const p=await expandParsed(t,t.title);
  if(!p||p.pending)return false;
  const dup=tracks.findIndex((x,j)=>j!==i&&x.platform===p.platform&&x.sourceId===p.sourceId);
  if(dup>=0){tracks.splice(i,1);save();return true}
  const generic=!t.title||t.title.startsWith(t.label+' · ');
  const {titleHint,...rest}=p;
  tracks[i]={...t,...rest,id:t.id,pending:false,artist:rest.artist||t.artist||'',cover:rest.cover||t.cover||null,album:rest.album||t.album||'',title:generic?(titleHint||t.title):t.title};
  save();return true;
}
async function resolvePending(){
  for(let i=tracks.length-1;i>=0;i--) if(tracks[i]&&(tracks[i].pending||(['qq','kugou','kuwo','qishui'].includes(tracks[i].platform)&&(genericTitle(tracks[i])||!tracks[i].artist||!tracks[i].cover)))) await tryResolveTrack(i);
  render();
}

async function play(i){
  if(tracks[i]&&tracks[i].pending){msg('正在展开短链接…',true);await tryResolveTrack(i)}
  if(i<0||i>=tracks.length)return; current=i; const t=tracks[i];
  $('nowTitle').textContent=t.title; $('nowMeta').textContent=t.label+(t.note?' · '+t.note:'');
  const stage=$('stage'); stage.innerHTML='';
  if(objectUrl){URL.revokeObjectURL(objectUrl);objectUrl=null}
  if(t.platform==='local'){
    const blob=await idb('readonly',s=>s.get(t.id)).catch(()=>null);
    if(!blob){stage.innerHTML='<div class="empty">这个浏览器里找不到文件了，请重新导入。</div>';render();return}
    objectUrl=URL.createObjectURL(blob);
    const a=document.createElement('audio');a.controls=true;a.autoplay=true;a.src=objectUrl;
    a.onended=()=>step(1,true); stage.append(a);
  }else if(t.audioUrl){
    const a=document.createElement('audio');a.controls=true;a.autoplay=true;a.src=t.audioUrl;
    a.onended=()=>step(1,true); stage.append(a);
  }else if(t.embedUrl){
    const f=document.createElement('iframe');f.src=t.embedUrl;f.allow='autoplay; encrypted-media; fullscreen; picture-in-picture';f.allowFullscreen=true;f.referrerPolicy='strict-origin-when-cross-origin';
    f.style.height=({bilibili:'360px',youtube:'360px',netease:'110px',spotify:'152px',apple:'175px',soundcloud:'166px',archive:'180px'})[t.platform]||'300px';
    stage.append(f);
  }else{
    const d=document.createElement('div');d.className='empty';
    d.textContent=t.pending?'短链接这次没展开成功。点这首歌可以再试一次。':'这家平台不给网页内嵌播放，我没法在这里直接播。';
    const br=document.createElement('br'),a=document.createElement('a');
    a.href=t.url;a.target='_blank';a.rel='noopener';a.textContent='需要时打开原站';
    d.append(br,findPlayableButton(t,'🔎 找可播来源'),a);
    stage.append(d);
  }
  render(); $('player').scrollIntoView({behavior:'smooth',block:'nearest'});
}
function step(n,onlyPlayable){
  if(!tracks.length)return;
  for(let k=1;k<=tracks.length;k++){
    const i=((current<0?(n>0?-1:0):current)+n*k%tracks.length+tracks.length*2)%tracks.length;
    if(!onlyPlayable||tracks[i].playable){play(i);return}
  }
}
$('add').onclick=async()=>{
  const raw=$('link').value.trim();
  let p=raw.includes(' ')?MusicParser.parseShare({text:raw}):MusicParser.parse(raw);
  if(!p){msg('这个链接我还认不出来。请贴单首歌曲或视频的链接，短链接也可以。');return}
  let wanted=$('title').value.trim()||p.title||'';
  if(p.pending)msg('正在展开短链接…',true);
  p=await expandParsed(p,wanted);
  const dup=tracks.findIndex(t=>t.platform===p.platform&&t.sourceId===p.sourceId&&!t.pending);
  if(dup>=0&&p.playable){msg('歌单里已经有它了，直接播放。',true);play(dup);return}
  const {title:shareTitle,titleHint,...rest}=p;
  const title=wanted||shareTitle||titleHint||`${p.label} · ${String(p.sourceId).slice(0,28)}`;
  tracks.push({id:uid(),title,...rest});save();$('link').value='';$('title').value='';
  msg(p.pending?'短链接这次没展开成功，先存为待处理；下次打开或点它会再试。'
    :p.playable?'好，链接解析好了。就在这里听。':'解析好了。点「找可播」，我用歌名歌手帮你匹配。',p.playable);
  play(tracks.length-1);
};
$('link').addEventListener('keydown',e=>{if(e.key==='Enter')$('add').click()});
$('files').onchange=async e=>{
  const files=[...e.target.files]; if(!files.length)return;
  let first=-1;
  for(const file of files){
    const id=uid(); try{await idb('readwrite',s=>s.put(file,id))}catch{msg('浏览器保存文件失败，可能空间不够。');return}
    tracks.push({id,title:file.name.replace(/\.[^.]+$/,''),platform:'local',label:'本地文件',sourceId:id,url:'',embedUrl:null,playable:true,note:'只保存在这个浏览器'});
    if(first<0)first=tracks.length-1;
  }
  save();e.target.value='';msg(`导入了 ${files.length} 首。`,true);play(first);
};
$('search').oninput=render; $('prev').onclick=()=>step(-1); $('next').onclick=()=>step(1);
render();

// ---- Aggregate song / artist search (Pages Function /api/search) ----
const fmtDur=s=>s?Math.floor(s/60)+':'+String(s%60).padStart(2,'0'):'';
function addResult(r){
  const dup=tracks.findIndex(t=>t.platform===r.platform&&t.sourceId===r.sourceId);
  if(dup>=0){play(dup);return}
  tracks.push({id:uid(),...r});save();play(tracks.length-1);
}
function extLinks(q){
  const e=encodeURIComponent(q), box=$('extlinks'); box.innerHTML='';
  const h=document.createElement('div');h.className='group';h.textContent='去平台搜索（这些平台没有公开官方搜索接口）';
  const d=document.createElement('div');d.className='ext';
  for(const [name,url] of [
    ['B站','https://search.bilibili.com/all?keyword='+e],
    ['网易云','https://music.163.com/#/search/m/?s='+e+'&type=1'],
    ['QQ音乐','https://y.qq.com/n/ryqq/search?w='+e],
    ['酷狗','https://www.kugou.com/yy/html/search.html#searchType=song&searchKeyWord='+e],
    ['YouTube','https://www.youtube.com/results?search_query='+e]]){
    const a=document.createElement('a');a.href=url;a.target='_blank';a.rel='noopener';a.textContent=name+' 搜「'+q+'」';d.append(a);
  }
  box.append(h,d);
}

// Apple / MusicBrainz allow CORS and rate-limit shared server IPs, so call them
// straight from the browser; /api/search proxies Deezer + Internet Archive.
async function clientJSON(url,ms=8000){const c=new AbortController(),t=setTimeout(()=>c.abort(),ms);
  try{const r=await fetch(url,{signal:c.signal});if(!r.ok)throw new Error('HTTP '+r.status);return await r.json()}finally{clearTimeout(t)}}
async function appleSearch(q){
  const run=async country=>(await clientJSON('https://itunes.apple.com/search?'+new URLSearchParams({term:q,media:'music',entity:'song',limit:'12',country,lang:'zh_tw'}))).results||[];
  let rows=await run('TW'); if(!rows.length)rows=await run('US');
  return rows.filter(r=>r.trackName).map(r=>{let embedUrl=null;
    try{const u=new URL(r.trackViewUrl);u.searchParams.delete('uo');embedUrl='https://embed.music.apple.com'+u.pathname+(u.search||'')}catch{}
    return {platform:'apple',label:'Apple Music',sourceId:String(r.trackId),title:r.trackName,artist:r.artistName||'',
      album:r.collectionName||'',duration:r.trackTimeMillis?Math.round(r.trackTimeMillis/1000):null,
      cover:(r.artworkUrl100||'').replace('100x100','200x200')||null,url:r.trackViewUrl||'',embedUrl,audioUrl:null,
      playable:!!embedUrl,note:'官方嵌入：未登录通常 30 秒试听，登录 Apple Music 后可完整播放'}});
}
async function mbSearch(q){
  const d=await clientJSON('https://musicbrainz.org/ws/2/recording/?'+new URLSearchParams({query:q.replace(/[+\-!(){}[\]^"~*?:\\/]/g,' '),fmt:'json',limit:'8'}));
  return (d.recordings||[]).map(r=>({platform:'musicbrainz',label:'MusicBrainz',sourceId:r.id,title:r.title,
    artist:(r['artist-credit']||[]).map(x=>x.name).join(' / '),album:((r.releases||[])[0]||{}).title||'',
    duration:r.length?Math.round(r.length/1000):null,cover:null,url:'https://musicbrainz.org/recording/'+r.id,
    embedUrl:null,audioUrl:null,playable:false,note:'开放曲目数据库：只有资料，没有音频'}));
}
const asGroup=(id,label,p)=>p.then(results=>({id,label,ok:true,results}))
  .catch(e=>({id,label,ok:false,error:String(e.message||e).slice(0,120),results:[]}));
async function aggregateSearch(){
  const q=$('q').value.trim(); if(!q)return;
  $('smsg').textContent='正在几个平台一起搜…'; $('results').innerHTML=''; extLinks(q);
  const [appleG,serverGroups,mbG]=await Promise.all([
    asGroup('apple','Apple Music',appleSearch(q)),
    clientJSON('/api/search?q='+encodeURIComponent(q),15000).then(d=>d.groups)
      .catch(e=>[{id:'server',label:'Deezer / Internet Archive',ok:false,error:String(e.message||e),results:[]}]),
    asGroup('musicbrainz','MusicBrainz',mbSearch(q))]);
  const data={groups:[appleG,...serverGroups,mbG]};
  const total=data.groups.reduce((n,g)=>n+g.results.length,0);
  $('smsg').textContent=total?('找到 '+total+' 条。点「加入并播放」就在这里听。'):'这几个公开来源没找到。试试下面去 B站或网易云搜，再把链接贴回来。';
  for(const g of data.groups){
    const h=document.createElement('div');h.className='group';
    h.textContent=g.label+' · '+g.results.length+' 条';
    if(!g.ok){const s=document.createElement('span');s.className='bad';s.textContent='（这个来源这次没通：'+g.error+'）';h.append(s)}
    $('results').append(h);
    for(const r of g.results){
      const d=document.createElement('div');d.className='track';
      if(r.cover){const im=document.createElement('img');im.className='cover';im.src=r.cover;im.alt='';im.loading='lazy';im.onerror=()=>im.remove();d.append(im)}
      const info=document.createElement('div');info.className='tinfo';
      const ti=document.createElement('div');ti.className='ttitle';ti.textContent=r.title;
      const no=document.createElement('div');no.className='tnote';
      no.textContent=[r.artist,r.album,fmtDur(r.duration),r.note].filter(Boolean).join(' · ');
      info.append(ti,no);d.append(info);
      if(r.playable){
        const b=document.createElement('button');b.className='addbtn primary';b.textContent='加入并播放';
        b.onclick=()=>addResult(r);d.append(b);d.onclick=()=>addResult(r);
      }else if(r.url){
        const a=document.createElement('a');a.href=r.url;a.target='_blank';a.rel='noopener';a.textContent='看资料';a.style.flex='0 0 auto';d.append(a);
      }
      $('results').append(d);
    }
  }
}
$('go').onclick=aggregateSearch;
$('q').addEventListener('keydown',e=>{if(e.key==='Enter')aggregateSearch()});

// ---- PWA: install prompt, bookmarklet, Web Share Target ----
let deferredInstall=null;
window.addEventListener('beforeinstallprompt',e=>{
  e.preventDefault();deferredInstall=e;$('install').hidden=false;
});
$('install').onclick=async()=>{
  if(!deferredInstall)return;
  deferredInstall.prompt();
  const r=await deferredInstall.userChoice.catch(()=>null);
  if(r&&r.outcome==='accepted'){$('install').hidden=true;$('installState').textContent='装好了。以后在 B站等 App 里点分享，就能选「小音乐库」。'}
  deferredInstall=null;
};
window.addEventListener('appinstalled',()=>{$('install').hidden=true;$('installState').textContent='装好了。以后在 B站等 App 里点分享，就能选「小音乐库」。'});
if(matchMedia('(display-mode: standalone)').matches)
  $('installState').textContent='你正在用安装好的小音乐库。';
$('bookmarklet').href="javascript:location.href='"+location.origin+"/?title='+encodeURIComponent(document.title)+'&url='+encodeURIComponent(location.href)";
$('bookmarklet').onclick=e=>{e.preventDefault();msg('把这个链接拖到书签栏，在视频页再点它。',true)};

async function handleShare(){
  const q=new URLSearchParams(location.search);
  if(!q.has('title')&&!q.has('text')&&!q.has('url'))return;
  let p=MusicParser.parseShare({title:q.get('title')||'',text:q.get('text')||'',url:q.get('url')||''});
  history.replaceState(null,'',location.pathname);
  if(!p){msg('分享过来的内容里我没认出支持的歌曲链接。');return}
  if(p.pending)msg('收到短链接，正在自动展开…',true);
  const sharedTitle=p.title||''; p=await expandParsed(p,sharedTitle); if(sharedTitle&&!p.title)p.title=sharedTitle;
  const dup=tracks.findIndex(t=>t.platform===p.platform&&t.sourceId===p.sourceId);
  if(dup>=0){msg('歌单里已经有它了，直接播放。',true);play(dup);return}
  const {title,titleHint,...rest}=p;
  tracks.push({id:uid(),title:title||titleHint||`${p.label} · ${String(p.sourceId).slice(0,28)}`,...rest});
  save();
  msg(p.pending?'短链接这次没展开成功，先存为待处理；下次打开或点它会再试。'
    :p.playable?'分享收到，已经加入歌单。就在这里听。':'分享解析好了。点「找可播」匹配可播来源。',p.playable);
  play(tracks.length-1);
}
(async()=>{await handleShare();await resolvePending()})();
if('serviceWorker' in navigator)
  window.addEventListener('load',()=>navigator.serviceWorker.register('/sw.js?v=7').then(r=>r.update()).catch(()=>{}));


// ---- Playlist backup: export / import (tracks only; local audio blobs stay in IndexedDB) ----
$('exportPlaylist').onclick=()=>{
  const payload={app:'small-music-library',version:1,exportedAt:new Date().toISOString(),tracks};
  const blob=new Blob([JSON.stringify(payload,null,2)],{type:'application/json'});
  const a=document.createElement('a');
  a.href=URL.createObjectURL(blob);
  a.download='small-music-library-playlist-'+new Date().toISOString().slice(0,10)+'.json';
  document.body.append(a); a.click(); a.remove();
  setTimeout(()=>URL.revokeObjectURL(a.href),1000);
  msg('歌单备份导出了，一共 '+tracks.length+' 首。本地音频文件本身不在里面，记得留原文件。',true);
};
$('importPlaylist').addEventListener('change',async e=>{
  const f=e.target.files&&e.target.files[0]; e.target.value='';
  if(!f)return;
  try{
    const data=JSON.parse(await f.text());
    const incoming=Array.isArray(data)?data:data.tracks;
    if(!Array.isArray(incoming))throw new Error('bad format');
    let added=0,skippedLocal=0;
    for(const t of incoming){
      if(!t||typeof t!=='object'||!t.platform||t.sourceId==null)continue;
      // Local-audio blobs are not in the backup file; importing the row
      // alone would create an unplayable entry, so skip and report it.
      if(t.platform==='local'){skippedLocal++;continue}
      if(tracks.some(x=>x.platform===t.platform&&String(x.sourceId)===String(t.sourceId)))continue;
      tracks.push({...t,id:uid()}); added++;
    }
    save(); render();
    const localNote=skippedLocal?'其中 '+skippedLocal+' 首是本地文件，音频不在备份里，要重新导入原文件。':'';
    msg((added?'导入好了，新加 '+added+' 首，原来的歌都还在。':'备份里的歌歌单里都有了，没有重复加。')+localNote,true);
  }catch{ msg('这个文件我读不出来，要用「导出歌单备份」导出的那个 JSON 文件。'); }
});
