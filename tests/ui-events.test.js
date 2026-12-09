import test from "node:test";
import assert from "node:assert/strict";
import { JSDOM } from "jsdom";
import { getByRole, getAllByRole, getByLabelText, getAllByLabelText, queryByRole, within } from "@testing-library/dom";
import userEvent from "@testing-library/user-event";
import { defaults, edit, history, commit, step } from "../core/state.js";
import { compileRules, pageMatches, simulateRequest } from "../core/rules-compiler.js";

const dom = new JSDOM("<!doctype html><html><body></body></html>", { url: "https://extension.test/", pretendToBeVisual: true });
for (const key of ["window", "document", "navigator", "location", "HTMLElement", "Element", "Node", "DocumentFragment",
  "MutationObserver", "NodeFilter", "Event", "CustomEvent", "MouseEvent", "HTMLInputElement", "HTMLSelectElement", "HTMLFormElement", "getComputedStyle"]) {
  Object.defineProperty(globalThis, key, { configurable: true, value: dom.window[key] });
}
globalThis.requestAnimationFrame = dom.window.requestAnimationFrame.bind(dom.window);
globalThis.cancelAnimationFrame = dom.window.cancelAnimationFrame.bind(dom.window);
globalThis.IS_REACT_ACT_ENVIRONMENT = true;
globalThis.ResizeObserver = class { observe() {} unobserve() {} disconnect() {} };
dom.window.PointerEvent = dom.window.MouseEvent;
dom.window.HTMLElement.prototype.scrollIntoView = function () {};
dom.window.HTMLElement.prototype.hasPointerCapture = () => false;
dom.window.HTMLElement.prototype.setPointerCapture = function () {};
dom.window.HTMLElement.prototype.releasePointerCapture = function () {};

const { createElement, act } = await import("react");
const { createRoot } = await import("react-dom/client");
const { App } = await import("../src/App.jsx");
const byRole = (role, name) => getByRole(document.body, role, { name, exact: true });
const button = name => byRole("button", name);
const field = name => getByLabelText(document.body, name, { exact: true });

async function setup(t, { search = "", config = defaults(), simulate = data => simulateRequest(data.entries, data.request) } = {}) {
  dom.reconfigure({ url: "https://extension.test/" + search });
  let book = history(config), receive, handler;
  const messages = [], disconnected = [];
  const tabs = [{ id: 1, title: "Page one", url: "https://app.test/" }, { id: 2, title: "Page two", url: "https://second.test/" }];
  function snapshot() {
    const entries = compileRules(book.current, tabs);
    return { config: structuredClone(book.current), tabs: structuredClone(tabs), errors: {}, canUndo: !!book.past.length,
      canRedo: !!book.future.length, active: [...new Set(entries.map(entry => entry.profileId))],
      byTab: Object.fromEntries(tabs.map(tab => [tab.id, [...new Set(pageMatches(entries, tab).map(entry => entry.profileId))].map(id => ({ id, headers: 1 }))])) };
  }
  globalThis.chrome = {
    storage: { local: { get: async () => ({}), set: async value => { chrome.savedTheme = value.theme; } } },
    tabs: { query: async () => [tabs[0]], create: async value => { chrome.createdTab = value.url; } },
    runtime: {
      getURL: path => "https://extension.test/" + path,
      connect: () => ({
        onMessage: { addListener: fn => { receive = fn; queueMicrotask(() => receive({ snapshot: snapshot() })); } },
        onDisconnect: { addListener() {} },
        disconnect() { disconnected.push(true); }
      }),
      sendMessage: async message => {
        messages.push(message);
        if (message.type === "testRequest") {
          if (handler) return handler(message);
          const entries = compileRules(book.current, tabs);
          const request = { ...message, type: message.resourceType };
          return { entries, request, names: Object.fromEntries(book.current.profiles.map(profile => [profile.id, profile.name])),
            nativeIds: simulateRequest(entries, request).matchedRuleIds };
        }
        if (["undo", "redo"].includes(message.type)) book = step(book, message.type);
        else {
          const coalesce = message.editSession ? JSON.stringify([message.id, message.side, message.row, message.key, message.editSession]) : null;
          book = commit(book, edit(book.current, message, tabs), coalesce);
        }
        const result = { snapshot: snapshot() };
        receive(result);
        return result;
      }
    }
  };
  document.body.innerHTML = '<div id="root"></div>';
  const root = createRoot(document.getElementById("root"));
  await act(async () => root.render(createElement(App, { simulate })));
  const user = userEvent.setup({ document, pointerEventsCheck: 0 });
  t.after(async () => {
    await act(async () => root.unmount());
    assert.equal(disconnected.length, 1, "组件卸载时断开扩展端口");
    document.body.innerHTML = "";
  });
  return {
    user, tabs, messages,
    get config() { return book.current; },
    get past() { return book.past; },
    click: async name => act(async () => user.click(button(name))),
    type: async (name, value) => act(async () => user.type(field(name), value)),
    choose: async (name, option) => {
      await act(async () => user.click(field(name)));
      await act(async () => user.click(byRole("option", option)));
    },
    broadcast: async () => act(async () => receive({ snapshot: snapshot() })),
    handleTest(fn) { handler = fn; },
    snapshot
  };
}

