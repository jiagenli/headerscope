import test from "node:test";
import assert from "node:assert/strict";
import { JSDOM } from "jsdom";
import { getByRole, getAllByRole, getByLabelText, getAllByLabelText, queryByRole, within } from "@testing-library/dom";
import userEvent from "@testing-library/user-event";
import { defaults, history } from "../core/state.js";
import { simulateRequest } from "../core/rules-compiler.js";
import { harness } from "./helpers/fake-chrome.js";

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

async function setup(t, { search = "", config = defaults(), groups = [{id:10,title:"Blue",color:"blue",windowId:1},{id:20,title:"",color:"green",windowId:1}], simulate = data => simulateRequest(data.entries, data.request, data.ruleIds) } = {}) {
  dom.reconfigure({ url: "https://extension.test/" + search });
  const tabs = [{ id: 1, title: "Page one", url: "https://app.test/", groupId: 10, active: true, windowId: 1 },
    { id: 2, title: "Page two", url: "https://second.test/", groupId: 20, active: false, windowId: 1 }];
  const fake = harness({ groupMode: false, tabs, groups, epoch: "ui-test" });
  fake.api.storage.local.data.book = history(config);
  await import("../background.js?ui=" + crypto.randomUUID());
  document.body.innerHTML = '<div id="root"></div>';
  const root = createRoot(document.getElementById("root"));
  let latest = null;
  const track = () => fake.ports.forEach(port => { if (!port.tracked) { port.tracked = true; port.onMessage.addListener(m => { if (m.snapshot) latest = m.snapshot; }); } });
  const settle = () => act(async () => { track(); await fake.message({ type: "read" }); });
  await act(async () => root.render(createElement(App, { simulate })));
  for (let i = 0; i < 50 && !fake.ports.length; i++) await act(async () => { await new Promise(resolve => setTimeout(resolve, 2)); });
  await settle();
  const raw = userEvent.setup({ document, pointerEventsCheck: 0 });
  const user = Object.fromEntries(["click", "type", "keyboard", "paste", "upload", "clear"].map(name =>
    [name, async (...args) => { const result = await raw[name](...args); await fake.message({ type: "read" }); return result; }]));
  t.after(async () => {
    await act(async () => root.unmount());
    assert.equal(fake.disconnects.length, 1, "组件卸载时断开扩展端口");
    document.body.innerHTML = "";
  });
  const run = action => act(async () => { await action(); });
  return {
    user, tabs, groups, fake, messages: fake.sentMessages, settle,
    get config() { return fake.api.storage.local.data.book.current; },
    get past() { return fake.api.storage.local.data.book.past; },
    click: async name => run(() => user.click(button(name))),
    type: async (name, value) => run(() => user.type(field(name), value)),
    choose: async (name, option) => {
      await act(async () => user.click(field(name)));
      await run(() => user.click(byRole("option", option)));
    },
    broadcast: settle,
    snapshot: () => latest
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

test("标签组选择器显示颜色、名称和数量，选组启用，总开关暂停保留关联",async t => {
  const config=defaults(); Object.assign(config.profiles[0],{enabled:true,tabScope:"group",groupId:20});
  const h=await setup(t,{config});
  assert.match(document.body.textContent,/当前页不在此 Profile 的标签组内/);
  assert.equal(queryByRole(byRole("region","当前页生效的 Profile"),"button"),null);
  assert.match(field("目标标签组").textContent,/未命名绿组 \(1 个标签页\)/);
  await h.choose("目标标签组","Blue (1 个标签页)");
  assert.equal(h.config.profiles[0].groupId,10); assert.equal(h.config.profiles[0].enabled,true);
  assert.ok(field("目标标签组").querySelector('[style*="background-color"]'));
  await h.click("已启用"); assert.equal(h.config.profiles[0].enabled,false); assert.equal(h.config.profiles[0].groupId,10);
  await h.click("启用 Profile"); assert.equal(h.config.profiles[0].enabled,true);
  await h.choose("目标标签组","选择标签组");
  assert.equal(h.config.profiles[0].groupId,null); assert.equal(h.config.profiles[0].enabled,false);
  assert.equal(button("启用 Profile").disabled,false);
  await h.click("启用 Profile");
  assert.equal(h.config.profiles[0].groupId,10); assert.equal(h.config.profiles[0].enabled,true);
});

test("Filters 只含六张请求过滤卡片，范围和选组始终在主面板顶部",async t => {
  const h=await setup(t); await h.click("Filters 0");
  const filters=byRole("region","Filters");
  assert.deepEqual([...filters.querySelectorAll("h3")].map(node=>node.textContent),[
    "目标接口域名（Request domains）","排除目标域名（Exclude domains）","页面来源域名（Main tab domains）",
    "URL 路径匹配","请求类型（Resource types）","HTTP 方法"
  ]);
  assert.equal(queryByRole(filters,"switch"),null);
  await h.click("启用 Profile"); await h.click("跟随标签组");
  assert.equal(h.config.profiles[0].groupId,10); assert.equal(h.config.profiles[0].enabled,true);
  assert.equal(filters.contains(field("目标标签组")),false); assert.ok(button("Filters 0"));
  await h.click("全局生效"); assert.equal(h.config.profiles[0].enabled,true);
});

test("独立编辑页按当前目标自动选组，无目标或内部页禁用一键建组",async t => {
  const h=await setup(t,{search:"?editor=1&tab=1"});
  await h.choose("目标标签页","Page two · #2"); await h.click("启用 Profile"); await h.click("跟随标签组");
  assert.equal(h.config.profiles[0].groupId,20);
  await h.choose("目标标签页","选择网页标签页"); assert.equal(button("将当前页建组并绑定").disabled,true);
  await h.choose("目标标签页","Page two · #2"); h.tabs[1].url="chrome://extensions"; await h.broadcast();
  assert.equal(button("将当前页建组并绑定").disabled,true);
});

test("全局暂停、恢复、双主题和侧栏折叠通过 React 事件生效", async t => {
  const h = await setup(t);
  await h.click("全局运行中");
  assert.ok(document.querySelector(".global-paused"));
  await h.click("恢复全局");
  assert.equal(document.querySelector(".global-paused"), null);
  await h.click("切换明暗主题");
  assert.equal(document.documentElement.dataset.theme, "dark");
  assert.equal(chrome.storage.local.data.theme, "dark");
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
  await act(async () => h.user.click(getAllByRole(document.body, "switch", { name: "启用 Header" })[0]));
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
  await h.click("跟随标签组");
  await h.click("启用 Profile");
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
  assert.equal(chrome.createdTab, "chrome-extension://test/index.html?editor=1&tab=1");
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

test("新建 Profile 默认全局，切跟随组自动选当前组，一键建组发送目标且自动启用",async t => {
  const h=await setup(t); await h.click("新建 Profile"); await h.type("Profile 名称","Fresh"); await h.click("保存");
  let p=h.config.profiles.at(-1); assert.equal(p.tabScope,"all"); assert.equal(p.enabled,true);
  await h.click("Add header"); await h.type("Header name","X-Fresh"); await h.type("Header value","yes");
  assert.ok(h.snapshot().active.includes(p.id));
  await h.click("跟随标签组"); p=h.config.profiles.at(-1);
  assert.equal(p.groupId,10); assert.equal(p.enabled,true);
  assert.ok(h.snapshot().byTab[1].some(hit=>hit.id===p.id)); assert.ok(!h.snapshot().byTab[2].some(hit=>hit.id===p.id));
  await h.click("已启用"); await h.click("将当前页建组并绑定");
  assert.deepEqual(h.messages.at(-1),{type:"createGroup",id:p.id,tabId:1});
  p=h.config.profiles.at(-1); assert.equal(p.enabled,true); assert.equal(p.groupId,h.groups.at(-1).id);
  assert.equal(h.groups.at(-1).title,"Fresh"); assert.equal(h.groups.at(-1).color,"blue");
  const toggle=getByRole(document.body,"switch",{name:"启用 Profile Fresh"});
  await act(async()=>h.user.click(toggle)); assert.equal(h.config.profiles.at(-1).enabled,false);
  assert.equal(h.config.profiles.at(-1).groupId,h.groups.at(-1).id);
  await act(async()=>h.user.click(toggle)); assert.equal(h.config.profiles.at(-1).enabled,true);
});

test("Value 非 ASCII 提示不阻塞保存，单击拆分到备注且一次 Undo 恢复",async t => {
  const h=await setup(t);
  const warning="提示：Value 中包含非 ASCII 字符（如中文说明），部分网关可能拒绝请求";
  assert.equal(document.querySelector('[role="note"]'),null);
  await h.type("Header value"," 【QA】中文备注");
  assert.equal(h.config.profiles[0].requestHeaders[0].value,"dev 【QA】中文备注");
  assert.match(document.querySelector('[role="note"]').textContent,new RegExp(warning.replace(/[()]/g,"\\$&")));
  await h.click("拆分中文到备注");
  assert.equal(field("Header value").value,"dev"); assert.equal(field("Comment").value,"【QA】中文备注");
  assert.equal(document.querySelector('[role="note"]'),null);
  await h.click("撤销");
  assert.equal(field("Header value").value,"dev 【QA】中文备注"); assert.equal(field("Comment").value,"");
  await h.type("Comment","已有备注");
  assert.equal(queryByRole(document.body,"button",{name:"拆分中文到备注"}),null);
  assert.ok(document.querySelector('[role="note"]'));
});

test("非中文 Unicode Value 只提示，ASCII 值和 Remove 不显示提示",async t => {
  const config=defaults(); config.profiles[0].requestHeaders[0].value="café";
  const h=await setup(t,{config});
  assert.ok(document.querySelector('[role="note"]'));
  assert.equal(queryByRole(document.body,"button",{name:"拆分中文到备注"}),null);
  await h.choose("Operation","Remove");
  assert.equal(document.querySelector('[role="note"]'),null);
  await h.choose("Operation","Set");
  await act(async()=>h.user.clear(field("Header value"))); await h.type("Header value","ascii");
  assert.equal(document.querySelector('[role="note"]'),null);
});

test("没有现存标签组时主按钮、侧栏开关与一键建组均可直接将当前页建组并启用",async t => {
  const h=await setup(t,{groups:[]});
  h.tabs.forEach(tab=>tab.groupId=-1); await h.broadcast();
  await h.click("启用 Profile"); await h.click("跟随标签组");
  assert.equal(h.config.profiles[0].enabled,false); assert.equal(h.config.profiles[0].groupId,null);
  assert.equal(button("启用 Profile").disabled,false); assert.equal(button("将当前页建组并绑定").disabled,false);
  const toggle=getByRole(document.body,"switch",{name:"启用 Profile Development"});
  assert.equal(toggle.disabled,false);
  await h.click("启用 Profile");
  assert.equal(h.config.profiles[0].enabled,true); assert.equal(h.config.profiles[0].groupId,100);
  assert.match(field("目标标签组").textContent,/Development \(1 个标签页\)/);
  h.tabs[1].groupId=100; await h.broadcast();
  assert.match(field("目标标签组").textContent,/Development \(2 个标签页\)/);
  h.groups[0].title="Renamed"; h.groups[0].color="red"; await h.broadcast();
  assert.match(field("目标标签组").textContent,/Renamed \(2 个标签页\)/);
  h.groups.length=0; h.tabs.forEach(tab=>tab.groupId=-1); await h.broadcast();
  assert.equal(h.config.profiles[0].enabled,false); assert.equal(h.config.profiles[0].groupId,null);
  assert.match(field("目标标签组").textContent,/选择标签组/);
  await act(async()=>h.user.click(toggle));
  assert.equal(h.config.profiles[0].enabled,true); assert.equal(h.config.profiles[0].groupId,h.groups.at(-1).id);
});

test("正在编辑的 Profile 被其他窗口删除时关闭弹窗并提示，主界面保持可用", async t => {
  const h = await setup(t), doomed = h.config.profiles[0].id;
  await h.click("操作 Development");
  await act(async () => h.user.click(byRole("menuitem", "编辑 Profile")));
  assert.ok(byRole("dialog", "编辑 Profile"));
  await act(async () => { await h.fake.message({ type: "delete", id: doomed }); });
  assert.equal(queryByRole(document.body, "dialog"), null);
  assert.ok(document.querySelector(".app"));
  assert.match(document.body.textContent, /正在编辑的 Profile 已被移除/);
  assert.equal(queryByRole(document.body, "button", { name: "操作 Development" }), null);
  assert.ok(button("操作 CORS Testing"));
});

test("Chrome 命中的规则与本地模拟不一致时，Header 结果以 Chrome 为准并如实标注", async t => {
  const h = await setup(t);
  await h.click("跟随标签组"); await h.click("启用 Profile");
  const dnr = h.fake.api.declarativeNetRequest;
  dnr.testMatchOutcome = async () => ({ matchedRules: [] });
  await h.click("更多操作");
  await act(async () => h.user.click(byRole("menuitem", "测试命中")));
  await h.click("测试命中");
  let text = document.querySelector("pre").textContent;
  assert.match(text, /命中 Profile  ·  无/); assert.match(text, /Request headers\n无修改/);
  assert.match(text, /模拟规则 ID  ·  1\nChrome 核验有差异/); assert.match(text, /以 Chrome 为准/);
  dnr.testMatchOutcome = async () => ({ matchedRules: [{ ruleId: 1, rulesetId: "_session" }] });
  await h.choose("模拟上下文", "未绑定普通 Tab");
  await h.click("测试命中");
  text = document.querySelector("pre").textContent;
  assert.match(text, /SET  x-environment: dev/); assert.match(text, /模拟规则 ID  ·  无\nChrome 核验有差异  ·  1/);
});

test("复选框只发送单项增删，另一窗口刚勾选的方法不会被旧快照覆盖", async t => {
  const h = await setup(t), id = h.config.profiles[0].id, original = chrome.runtime.sendMessage;
  await h.click("Filters 0");
  let held;
  chrome.runtime.sendMessage = message => new Promise(resolve => { held = { message, resolve }; });
  await act(async () => h.user.click(field("POST")));
  await act(async () => { await h.fake.message({ type: "toggleChoice", id, key: "requestMethods", value: "get", checked: true }); });
  assert.deepEqual(held.message, { type: "toggleChoice", id, key: "requestMethods", value: "post", checked: true });
  await act(async () => held.resolve(await original(held.message)));
  assert.deepEqual(h.config.profiles[0].requestMethods, ["get", "post"]);
  chrome.runtime.sendMessage = original;
  await h.click("仅接口 (XHR/Fetch)");
  assert.deepEqual(h.config.profiles[0].resourceTypes, ["xmlhttprequest"]);
  assert.equal(field("webtransport").checked, false);
});
