# HuTV Web

独立运行的 HuTV 网页播放器。顶栏、浏览器标签和主屏幕快捷方式使用深色红白播放标识。前端为 React / TypeScript / Vite，视频使用浏览器原生 `<video>` 和按需加载的 HLS.js；轻量 Cloudflare Worker 只转发订阅数据。iOS 项目不依赖本目录，两个版本的订阅、设置和观看记录分别保存。

## 当前功能

直接搜索影片、选择剧集或打开直播频道即可观看。订阅添加、导入和编辑都在「偏好设置 → 高级设置 → 订阅管理」中，默认收起。

- CMS JSON 点播、M3U / TXT 直播；订阅添加、编辑、开关、删除、拖动及按钮排序。
- 单个地址、JSON 数组、在线 JSON 链接和 GitHub 文件链接导入，重复订阅跳过。
- 多源并发搜索、取消搜索、按片名、年份与类型合并版本、搜索框聚焦时显示最近搜索。
- 影片卡片、源提供的豆瓣／源评分、年份、地区、导演、演员、完整简介、线路和集数。
- 原生 MP4 / HLS，以及按需加载的 HLS.js；缓冲进度、倍速、静音、全屏、上一集／下一集、自动连播、手动重新加载、起播位置和防误触锁。
- 键盘空格播放／暂停，左右方向键快退／快进 10 秒。播放器显示控制后 5 秒自动隐藏，暂停时保留。
- IndexedDB 本地观看历史和进度、继续观看、设置、备份导入导出和数据重置。
- 系统全屏优先；iPhone 使用原生视频全屏时由系统显示播放控件，页面内放大作为不支持系统全屏时的回退。
- 桌面、平板和手机布局；首页默认显示豆瓣推荐，电影／剧集分类按需加载，每类最多 20 条，缓存 24 小时，支持手动刷新；点击推荐后后台匹配同名影片，直接打开详情。首页展示精选、热门电影、热门剧集和最新电影。
- 今日精选展示豆瓣热门电影列表前 5 部，支持滑动或点按指示条切换。
- 直播播放器和频道表同屏显示。支持最近观看、频道分组和搜索，上一台和下一台在筛选结果内循环，也可使用键盘上下键换台。
- 点播详情页始终保留「播放选项」。可为当前影片选择「自动换线」或「手动选线」，选择具体片源或线路也会切到手动模式。返回后再次打开影片会使用偏好设置中的默认模式。智能搜索仅命中一个版本时，打开详情后会按完整片名补查最多 3 个源，暂无备用线路时会显示提示。
- 从首页或搜索进入，首次展开「播放选项」会复用最近一次搜索和完整片名缓存里的匹配版本。一次查询全部尚未匹配的启用点播源，按设置的并发数逐个显示结果。同一详情页内收起再展开不会重复查询。点击「播放选项」右侧的刷新按钮会跳过缓存，按完整片名重新查询所有启用的点播源，包括当前源。刷新仅更新当前影片的匹配结果，不触发公共目录更新。当前播放和手动选择不受补查影响。直播多线路频道也支持手动切换。相同集名或等价数字集号可续播，缺集时手动重选。仅按明确季号（如 S02E03 或第 2 季）分季，长剧每 36 集分组。倒序只改变展示顺序。

网页端暂未实现账号／跨设备同步、离线下载、网盘解析、JAR / JS 爬虫、媒体转码和视频分片代理。播放器不能绕过浏览器的格式、跨域、自动播放和后台运行限制；HLS.js 不会增加浏览器解码器。豆瓣推荐不代表订阅源一定有可播放资源，读取失败时保留已有缓存并可手动重试。

