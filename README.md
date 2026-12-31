# Bluebird Relationship Tree（X 关系树）

在本机看清你在 X（Twitter）上最常互动、最常刷到、最常回访的人。**零服务器上传、不索取密码、不改动你的账号状态**；直接打开网页就能体验示例、模拟演练或导入 X 官方存档，装上轻量 Chrome / Edge 伴侣扩展后即可一键同步近期 X 记录并边刷边记。

👉 **[立即在线体验](https://bake-bread.github.io/bluebird-relationship-tree/)** · **[下载伴侣扩展 / 离线单文件版](https://github.com/BAKE-bread/bluebird-relationship-tree/releases)** · **[术语与网址说明](./docs/使用说明与术语对照.md)**

![关系树主视图（晴樱雾蓝主题）](./docs/images/preview-family-tree.png)

![全部分支三列联动视图（晴樱雾蓝主题）](./docs/images/preview-branches.png)

---

## 快速上手

按你的需求任选一种方式，最快 30 秒就能看到效果：

### 1. 先看看效果（无需安装、无需登录）
- 直接打开 **[在线演示页](https://bake-bread.github.io/bluebird-relationship-tree/)**，或从 [Releases](https://github.com/BAKE-bread/bluebird-relationship-tree/releases) 下载单文件 `*-demo.html` 用浏览器双击打开；
- 点任意人物卡片即可查看互动明细，也可以点右上角 `···` → **交互演练**，在虚构时间线里体验刷到、停留与回访的记录方式。

### 2. 导入 X 官方存档（无需安装扩展）
- 点顶栏 **导入数据**，直接拖入从 X 下载的数据归档 `.zip`（或本工具之前导出的 `.json` 备份），全部解析在当前浏览器本地完成。

### 3. 连接实时 X 账号（安装一次伴侣扩展）
1. 前往 **[Releases](https://github.com/BAKE-bread/bluebird-relationship-tree/releases)** 下载最新版的 `x-relationship-tree-*-extension.zip` 并解压到本地文件夹；
2. 在 Chrome 地址栏打开 `chrome://extensions`（Edge 打开 `edge://extensions`），开启右上角 **开发者模式**，点击 **加载已解压的扩展程序**，选中包含 `manifest.json` 的文件夹（扩展在浏览器里显示名称为 **X 关系树**）；
3. 保持浏览器里有一个已登录 `https://x.com` 的标签页，回到本工具网页刷新，顶栏会出现 **切到我的数据**——授权一次只读 `x.com` 权限后，点击 **同步 X** 即可。

> **小提示**：已有历史 `.json` 备份时，先导入还是先同步都可以，工具会自动去重合并；更换浏览器前在页脚「查看位置与备份」导出一份 JSON 即可带走。

---

## 隐私与安全

- **最小只读权限**：伴侣扩展仅申请 `storage`、`scripting` 与可选的 `https://x.com/*` 只读权限，不会发帖、点赞、转帖或改动关注状态，也不会索取账号密码。
- **纯本地存储**：全部记录只保存在当前浏览器的 `IndexedDB（x-relationship-tree-v1）`，不经过任何第三方服务器，随时可一键导出 JSON 或彻底清空。
- **默认脱敏分享**：点击 **存图 / 导出** 生成 PNG 时，默认只包含公开互动；「主动回访」「时间线常刷」「本地列表」等私密记录需手动勾选后才会入图。

---

## 主要功能

- **主次分明双视图**：首屏默认展示 **关系树**（支持 **家族树** / **分类树** 切换），一眼看清核心联系人；切到 **全部分支** 可按「我的列表、最近回复、主动回访、时间线常刷、关注关系」五类完整细查，点选任意账号多列同步高亮。
- **两套温和配色**：顶栏 `···` 菜单可在 **晴樱雾蓝**（默认）与 **墨白拾光** 之间切换，适合长时浏览与截图分享。
- **本地列表分组**：可以把未关注但常看的账号加入自建本地列表，追加成员与新建列表清晰分区，避免误改原列表名。
- **按时间与来源筛选**：支持 `7 天 / 30 天 / 90 天` 窗口切换，以及按 `全部时间线 / 为你推荐 / 正在关注 / 列表时间线` 过滤互动明细。

更详细的 X 网址映射、信号口径与术语解释见 [docs/使用说明与术语对照.md](./docs/使用说明与术语对照.md)。

---

## Accessibility（无障碍支持）

- **键盘可完整操作**：弹窗均基于原生 `<dialog>` 实现焦点捕获与 `Escape` 关闭；顶栏 `···` 菜单支持 `Escape` 关闭并自动还原焦点，支持 `↑ / ↓ / Home / End` 键导航。
- **高对比度与清晰焦点**：两套主题文本对比度均按 WCAG 常规标准校核，所有交互按钮具备清晰的键盘焦点轮廓。
- **移动端适配**：手机端点击树图人物卡片后自动滚动至「关系详情」并提供「↑ 返回树图」快捷按钮，主要筛选项与顶栏按钮在窄屏下加大触控热区。

---

## Contributing（参与贡献）

欢迎提 Issue 和 Pull Request！由于 X 网页端 DOM 与接口经常调整，如果你遇到某项记录读不到或分类异常：
- 提交 Issue 时附上 **X 当前页面路径**（例如 `/notifications`、`/i/history`）和简短现象描述，就能大幅加快定位；
- 提交代码前请确保本地通过 `npm run check`、`npm test` 与 `npm run test:e2e`。

<details>
<summary>开发者命令与自动化发布说明（点击展开）</summary>

需要 **Node.js 22.12+**。

```powershell
# 安装依赖并启动本地网页端（默认 http://localhost:5173/）
npm ci
npm run dev

# 类型检查、单元测试、端到端测试与全量构建
npm run check
npm test
npx playwright install chromium
npm run test:e2e
npm run build
```

- **GitHub Pages 自动部署**：推送到 `main` 分支会触发 [`.github/workflows/pages.yml`](./.github/workflows/pages.yml)，自动构建并发布单文件网页版。
- **GitHub Release 自动打包发布**：手动推送版本标签（支持 `v0.7.3` 或 `0.7.3` 格式）会触发 [`.github/workflows/release.yml`](./.github/workflows/release.yml)，自动运行检查、单元测试、构建并上传 `*-demo.html`、`*-extension.zip` 与 `SHA256SUMS.txt` 到对应 Release：

```powershell
git tag v0.7.3
git push origin main
git push origin v0.7.3
```

可选的 Python + Polars 分支排序评测脚本：

```powershell
npm run eval:fixture
uv run --project evaluation python evaluation/compare.py .eval/evaluation-input.json
```

</details>

---

## License

本项目采用 [GNU General Public License v3.0 (GPLv3)](./LICENSE) 开源协议；打包字体与第三方依赖声明见 [public/THIRD_PARTY_NOTICES.txt](./public/THIRD_PARTY_NOTICES.txt)。
