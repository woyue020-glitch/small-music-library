# 部署到 Cloudflare Pages（小音乐库）

线上地址：https://small-music-library.pages.dev/

这份文档写给以后接手、且不知道这套搭建的人。核心只有一句话：

> **没有构建步骤。先跑测试，再进 `web/` 目录，用 Wrangler 把 `public/` 直接上传到已有的 Pages 项目；`web/functions/` 必须靠“命令在 `web/` 里运行”才会被一起带上。**

下面项目状态于 2026-12-14 对着 Cloudflare 项目配置和线上地址核实过：项目名 `small-music-library`，生产分支 `main`，Direct Upload（没有连接 Git），没有 KV / D1 / R2 / 其他绑定，也没有环境变量。如果以后后台配置改了，以后台和线上为准，并回来更新这份文档。

## 1. 它到底是什么结构

```text
small-music-library/
  README.md / PLAN.md / DEPLOY.md
  docs/                       # 文档，不部署
  tests/                      # Node 测试，不部署
    parser.test.js
    share.test.js
    resolve.test.mjs
  web/
    public/                   # ← 静态站点本体，部署时上传的就是这个目录
      index.html
      app.js
      parser.js
      sw.js                   # Service Worker（PWA 应用外壳缓存）
      manifest.webmanifest
      icon-*.png / apple-touch-icon.png
    functions/                # ← Pages Functions，不在 public/ 里面
      api/
        resolve.js            # /api/resolve
        search.js             # /api/search
        _resolve-core.js      # 下划线开头 = 共享模块，不是路由
```

几个容易误判的点：

- **没有框架、没有 `package.json`、没有构建命令、没有 `wrangler.toml`。** `web/public/` 里的文件就是最终文件，不用先 build 出 `dist/`。
- **Pages 项目是 Direct Upload，没有连 GitHub。** 所以 `git push` 只更新代码仓库，**不会**更新网站；网站只在有人跑下面的 Wrangler 命令时才变。反过来，部署也不会自动帮你提交代码——两件事都要做，而且最好先提交、再部署，这样线上版本能在仓库里找到对应代码。
- **不要用后台拖拽上传。** Cloudflare 官方说明：后台 drag-and-drop 不编译 `functions/` 文件夹，只有 Wrangler 会。拖拽出来的站页面能开，但 `/api/resolve` 和 `/api/search` 会没。
- `functions/` 的发现规则是：**Wrangler 找的是“命令运行目录”下的 `./functions`，不是上传目录里面的。** 本项目 `functions/` 在 `web/` 下，所以命令必须在 `web/` 里跑。在仓库根目录跑 `wrangler pages deploy web/public ...` 会“成功”上传静态文件、悄悄丢掉全部 Functions，这是本项目最容易踩的坑。

## 2. 准备

- Node.js（近年的 LTS 即可；仓库测试在 Node 24 上跑过）和 npm。项目本身零依赖，不用 `npm install`。
- Wrangler：直接用 `npx wrangler ...`，或先 `npm install -g wrangler` 再用 `wrangler ...`。下面统一写 `npx wrangler`。
- `curl`（部署后验证用）。

### 鉴权（二选一）

**方式 A：交互登录**（自己电脑上最省事）

```bash
npx wrangler login
```

**方式 B：API token**（服务器 / CI / 自动化）

在 Cloudflare 后台建一个自定义 API token，权限只要 **Account → Cloudflare Pages → Edit**，资源限定到拥有这个项目的账号。然后只通过当前 shell 的环境变量或 CI 的 secret 传入：

```bash
export CLOUDFLARE_API_TOKEN='<从后台复制的 token，不要写进任何文件>'
export CLOUDFLARE_ACCOUNT_ID='<后台里看到的账号 ID>'
```

规矩：

- token 和账号 ID **永远不进 Git**，不写进 README / DEPLOY / 脚本 / 聊天。`.gitignore` 已忽略 `.env*` 和 `.wrangler/`，但别因此就把真 token 随手放进仓库目录。
- 权限很窄的 token 可能让 `wrangler whoami` 失败（它想列账号，而 token 没那个权限）。这不代表不能部署：显式给 `CLOUDFLARE_ACCOUNT_ID`，直接部署即可。
- 部署会在 `web/.wrangler/` 下留本地缓存（里面有账号相关标识），已被 `.gitignore` 忽略，不要强行 add。

## 3. 首次建项目 vs 平时重新部署

**平时（项目已存在）：跳过本节，直接看第 4 节。** 本账号里的 `small-music-library` 已经存在，重复 create 只会报错。

只有在新账号里从零搭、或项目被删了，才建一次：