在线地址：[https://hutv-web.monkeyzx.workers.dev](https://hutv-web.monkeyzx.workers.dev)

## 本地运行

需要 Node.js 22.22+（推荐 Node 22 LTS）与 npm。

```bash
cd web
npm ci
npm run dev
```

打开终端打印的本地地址（默认 `http://127.0.0.1:5173`）。开发服务器包含与线上相同的受限订阅代理。

```bash
npm test          # 解析、导入、请求并发与代理边界测试
npm run build    # TypeScript 检查、前端及独立 Worker 构建
npm run validate # 检查独立 Worker 产物
npm run preview  # 使用 Wrangler 检查生产构建，默认端口 8787
```

浏览器自动化测试：安装 Chromium（`npx playwright install chromium`），然后 `npm run test:e2e`。也可设置 `PLAYWRIGHT_CHROME_PATH` 使用已安装的 Chrome。测试接口使用本地固定响应，不能据此认定所有远程源可用；远程源与真实播放需另外验证。

## 免费部署到自己的 Cloudflare 账号

直接 Cloudflare 部署使用 Static Assets 托管前端，只有 `/api/*` 进入 Worker。无需数据库、对象存储或付费转码服务。

```bash
cd web
npm ci
npx wrangler login
npm run deploy
```

部署后 Wrangler 会返回 `https://hutv-web.<你的子域>.workers.dev`。先用免费默认域名验证页面、接口、播放在实际网络中的可达性，再绑定自己的域名。

### GitHub Actions 自动部署

仓库提供 [Deploy HuTV Web](../.github/workflows/deploy-web.yml) 工作流。推送到 `main` 且修改 `web/**` 或工作流文件时，先执行单元测试、构建、产物验证、Wrangler 打包检查和浏览器测试，通过后部署；PR 只检查，不部署。也可在 GitHub Actions 中选择此工作流，使用 `main` 分支手动 Run workflow。只修改 iOS 或根目录 README 不会触发部署。

首次启用，在仓库 **Settings → Secrets and variables → Actions → Secrets** 添加：

| Secret | 内容 |
| --- | --- |
| `CLOUDFLARE_API_TOKEN` | Cloudflare 创建的专用部署 API Token，使用 **Edit Cloudflare Workers** 模板并限定到托管 HuTV 的账号 |
| `CLOUDFLARE_ACCOUNT_ID` | 部署目标 Cloudflare 账号的 Account ID |

Token 在 [Cloudflare API Tokens](https://dash.cloudflare.com/profile/api-tokens) 创建；不要把 Token 写入代码、聊天或普通 Variables，也不要复制本机 Wrangler 的 OAuth 凭据。具体权限和配置见 [Cloudflare GitHub Actions 文档](https://developers.cloudflare.com/workers/ci-cd/external-cicd/github-actions/)。

部署完成会检查首页和 `/api/health`。默认检查当前公开地址；如果换账号、子域或域名，在仓库 Actions **Variables** 配置 `HUTV_WEB_URL` 为新的 HTTPS 站点地址。缺少凭据时部署步骤会明确报错，检查任务仍可运行。若此前启用了 Cloudflare 自带的 Git 构建，使用本工作流时应关闭对应自动构建，避免同一提交重复部署。


截至 2026-11-03，Workers Free 动态请求额度为每天 100,000 次、每次 10ms CPU；静态资源请求免费且不限量。每个搜索源请求独立消耗一次动态请求，转发等待不等于 CPU 时间。保持 Free 方案即可从小规模使用开始，不要把视频文件或媒体分片转发放进本项目的数据代理。具体额度以[Cloudflare 定价](https://developers.cloudflare.com/workers/platform/pricing/)和[静态资源说明](https://developers.cloudflare.com/workers/static-assets/billing-and-limitations/)为准。

### 自定义订阅和代理白名单

内置点播／直播域名及 `raw.githubusercontent.com` 默认允许通过服务器读取。订阅编辑中可按源选择请求模式，默认“自动”：先尝试浏览器直连，失败或 6 秒超时后使用代理；“浏览器直连”和“服务器代理”固定使用对应路径。CMS 搜索、详情、片库和直播列表均遵循此设置，JSON 单项导入可使用 `requestMode`（`auto`／`direct`／`proxy`），旧订阅默认为自动。此设置不改变视频流的直连路径。若源不允许跨域且不在内置白名单中，需要在 `wrangler.jsonc` 的 `vars.ALLOWED_ORIGINS` 中添加准确的源 origin，例如：

```json
{"ALLOWED_ORIGINS":"https://your-cms.example,https://your-playlist.example"}
```

部署后生效。只添加你信任的公开域名，不使用 `*`。重定向目标也必须在白名单中。代理限制为 HTTP(S)、同站 JSON POST、8KB 请求和 5MB 响应、15 秒超时、最多 3 次重定向；不转发浏览器 Cookie 或源账号。源 URL 中自带的查询令牌仍会发送给对应源，请勿公开分享含凭证的订阅。

视频及订阅源封面直接连接提供方；豆瓣封面使用仅允许固定豆瓣 CDN 地址的专用代理，不需要加入通用代理白名单。出现跨域、HTTP 混合内容或编码问题时，切换其他线路／源；在 Worker 添加 API 域名不能解决视频 CDN 的跨域限制。自用源接口可能拒绝云端 IP，需要实测。

## 数据与隐私

- 订阅和历史使用独立 IndexedDB 数据库 `hutv-web`，推荐缓存使用 `hutv-discovery`。正常播放约每 5 秒写入进度，暂停、切集和离开播放器时补存；强制关闭浏览器可能丢失最后几秒。
- 浏览器清理站点数据会删除订阅和历史，请在设置中导出备份。备份可能包含订阅令牌，不应提交到 GitHub。
- 本站不提供账户系统，不会自动把本机历史或订阅同步给其他设备或 iOS App。
- 代理把订阅请求发给源服务器，媒体和封面直接连接提供方；它们可能收到 IP 地址、请求关键词、时间和来源信息。界面字体请求 Google Fonts，失败时使用系统字体。
- `dist/` 是包含前端资源的独立 Worker 产物，可用于 Sites 预览；直接部署自己的 Cloudflare 账号使用 `wrangler.jsonc` 与 `client-dist/`，两者执行相同的 API 实现。

## 文件结构

- `src/`：页面、播放器、数据存储与客户端请求。
- `shared/`：独立的 Web 数据类型、默认订阅、演示内容与响应体大小限制。
- `worker/`：源白名单与订阅代理。
- `tests/`、`e2e/`：核心单元测试与浏览器流程测试。
- `scripts/`：独立 Worker 打包和产物验证。

## 内容来源

默认订阅与 iOS 版本的 `Core/Subscription/DefaultSubscriptions.swift` 初始保持一致，但 Web 使用自己的快照，后续分别维护；资源来源见仓库根目录 [README](../README.md)。

豆瓣推荐使用 `https://movie.douban.com/j/search_subjects` 网页 JSON 接口，分类与 iOS 版本一致。接口不是稳定性承诺的开放 API，可能限流或拒绝云端访问。封面只通过专用代理请求豆瓣图片域名，带固定的 User-Agent / Referer；浏览器与边缘节点缓存一天。推荐列表按“电影／剧集＋分类”分别存入浏览器 IndexedDB，默认只请求电影热门，其他分类在选中时才加载；手动刷新只更新当前分类。

公开演示订阅和影片素材已移除。升级时会删除旧版演示订阅及其观看历史，保留其他订阅和进度。

订阅资源仅供学习研究用途。

### 公共订阅目录

[Refresh public sources](https://github.com/xiahouzuoxin/HuTV/actions/workflows/update-sources.yml) 每月 1 日北京时间 03:23 运行。也可打开该页，选择 **Run workflow → main → Run workflow**，提前检查。修改目录生成器、允许名单或该工作流并合入 main 也会触发检查。只在文件内容变化时更新独立的 [source-data 分支](https://github.com/xiahouzuoxin/HuTV/tree/source-data)。该分支只存放 manifest.json、vod.json、live.json 和 metadata.json，更新不会触发 Web 部署。Actions 需要仓库 contents 写权限。

- 生成器读取仓库默认源记录中使用的 [CMS 目录](https://github.com/cms-player/vod-source/blob/main/source.json) 和 [IPTV-org 列表](https://github.com/iptv-org/iptv/blob/master/PLAYLISTS.md)。只检查 shared/publicSources.ts 明确列出的 HTTPS 接口和列表，拒绝跳转，不运行第三方代码。仅检查 CMS 列表和频道清单格式，无法保证播放质量和地区可用性。整类失败时保留上次成功结果。新增的代理例外只允许固定 CMS 路径和应用所需查询参数。
- 「偏好设置 → 高级设置 → 自动管理片源」可关闭公共目录、单独停用新增源、重置本地评分或立即拉取已发布目录。13 个点播和 3 个直播默认订阅仍随客户端提供，更新不覆盖个人配置。公共目录通过 GitHub Raw 直连，浏览器每 24 小时检查版本，未变化时仅取 manifest。校验失败保留本地副本。没有可用副本时仍可用原有订阅。
- 搜索根据本地请求结果、响应速度和起播表现排序，普通智能搜索持续补查，直到 3 个不同的源返回非空结果或查完全部启用的点播源。可手动搜索全部。自动匹配缓存 6 小时，普通搜索 30 分钟，直播列表 12 小时。播放详情实时获取。自动换线最多尝试 3 条不同地址，手动指定后暂停自动切换。聚合直播按频道名合并不同清晰度，保留地区和语言标记。
- 缓存和评分只保存在本机 IndexedDB，不随公共目录上传。搜索词会发送到选中的上游接口，跨域失败时根据请求模式使用现有代理。清除浏览器站点数据会移除本地配置，请提前备份。
