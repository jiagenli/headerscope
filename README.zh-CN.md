<div align="center">
  <img src="icons/icon128.png" alt="HeaderScope" width="76" height="76">
  <h1>HeaderScope</h1>
  <p><strong>面向多环境并行联调的开源 Chromium HTTP Header 扩展：默认全局即开即用，按原生彩色标签组隔离多套环境。</strong></p>
  <p>
    <a href="https://github.com/jiagenli/headerscope/releases/latest"><img src="https://img.shields.io/github/v/release/jiagenli/headerscope?color=2563eb&label=release" alt="Latest Release"></a>
    <a href="https://github.com/jiagenli/headerscope/actions/workflows/ci.yml"><img src="https://github.com/jiagenli/headerscope/actions/workflows/ci.yml/badge.svg" alt="CI"></a>
    <a href="./LICENSE"><img src="https://img.shields.io/badge/license-MIT-2563eb.svg" alt="MIT License"></a>
    <img src="https://img.shields.io/badge/Manifest-V3-0d9488.svg" alt="Manifest V3">
    <img src="https://img.shields.io/badge/telemetry-0-475569.svg" alt="Zero Telemetry">
  </p>
  <p>
    <a href="./README.md">English</a> · <strong>简体中文</strong>
  </p>
  <p>
    <img src="docs/screenshots/quickstart-2-tab-group.png" width="760" alt="HeaderScope 跟随原生彩色标签组界面预览">
  </p>
</div>

---

## 为什么做 HeaderScope：解决多环境联调的「串环境」痛点

在微服务、特性分支（Feature Branch）、灰度发布或多租户系统的日常开发测试中，工程师经常通过注入 HTTP 请求头（比如 `X-Env: feature-checkout`、`X-Canary: v2`、`X-Tenant-Id: acme` 或不同测试账号的 `Authorization`），把同一个前端域名路由到不同的后端环境。

用传统 Header 插件（如 ModHeader 免费版或普通全局改头工具）跑这类场景时，往往会卡在三个地方：

1. **一改全改，多页面互相串环境**：规则默认对整个浏览器生效。左边标签页开着稳定基线环境做对照，右边标签页想测特性分支，只要在插件里切一下 Profile，两边发出的请求头就一起变了。为了同时看同一个系统的两套环境，很多人被迫同时打开 Chrome、Edge、无痕窗口，或者维护多个浏览器用户目录。
2. **单页绑定跨不过新开子页，同标题页面分不清谁是谁**：少数工具支持按单个 Tab ID 锁定规则，但在真实业务里点击「查看详情」新开标签页（`target="_blank"` / `window.open`）或经过一次单点登录跳转，新页面就丢了请求头。同时打开三四个后台页面时，浏览器标签栏标题一模一样，根本看不出哪个页面挂着哪套环境。
3. **商业插件越来越重，基础过滤与隔离纷纷收费**：ModHeader 闭源且陆续加入了账号登录、云同步引导与推广变现内容；部分同类商业插件（如 xHeader、Requestly）则把常用的域名过滤（Filters）或作用域隔离放进了付费订阅墙。

**HeaderScope 只保留「全局生效」和「跟随原生标签组」两种模式：**

```mermaid
flowchart LR
  subgraph W["同一个 Chromium 浏览器窗口"]
    B["未分组标签页<br/>Order Console (基线)"] -->|"不注入环境头"| S0["默认基线后端"]
    subgraph G["紫色原生标签组: Checkout v2"]
      T1["列表页 Tab"]
      T2["点击链接新开的子页 Tab<br/>(自动继承同一标签组)"]
    end
    G -->|"自动注入 X-Env: feature-checkout"| S1["特性分支后端"]
  end
```

