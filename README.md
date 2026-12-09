<div align="center">
  <img src="icons/icon128.png" alt="HeaderScope" width="76" height="76">
  <h1>HeaderScope</h1>
  <p><strong>Global and tab-group HTTP request &amp; response header manager for Chromium browsers.</strong></p>
  <p>
    <a href="https://github.com/jiagenli/headerscope/releases/latest"><img src="https://img.shields.io/github/v/release/jiagenli/headerscope?color=2563eb&label=release" alt="Latest Release"></a>
    <a href="https://github.com/jiagenli/headerscope/actions/workflows/ci.yml"><img src="https://github.com/jiagenli/headerscope/actions/workflows/ci.yml/badge.svg" alt="CI"></a>
    <a href="./LICENSE"><img src="https://img.shields.io/badge/license-MIT-2563eb.svg" alt="MIT License"></a>
    <img src="https://img.shields.io/badge/Manifest-V3-0d9488.svg" alt="Manifest V3">
    <img src="https://img.shields.io/badge/dependencies-0-475569.svg" alt="Zero Dependencies">
  </p>
  <p>
    <strong>English</strong> · <a href="./README.zh-CN.md">简体中文</a>
  </p>
</div>

---

## Why HeaderScope

**HeaderScope has two scopes: All tabs and Follow tab group.** New profiles are enabled globally: add a valid header and it applies immediately. Built-in examples and ModHeader imports start paused.

When you need separate environments, associate each profile with one native browser tab group. Its colored tab strip makes the environment visible even when several pages have the same title. HeaderScope derives rule targets from current group membership: moving a page into or out of the group updates its rules automatically. New pages that belong to the group also match. Pages outside the group do not acquire rules from their opener.

An unassociated or empty group installs **zero rules**, never global rules. The toolbar icon lights up **blue** on matching pages and dims to **slate-gray** elsewhere or when globally paused.

## Features

| Capability | Details |
| :--- | :--- |
| **Global or Follow Tab Group** | Enable/pause a profile using the main button or sidebar switch. Use the visible scope pills to choose `全局生效` or `跟随标签组`. Select a group by color, title and tab count, or create and bind a group from the current page. |
| **Live Browser Group Membership** | Rules follow each tab's current native group. Drag pages between groups or open a page in a group to update its headers. Closing the group clears its association and rules. |
| **Smart `cURL` &amp; Raw Paste** | Paste multi-line `Name: Value` headers or an entire `curl ... -H 'Key: Value' --header "Key2: Value2"` command into the bulk dialog (or directly into an empty header name field) to split into rows. |
| **Precision MV3 Filters** | Combine request domains, excluded domains (`excludedRequestDomains`), initiator domains, URL wildcards (`*/api/v1/*`, `\|\|api.example.com^`), RE2-validated regexes, resource types (`XHR/Fetch only`, `Documents only`), and HTTP methods (`GET`, `POST`, etc.). |
| **Built-in Rule Match Tester** | Chrome DevTools *Copy as cURL* omits headers injected at the network layer by `declarativeNetRequest`. The built-in tester simulates resolved header mutations in a Web Worker and cross-checks matched rule IDs against Chrome's native `declarativeNetRequest.testMatchOutcome`. |
| **ModHeader Migration** | Import ModHeader JSON exports (single profile or profile array) alongside native backups. ModHeader imports remain paused in global mode. Native backups preserve their saved global enable state; group-scoped backups require selecting a group again. |
| **Modern UI &amp; Zero Telemetry** | React, Tailwind CSS v4, Radix controls and Lucide icons, bundled locally with Vite. No accounts, analytics or remote UI assets. |

## Installation

### Option 1: Download from GitHub Releases (Recommended)

No Git, Node.js, or command line required:

1. Download **`headerscope-v1.1.0.zip`** from the [**Latest Release**](https://github.com/jiagenli/headerscope/releases/latest) page and unzip it into a permanent folder (so the folder stays on disk while you use the extension).
2. Open `chrome://extensions` in Google Chrome, Microsoft Edge, Brave, or any Chromium-based browser (Chrome 111+).
3. Enable **Developer mode** in the top-right corner.
4. Click **Load unpacked** and select the unzipped `headerscope-v1.1.0` folder (or drag the unzipped folder directly onto the `chrome://extensions` page).
5. Pin **HeaderScope** to your browser toolbar so you can see current-page active/dimmed icon states at a glance.

### Option 2: From Source (For Contributors)

Build the local UI assets before loading the source directory:

```bash
git clone https://github.com/jiagenli/headerscope.git
cd headerscope
npm ci
npm run build
```

Load the built `headerscope` folder via `chrome://extensions` → **Load unpacked**. After UI changes, rebuild and reload the extension. To build a clean distribution ZIP locally, run `npm run pack` (outputs `dist/headerscope-v1.0.1.zip`).

## Quick Start

1. Navigate to the web page you want to test and click the **HeaderScope** toolbar icon.
2. Select a profile (such as the built-in `Development` example) or click `+` under **PROFILES** to create one.
3. Add request or response headers (`Set`, `Append`, or `Remove`), or click **批量粘贴 (Bulk Paste)** to paste headers from a `curl` command:
   ```bash
   curl 'https://api.example.com/v1/orders' \
     -H 'Authorization: Bearer eyJhbGci...' \
     -H 'X-Environment: staging-blue'
   ```
4. New profiles are already enabled with **全局生效 (All tabs)** selected. For a built-in example, click **▶ 启用 Profile (Enable profile)**. The main button and sidebar switch pause/resume the whole profile.
5. Refresh the page or trigger an API call. Valid headers apply globally and the toolbar icon turns **blue** with the profile badge.
6. To isolate an environment, click **跟随标签组 (Follow tab group)** above the header editor. If the current web page already belongs to a group and the profile has no association, that group is selected automatically. Otherwise, select an existing group or click **+ 将当前页建组并绑定 (Group current page and bind)**. The new group uses the profile's name and color, and the profile is enabled automatically.

The group selector lists all current browser groups with their colors, names and member counts. An unnamed group uses a color label such as `未命名蓝组 (2 个标签页)`. Selecting a group enables the profile; clearing the selection disables it. Pausing retains its association. Switching scopes preserves the enable state when a valid group exists; an unassociated group stays disabled.

Only actual group membership determines targeting. If a newly opened page is not placed in the group by the browser, drag it into the group. Closing the group or removing its last member clears the association and disables the profile. Browser restarts and native JSON imports also clear group associations so runtime group IDs cannot bind to unrelated groups. Old `selected` configurations migrate safely to an unassociated, paused group profile. Native exports use schema version 3 and accept version 1/2 backups.

A header Value containing non-ASCII characters shows a gentle amber warning without blocking save. For an ASCII token followed by a Chinese annotation and an empty Comment, **拆分中文到备注 (Move Chinese annotation to Comment)** splits the two fields in one undoable action.

### Toolbar Icon States

| State | Toolbar Icon | Badge &amp; Tooltip |
| :--- | :--- | :--- |
| **1 profile active on current tab** | Bright Blue | Custom 1–4 char badge (or first 2 chars of profile name); tooltip shows profile name and active header count |
| **Multiple profiles active on tab** | Bright Blue | Count of active profiles (e.g. `2`); tooltip lists each profile |
| **No rules active on current tab** | Dim Slate-Gray | Empty badge; tooltip indicates inactive on current tab |
| **Editor or browser internal page, with valid global rules enabled** | Bright Blue | Shows enabled global profiles and their compiled header counts; group-only profiles do not light this state |
| **Globally paused** | Dim Slate-Gray | Empty badge across all tabs; tooltip indicates globally paused |

The global toolbar action mirrors the active web tab on tab activation and window focus changes, including Chromium browsers that render the global action instead of per-tab icons.

### Precision Filtering Tips

- **Avoid extra CORS preflights on static assets**: Open the **Filters** tab and select **仅接口 (XHR/Fetch)** under *Resource types* so custom request headers are only attached to `xmlhttprequest` / `fetch` calls, leaving images, stylesheets, and scripts untouched.
- **Carve out auth or CDN subdomains**: Add `example.com` to *Request domains* and `sso.example.com` to *Exclude domains*. Excluded domains always take precedence over included domains.
- **Verify rules without network guesswork**: Open **`⋯ → 测试命中 (Test Match)`**, choose a target URL, resource type, HTTP method, and tab context, and compare the simulated header operations against Chrome's native `testMatchOutcome` check.

### Rule Priority &amp; Conflict Resolution

- Use `↑` and `↓` on profiles and header rows to control priority. Earlier profiles take precedence over later ones; earlier rows within a profile take precedence over later ones.
- For the same header name on the same side (request or response):
  - A higher-priority `Remove` blocks any lower-priority `Set` or `Append` from this extension.
  - A higher-priority `Set` or `Append` blocks lower-priority `Set` operations while still allowing lower-priority `Append` rules.
- Per Chromium's `declarativeNetRequest` specification, `Append` on **request** headers is restricted to the 21 standard HTTP list headers (`accept`, `accept-language`, `cache-control`, `cookie`, `user-agent`, `x-forwarded-for`, etc.); custom request headers automatically use `Set`. **Response** headers support `Append` on any valid header name.

### Migrating from ModHeader

1. Export your profile(s) to JSON from ModHeader.
2. In HeaderScope, click **`⋯ → 导入 JSON (Import JSON)`** and select the exported file.
3. HeaderScope maps `title`, `shortTitle` (badge), `headers`, `respHeaders`, `comment`, `appendMode`, and compatible RE2 `urlFilters`. Any unsupported filter expressions are reported clearly after import, and the entire import can be reverted in one click with **Undo (`↶`)**.

## Architecture

| Path | Responsibility |
| :--- | :--- |
| `manifest.json` | Manifest V3 entry point, permissions (`declarativeNetRequest`, `declarativeNetRequestFeedback`, `storage`, `tabs`, `tabGroups`), and active/inactive icon declarations |
| `background.js` | Serialized `updateSessionRules` synchronization, session-epoch tracking (`storage.session` + `storage.local`), native tab-group membership listeners, and active-tab/global toolbar icon and badge synchronization |
| `core/state.js` | Immutable profile model, bounded Undo/Redo history with per-field edit coalescing, schema normalization, and native / ModHeader JSON import &amp; export |
| `core/filters.js` | Wildcard (`*`, `\|\|`, `^`, `\|`) and RE2 regex validation, domain boundary matching, and condition evaluation |
| `core/rules-compiler.js` | Pure compiler mapping profiles and current group members into valid DNR rules + deterministic request/response header conflict simulator |
| `core/paste.js` | Literal shell tokenizer for `curl -H / --header` commands, raw HTTP header parser, and standard header presets (`No-Cache`, `X-Request-ID`, `CORS *`) |
| `src/use-extension.js`, `src/components/draft-input.jsx` | Extension snapshot subscription and local input drafts with stable focus and per-field Undo coalescing |
| `index.html`, `src/`, `build/` | 780×560 popup and full-tab editor UI with Light &amp; Dark themes |
| `src/tester.js`, `core/tester-worker.js` | Rule match tester UI and isolated Web Worker simulation with timeout protection |
| `tools/generate-icons.py` | Zero-dependency Python script rendering 4× supersampled anti-aliased RGBA PNG icons (`16`, `32`, `48`, `128`) in active blue and inactive slate-gray |

## Development &amp; Testing

Requires **Node.js 22.12+**. Core tests use `node:test`; React interactions run in jsdom with Testing Library:

```bash
npm ci
npm run build
npm test
npm run pack
```

The test suite covers DNR schema invariants, RFC 7230 header token &amp; CRLF validation, group membership and isolation, group creation/colors, empty-group safety, legacy migration, session-epoch restart safety, priority conflict resolution, ModHeader &amp; `cURL` parsers, Chromium focus/click event ordering, and raw PNG RGBA pixel decoding.

To regenerate all icon assets from source using only the Python 3 standard library:

```bash
python3 tools/generate-icons.py
```

## License

Released under the [MIT License](./LICENSE).