```bash
npx wrangler pages project create small-music-library --production-branch main
```

注意：如果这个名字在 `*.pages.dev` 上已被别人占用，Cloudflare 给的子域名会带随机后缀，实际项目名/地址就和本文不同——以命令输出和后台为准，后面 `--project-name` 也要换成实际名字。Direct Upload 项目建好后不能再改成 Git 连接，想改只能新建项目。

## 4. 每次部署的准确顺序

### 4.1 改了前端，先升版本号

PWA 有 Service Worker 缓存。`sw.js` 是 network-first（有网时优先拿新文件，缓存只是离线兜底），所以忘升版本通常不会让站永远停在旧版；但版本号是“线上到底是哪一版”的唯一可见标记，改了 `web/public/` 就把下面几处一起升到同一个新号（以 v7 → v8 为例）：

- `web/public/index.html`：页面上的「界面版本 v7」文字，以及 `parser.js?v=7`、`app.js?v=7`
- `web/public/app.js`：注册 Service Worker 的 `/sw.js?v=7`
- `web/public/sw.js`：`CACHE = 'inori-music-v7'` 和 `SHELL` 里的 `/app.js?v=7`、`/parser.js?v=7`

只改 `web/functions/`、不动前端时可以不升界面版本，但要在提交信息里写清楚改了什么。

### 4.2 跑测试（在仓库根目录）

```bash
node tests/parser.test.js
node tests/share.test.js
node tests/resolve.test.mjs
```

三条都应以 `... tests: all passed` 结尾。任何一条失败就停下修，不要带病部署。测试是纯本地的（解析器、分享文本、resolve 的白名单逻辑用 mock），不联网、不需要任何密钥。

### 4.3 提交代码

先 `git status` 看清改了什么，只提交这次要上的东西。真实歌单、本地音频、token、`.wrangler/` 缓存永远不进仓库（`.gitignore` 已挡一层，提交前仍要自己看一眼文件清单）。

### 4.4 部署（必须在 `web/` 里）

```bash
cd web
npx wrangler pages deploy public --project-name small-music-library --branch main
```

逐个参数说清：

- `cd web` —— 让 Wrangler 发现 `./functions`。**这一步不能省**（见第 1 节）。
- `public` —— 上传的静态目录。不要传 `.` 或 `web`，那会把 `functions/` 源码也当静态文件发出去。
- `--project-name small-music-library` —— 写死项目名，不靠本地缓存猜。
- `--branch main` —— `main` 是生产分支，部署才会替换 https://small-music-library.pages.dev/ 。换成别的分支名会变成 preview 部署（自己的预览地址），生产站不变——想先试再上时这是好事，以为上了生产其实没上时就是事故。所以分支也写死，不让 Wrangler 从本地 Git 状态推断。
- `--commit-dirty=true` —— 正常流程（先提交、工作区干净）**不用加**。它只是告诉 Wrangler“这次工作区有未提交改动”，压掉警告并记进部署元数据；它不改变上传内容，Wrangler 上传的永远是磁盘上的当前文件。只有明确要部署未提交状态时才加，并且事后把那份状态补提交，否则线上版本在仓库里找不到。

看输出确认两件事：静态文件上传了（Wrangler 会报上传/已存在的文件数），并且 **Functions 被编译上传了**（输出里有类似 compiled / uploading Functions 的行；具体措辞随 Wrangler 版本变）。如果完全没提 Functions，先怀疑自己不在 `web/` 里，停下检查，不要当成功。

## 5. 部署后验证（每次都做）

CDN 可能比部署慢几秒；刚部署完看到旧内容，先等约 30 秒再查一次，别立刻断定失败。

```bash
# 1) 首页是新版本（把 v7 换成这次的版本号）
curl -s https://small-music-library.pages.dev/ | grep -o '界面版本 v[0-9]*[^<]*'

# 2) Functions 在线：无参数时两个接口都应返回 HTTP 400 的 JSON，
#    而不是 404 或一份 HTML。400 在这里是“接口活着”的证据。
curl -s -w '\n%{http_code}\n' https://small-music-library.pages.dev/api/resolve
# 期望：{"ok":false,"error":"missing_or_long_url"} 和 400
curl -s -w '\n%{http_code}\n' https://small-music-library.pages.dev/api/search
# 期望：{"error":"missing q"} 和 400

# 3) 搜索轻量实查一次（别连刷，上游是公共接口）
curl -s 'https://small-music-library.pages.dev/api/search?q=moon'
# 期望：JSON 里有 groups（deezer / archive）。单个来源 ok:false
# 多半是上游超时或限流，不等于部署坏了；两个都挂或返回的不是 JSON 才要查。

# 4) PWA 外壳文件在
curl -s -o /dev/null -w '%{http_code}\n' https://small-music-library.pages.dev/manifest.webmanifest
curl -s -o /dev/null -w '%{http_code}\n' https://small-music-library.pages.dev/sw.js
```

