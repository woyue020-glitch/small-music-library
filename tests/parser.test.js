const assert=require('assert');
const {parse}=require('../web/public/parser.js');
let p=parse('https://www.bilibili.com/video/BV1xx411c7mD?p=2');
assert.equal(p.platform,'bilibili');assert.match(p.embedUrl,/player\.bilibili\.com.*bvid=BV1xx411c7mD&p=2/);
assert.equal(parse('BV1xx411c7mD').platform,'bilibili');
assert.equal(parse('https://music.163.com/#/song?id=123456').sourceId,'123456');
assert.match(parse('https://music.163.com/song?id=123456').embedUrl,/outchain\/player\?type=2&id=123456/);
assert.equal(parse('https://music.youtube.com/watch?v=dQw4w9WgXcQ').label,'YouTube Music');
assert.equal(parse('https://youtu.be/dQw4w9WgXcQ').platform,'youtube');
assert.match(parse('https://music.apple.com/cn/album/example/123?i=456').embedUrl,/^https:\/\/embed\.music\.apple\.com\//);
assert.match(parse('https://open.spotify.com/track/4cOdK2wGLETKBW3PvgPWqT').embedUrl,/embed\/track\//);
assert.equal(parse('https://soundcloud.com/artist/song-name').platform,'soundcloud');
for(const u of ['https://y.qq.com/n/ryqq/songDetail/abc','https://www.kugou.com/song/abc.html','https://www.kuwo.cn/play_detail/123','https://qishui.douyin.com/song/123']){
  p=parse(u);assert.ok(p,u);assert.equal(p.playable,false,u);assert.equal(p.embedUrl,null);
}
assert.equal(parse('javascript:alert(1)'),null);
assert.equal(parse('https://example.com/song/1'),null);
assert.equal(parse('分享歌曲 https://www.bilibili.com/video/BV1xx411c7mD 快听').platform,'bilibili');
console.log('parser tests: all passed');
// CN platforms
assert.equal(parse('https://y.qq.com/n/ryqq/songDetail/003146Zl1FRIdE').sourceId,'003146Zl1FRIdE');
assert.equal(parse('https://c6.y.qq.com/base/fcgi-bin/u?__=ZuGiEewyIPeD').pending,true);
assert.equal(parse('https://kugou.com/song-36/2cklx51.html').sourceId,'2cklx51');
assert.equal(parse('https://www.kugou.com/song/#hash=83254369f203589154aec03fe436cba2').sourceId,'83254369f203589154aec03fe436cba2');
assert.equal(parse('https://www.kuwo.cn/play_detail/356299').sourceId,'356299');
assert.equal(parse('https://www.douyin.com/qishui/song/7715262594617903142').sourceId,'7715262594617903142');
console.log('cn parser tests: all passed');