test("React 连续输入保留输入节点、焦点和光标，后台合并为一次 Undo，失焦点击仍然增行", async t => {
  const h = await setup(t);
  const input = field("Header value");
  await act(async () => h.user.click(input));
  await act(async () => h.user.keyboard("{End}-updated"));
  assert.equal(field("Header value"), input);
  assert.equal(document.activeElement, input);
  assert.equal(input.value, "dev-updated");
  assert.equal(input.selectionStart, input.value.length);
  assert.equal(h.past.length, 1);
  await h.click("Add header");
  assert.equal(h.config.profiles[0].requestHeaders.length, 2);
  await h.click("撤销");
  assert.equal(h.config.profiles[0].requestHeaders.length, 1);
  await h.click("撤销");
  assert.equal(field("Header value").value, "dev");
  await h.click("重做");
  assert.equal(field("Header value").value, "dev-updated");
});

test("未完成的后台请求与旧快照不会回退本地输入或吞掉操作", async t => {
  const h = await setup(t);
  const original = chrome.runtime.sendMessage;
  const deferred = [];
  chrome.runtime.sendMessage = message => new Promise(resolve => deferred.push({ message, resolve }));
  const input = field("Header value");
  await act(async () => h.user.type(input, "-new"));
  await h.broadcast();
  assert.equal(input.value, "dev-new");
  assert.equal(field("Header value"), input);
  await act(async () => {
    for (const item of deferred) item.resolve(await original(item.message));
  });
  await h.click("Add header");
  await act(async () => {
    const item = deferred.at(-1);
    item.resolve(await original(item.message));
  });
  assert.equal(h.config.profiles[0].requestHeaders.length, 2);
});

test("当前页主按钮独立启停，其他页绑定保留，状态卡只显示状态", async t => {
  const config = defaults();
  Object.assign(config.profiles[0], { enabled: true, tabIds: [2] });
  const h = await setup(t, { config });
  assert.match(document.body.textContent, /已在其他 1 个标签页启用/);
  assert.equal(queryByRole(byRole("region", "当前页生效的 Profile"), "button"), null);
  await h.click("在当前页启用");
  assert.deepEqual(h.config.profiles[0].tabIds, [2, 1]);
  await h.click("当前页已启用（点击停用）");
  assert.deepEqual(h.config.profiles[0].tabIds, [2]);
  assert.equal(h.config.profiles[0].enabled, true);
});

