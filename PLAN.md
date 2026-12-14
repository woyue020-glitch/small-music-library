# 小音乐库计划

日期：2026-12-13（原始计划稿）
状态（2026-12-14 更新）：界面 v7 已上线 https://small-music-library.pages.dev/ ，代码在公开仓库 https://github.com/woyue020-glitch/small-music-library ，部署方法见 [DEPLOY.md](DEPLOY.md)。已实现的是静态 UI + Pages Functions（链接解析、聚合搜索），歌单与本地音频只存当前浏览器；下文的导入器、私有 R2、鉴权和跨设备同步仍是后续计划，没有实现。以下正文保留原始计划，其中「没有代码 / 不建远程 / 不部署」之类当时状态已被本行取代。

## 1. 一句话方案

新建一个独立仓库：服务器上的小导入器用 yt-dlp 处理用户有权保存的 B站链接、用 FFmpeg 统一转 MP3，本地标准音频也可直接导入；MP3、封面和私人目录放私有 R2，Cloudflare Pages 只放播放器 UI 和受保护的读取 Function。

静态网页本身不能抓 B站。浏览器有 CORS 和平台反爬，也没有 FFmpeg，更不该放存储密钥，所以“导入”和“播放”必须拆开。某个平台 extractor 坏掉时，已经入库的歌仍能正常听。

## 2. 与 video-notes-pipeline 的边界

### 可以共用

- 同一台 InstaBox、操作系统、Python、Node（若确有需要）、FFmpeg。
- 已安装的 Whisper 模型和运行环境可以被调用，但转写只是以后可选功能，不进第一版核心。
- 操作经验：串行导入、失败停下来报告、临时文件验证后清理、密钥只走安全环境。

### 必须分开

- 独立文件夹、独立 Git 历史、以后独立 GitHub 仓库。
- 不 import、不复制运行中的 `video-notes-pipeline` 文件，不读写它的 MP3、Markdown、浏览器 profile、缓存、日志或部署配置。
- 自己的依赖清单和版本锁定；即使共用机器环境，也要有自己的虚拟环境或明确的工具版本记录，避免升级 yt-dlp 时顺手弄坏视频笔记。
- 自己的临时目录、R2 bucket、Pages 项目、域名、密码/Access 规则和备份。
- 视频笔记的“转写完删服务器音频”规则不适用于音乐库：音乐库的正式音频在 R2，服务器只保留导入中的临时文件，上传并校验后清理临时副本。

如果 yt-dlp 对授权 B站样本实测失败，第一版先停在报告，不自动改去调用旧项目的 B站 fetcher。是否另写本仓库自己的适配器，要另行决定。

## 3. 计划中的独立仓库结构

以下是实现时才创建的结构；本轮只有 README、PLAN 和工具研究文档。

```text
small-music-library/
  README.md
  PLAN.md
  docs/
    TOOL-RESEARCH.md
    OPERATIONS.md              # 导入、备份、恢复、升级 yt-dlp
  importer/
    pyproject.toml             # 本仓库自己的 Python 依赖
    src/small_music_library/
      cli.py                   # add-url / add-file / list / verify
      models.py                # Track schema 与校验
      sources/
        base.py                # 导入器接口
        local_file.py
        ytdlp_url.py           # 第一版只允许已确认的 B站链接类型
      audio.py                 # FFmpeg/ffprobe、封面、哈希
      catalog.py               # 目录合并、去重、版本检查
      storage_r2.py            # 上传与校验；密钥只从安全环境读
    tests/
  web/
    public/                    # 静态 UI；不放真实音频或私人目录
    functions/
      api/
        library.js             # 鉴权后读私有 catalog
        audio/[id].js          # 鉴权后 Range 读取 R2 音频
        cover/[id].js
    tests/
  examples/
    library.example.json       # 虚构条目，不含真实歌单
  .gitignore
```

Git 仓库永远不放：真实 MP3/封面/歌词私人收藏、R2 密钥、Cloudflare token、cookie、浏览器 profile、下载临时文件、真实 `library.json`。实现时 `.gitignore` 要先于第一次导入写好。

## 4. 导入器接口

所有来源最后都交同一种结果，UI 不知道 yt-dlp 的内部细节。

```python
class SourceImporter:
    def inspect(self, input_ref: str) -> ImportCandidate: ...
    def fetch(self, candidate: ImportCandidate, work_dir: Path) -> ImportedAudio: ...
```

- `ImportCandidate`：来源类型、规范化来源 ID、标题、作者/歌手候选、时长、封面候选、权利确认状态。
- `ImportedAudio`：本地临时音频路径、可选封面路径、原始 metadata、来源链接。
- 统一后处理：ffprobe 校验 -> FFmpeg 转 MP3 -> SHA-256 -> 去重 -> 生成 Track -> 上传 R2 -> 校验对象大小/哈希 metadata -> 最后更新 catalog。
- 失败必须留下清楚状态：链接不支持、extractor 失效、媒体损坏、转码失败、重复、上传失败。不能先改 catalog 再上传音频。
- 输入链接要做 allowlist 和参数隔离，子进程不用 shell 拼接；文件名不信任平台标题，R2 key 只用内部 ID。
- 第一版是单人 CLI，不做公开提交入口、常驻队列或多人任务系统。一次导入一首或一个明确文件，最容易查错。

