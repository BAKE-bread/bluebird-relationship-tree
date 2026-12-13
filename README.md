# Bluebird Relationship Tree (`v0.7.2`)

面向 X（Twitter）网页版的本地只读关系树工具（仓库：[`BAKE-bread/bluebird-relationship-tree`](https://github.com/BAKE-bread/bluebird-relationship-tree)）。采用 **网页优先 + 一次安装伴侣扩展** 架构：可以直接打开网页体验示例、交互演练或拖入 X 归档 ZIP；装好轻量伴侣扩展后，在本地或 `github.io` 静态网页中就能一键同步近期 X 数据，并在平时刷 X 时自动记录互动与关注状态。

详细网址映射、术语口径与 GitHub Pages / Releases 说明请见：[docs/使用说明与术语对照.md](./docs/使用说明与术语对照.md)。

## 核心特性

- **主次分明的双视图**：
  - **关系树（主视图）**：首屏默认展示 **家族树**（头号搭档、内容常看、同频挚友、常看与近期关注），并可一键切换 **分类树**（核心双向圈、主动偏爱、时间线常客、近期联系人）与共同关注圈子。
  - **全部分支（次视图）**：采用 `14px` 卡片字号展示完整 5 分支（我的列表、最近回复、主动回访、时间线常刷、关注关系）与 **三列独立纵向排布（左四短分支 + 右侧最长通高列）**，展开任意分支不会撑空相邻列；配套 NFKC/假名归一化账号搜索、互动明细、以及支持追加/新建/删除的本地列表管理。
- **双主题配色（零蓝紫按钮与图标）与脱敏存图**：内置 **晴樱雾蓝** 与 **墨白拾光** 两套主题，在顶栏 `··· 更多` 菜单中一键切换；「存图 / 导出」默认导出仅含公开互动的家族树/分类树高清连接图，勾选后可按需纳入主页回访与本地列表。
- **适配近期 X 改版的只读信号覆盖**：
  - **后台同步 + 日常浏览双路采集**：覆盖 `/home` 推荐/关注/固定列表、`/notifications` 实时通知、`/i/timeline` 聚合流、`/i/history`（书签）与 `/i/history/likes`（喜欢），以及 X 拆分后的个人主页三标签页（`/{me}` `UserOriginalsTimeline`、`/{me}/with_replies` `UserRepliesTimeline`、`/{me}/reposts` `UserRepostsTimeline`）。
  - **GraphQL + REST 只读镜像（`x-tap`）**：适配新版 GraphQL `relationship_counts` 关注/粉丝总数、`NotificationsTimeline` ISO 时间戳，并通过他人主页的 `1.1/friends/following/list.json` 解析共同关注（即使 DOM 头像已改为 `UserAvatar-Container-unknown`），避免产生无效账号记录；快速拖动时间线后自动进行 `220ms` 稳定重检。
  - 右侧「关系详情」将互动事实拆分为不跨词折行的原子标签，优先置顶有记录的互动维度。
- **透明本地存储与开发目录落盘**：
  - 页脚「查看位置与备份」弹窗首屏突出已存量、保存到硬盘（JSON）与导入恢复，并将 IndexedDB 路径（`x-relationship-tree-v1`）与 F12 查验说明收纳至可展开项。
  - 在 `npm run dev` 本地回环开发模式下，弹窗额外提供「写入开发目录（`local-data/latest.json`）」按钮（`local-data/` 已被 `.gitignore` 排除）。

## 本地回环（localhost）快速运行

需要 Node.js 22.12 或更新版本：

```powershell
npm ci
npm run dev
```

启动后在 Chrome / Edge 访问 `http://localhost:5173/`。

### 伴侣扩展一次加载（与网页自动桥接）
1. 前往仓库 [Releases](https://github.com/BAKE-bread/bluebird-relationship-tree/releases) 下载并解压 `*extension.zip`（或本地运行 `npm run build` 生成 `.output/chrome-mv3/`）。
2. 在 Chrome 打开 `chrome://extensions`（Edge 打开 `edge://extensions`），开启开发者模式，点「加载已解压的扩展程序」选中包含 `manifest.json` 的目录。
3. 回到 `http://localhost:5173/` 或已部署的 `github.io` 页面刷新，顶栏会自动显示「切到我的数据」，点击后即可授权一次 `x.com` 只读权限并同步。如存有历史 JSON 备份，任意顺序导入或同步均可自动合并。

## 测试与构建

```sh
npm run check
npm test
npx playwright install chromium
npm run test:e2e
npm run build
```

可选的 Python + Polars 评测脚本用于校验分支前 3 召回率：

```sh
npm run eval:fixture
uv run --project evaluation python evaluation/compare.py .eval/evaluation-input.json
```
