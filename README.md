# Small Music Library（小音乐库）

状态：**界面 v7 已上线 https://small-music-library.pages.dev/ （2026-12-13）。** 静态 UI 在 `web/public/`：贴链接解析进统一歌单，B站/网易云外链/YouTube/Apple Music/Spotify/SoundCloud 用官方嵌入播放器在页内播放，本地音频存浏览器 IndexedDB，QQ/酷狗/酷我/汽水只收藏并标明不可内嵌，可用「找可播」匹配其他来源。歌单存当前浏览器 localStorage，可导出/导入 JSON 备份（本地音频文件本身不在备份里）；暂无 R2，也暂不跨设备同步，R2 私人曲库为后续计划。

这是一个与 `video-notes-pipeline` 分开的独立仓库。它最终只做一件事：把用户有权保存的本地音频，或有权保存的 B站等链接内容，整理成一个私人小音乐库，在网页里搜索和播放。

推荐的最简路线：

```text
服务器/本地导入器（yt-dlp + FFmpeg；本地文件直接导入）
  -> MP3 + 封面 + 统一 metadata
  -> 私有 Cloudflare R2
  -> Cloudflare Pages 静态 UI + 受保护的 Pages Function
  -> 浏览器播放
```

不 fork 大项目，不自建常驻音乐服务器，不把真实 MP3、私人歌单或密钥放进 Git 仓库。第一版播放器优先用浏览器原生 `<audio>` 加少量自己的歌单逻辑，避免把核心绑在停更播放器上。

文档：

- [DEPLOY.md](DEPLOY.md)：怎么部署到 Cloudflare Pages——结构、鉴权、准确的测试与 Wrangler 命令、部署后验证、回滚和常见失败。注意本项目是 Direct Upload，`git push` 不会更新网站。
- [PLAN.md](PLAN.md)：独立结构、边界、接口、第一版范围、存储、测试和待决定事项。
- [docs/FINDINGS-2026-12-13.md](docs/FINDINGS-2026-12-13.md)：上线状态、播放/搜索/链接解析测试、存储结论和未核实项。

合法边界：只处理用户自己的录音、已获授权或权利状态清楚的标准音频，以及用户有权保存的链接内容。公开能看不等于有权复制。本项目不包含绕过付费、DRM、登录墙或平台访问控制的功能。

## 聚合搜索（2026-12-13 上线）

一个搜索框输入歌名或歌手：浏览器直连 Apple iTunes Search（TW 目录，CORS 允许；CN 目录中文歌常为空）和 MusicBrainz（仅资料），Pages Function `web/functions/api/search.js` 并发代理 Deezer（30 秒试听）与 Internet Archive（官方嵌入）。单源超时/限流不拖垮整页。B站搜索接口无 cookie 返回 412，网易云/QQ/酷狗/汽水无确认的官方公开搜索 API，界面只给“去平台搜索”链接，不接非官方/cookie API。Apple 未登录与 Deezer 均为 30 秒试听。

## 一键分享收藏（PWA，2026-12-13）

`web/public/manifest.webmanifest`（自制图标、Web Share Target GET `title/text/url`）+ `sw.js`（只缓存应用外壳，`/api/` 与平台播放器不缓存）。Android Chrome 安装后，B站等 App 分享列表出现「小音乐库」；`parser.js` 的 `parseShare` 从三个字段抽链接/BV、清理分享标题作歌名、去重、入歌单并页内播放。b23.tv 等无 BV 短链接不请求平台解析，存为「待处理」。桌面有书签小工具。注意：分享目标需 Android Chrome 安装（其他浏览器/App 内置网页不保证），B站 App 实际分享文本格式未在真机实测。测试：`tests/share.test.js`。