- **日常单环境，默认「全局生效」**：新建 Profile 默认全局开启，填入 Header 立刻生效，不给简单改头场景增加额外步骤。
- **多环境并排对比，直接「跟随原生标签组（Tab Group）」**：将不同环境的 Profile 分别绑定到 Chrome 原生彩色标签组（支持一键用 Profile 的名称和颜色把当前页建组并绑定）：
  - **靠颜色一眼区分同标题页面**：浏览器顶部的彩色标签栏直接标出 `Checkout v2`、`Canary v2`，未分组页面保持纯净基线，开再多同名页面也不会混淆。
  - **组内新开子页自动继承，拖入拖出实时切换**：在 Chromium 标签组内点击链接新开的子标签页，浏览器会自动将其放入同一标签组，首跳请求直接带上该组 Header；把任意标签页拖入组即挂载规则，拖出组即恢复纯净。
  - **关组即归零，绝不泄漏到全局**：关闭标签组或移出组内最后一个标签页后，该 Profile 自动编译为 **0 条规则**，不会退化成全局规则污染其他页面。

## 与 ModHeader 等工具的核心对比

| 对比维度 | HeaderScope | ModHeader | 其他商业插件 / 基础开源插件 |
|---|---|---|---|
| **核心定位** | 单浏览器内多环境并行联调 + 轻量全局改头 | 通用 Header 修改，多环境隔离与高级能力偏向付费版 | 商业工具偏向重型云协作；基础开源插件大多仅支持全局开关 |
| **作用域与环境隔离** | **全局生效 + 原生彩色标签组**：同标题页面靠颜色直观区分，组内新开子页天然继承，拖入拖出实时更新 | 默认全局影响整个浏览器；按标签页或标签组锁定受订阅层级限制且配置入口较深 | 商业插件常对作用域锁定收费；基础插件无隔离，或仅按单 Tab ID 绑定（新开子页易丢头、同标题难辨认） |
| **URL 与资源过滤（Filters）** | **全部免费开放**：目标域名、排除域名、页面来源域、通配符 / RE2 正则、仅 `XHR/Fetch` 接口、HTTP 方法 | 高级过滤条件与多规则组合部分受限于 Pro 订阅 | 部分商业插件（如 xHeader）将 `Filters` 锁在付费通行证后；基础插件较少支持排除域或按资源类型过滤 |
| **粘贴带中文备注防踩坑** | **非 ASCII 值预警 + 一键拆分备注**：从工单或聊天记录连带复制了中文说明时即时提醒，一键把中文拆进 `Comment` 列，避免浏览器静默丢弃整条规则 | 无非 ASCII 规则失效提示或自动拆分 | 普遍无提示，Value 混入中文字符后规则在底层静默跳过，排查耗时 |
| **规则命中自检** | **内置规则命中测试器**：针对 Chrome DevTools *Copy as cURL* 看不到 `declarativeNetRequest` 注入头的盲区，直接预演结果并与浏览器 `testMatchOutcome` 交叉核验 | 需实际发包或借助外部回显服务验证 | 基础开源插件普遍无本地命中测试器 |
| **批量录入与配置迁移** | 直接粘贴整段 `curl -H ...` 命令或多行 `Name: Value` 自动拆行；**支持一键导入 ModHeader JSON**（默认暂停防误触） | 支持自身格式导入导出 | 基础插件大多只能逐行手填，不支持直接解析 `curl` 命令 |
| **开源、隐私与纯净度** | **MIT 开源，零账号、零广告、零遥测**，所有配置 100% 存储在本地 `chrome.storage.local` | 闭源，带账号体系、推广入口及历史广告注入争议 | 商业工具通常要求注册云端工作区账号 |

## 安装方式

### 方式一：从 GitHub Releases 下载安装包（推荐，无需命令行）

压缩包内仅包含构建好的纯净运行文件，无需安装 Git 或 Node.js：

