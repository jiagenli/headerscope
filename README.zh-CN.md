<div align="center">
  <img src="icons/icon128.png" alt="HeaderScope" width="76" height="76">
  <h1>HeaderScope</h1>
  <p><strong>支持按标签页独立隔离与跨页自动继承的 Chromium HTTP 请求头 / 响应头扩展。</strong></p>
  <p>
    <a href="https://github.com/jiagenli/headerscope/releases/latest"><img src="https://img.shields.io/github/v/release/jiagenli/headerscope?color=2563eb&label=release" alt="Latest Release"></a>
    <a href="https://github.com/jiagenli/headerscope/actions/workflows/ci.yml"><img src="https://github.com/jiagenli/headerscope/actions/workflows/ci.yml/badge.svg" alt="CI"></a>
    <a href="./LICENSE"><img src="https://img.shields.io/badge/license-MIT-2563eb.svg" alt="MIT License"></a>
    <img src="https://img.shields.io/badge/Manifest-V3-0d9488.svg" alt="Manifest V3">
    <img src="https://img.shields.io/badge/dependencies-0-475569.svg" alt="Zero Dependencies">
  </p>
  <p>
    <a href="./README.md">English</a> · <strong>简体中文</strong>
  </p>
</div>

---

## 为什么做 HeaderScope

常见的 HTTP Header 浏览器插件默认按**整个浏览器全局生效**。当你需要同时打开多个标签页对比不同测试环境、预发分支或不同鉴权账号（且共享同一个浏览器的登录 Cookie）时，在一个页面切换环境会瞬间污染所有其他已打开的标签页；而单纯暴露底层 `declarativeNetRequest` `tabIds` 参数的规则编辑器，一旦在页面内点击链接弹出新标签页（`target="_blank"` 或 `window.open`），新标签页的 `tabId` 改变就会立刻丢失请求头。

**HeaderScope** 将「单标签页独立作用域」设计为默认的一键工作流：

- 在同一个浏览器窗口中，**标签页 A** 启用环境 1、**标签页 B** 启用环境 2、**标签页 C** 保持原始环境，共享登录态且互不干扰。
- 从已启用规则的页面新点开的子标签页，会自动跨页面继承父标签页的生效 Profile（支持多跳打开）。
- 关闭所有已绑定的标签页后，该 Profile 自动归零（编译 **0 条规则**），绝不退化为全局规则污染其他页面。
- 当前页有规则生效时工具栏图标呈**亮蓝色 + 自定义短角标**；当前页未启用或全局暂停时自动切换为**暗灰蓝图标**，一眼可辨。

## 核心特性

| 能力 | 说明 |
| :--- | :--- |
| **单标签页一键开关** | 默认模式下，打开弹窗点击右上角 **▶ 在当前页启用** 即可对该标签页生效，再次点击仅在当前页停用；需要全局生效时可在 `Filters` 中显式切换为「全局所有标签页」。 |
| **新开子标签页自动继承** | 同时监听 `tabs.onCreated`（`openerTabId`）与 `webNavigation.onCreatedNavigationTarget`（`sourceTabId`），页面内打开新标签页自动继承父页规则，可按 Profile 独立开关。 |
| **`cURL` 与多行 Header 智能粘贴** | 支持直接粘贴多行 `Name: Value` 原生头，或整段 `curl ... -H 'Key: Value' --header "Key2: Value2"` 命令（也可直接粘贴到空的 Header Name 输入框）自动拆分为结构化行，并忽略 `-d` 请求体内的干扰内容。 |
| **精细化 MV3 过滤（Filters）** | 支持组合目标接口域名（`Request domains`）、排除域名（`Exclude domains`）、页面来源域名（`Main tab domains`）、URL 通配符（`*/api/v1/*`、`\|\|api.example.com^`）、RE2 预检正则、请求资源类型（一键选 `仅接口 XHR/Fetch` 或 `仅页面文档`）以及 HTTP 方法（`GET`、`POST` 等）。 |
| **内置规则命中测试器** | Chrome 开发者工具的 *Copy as cURL* 不会显示 `declarativeNetRequest` 在底层网络栈写入的请求头。通过 **`⋯ → 测试命中`** 可在隔离 Web Worker 中预演冲突消解后的最终 Header 修改明细，并与浏览器原生 `declarativeNetRequest.testMatchOutcome` 交叉核验规则 ID。 |
| **无缝迁移 ModHeader 备份** | 原生支持直接导入 ModHeader 导出的 JSON 文件（单个 Profile 或数组），自动映射名称、角标、备注、请求/响应头及兼容 URL 正则；导入后默认处于未启用态，防止大批量导入瞬间污染当前浏览会话。 |
| **现代组件 · 零遥测** | React、Tailwind CSS v4、Radix 控件与 Lucide 图标通过 Vite 本地打包，无需登录账号，无分析统计或远程 UI 资源。 |

