# HuTV

**[打开 Web TV](https://hutv-web.monkeyzx.workers.dev/)** · [下载 iOS 版本](https://github.com/xiahouzuoxin/HuTV/releases/latest) · [v1.2.0 更新说明](Docs/Release/v1.2.0.md) · [Web 部署说明](web/README.md)

HuTV 是一个面向浏览器、iPhone 和 iPad 的点播与直播播放器。打开片库就能浏览电影、搜索剧集，也可以直接进入直播选台。无需登录，首次使用已配好默认片源。

[iOS 操作指南](Docs/Features.md) · [批量导入订阅](Docs/BatchSubscriptions.md) · [安装与续期](Docs/SigningRefresh.md)

## 从片库开始

- **发现影片**　左右滑动「今日精选」，或按电影、剧集和标签浏览。精选取自豆瓣热门电影前五部。榜单提供选片参考，实际可播放内容由片源决定。
- **搜索和选集**　点击搜索框查看最近搜索。搜索结果按片名、年份和类型合并，选择影片后可以查看简介、切换线路和正倒序选集。明确标注季号的剧集支持分季，长剧每 36 集分组。
- **继续观看**　从首页或观看历史回到上次的集数和进度。遇到播放失败时，可让播放器尝试其他可用线路，也可以在播放器中手动切换。首次展开「播放选项」会查找全部启用片源。点击右侧刷新按钮可绕过缓存重新匹配当前影片。
- **在线直播**　播放器与频道表同屏。按分组、最近观看或频道名称筛选，用上一台和下一台在当前列表中循环切换。

| | Web TV | iOS / iPadOS |
| --- | --- | --- |
| 使用方式 | [浏览器直接打开](https://hutv-web.monkeyzx.workers.dev/) | iOS / iPadOS 17 及以上 |
| 播放器 | 浏览器原生播放和 HLS.js | AVPlayer 和 MobileVLCKit |
| 操作 | 鼠标、键盘、触屏 | 触屏手势、横屏全屏 |
| 数据位置 | 当前浏览器的站点存储 | App 本机存储 |

两个客户端分别保存订阅、搜索记录、观看进度和设置，不会跨设备同步。清除站点数据或删除 App 前，请先确认需要保留的内容。

## 片源如何更新

内置的 13 个点播接口和 3 个直播列表会保留。开启「自动管理片源」后，客户端每天检查一次 GitHub 上的[公共目录](https://github.com/xiahouzuoxin/HuTV/tree/source-data)。版本有变化时才下载和校验新列表。更新失败时可继续使用本机已有片源。

「立即更新」会检查已经发布的目录，不会启动 GitHub Actions。维护者可在 [Refresh public sources](https://github.com/xiahouzuoxin/HuTV/actions/workflows/update-sources.yml) 手动运行检查。该任务每月自动运行一次，发布目录无需重新部署 Web 或重新安装 App。

要添加自己的片源，请进入「设置 → 高级设置 → 订阅管理」。支持标准 CMS JSON、M3U、TXT 等格式。iOS 还可以读取 TVBox 配置中的兼容条目，不能执行 JAR 爬虫。

## 本地开发

### Web TV

安装 Node.js 22.22+ 和 npm，在仓库根目录运行以下命令。

```sh
cd web
npm ci
npm run dev
```

按终端提示打开本地地址。测试、构建和 Cloudflare Workers 部署步骤见 [Web 开发指南](web/README.md)。

### iOS 和 iPadOS

在安装了 Xcode 和 iOS 模拟器运行时的 Mac 上准备工程。

```sh
brew install xcodegen
./scripts/fetch-vlckit.sh
xcodegen generate
open HuTV.xcodeproj
```

下载脚本会校验 MobileVLCKit 的 SHA-256。选择 HuTV Scheme 和本机已安装的模拟器，按 ⌘R 运行，按 ⌘U 测试。真机运行需在 Xcode 中选择自己的签名团队和 Bundle ID。

使用 Sideloadly 安装时，从 [Releases](https://github.com/xiahouzuoxin/HuTV/releases) 下载未签名 IPA 和校验文件，或在 Mac 上运行 `./scripts/package-ipa.sh` 生成 `output/HuTV.ipa`。覆盖安装时请沿用原有签名账号和应用标识。参见[签名与续期](Docs/SigningRefresh.md)及[发布清单](Docs/Release/Checklist.md)。

## 隐私与使用范围

HuTV 不托管影视内容。榜单、海报、搜索、节目单和播放请求会访问第三方服务，参与匹配的点播接口会收到片名或关键词。Web 端部分数据请求经过 Worker 转发，视频由客户端直接加载。网络、地区和播放器格式支持都会影响可用性。

请只使用可信且有权访问的内容，避免公开含令牌、Cookie 或个人凭据的订阅链接。详见 [App 隐私说明](App/Resources/PrivacyPolicy.txt)。