test("Filters 七张卡片包含标签页、域名、URL 与请求类型，范围切换沿用核心语义", async t => {
  const h = await setup(t);
  await h.click("Filters 0");
  const filters = byRole("region", "Filters");
  assert.deepEqual([...filters.querySelectorAll("h3")].map(node => node.textContent), [
    "已启用标签页（Tabs）", "目标接口域名（Request domains）", "排除目标域名（Exclude domains）",
    "页面来源域名（Main tab domains）", "URL 路径匹配", "请求类型（Resource types）", "HTTP 方法"
  ]);
  await h.click("添加当前页");
  assert.deepEqual(h.config.profiles[0].tabIds, [1]);
  await h.click("移除 Tab #1");
  assert.deepEqual(h.config.profiles[0].tabIds, []);
  await h.click("添加当前页");
  await h.click("全局所有标签页");
  assert.equal(h.config.profiles[0].enabled, false);
  await h.click("全局启用此 Profile");
  assert.equal(h.config.profiles[0].enabled, true);
  await h.click("暂停此 Profile");
  assert.equal(h.config.profiles[0].enabled, false);
  await h.click("按标签页独立启用（推荐）");
  assert.ok(button("当前页已启用（点击停用）"));
});

test("独立编辑页用 Radix Select 选择目标，内部页无法启用", async t => {
  const h = await setup(t, { search: "?editor=1&tab=1" });
  await h.choose("目标标签页", "Page two · #2");
  await h.click("在当前页启用");
  assert.deepEqual(h.config.profiles[0].tabIds, [2]);
  await h.choose("目标标签页", "选择网页标签页");
  assert.equal(button("在当前页启用").disabled, true);
  await h.choose("目标标签页", "Page two · #2");
  h.tabs[1].url = "chrome://extensions";
  await h.broadcast();
  assert.equal(button("当前页已启用（点击停用）").disabled, true);
});

test("全局暂停、恢复、双主题和侧栏折叠通过 React 事件生效", async t => {
  const h = await setup(t);
  await h.click("全局运行中");
  assert.ok(document.querySelector(".global-paused"));
  await h.click("恢复全局");
  assert.equal(document.querySelector(".global-paused"), null);
  await h.click("切换明暗主题");
  assert.equal(document.documentElement.dataset.theme, "dark");
  assert.equal(chrome.savedTheme, "dark");
  await h.click("折叠或展开侧栏");
  assert.ok(document.querySelector(".collapsed"));
  await h.click("折叠或展开侧栏");
  assert.equal(document.querySelector(".collapsed"), null);
});

test("批量粘贴用 Radix Dialog，预设用 DropdownMenu，备注可搜索", async t => {
  const h = await setup(t);
  await h.click("批量粘贴");
  assert.ok(byRole("dialog", "批量粘贴"));
  await h.type("Raw HTTP 或 cURL", "A: one\nB: two");
  await h.click("确定");
  assert.deepEqual(h.config.profiles[0].requestHeaders.map(row => row.name), ["X-Environment", "A", "B"]);
  await h.click("常用预设");
  await act(async () => h.user.click(byRole("menuitem", "禁用缓存 (No-Cache)")));
  assert.equal(h.config.profiles[0].requestHeaders.at(-1).name, "Pragma");
  const comment = getAllByRole(document.body, "textbox", { name: "Comment" })[0];
  await act(async () => h.user.type(comment, "needle"));
  await h.type("搜索 Profile、Header 或域名", "needle");
  assert.equal(document.querySelectorAll("[data-row]").length, 1);
  assert.equal(document.querySelectorAll(".profile-item").length, 1);
});