建议命令形态（只是计划）：

```text
music-lib add-file <path> --title ... --artist ...
music-lib add-url <authorized-bilibili-url>
music-lib list
music-lib verify
```

## 5. Metadata schema

私人 `catalog/library.json` 放 R2，不进 Git。顶层带 `schema_version`、`updated_at` 和单调递增 `revision`；导入器更新前检查 revision，避免两个导入互相覆盖。

```json
{
  "schema_version": 1,
  "revision": 1,
  "updated_at": "2026-12-13T00:00:00Z",
  "tracks": [
    {
      "id": "trk_01JEXAMPLE",
      "title": "示例标题",
      "artist": "示例歌手",
      "album": null,
      "duration_seconds": 180.0,
      "audio": {
        "r2_key": "audio/trk_01JEXAMPLE.mp3",
        "content_type": "audio/mpeg",
        "bytes": 1234567,
        "sha256": "..."
      },
      "cover": null,
      "lyrics": null,
      "tags": [],
      "source": {
        "type": "local_file",
        "url": null,
        "source_id": null,
        "imported_at": "2026-12-13T00:00:00Z",
        "rights_note": "user-owned"
      }
    }
  ]
}
```

规则：`id` 永不随标题变化；标题/歌手可人工修正；`sha256` 用于完全重复检测；同一来源 ID 重复导入时先提示，不静默覆盖；歌词以后可放 R2 文本对象并在 `lyrics` 记录 key、来源和是否自动转写。自动转写不能冒充正式歌词。

R2 布局：

```text
catalog/library.json
catalog/backups/library-<revision>.json
audio/<track-id>.mp3
covers/<track-id>.jpg
lyrics/<track-id>.txt
```

## 6. Cloudflare Pages + R2 与密码

- Pages：静态播放器、搜索、筛选、歌单逻辑。
- R2：私有 bucket，放 catalog、MP3、封面和可选歌词。
- Pages Functions：鉴权后提供 catalog、封面和音频；音频支持单个 byte Range，正确返回 200/206/416。
- 推荐保护：Cloudflare Access 允许用户自己的邮箱。共享密码也可以做，但必须由 Function 校验并同时保护 catalog 与音频，密码不进仓库；只在前端弹密码框不算保护。
- 不开公开 R2，不靠 `r2.dev`，不在静态 JS 里写 R2 密钥或真实对象直链。
- 缓存要谨慎：私人音频响应默认 private；catalog 不长缓存。以后若加自定义域名，再单独核 Access 覆盖生产、预览和自定义域名。

## 7. 第一版只做什么

1. 本地标准音频导入一首。
2. 用户有权保存的 B站单链接导入一首；yt-dlp + FFmpeg 转 MP3。
3. 标题、歌手、时长、封面（有则存）、来源和哈希。
4. 私有 R2 catalog 与对象上传、校验、重复提示。
5. Pages 私人 UI：列表、按标题/歌手搜索、播放/暂停、拖进度、上一首/下一首。
6. 基础备份：每次 catalog 更新保留上一 revision；能列出缺失对象。

第一版不做：音乐平台抓音源、加密格式转换、付费/DRM/登录墙绕过、批量订阅、推荐、评论、多人账号、移动 App、常驻下载队列、自动歌词、Navidrome、MeTube、cobalt、第二个 B站下载器。

随机/循环、标签编辑、歌词显示和 Whisper 可选转写放第二版。抖音、小红书、YouTube 插件也要等 B站和本地文件跑稳后再逐个评估，不因为旧项目有 fetcher 就自动搬过来。

### 音乐平台链接怎么接

详细项目、活跃度、许可证和边界见 `docs/TOOL-RESEARCH.md` 的“音乐平台链接解析补充”。核心原则是把“认出这首歌”和“取得音频文件”拆开：

- **第一版链接识别**：自己解析网易云、QQ音乐、酷狗、酷我、汽水、Spotify、Apple Music、YouTube Music、SoundCloud、Bandcamp 等链接的域名、资源类型和公开 ID，保存原始链接。Spotify 用官方 oEmbed，Apple 用 iTunes Lookup，YouTube 用 oEmbed/Data API，SoundCloud 用 oEmbed，Bandcamp 用公开页结构化数据；中国平台没有确认到可合法直接采用的官方公开 API，先保存链接并让用户确认标题/歌手，不接非官方下载 API、不保存 cookie。
- **第一版播放与匹配**：商业平台条目显示 metadata、封面（按来源条款）、官方跳转或 Embed；可与用户本地有权文件、或有权保存的 B站音源匹配。优先 ISRC，没有 ISRC 时用艺人+曲名+时长给候选，必须用户确认。
- **第一版可直导入的公开平台**：Internet Archive 仅限 `licenseurl` 为明确 CC/公有领域且文件公开；ccMixter 仅做单曲试点，许可证链接和文件链接都清楚才入库。保存许可证、署名、下载许可证据和抓取时间。
- **第二版人工确认**：SoundCloud 作者开放下载、Bandcamp 明确免费/name-your-price、Jamendo 官网人工下载、Free Music Archive 逐曲 CC；先确认许可证与平台条款，再作为本地有权文件导入。歌词/Whisper、MusicBrainz metadata 匹配也放第二版。
- **明确不用**：spotDL、gamdl、musicdl、go-music-dl、已归档网易云 API、QQ/酷狗非官方音源接口等只在研究文档记录存在，不进入产品音源路径；不绕付费、DRM 或登录墙。