1. 前往 [**GitHub Releases 最新版本**](https://github.com/jiagenli/headerscope/releases/latest) 下载 **`headerscope-v1.1.0.zip`**，解压到一个固定目录（使用扩展期间请保留该目录）。
2. 在 Chrome、Edge、Brave 或其他 Chromium 内核浏览器（Chrome 111+）地址栏打开 `chrome://extensions`。
3. 开启右上角 **开发者模式（Developer mode）**。
4. 点击左上角 **加载已解压的扩展程序（Load unpacked）**，选择解压出来的文件夹（或直接将该文件夹拖入 `chrome://extensions` 页面）。
5. 点击浏览器右上角扩展图标，将 **HeaderScope** 固定（Pin）到工具栏，方便随时观察当前页的图标亮蓝 / 变灰状态。

### 方式二：从源码构建（适合参与开发贡献）

```bash
git clone https://github.com/jiagenli/headerscope.git
cd headerscope
npm ci
npm run build
```

构建完成后，在 `chrome://extensions` 中点击 **加载已解压的扩展程序** 并选择本地 `headerscope` 目录。如需在本地打包纯净发布压缩包，执行 `npm run pack`（输出至 `dist/headerscope-v1.1.0.zip`）。

## 快速上手（图文指南）

### 第 1 步：全局启用请求头（即开即用）

点击左侧 `PROFILES` 旁的 **`+`** 新建 Profile（默认开启 **全局生效**），填入请求头或响应头后立即生效，浏览器工具栏图标同步点亮为**亮蓝色**并显示角标。左下角状态卡实时展示当前标签页命中的 Profile 与生效 Header 数。

<p align="center">
  <img src="docs/screenshots/quickstart-1-global.png" width="760" alt="第 1 步：全局生效模式">
</p>

### 第 2 步：按原生彩色标签组隔离多套环境

需要并排对比多套环境时，点击标题下方的 **跟随标签组**：
- 可直接下拉选择已有标签组（按「颜色圆点 + 组名 + 标签页数」展示）；
- 或点击 **+ 将当前页建组并绑定**，原地创建与 Profile 同名同色的原生标签组。组内新开子标签页自动继承同一套 Header，组外页面保持纯净基线。

<p align="center">
  <img src="docs/screenshots/quickstart-2-tab-group.png" width="760" alt="第 2 步：跟随原生彩色标签组">
</p>

### 第 3 步：整段粘贴 `cURL` 命令（或一键导入 ModHeader 备份）

不用逐格手敲：点击 **批量粘贴**（或直接粘贴到空的 Header `Name` 输入框），贴入接口文档或抓包复制的 `curl -H ...` 命令或多行 `Name: Value` 文本，自动拆分为结构化行并忽略 `-d` 请求体。若需迁移旧配置，点击右上角 **`⋯` -> 导入 JSON** 即可直接导入 ModHeader 导出的 JSON（默认保持暂停防误触）。

<p align="center">
  <img src="docs/screenshots/quickstart-3-curl-paste.png" width="760" alt="第 3 步：批量粘贴 cURL 命令">
</p>

### 第 4 步：精确过滤域名与接口类型（避免静态资源 CORS 报错）

切换到 **Filters** 页签，可指定目标域名（`Request domains`）、排除单点登录或 CDN 子域（`Exclude domains`）、限制 URL 通配符 / RE2 正则，或勾选 **仅接口 (XHR/Fetch)** 只对接口请求加头，不触碰图片、样式与脚本资源。

<p align="center">
  <img src="docs/screenshots/quickstart-4-filters.png" width="760" alt="第 4 步：精细化域名与资源过滤">
</p>

### 第 5 步：免抓包自检规则命中结果

由于 Chrome DevTools 的 *Copy as cURL* 不会显示 `declarativeNetRequest` 在网络层注入的请求头，点击右上角 **`⋯` -> 测试命中**，即可查看冲突消解后的最终 `SET` / `APPEND` / `REMOVE` 明细，并与浏览器原生 `testMatchOutcome` 交叉核验。

<p align="center">
  <img src="docs/screenshots/quickstart-5-tester.png" width="760" alt="第 5 步：内置规则命中测试器">
</p>

## 状态与规则参考

### 工具栏图标状态说明

| 当前状态 | 工具栏图标 | 角标（Badge）与悬停提示（Tooltip） |
|---|---|---|
| **当前页命中 1 个 Profile** | 亮蓝色 | 优先显示自定义角标（1 至 4 个字符），留空则取名称前 2 个字符；悬停显示 Profile 名称与生效 Header 数量 |
| **当前页同时命中多个 Profile** | 亮蓝色 | 显示生效 Profile 数量（如 `2`）；悬停逐行展示各 Profile 详情 |
| **当前页无生效规则** | 暗灰蓝 | 无角标；提示 `HeaderScope · 当前页未启用` |
| **位于扩展编辑页或浏览器内部页，且有全局规则开启** | 亮蓝色 | 显示已启用的全局 Profile 角标或数量；若仅开启了后台标签组规则则保持暗灰蓝 |
| **开启顶栏「全局暂停」** | 全部暗灰蓝 | 清空所有角标；提示 `HeaderScope · 全局已暂停` |

### 优先级与冲突消解规则

- Profile 列表与 Header 行均支持通过上下箭头调整优先级：排在前面的 Profile 优先于后面的 Profile；同一 Profile 内排在前面的行优先于后面的行。
- 对同一侧（请求头或响应头）的同名 Header：
  - 高优先级的 `Remove` 会阻止本扩展后续对该 Header 的 `Set` 或 `Append`；
  - 高优先级的 `Set` 或 `Append` 会阻止后续低优先级的 `Set`，但仍允许后续低优先级的 `Append` 追加。
- 根据 Chromium `declarativeNetRequest` 规范，**请求头**的 `Append` 仅限 21 个标准 HTTP 列表头（`accept`、`accept-language`、`cache-control`、`cookie`、`user-agent`、`x-forwarded-for` 等），自定义请求头会自动保护为 `Set`；**响应头**支持对任意合法名称执行 `Append`。

## 目录架构与本地测试

| 路径 | 职责说明 |
|---|---|
| `manifest.json` | Manifest V3 清单、权限声明（`declarativeNetRequest`、`declarativeNetRequestFeedback`、`storage`、`tabs`、`tabGroups`）与明暗双态图标定义 |
| `background.js` | 串行同步 `sessionRules`、浏览器会话生命周期管理、原生标签组成员变更监听、按标签页与焦点窗口同步工具栏图标及角标 |
| `core/state.js` | 不可变配置模型、同字段连续输入自动合并的 Undo/Redo 历史栈、旧配置平滑迁移及原生 / ModHeader JSON 导入导出 |
| `core/rules-compiler.js` | 将 Profile 与实时标签组成员编译为 DNR 会话规则的纯函数编译器，以及请求/响应头优先级冲突模拟器 |
| `core/filters.js` | 通配符（`*`、`\|\|`、`^`、`\|`）与 RE2 正则校验、域名边界匹配与请求条件求值 |
| `core/paste.js`、`core/header-value.js` | `curl -H / --header` 词法解析、多行原生 Header 解析、非 ASCII 值检测与中文备注一键拆分 |
| `src/`、`index.html`、`build/` | 基于 React、Tailwind CSS v4、Radix UI 与 Lucide 图标构建的 780x560 弹窗及独立全屏编辑页（支持明暗双主题，Vite 本地打包） |
| `core/tester-worker.js` | 带超时保护的独立 Web Worker 规则命中预演引擎 |

本地开发与测试需 **Node.js 22.12+**：

```bash
npm ci
npm run build
npm test
```

143 项自动化测试完整覆盖 DNR 规则编译、RFC 7230 Header 校验与 CRLF 注入拦截、标签组创建/拖拽/关闭归零、浏览器重启防组 ID 错绑、优先级冲突消解、ModHeader 与 `cURL` 解析、非 ASCII 备注拆分及 React 界面交互。

## 开源许可

基于 [MIT License](./LICENSE) 开源发布。