test("空 Name 粘贴 cURL 就地拆行，已有 Name 正常粘贴且受 Header 校验保护", async t => {
  const h = await setup(t);
  await h.click("Add header");
  const inputs = getAllByLabelText(document.body, "Header name", { exact: true });
  await act(async () => { await h.user.click(inputs[1]); await h.user.paste("curl -H 'X-A: a' --header 'X-B: b'"); });
  assert.deepEqual(h.config.profiles[0].requestHeaders.map(row => row.name), ["X-Environment", "X-A", "X-B"]);
  const existing = getAllByLabelText(document.body, "Header name", { exact: true })[0];
  await act(async () => { await h.user.click(existing); await h.user.paste(" invalid"); });
  assert.equal(h.config.profiles[0].requestHeaders[0].name, "X-Environment");
  await h.click("更多操作");
  assert.equal(existing.value, "X-Environment");
});

test("URL 本地草稿跨快照和页签保留，保存后提交并能撤销", async t => {
  const h = await setup(t);
  await h.click("Filters 0");
  await h.type("URL 匹配规则", "/items/.*");
  await h.broadcast();
  assert.equal(field("URL 匹配规则").value, "/items/.*");
  await h.click("Request headers 1");
  await h.click("Filters 0");
  assert.equal(field("URL 匹配规则").value, "/items/.*");
  await h.choose("匹配模式", "正则表达式 (Regex)");
  await h.click("保存 URL 规则");
  assert.equal(h.config.profiles[0].urlMode, "regex");
  assert.equal(h.config.profiles[0].urlPattern, "/items/.*");
  await h.click("撤销");
  assert.equal(field("URL 匹配规则").value, "");
});

test("行操作菜单支持 Remove 禁用 Value、Append 限制、开关、排序和删除", async t => {
  const h = await setup(t);
  await h.choose("Operation", "Remove");
  assert.equal(field("Header value").disabled, true);
  await act(async () => h.user.click(field("Operation")));
  assert.equal(byRole("option", "Append").getAttribute("aria-disabled"), "true");
  await act(async () => h.user.keyboard("{Escape}"));
  await act(async () => h.user.click(getAllByRole(document.body, "switch")[0]));
  assert.equal(h.config.profiles[0].requestHeaders[0].enabled, false);
  await h.click("Add header");
  await act(async () => h.user.click(getAllByRole(document.body, "button", { name: "下移 Header", exact: true })[0]));
  assert.equal(h.config.profiles[0].requestHeaders[1].name, "X-Environment");
  await act(async () => h.user.click(getAllByRole(document.body, "button", { name: "删除 Header", exact: true })[1]));
  assert.equal(h.config.profiles[0].requestHeaders.length, 1);
});

test("Profile 菜单编辑名称、颜色和角标，复制、排序、新建与确认删除完整工作", async t => {
  const h = await setup(t);
  await h.click("操作 Development");
  await act(async () => h.user.click(byRole("menuitem", "编辑 Profile")));
  await act(async () => { await h.user.clear(field("Profile 名称")); await h.user.type(field("Profile 名称"), "QA"); });
  await h.type("自定义角标（1–4 字符，可留空）", "TEST");
  await h.click("purple");
  await h.click("保存");
  assert.equal(h.config.profiles[0].name, "QA");
  assert.equal(h.config.profiles[0].badge, "TEST");
  assert.equal(h.config.profiles[0].color, "purple");
  await h.click("操作 QA");
  await act(async () => h.user.click(byRole("menuitem", "复制")));
  assert.equal(h.config.profiles.at(-1).name, "QA 副本");
  await h.click("操作 QA 副本");
  await act(async () => h.user.click(byRole("menuitem", "上移")));
  assert.equal(h.config.profiles[1].name, "QA 副本");
  await h.click("操作 QA 副本");
  await act(async () => h.user.click(byRole("menuitem", "删除")));
  await h.click("确定");
  assert.equal(h.config.profiles.length, 2);
  await h.click("新建 Profile");
  await h.type("Profile 名称", "Fresh");
  await h.click("保存");
  assert.equal(h.config.profiles.at(-1).name, "Fresh");
});

