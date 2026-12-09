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
  <p>
    <img src="docs/screenshots/quickstart-2-tab-group.png" width="760" alt="HeaderScope Native Tab Group Isolation Preview">
  </p>
</div>

---

## Why HeaderScope: Stop Cross-Polluting Browser Tabs During Multi-Environment Testing

When testing microservices, feature branches, canary deployments, or multi-tenant apps, engineers often route requests to a specific backend by injecting HTTP headers such as `X-Env: feature-checkout`, `X-Canary: v2`, `X-Tenant-Id: acme`, or test `Authorization` tokens.

Traditional header extensions like ModHeader (free tier) and basic Manifest V3 header injectors break down in three common situations:

1. **Global-only rules cross-pollute your other open tabs**: Switching a profile from `staging` to `feature-a` silently changes headers for every open tab in the browser. Comparing a baseline environment next to a feature branch of the exact same URL forces people to juggle Chrome, Brave, Incognito windows, or separate browser profiles.
2. **Single-tab locks break on child tabs and identical page titles**: Tools that bind rules to a single raw Tab ID lose your headers the moment a workflow opens a detail page in a new tab (`target="_blank"` / `window.open`) or redirects through SSO. Worse, when you have four tabs of the same web app open, their tab titles are identical, so you cannot tell which tab points to which backend environment.
3. **Commercial bloat, login prompts, and paywalled filters**: ModHeader is closed-source and carries account prompts, cloud sync upsells, and a history of ad-injection controversy. Newer commercial tools (such as xHeader or Requestly) lock basic domain filters or tab scoping behind paid subscriptions.

**HeaderScope solves this with a two-mode model:**

```mermaid
flowchart LR
  subgraph W["Single Chromium Browser Window"]
    B["Ungrouped Tab<br/>Order Console (Baseline)"] -->|"No extra headers"| S0["Baseline Backend"]
    subgraph G["Purple Native Tab Group: Checkout v2"]
      T1["Orders List Tab"]
      T2["Child Tab Opened via Link<br/>(Automatically joins group)"]
    end
    G -->|"Injects X-Env: feature-checkout"| S1["Feature Branch Backend"]
  end
```

- **All tabs by default (zero friction)**: New profiles start enabled globally. Add a header and it works immediately across your browser.
- **Follow native Chrome Tab Groups when isolating environments**: Bind any profile to a native colored browser Tab Group, or create and bind a matching colored group from your current tab in one click:
  - **Visual clarity for identical-title tabs**: Chrome's colored tab strip labels `Checkout v2` in purple and `Canary v2` in green while ungrouped tabs hit your clean baseline, even when every tab shares the same title.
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

## Installation

### Option 1: Download from GitHub Releases (Recommended)

No Git, Node.js, or command line required:

1. Download **`headerscope-v1.1.2.zip`** from the [**Latest Release**](https://github.com/jiagenli/headerscope/releases/latest) page and unzip it into a permanent folder (keep this folder on disk while using the extension).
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

Load the `headerscope` directory via `chrome://extensions` -> **Load unpacked**. To generate a clean distribution archive locally, run `npm run pack` (outputs `dist/headerscope-v1.1.2.zip`).

## Visual Quick Start

### Step 1: Apply Global Headers Immediately

Click **`+`** next to `PROFILES` to create a profile (global mode is active by default). Add your request or response headers and they take effect immediately. The browser toolbar icon turns **bright blue** with your profile badge, while the bottom-left status card confirms active rules on the current tab.

<p align="center">
  <img src="docs/screenshots/quickstart-1-global.png" width="760" alt="Step 1: Global Header Mode">
</p>

### Step 2: Isolate Environments with Native Colored Tab Groups

To run two environments side by side without cross-talk, switch the scope bar below the profile title to **Follow tab group**:
- Pick any existing browser group by its color dot, name, and live tab count;
- Or click the group-creation button next to the selector to wrap your current tab in a new colored Tab Group matching the profile. Child tabs opened inside that group inherit the headers automatically, while tabs outside remain untouched.

<p align="center">
  <img src="docs/screenshots/quickstart-2-tab-group.png" width="760" alt="Step 2: Native Colored Tab Group Isolation">
</p>

### Step 3: Bulk-Paste `cURL` Commands (or Import ModHeader Backups)

Open **Bulk Paste** (or paste directly into an empty header `Name` input) with a `curl -H ...` command copied from API docs or network traces, or paste raw `Name: Value` lines. HeaderScope extracts every header row and ignores `-d` body payloads. Coming from ModHeader? Use the top-right **`⋯`** menu to import your ModHeader JSON export in one click (imported profiles start paused for safety).

<p align="center">
  <img src="docs/screenshots/quickstart-3-curl-paste.png" width="760" alt="Step 3: Bulk Paste cURL Command">
</p>

### Step 4: Scope Rules to API Domains &amp; `XHR/Fetch` Requests

Open the **Filters** tab to target specific domains (`api.example.com`), carve out auth or CDN subdomains (`sso.example.com`), add URL wildcards (`*/api/v1/*`) or RE2 regexes, and restrict injection to **XHR/Fetch** calls so static images, fonts, and scripts never trigger unwanted CORS preflights.

<p align="center">
  <img src="docs/screenshots/quickstart-4-filters.png" width="760" alt="Step 4: Precision Domain and Resource Filters">
</p>

### Step 5: Verify Matches Without DevTools Blind Spots

Because Chrome DevTools *Copy as cURL* omits headers injected at the network layer by `declarativeNetRequest`, open **`⋯`** in the top-right corner to launch the **Rule Match Tester**. It simulates priority-resolved `SET`, `APPEND`, and `REMOVE` mutations in a Web Worker and cross-checks matched rule IDs against Chrome's native `testMatchOutcome`.

<p align="center">
  <img src="docs/screenshots/quickstart-5-tester.png" width="760" alt="Step 5: Built-in Rule Match Tester">
</p>

## Reference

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

The automated test suite covers DNR schema invariants, RFC 7230 header token &amp; CRLF validation, tab-group creation/drag/close isolation, browser-restart group ID safety, priority conflict resolution, ModHeader &amp; `cURL` parsers, non-ASCII note splitting, and React UI interactions.

## License

Released under the [MIT License](./LICENSE).
