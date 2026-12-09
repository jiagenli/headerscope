<div align="center">
  <img src="icons/icon128.png" alt="HeaderScope" width="76" height="76">
  <h1>HeaderScope</h1>
  <p><strong>Open-source HTTP header manager for Chromium: instant global headers by default, side-by-side environment isolation via native colored Tab Groups.</strong></p>
  <p>
    <a href="https://github.com/jiagenli/headerscope/releases/latest"><img src="https://img.shields.io/github/v/release/jiagenli/headerscope?color=2563eb&label=release" alt="Latest Release"></a>
    <a href="https://github.com/jiagenli/headerscope/actions/workflows/ci.yml"><img src="https://github.com/jiagenli/headerscope/actions/workflows/ci.yml/badge.svg" alt="CI"></a>
    <a href="./LICENSE"><img src="https://img.shields.io/badge/license-MIT-2563eb.svg" alt="MIT License"></a>
    <img src="https://img.shields.io/badge/Manifest-V3-0d9488.svg" alt="Manifest V3">
    <img src="https://img.shields.io/badge/telemetry-0-475569.svg" alt="Zero Telemetry">
  </p>
  <p>
    <strong>English</strong> · <a href="./README.zh-CN.md">简体中文</a>
  </p>
</div>

---

## Why HeaderScope: Stop Cross-Polluting Browser Tabs During Multi-Environment Testing

When testing microservices, feature branches, canary deployments, or multi-tenant apps, engineers often route requests to a specific backend by injecting HTTP headers such as `X-Env: feature-checkout`, `X-Canary: v2`, `X-Tenant-Id: acme`, or test `Authorization` tokens.

Traditional header extensions like ModHeader (free tier) and basic Manifest V3 header injectors break down in three common situations:

1. **Global-only rules cross-pollute your other open tabs**: Switching a profile from `staging` to `feature-a` silently changes headers for every open tab in the browser. Comparing a baseline environment next to a feature branch of the exact same URL forces people to juggle Chrome, Brave, Incognito windows, or separate browser profiles.
2. **Single-tab locks break on child tabs and identical page titles**: Tools that bind rules to a single raw Tab ID lose your headers the moment a workflow opens a detail page in a new tab (`target="_blank"` / `window.open`) or redirects through SSO. Worse, when you have four tabs of the same web app open, their tab titles are identical, so you cannot tell which tab points to which backend environment.
3. **Commercial bloat, login prompts, and paywalled filters**: ModHeader is closed-source and carries account prompts, cloud sync upsells, and a history of ad-injection controversy. Newer commercial tools (such as xHeader or Requestly) lock basic domain filters or tab scoping behind paid subscriptions.

**HeaderScope solves this with a deliberate two-mode model:**

- **All tabs by default (zero friction)**: New profiles start enabled globally. Add a header and it works immediately across your browser.
- **Follow native Chrome Tab Groups when isolating environments**: Bind any profile to a native colored browser Tab Group, or create and bind a matching colored group from your current tab in one click:
  - **Visual clarity for identical-title tabs**: Chrome's colored tab strip labels `Feature A` in blue and `Staging` in green while ungrouped tabs hit your clean baseline, even when every tab shares the same title.
  - **Automatic child-tab inheritance and live drag-and-drop**: When you open a link in a new tab from inside a Chromium Tab Group, the browser places the child tab into the same group automatically, so its first request already carries your environment headers. Dragging any tab into or out of the group attaches or removes rules immediately.
  - **Fail-closed safety**: Closing a group or moving its last tab out compiles **0 rules**. A group-scoped profile never falls back to global rules.

## How HeaderScope Compares