最后在真机/浏览器开一次生产地址：确认版本号、歌单还在、能点播一首已收藏的。curl 只能证明文件和接口上线了，证明不了某个手机上的 PWA 已经更新——已安装的 PWA 可能要关掉重开、甚至等 Service Worker 下次检查更新才换新外壳。

## 6. 回滚

**首选：后台回滚。** Cloudflare 后台 → Workers & Pages → `small-music-library` → Deployments → 找到上一个好的**生产**部署 → 它的菜单里选 **Rollback to this deployment**。只有以前的生产部署能作为回滚目标，preview 不行。回滚后按第 5 节重新验证一遍（版本号应变回旧的）。

**备选：重新部署旧提交。** 后台进不去、或想回到的状态没有对应部署时，用一个干净的旧代码副本重跑第 4 节：

```bash
git worktree add ../small-music-library-rollback <好的提交>
cd ../small-music-library-rollback
node tests/parser.test.js && node tests/share.test.js && node tests/resolve.test.mjs
cd web
npx wrangler pages deploy public --project-name small-music-library --branch main
# 验证完回原仓库清理：git worktree remove ../small-music-library-rollback
```

回滚只换网站代码，**不恢复任何用户数据**——歌单和本地音频在各人浏览器里（见第 8 节），部署和回滚都碰不到它们。同样，部署坏了也不会删掉用户的歌单，先别慌。

## 7. 常见失败对照

| 症状 | 多半是什么 | 怎么办 |
| --- | --- | --- |
| 页面能开，`/api/*` 是 404 或返回 HTML | Functions 没带上：在仓库根目录跑的命令，或用了后台拖拽上传 | 进 `web/` 用 Wrangler 重新部署；看输出里有没有 Functions |
| 部署“成功”，生产站没变 | `--branch` 不是 `main`（上了 preview），或项目名写错，或 CDN 还没跟上 | 核对命令的项目名和分支；等 30 秒再 curl 生产地址 |
| curl 是新版，手机 PWA 还是旧版 | Service Worker / 已安装 PWA 还没换外壳 | 关掉重开；确认这次升了第 4.1 节的全部版本号；别先怪用户网络 |
| Wrangler 报项目不存在 | 项目名拼错、账号不对，或新账号里还没建项目 | 核对 `--project-name` 和 `CLOUDFLARE_ACCOUNT_ID`；确属首次才跑第 3 节的 create |
| 401 / 403、权限错误 | token 没带上、权限不是 Pages Edit、或资源没限定到这个账号 | 检查环境变量真的传给了 Wrangler 进程；回后台核 token 权限。`whoami` 失败本身不算证据（见第 2 节） |
| `/api/search` 某个来源 `ok:false` | Deezer / Internet Archive 上游超时或限流 | 接口设计就是单源失败不拖垮整页；稍后再查一次，别连刷 |
| 部署后所有文件 404 | 上传目录传错（比如传了空目录或仓库根），或手写了 Direct Upload API 清单 | 只用 Wrangler 传 `web/public`，不要自己实现上传协议 |

## 8. 什么没有被部署（边界）

- **歌单**存在当前浏览器的 localStorage，**本地导入的音频**存在当前浏览器的 IndexedDB。它们不在仓库、不在 Cloudflare、部署不会同步也不会删除；清站点数据、换浏览器、换设备就没。界面里的 JSON 导出/导入只备份歌单条目，**不含本地音频文件本身**。
- 目前**没有 R2、KV、D1、Durable Objects、环境变量或任何绑定**，Functions 只是无状态地解析公开链接、代理公开搜索接口，不存东西、不带 cookie、不需要密钥。谁拿到这份代码，在自己账号里按本文就能搭出一个功能一样的站。
- [PLAN.md](PLAN.md) 里写的私有 R2 曲库、导入器、鉴权等**只是后续计划，不是现状**。真要做 R2 时，那是另一个项目阶段：要新建 bucket、加绑定、做访问控制，并把新步骤补进本文；不要照着计划稿以为现在就有这些东西要配。

## 9. 官方参考

- Direct Upload（含 `functions/` 必须用 Wrangler、且在命令运行目录被发现）：https://developers.cloudflare.com/pages/get-started/direct-upload/
- CI 里用 Direct Upload 与 API token 权限：https://developers.cloudflare.com/pages/how-to/use-direct-upload-with-continuous-integration
