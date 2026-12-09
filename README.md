<div align="center">
  <img src="icons/icon128.png" alt="HeaderScope" width="76" height="76">
  <h1>HeaderScope</h1>
  <p><strong>Per-tab HTTP request &amp; response header manager for Chromium browsers.</strong></p>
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

Most HTTP header extensions apply rules globally across the entire browser. When you test multiple environments side by side (for example, comparing two staging backends or feature branches that share the same domain and login cookies), toggling a profile in one tab silently mutates every other open tab. Conversely, raw `declarativeNetRequest` rule editors that filter by static `tabIds` break as soon as a link opens in a new tab (`target="_blank"` or `window.open`).

**HeaderScope** makes per-tab scoping the default workflow:

- Enable a profile on **Tab A**, enable a different profile on **Tab B**, and keep **Tab C** untouched in the same browser window while sharing your existing login session.
- Newly opened child tabs automatically inherit their opener tab's active profile across multi-hop navigation.
- When all bound tabs close, the profile compiles to **zero rules** instead of falling back to global scope.
- The toolbar icon lights up **blue** with a custom badge on active tabs and dims to **slate-gray** on unbound tabs or when globally paused.

## Features

| Capability | Details |
| :--- | :--- |
| **One-Click Per-Tab Scoping** | Toggle a profile on or off for the current tab with a single click. Switch to global `All tabs` mode in `Filters` only when you explicitly want browser-wide rules. |
| **Auto Child-Tab Inheritance** | Tracks `tabs.onCreated` (`openerTabId`) and `webNavigation.onCreatedNavigationTarget` (`sourceTabId`) so child tabs inherit active profiles automatically. Configurable per profile. |
| **Smart `cURL` &amp; Raw Paste** | Paste multi-line `Name: Value` headers or an entire `curl ... -H 'Key: Value' --header "Key2: Value2"` command into the bulk dialog (or directly into an empty header name field) to split into rows. |
| **Precision MV3 Filters** | Combine request domains, excluded domains (`excludedRequestDomains`), initiator domains, URL wildcards (`*/api/v1/*`, `\|\|api.example.com^`), RE2-validated regexes, resource types (`XHR/Fetch only`, `Documents only`), and HTTP methods (`GET`, `POST`, etc.). |
| **Built-in Rule Match Tester** | Chrome DevTools *Copy as cURL* omits headers injected at the network layer by `declarativeNetRequest`. The built-in tester simulates resolved header mutations in a Web Worker and cross-checks matched rule IDs against Chrome's native `declarativeNetRequest.testMatchOutcome`. |
| **ModHeader Migration** | Import ModHeader JSON exports (single profile or profile array) alongside native backups. Imported profiles remain paused by default so large imports never pollute active tabs unexpectedly. |
| **Modern UI &amp; Zero Telemetry** | React, Tailwind CSS v4, Radix controls and Lucide icons, bundled locally with Vite. No accounts, analytics or remote UI assets. |

## Installation

### Option 1: Download from GitHub Releases (Recommended)

No Git, Node.js, or command line required:

1. Download **`headerscope-v1.0.1.zip`** from the [**Latest Release**](https://github.com/jiagenli/headerscope/releases/latest) page and unzip it into a permanent folder (so the folder stays on disk while you use the extension).
2. Open `chrome://extensions` in Google Chrome, Microsoft Edge, Brave, or any Chromium-based browser (Chrome 111+).
3. Enable **Developer mode** in the top-right corner.
4. Click **Load unpacked** and select the unzipped `headerscope-v1.0.1` folder (or drag the unzipped folder directly onto the `chrome://extensions` page).
5. Pin **HeaderScope** to your browser toolbar so you can see per-tab active/dimmed icon states at a glance.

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
4. Click **▶ 在当前页启用 (Enable on current tab)** in the top-right corner of the profile panel.
5. Refresh the page or trigger an API call. The toolbar icon turns **blue** with the profile badge, while all other tabs remain gray and unaffected.

### Toolbar Icon States

| State | Toolbar Icon | Badge &amp; Tooltip |
| :--- | :--- | :--- |
| **1 profile active on current tab** | Bright Blue | Custom 1–4 char badge (or first 2 chars of profile name); tooltip shows profile name and active header count |
| **Multiple profiles active on tab** | Bright Blue | Count of active profiles (e.g. `2`); tooltip lists each profile |
| **No rules active on current tab** | Dim Slate-Gray | Empty badge; tooltip indicates inactive on current tab |
| **Globally paused** | Dim Slate-Gray | Empty badge across all tabs; tooltip indicates globally paused |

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
| `manifest.json` | Manifest V3 entry point, permissions (`declarativeNetRequest`, `storage`, `tabs`, `webNavigation`, `declarativeNetRequestFeedback`), and active/inactive icon declarations |
| `background.js` | Serialized `updateSessionRules` synchronization, session-epoch tracking (`storage.session` + `storage.local`), child-tab inheritance listeners, and per-tab icon/badge updates |
| `core/state.js` | Immutable profile model, bounded Undo/Redo history with per-field edit coalescing, schema normalization, and native / ModHeader JSON import &amp; export |
| `core/filters.js` | Wildcard (`*`, `\|\|`, `^`, `\|`) and RE2 regex validation, domain boundary matching, and condition evaluation |
| `core/rules-compiler.js` | Pure compiler mapping profiles and live tabs into valid DNR rules + deterministic request/response header conflict simulator |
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

The test suite covers DNR schema invariants, RFC 7230 header token &amp; CRLF validation, multi-tab isolation, multi-hop child-tab inheritance, session-epoch restart safety, priority conflict resolution, ModHeader &amp; `cURL` parsers, Chromium focus/click event ordering, and raw PNG RGBA pixel decoding.

To regenerate all icon assets from source using only the Python 3 standard library:

```bash
python3 tools/generate-icons.py
```

## License

Released under the [MIT License](./LICENSE).