| Dimension | HeaderScope | ModHeader | Other Commercial / Basic Open-Source Tools |
|---|---|---|---|
| **Primary Focus** | Side-by-side multi-environment testing in one browser + fast daily header editing | General header editing, with isolation and advanced workflows tied to paid plans | Commercial suites focus on cloud workspaces; basic open-source extensions usually only offer a global toggle |
| **Environment Isolation** | **Global + Native Colored Tab Groups**: visual color strips distinguish same-title tabs, child tabs in a group inherit automatically, drag in/out updates live | Global by default; tab or tab-group locking is restricted by subscription tier or buried in complex menus | Commercial tools often paywall scoping; basic extensions lack isolation or bind raw Tab IDs that lose child tabs and look identical on the tab bar |
| **URL &amp; Resource Filters** | **100% free**: request domains, excluded domains, main-tab domains, wildcard / RE2 regex, `XHR/Fetch only`, and HTTP methods | Advanced filter combinations partially gated behind Pro plans | Tools like xHeader lock `Filters` behind paid passes; basic extensions rarely support domain exclusions or resource-type filtering |
| **Non-ASCII Paste Guard** | **Instant warning + 1-click comment split**: catches trailing Unicode/CJK notes pasted from chat or tickets before Chromium silently drops the header | No non-ASCII drop warning or automatic note splitting | Typically silent failure: pasting a token with a trailing non-ASCII note causes Chromium DNR to skip the rule without explanation |
| **Rule Verification** | **Built-in Rule Match Tester**: solves the Chrome DevTools *Copy as cURL* blind spot (where DNR headers are omitted) and cross-checks Chrome's native `testMatchOutcome` | Requires live network capture or external echo endpoints | Rarely included in lightweight extensions |
| **Bulk Input &amp; Migration** | Paste full `curl -H ...` commands or raw `Name: Value` blocks to split into rows; **1-click ModHeader JSON import** (paused by default for safety) | Native import/export | Basic extensions usually require typing one input box at a time |
| **Open Source &amp; Privacy** | **MIT licensed, 0 accounts, 0 ads, 0 telemetry**; all data stays in local `chrome.storage.local` | Closed-source, account login prompts, promotional content, and adware controversy history | Commercial tools often require cloud workspace sign-in |

## Common Workflows

### 1. Compare Baseline vs. Feature Branch Side by Side on the Same URL

Open two tabs of the same web application:
- Leave **Tab A** ungrouped so it hits your default baseline backend.
- On **Tab B**, open **HeaderScope**, switch the profile scope to **Follow tab group**, and click **Group current page and bind**.

Tab B gets a colored native browser group matching your profile's name and color, and the HeaderScope toolbar icon turns **bright blue** with your profile badge. Any child tab opened from Tab B automatically joins that group and receives the same headers. When you switch back to Tab A, the toolbar icon dims to slate-gray and requests remain untouched.

### 2. Paste Headers Straight from `cURL` Commands or Ticket Notes

- **Paste an entire `curl` command**: Click **Bulk Paste** (or paste directly into an empty header `Name` field) with a command copied from API docs or DevTools, such as `curl 'https://api.example.com/v1/orders' -H 'Authorization: Bearer ...' -H 'X-Env: staging' -d '{"id":1}'`. HeaderScope extracts every `-H` / `--header` pair into structured rows and ignores `-d` request body content.
- **Clean up trailing ticket notes in one click**: If you paste an environment token copied from a ticket or chat message with a trailing non-ASCII annotation, Chromium's network stack would normally skip the header. HeaderScope flags non-ASCII characters inline and lets you split trailing notes into the `Comment` column in one undoable click.

### 3. Target API Calls Only Without Breaking Static Asset CORS

Injecting custom request headers across an entire domain often triggers unwanted `OPTIONS` CORS preflight failures on CDN images, fonts, and scripts. Open the **Filters** tab to narrow your blast radius:
- Select **XHR/Fetch only** under resource types so custom headers only attach to `xmlhttprequest` and `fetch` calls.
- Add `example.com` to **Request domains** and carve out `sso.example.com` or `cdn.example.com` under **Exclude domains**.
- Need local frontend CORS bypass headers too? Switch to **Response headers** and pick the **CORS \*** preset.

## Installation

### Option 1: Download from GitHub Releases (Recommended)

No Git, Node.js, or command line required:

1. Download **`headerscope-v1.1.0.zip`** from the [**Latest Release**](https://github.com/jiagenli/headerscope/releases/latest) page and unzip it into a permanent folder (keep this folder on disk while using the extension).
2. Open `chrome://extensions` in Google Chrome, Microsoft Edge, Brave, or any Chromium-based browser (Chrome 111+).
3. Enable **Developer mode** in the top-right corner.
4. Click **Load unpacked** and select the unzipped folder (or drag the folder onto `chrome://extensions`).
5. Pin **HeaderScope** to your browser toolbar so you can see active blue vs. inactive gray states at a glance.

### Option 2: Build from Source

```bash
git clone https://github.com/jiagenli/headerscope.git
cd headerscope
npm ci
npm run build
```

Load the `headerscope` directory via `chrome://extensions` -> **Load unpacked**. To generate a clean distribution archive locally, run `npm run pack` (outputs `dist/headerscope-v1.1.0.zip`).

## Quick Start &amp; Reference

1. **Enable globally**: New profiles start enabled across all tabs. Built-in examples start paused; toggle the sidebar switch or the main profile button to activate them. Use the top-right global pause button to suspend every rule temporarily.
2. **Isolate by Tab Group**: Switch a profile from global mode to tab-group mode right below the profile title. Pick an existing group by color, name, and live tab count, or create and bind a new group from the current page in one click.
3. **Verify rules without network guesswork**: Because Chrome DevTools *Copy as cURL* omits headers injected at the network layer by `declarativeNetRequest`, open the top-right **`⋯`** menu and launch the **Rule Match Tester**. It simulates final `SET`, `APPEND`, and `REMOVE` mutations in a Web Worker and cross-checks matched rule IDs against Chrome's native `declarativeNetRequest.testMatchOutcome`.
4. **Migrate from ModHeader**: Export your ModHeader profiles to JSON, then open **`⋯` -> Import JSON** in HeaderScope. Titles, short badges (`shortTitle`), request/response headers, comments, `appendMode`, and RE2-compatible URL regex filters import automatically. Imported ModHeader profiles start paused so bulk imports never disrupt active sessions, and can be reverted in one click with **Undo**.

### Toolbar Icon States

| Browser State | Toolbar Icon | Badge &amp; Tooltip |
|---|---|---|
| **1 profile active on current tab** | Bright Blue | Custom 1-4 char badge (or first 2 chars of profile name); tooltip shows profile name and active header count |
| **Multiple profiles active on current tab** | Bright Blue | Active profile count (e.g. `2`); tooltip lists each matching profile |
| **No rules active on current tab** | Dim Slate-Gray | Empty badge; tooltip indicates inactive on current tab |
| **On extension editor or internal browser page, with global rules active** | Bright Blue | Badge and count for enabled global profiles; remains gray if only tab-group profiles are enabled |
| **Globally paused** | Dim Slate-Gray | Empty badge across all tabs; tooltip indicates globally paused |

### Rule Priority &amp; Conflict Resolution

- Reorder profiles and header rows with the up/down controls. Earlier profiles win over later profiles; earlier rows win over later rows within the same profile.
- For identical header names on the same side (request or response):
  - A higher-priority `Remove` blocks any lower-priority `Set` or `Append` from this extension.
  - A higher-priority `Set` or `Append` blocks lower-priority `Set` operations while still allowing lower-priority `Append` rules.
- Per Chromium's `declarativeNetRequest` specification, `Append` on **request** headers is allowed only on the 21 standard HTTP list headers (`accept`, `accept-language`, `cache-control`, `cookie`, `user-agent`, `x-forwarded-for`, and peers); custom request headers automatically use `Set`. **Response** headers support `Append` on any valid header name.

## Architecture &amp; Development

| Path | Responsibility |
|---|---|
| `manifest.json` | Manifest V3 declaration, permissions (`declarativeNetRequest`, `declarativeNetRequestFeedback`, `storage`, `tabs`, `tabGroups`), and active/inactive icon assets |
| `background.js` | Serialized `updateSessionRules` queue, browser session-epoch tracking, native tab-group membership listeners, and per-tab + global toolbar icon sync |
| `core/state.js` | Immutable profile store, Undo/Redo history with per-field edit coalescing, legacy migration, and native / ModHeader JSON import &amp; export |
| `core/rules-compiler.js` | Pure compiler mapping profiles and live group members into valid DNR session rules + deterministic header conflict simulator |
| `core/filters.js` | Wildcard (`*`, `\|\|`, `^`, `\|`) and RE2 regex validation, domain boundary matching, and request condition evaluator |
| `core/paste.js`, `core/header-value.js` | Shell tokenizer for `curl -H / --header`, raw HTTP header parser, non-ASCII value detector, and trailing note splitter |
| `src/`, `index.html`, `build/` | 780x560 popup and full-tab editor built with React, Tailwind CSS v4, Radix UI primitives, and Lucide icons (Light &amp; Dark themes, bundled locally via Vite) |
| `core/tester-worker.js` | Isolated Web Worker simulation engine with timeout protection |

Requires **Node.js 22.12+**:

```bash
npm ci
npm run build
npm test
```

All 143 automated tests cover DNR schema invariants, RFC 7230 header token &amp; CRLF validation, tab-group creation/drag/close isolation, browser-restart group ID safety, priority conflict resolution, ModHeader &amp; `cURL` parsers, non-ASCII note splitting, and React UI interactions.

## License

Released under the [MIT License](./LICENSE).