test("域名芯片、请求类型与方法复选框更新真实配置", async t => {
  const h = await setup(t);
  await h.click("Filters 0");
  await h.type("目标接口域名（Request domains）", "api.test{Enter}");
  assert.deepEqual(h.config.profiles[0].requestDomains, ["api.test"]);
  await h.click("移除 api.test");
  assert.deepEqual(h.config.profiles[0].requestDomains, []);
  await h.click("仅接口 (XHR/Fetch)");
  assert.deepEqual(h.config.profiles[0].resourceTypes, ["xmlhttprequest"]);
  await act(async () => h.user.click(field("POST")));
  assert.deepEqual(h.config.profiles[0].requestMethods, ["post"]);
});

test("测试器预填网页与 GET/XHR，核验结果与上下文切换正确", async t => {
  const h = await setup(t);
  await h.click("在当前页启用");
  await h.click("更多操作");
  await act(async () => h.user.click(byRole("menuitem", "测试命中")));
  assert.equal(field("请求 URL").value, "https://app.test/");
  assert.match(field("请求类型").textContent, /xmlhttprequest/);
  await h.click("测试命中");
  assert.match(document.querySelector("pre").textContent, /SET  x-environment: dev/);
  assert.match(document.querySelector("pre").textContent, /核验一致/);
  await h.choose("模拟上下文", "未绑定普通 Tab");
  await h.choose("方法", "POST");
  await h.click("测试命中");
  assert.equal(h.messages.at(-1).tabId, -1);
  assert.equal(h.messages.at(-1).method, "post");
  assert.match(document.querySelector("pre").textContent, /命中 Profile  ·  无/);
});

test("测试器修改输入后忽略过期结果，关闭弹窗后释放对话框", async t => {
  let finish;
  const h = await setup(t, { simulate: () => new Promise(resolve => { finish = resolve; }) });
  await h.click("更多操作");
  await act(async () => h.user.click(byRole("menuitem", "测试命中")));
  await h.click("测试命中");
  await h.type("请求 URL", "next");
  await act(async () => finish({ profileIds: [], requestHeaders: [], responseHeaders: [], matchedRuleIds: [] }));
  assert.doesNotMatch(document.querySelector("pre").textContent, /命中 Profile/);
  await act(async () => h.user.keyboard("{Escape}"));
  assert.equal(queryByRole(document.body, "dialog"), null);
});

test("导入原生 JSON 需要确认，更多菜单打开独立编辑页并保留目标", async t => {
  const h = await setup(t);
  await h.click("更多操作");
  await act(async () => h.user.click(byRole("menuitem", "在独立标签页打开")));
  assert.equal(chrome.createdTab, "https://extension.test/index.html?editor=1&tab=1");
  const imported = defaults();
  imported.profiles[0].name = "Imported";
  const { exportConfig } = await import("../core/state.js");
  const upload = field("导入文件");
  const selectedFile = new dom.window.File([""], "profiles.json", { type: "application/json" });
  selectedFile.text = async () => exportConfig(imported);
  await act(async () => h.user.upload(upload, selectedFile));
  assert.ok(byRole("dialog", "导入并替换 Profiles？"));
  await h.click("确定");
  assert.equal(h.config.profiles[0].name, "Imported");
});

test("Radix 控件可用键盘关闭并恢复焦点，全界面操作图标为 SVG", async t => {
  const h = await setup(t);
  await act(async () => h.user.click(field("Operation")));
  assert.ok(byRole("listbox"));
  await act(async () => h.user.keyboard("{Escape}"));
  assert.equal(document.activeElement, field("Operation"));
  await h.click("批量粘贴");
  await act(async () => h.user.keyboard("{Escape}"));
  assert.equal(queryByRole(document.body, "dialog"), null);
  assert.equal(document.activeElement, button("批量粘贴"));
  for (const name of ["撤销", "重做", "更多操作", "折叠或展开侧栏", "上移 Header", "下移 Header", "删除 Header"]) {
    const icon = button(name).querySelector("svg");
    assert.ok(icon, name);
  }
});