## 安装方式

### 方式一：从 GitHub Releases 下载安装包（推荐，无需命令行）

适合直接安装使用，压缩包内仅包含纯净运行文件（不含测试与开发脚本）：

1. 前往 [**GitHub Releases 最新版本**](https://github.com/jiagenli/headerscope/releases/latest) 下载 **`headerscope-v1.0.1.zip`**，解压到一个固定目录（注意保留该目录不要删除）。
2. 在 Chrome、Edge、Brave 或其他 Chromium 内核浏览器（Chrome 111+）中打开 `chrome://extensions`。
3. 开启右上角 **开发者模式（Developer mode）**。
4. 点击左上角 **加载已解压的扩展程序（Load unpacked）**，选择解压出来的 `headerscope-v1.0.1` 文件夹（或直接将该文件夹拖入 `chrome://extensions` 页面）。
5. 建议在浏览器右上角扩展菜单中将 **HeaderScope** 固定（Pin）到工具栏，便于随时查看图标明暗与角标状态。

### 方式二：克隆源码（适合参与开发贡献）

先安装依赖并构建 UI 静态资源，再加载源码目录：

```bash
git clone https://github.com/jiagenli/headerscope.git
cd headerscope
npm ci
npm run build
```

在 `chrome://extensions` 中加载构建后的 `headerscope` 目录。UI 改动后重新构建，再点击扩展的「重新加载」。如需在本地生成纯净发布压缩包，执行 `npm run pack`（产物输出至 `dist/headerscope-v1.0.1.zip`）。

## 快速上手

1. 打开需要调试的目标网页，点击工具栏中的 **HeaderScope** 图标。
2. 选择左侧已有的 `Development` 示例，或点击 `PROFILES` 旁边的 `+` 新建 Profile。
3. 添加请求头或响应头（支持 `Set`、`Append`、`Remove` 及行备注），或点击 **批量粘贴** 直接贴入从接口文档 / 抓包复制的 `curl` 命令：
   ```bash
   curl 'https://api.example.com/v1/orders' \
     -H 'Authorization: Bearer eyJhbGci...' \
     -H 'X-Environment: staging-blue'
   ```
4. 点击右上角 **▶ 在当前页启用**。
5. 刷新页面或重新触发接口请求：当前页工具栏图标变为**亮蓝色**并展示角标，其他标签页保持暗灰色、不受任何影响。

### 工具栏图标状态对照

| 当前状态 | 工具栏图标 | 角标（Badge）与悬停提示（Tooltip） |
| :--- | :--- | :--- |
| **当前页有 1 个 Profile 生效** | 亮蓝色 | 优先显示自定义角标（1–4 字符），留空则取名称前 2 个字符；悬停显示 Profile 名与生效 Header 数量 |
| **当前页有多个 Profile 同时生效** | 亮蓝色 | 显示生效 Profile 数量（如 `2`）；悬停逐行展示各 Profile 详情 |
| **当前页未启用任何规则** | 暗灰蓝 | 无角标；提示 `HeaderScope · 当前页未启用` |
| **顶栏开启了「全局暂停」** | 所有标签页均为暗灰蓝 | 清空所有角标；提示 `HeaderScope · 全局已暂停` |

### 进阶过滤与排障技巧

- **避免给静态资源触发多余的跨域 `OPTIONS` 预检**：在 `Filters` 页签将「请求类型」切换为 **仅接口 (XHR/Fetch)**，仅对 `xmlhttprequest` / `fetch` 接口请求注入自定义头，不触碰图片、样式表和脚本资源。
- **主域生效但排除登录/CDN 子域**：在 `Request domains` 填入 `example.com`，并在 `Exclude domains` 填入 `sso.example.com`（排除规则优先级始终高于包含规则）。
- **免抓包验证规则是否命中**：打开 **`⋯ → 测试命中`**，默认自动带入当前标签页 URL，选择请求类型与方法后点击「测试命中」，即可查看最终生效的 `SET` / `APPEND` / `REMOVE` 明细以及 `Chrome 核验一致` 结果。

### 优先级与冲突消解规则

- Profile 列表与 Header 行均支持通过 `↑` / `↓` 调整顺序：排在前面的 Profile 优先于后面的 Profile；同一 Profile 内排在前面的行优先于后面的行。
- 对同一侧（请求头或响应头）的同名 Header：
  - 高优先级的 `Remove` 会阻止本扩展后续对该 Header 的修改；
  - 高优先级的 `Set` 或 `Append` 会阻止后续低优先级的 `Set`，但仍允许后续低优先级的 `Append` 追加。
- 根据 Chromium `declarativeNetRequest` 规范，**请求头**的 `Append` 仅限 21 个标准 HTTP 列表头（`accept`、`accept-language`、`cache-control`、`cookie`、`user-agent`、`x-forwarded-for` 等），自定义请求头在界面与编译器中会自动保护为 `Set`；**响应头**支持对任意合法名称执行 `Append`。

### 从 ModHeader 迁移

1. 在 ModHeader 中将配置导出为 JSON 文件。
2. 在 HeaderScope 中打开 **`⋯ → 导入 JSON`** 选择该文件。
3. 系统会自动迁移 `title`、`shortTitle`（自定义角标）、`headers`、`respHeaders`、`comment`（备注）、`appendMode` 以及通过 RE2 校验的 URL 过滤正则；不兼容的过滤项会在导入后列出提示，且支持点击顶栏 **`↶`（撤销）** 一键回退。

## 目录架构

| 路径 | 职责说明 |
| :--- | :--- |
| `manifest.json` | Manifest V3 扩展清单、权限声明与明暗两套图标配置 |
| `background.js` | 串行队列同步 `sessionRules`、浏览器会话 Epoch 生命周期管理、子标签页继承监听及按 Tab 更新图标与角标 |
| `core/state.js` | Profile 状态管理、同字段连续输入自动合并的 Undo/Redo 历史栈、旧数据归一化迁移及原生 / ModHeader JSON 导入导出 |
| `core/filters.js` | 通配符（`*`、`\|\|`、`^`、`\|`）与 RE2 正则语法预检、域名边界匹配与请求条件求值 |
| `core/rules-compiler.js` | 将 Profile 与实时标签页编译为合法 DNR 会话规则的纯函数编译器 + 请求/响应头优先级冲突模拟器 |
| `core/paste.js` | 字面量级 `curl -H / --header` 词法解析器、多行原生 HTTP 头解析与常用标准预设（`No-Cache`、`X-Request-ID`、`CORS *`） |
| `src/use-extension.js`、`src/components/draft-input.jsx` | 扩展快照订阅与本地输入草稿，保持输入焦点并按字段合并 Undo |
| `index.html`、`src/`、`build/` | 780×560 弹窗与独立全屏编辑标签页（支持 Light / Dark 双主题） |
| `src/tester.js`、`core/tester-worker.js` | 规则命中测试器交互及带超时保护的独立 Web Worker 模拟执行 |
| `tools/generate-icons.py` | 仅依赖 Python 标准库的 4 倍超采样抗锯齿图标生成脚本（输出 16/32/48/128 四档亮蓝与暗灰 RGBA PNG） |

## 本地开发与测试

需安装 **Node.js 22.12+**。核心测试使用 `node:test`，React 交互测试使用 jsdom 与 Testing Library：

```bash
npm ci
npm run build
npm test
npm run pack
```

全套 **全部自动化测试**覆盖：DNR Schema 约束、RFC 7230 Header 名称与 CRLF 注入拦截、多标签页隔离、多跳子页继承、浏览器重启防 `tabId` 复用误绑、优先级冲突消解、ModHeader 与 `cURL` 解析容错、Chromium 失焦点击事件时序及 PNG 像素级解码校验。

如需重新生成全部尺寸图标（仅使用 Python 3 标准库）：

```bash
python3 tools/generate-icons.py
```

## 开源许可

基于 [MIT License](./LICENSE) 开源发布。