Track 以后预留 `source_platform`、`source_id`、`isrc`、`metadata_source`、`artwork_url`、`embed_url`、`license_url`、`license_name`、`attribution`、`download_allowed_evidence` 和 `lyrics_source`。只有外链、没有本地音频的条目也应能存在，不能为了凑齐播放器而伪造音源。

## 8. 实施阶段与验收

### 阶段 0：样本实测

- 在独立临时目录验证 yt-dlp 当前版本对一条用户有权保存的 B站短链接能否取得音频和 metadata。
- 验证服务器 FFmpeg 能输出 MP3，记录工具版本。
- 若失败，停下来报告 extractor 状态，不堆备用下载器。

### 阶段 1：本地闭环

- 本地文件导入、schema、去重、假 storage；先不用 Cloudflare 也能测试。
- 静态 UI 用虚构/自有样本播放。

### 阶段 2：私有存储闭环

- 新 R2 bucket、Pages binding、Access 或 Function 密码、Range 播放。
- 未登录请求 catalog/音频必须失败；登录后可搜索、播放、拖进度。

### 阶段 3：B站导入

- 接 yt-dlp 适配器，单链接、明确错误、上传后校验。
- 用授权样本完成一次端到端导入，再决定是否建 GitHub 远程。

## 9. 测试样本

- 用户自己的短录音或明确生成的测试音。
- 权利状态清楚的标准 MP3/WAV/M4A 各一，检查转码。
- 一条用户有权保存的 B站短链接；只记录成功/失败和 metadata 质量，不把媒体提交 Git。
- 中文、空格、长标题、缺歌手、缺封面、损坏文件。
- 同一文件重复导入、同一来源 ID 重复导入。
- 大一点的自有音频拖到中段和末段，验证 Range 206；坏 range 验证 416。
- 未鉴权、错密码/非允许邮箱、catalog 指向缺失对象、上传中断。

## 10. 风险

- **平台变化**：yt-dlp extractor 会坏。导入器与播放器拆开，yt-dlp 可独立升级；失败不影响已有曲库。
- **版权与条款**：公开可看不等于可复制或再分发。私人存储也自动不等于合法；只导入有权内容，仓库不放真实收藏。
- **许可证**：yt-dlp 源码与打包二进制不同；FFmpeg 取决于构建。实现时记录实际安装路线和版本。避开 AGPL/非商业前端组合可减少负担。
- **安全**：链接、标题和媒体都不可信；不用 shell 拼接，限制来源和文件大小，临时目录隔离，密钥只走安全环境。
- **数据一致性**：先上传并校验对象，最后更新 catalog；保留 revision 备份。
- **成本与容量**：小库先按 R2 免费额度设计，但实现前重新核当前官方额度和用户预计曲数/码率，不把本计划的旧数字当承诺。
- **维护范围膨胀**：最难的是平台插件，不是播放器。一次只加一个来源。

## 11. 待用户决定

1. 私人保护用 Cloudflare Access 邮箱登录，还是一个共享密码？推荐 Access。
2. 第一版 B站样本是哪条用户有权保存的链接？没有样本就先只做本地文件闭环。
3. MP3 码率：固定 192 kbps、256 kbps，还是尽量保留源质量？推荐先 192 kbps，自己的重要录音可例外。
4. 以后 GitHub 仓库公开还是私有？代码不含收藏时可公开，但默认建议先私有，跑稳再决定。
5. 是否需要歌词/Whisper？建议第二版再说。
6. 项目正式名称和 Pages 地址。

在这些决定前，不建远程、不推送、不部署。

## 12. 统一歌单直接播放设计

用户要求点歌不跳走。一个可见播放器区+统一歌单：R2文件用原生 audio（完整、自动连播）；B站换 iframe src（手动上下首，无播完事件）；YouTube IFrame API（可连播/错误跳过）；网易云只用官网实际生成的外链；Apple/Spotify/Bandcamp 官方嵌入并标试听/登录状态；QQ/酷狗/酷我/汽水无公开官方嵌入，只能显示不可内嵌并提供原站链接，不能假装直接播。混合队列须提示：播到B站/无事件播放器后下一首需手动点。每首入库实测可嵌状态。
