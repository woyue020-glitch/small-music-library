const assert=require('assert');
const {parseShare}=require('../web/public/parser.js');
// Bilibili full link in share text, title in brackets
let p=parseShare({title:'',text:'【晴天 周杰伦-哔哩哔哩】 https://www.bilibili.com/video/BV1xx411c7mD',url:''});
assert.equal(p.platform,'bilibili');assert.equal(p.sourceId,'BV1xx411c7mD');
assert.equal(p.title,'晴天 周杰伦');assert.equal(p.playable,true);
// Android Chrome style: title + url separate
p=parseShare({title:'晴天_哔哩哔哩_bilibili',text:'',url:'https://www.bilibili.com/video/BV1xx411c7mD?p=2'});
assert.match(p.embedUrl,/p=2/);assert.equal(p.title,'晴天');
// b23.tv short link without BV -> pending, never resolved by requesting Bilibili
p=parseShare({title:'某首歌',text:'某首歌 https://b23.tv/abcXYZ',url:''});
assert.equal(p.pending,true);assert.equal(p.playable,false);assert.equal(p.title,'某首歌');
// short link but BV present in text
p=parseShare({title:'',text:'BV1xx411c7mD https://b23.tv/abcXYZ',url:''});
assert.equal(p.sourceId,'BV1xx411c7mD');assert.equal(p.playable,true);
// other platforms
assert.equal(parseShare({text:'我只在乎你 https://music.163.com/song?id=123456'}).platform,'netease');
assert.equal(parseShare({title:'Song',url:'https://youtu.be/dQw4w9WgXcQ'}).platform,'youtube');
p=parseShare({title:'歌',url:'https://y.qq.com/n/ryqq/songDetail/abc'});
assert.equal(p.platform,'qq');assert.equal(p.playable,false);assert.ok(!p.pending);
// bare BV in text, empty and junk
assert.equal(parseShare({text:'听这个 BV1xx411c7mD'}).platform,'bilibili');
assert.equal(parseShare({}),null);
assert.equal(parseShare({text:'没有链接的一句话'}),null);
assert.equal(parseShare({url:'javascript:alert(1)'}),null);
console.log('share tests: all passed');
p=parseShare({text:'江浸月《我怕你把我忘了》 https://c6.y.qq.com/base/fcgi-bin/u?__=ZuGiEewyIPeD @QQ音乐'});
assert.equal(p.title,'我怕你把我忘了'); assert.equal(p.artist,'江浸月'); assert.equal(p.pending,true);
console.log('cn share tests: all passed');
