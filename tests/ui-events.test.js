import test from "node:test";
import assert from "node:assert/strict";
import {defaults,edit} from "../core/state.js";
import {compileRules,pageMatches} from "../core/rules-compiler.js";

// Minimal DOM doubles exercise ui.js event wiring without an extra test dependency.
class Element {
  constructor(tag) {
    this.tag = tag; this.children = []; this.attributes = {}; this.style = {};
    this.dataset = {}; this.options = []; this.classes = new Set();
    this.classList = {toggle:(name,on) => {
      const enabled = on ?? !this.classes.has(name);
      if (enabled) this.classes.add(name);
      else this.classes.delete(name);
      return enabled;
    }};
  }
  set textContent(text) { this.text = text; this.children = []; }
  get textContent() { return (this.text || "") + this.children.map(n => n.textContent).join(""); }
  get childNodes() { return this.children; }
  get firstChild() { return this.children[0]; }
  append(...nodes) { this.children.push(...nodes); }
  replaceChildren(...nodes) { this.text = ""; this.children = nodes; }
  setAttribute(key,value) { this.attributes[key] = value; }
  setCustomValidity(message) { this.validationMessage = message; }
  add(option) { this.options.push(option); }
  addEventListener() {}
  closest() { return this; }
}
function find(node, predicate) {
  if (predicate(node)) return node;
  for (const child of node.children) {
    const match = find(child,predicate);
    if (match) return match;
  }
}

async function setup(t, search = "") {
  const saved = Object.fromEntries(["document","location","Option","chrome","setTimeout","clearTimeout"]
    .map(key => [key,Object.getOwnPropertyDescriptor(globalThis,key)]));
  t.after(() => {
    for (const [key,descriptor] of Object.entries(saved)) {
      if (descriptor) Object.defineProperty(globalThis,key,descriptor);
      else delete globalThis[key];
    }
  });
  const elements = new Map(), listeners = new Map(), timers = new Map();
  let now = 0, nextTimer = 0, editing = false, paints = 0, receive, config = defaults();
  const tabs = [{id:1,title:"Page one",url:"https://app.test"},{id:2,title:"Page two",url:"https://second.test"}];
  const get = id => {
    if (!elements.has(id)) elements.set(id,new Element("div"));
    return elements.get(id);
  };
  get("content").replaceChildren = function(...nodes) { this.children = nodes; paints++; };
  globalThis.document = {
    body:new Element("body"), documentElement:new Element("html"),
    activeElement:{matches:() => editing}, getElementById:get,
    createElement:tag => new Element(tag),
    addEventListener(type,listener) {
      if (!listeners.has(type)) listeners.set(type,[]);
      listeners.get(type).push(listener);
    }
  };
  globalThis.location = {search};
  globalThis.Option = class { constructor(text,value) { this.text = text; this.value = value; } };
  globalThis.setTimeout = (fn,delay) => {
    const id = ++nextTimer; timers.set(id,{fn,at:now+delay}); return id;
  };
  globalThis.clearTimeout = id => timers.delete(id);
  const snapshot = () => {
    const entries = compileRules(config,tabs);
    return {config:structuredClone(config),tabs,byTab:Object.fromEntries(tabs.map(tab => [
      tab.id,[...new Set(pageMatches(entries,tab).map(e => e.profileId))].map(id => ({id,headers:1}))
    ])),active:[...new Set(entries.map(e => e.profileId))],canUndo:false,canRedo:false};
  };
  globalThis.chrome = {
    storage:{local:{get:async () => ({})}}, tabs:{query:async () => tabs},
    runtime:{getURL:path => "chrome-extension://test/" + path,
      connect:() => ({onMessage:{addListener:fn => { receive = fn; }},onDisconnect:{addListener() {}}}),
      sendMessage:async msg => { config = edit(config,msg,tabs); return {snapshot:snapshot()}; }}
  };
  function drain() {
    for (const [id,timer] of timers) {
      if (timer.at <= now) { timers.delete(id); timer.fn(); }
    }
  }
  const tick = async () => { await new Promise(setImmediate); drain(); };
  await import("../ui.js?events="+crypto.randomUUID());
  await tick(); receive({snapshot:snapshot()}); await tick();
  return {get, tick, tabs, snapshot() { receive({snapshot:snapshot()}); },
    dispatch(type,target) {
      const event = {button:0,target};
      for (const listener of listeners.get(type) || []) listener(event);
      target["on"+type]?.(event);
    },
    set editing(value) { editing = value; },
    advance(ms) { now += ms; drain(); },
    get config() { return config; }, get paints() { return paints; }};
}

test("ui.js 按 Chromium 顺序处理 change、focusout 和异步快照，Add header 点击仍增行",async t => {
  const h = await setup(t);
  const input = find(h.get("content"),n => n.attributes["aria-label"] === "Header value");
  const add = find(h.get("content"),n => n.tag === "button" && n.textContent === "+ Add header");
  h.editing = true; input.onfocus(); input.value = "development-updated"; input.oninput(); await h.tick();
  const before = h.paints;
  h.dispatch("pointerdown",add);
  h.dispatch("change",input);
  h.editing = false; h.dispatch("focusout",input);
  await h.tick(); assert.equal(h.paints,before,"mousedown 期间的 change 不得释放按下状态");
  h.dispatch("pointerup",add); await h.tick(); assert.equal(h.paints,before);
  assert.equal(find(h.get("content"),n => n === add),add);
  h.dispatch("click",add); await h.tick();
  assert.equal(h.config.profiles[0].requestHeaders.length,2);
  assert.equal(h.paints,before+1);
});

test("ui.js 松手后缺少 click 时，80ms 后仍能重绘",async t => {
  const h = await setup(t), add = find(h.get("content"),n => n.tag === "button" && n.textContent === "+ Add header");
  const before = h.paints;
  h.dispatch("pointerdown",add); h.snapshot(); h.dispatch("pointerup",add);
  await h.tick(); assert.equal(h.paints,before);
  h.advance(79); assert.equal(h.paints,before);
  h.advance(1); assert.equal(h.paints,before+1);
});

test("默认单页主按钮一键启用和停用当前页，状态卡没有重复操作",async t => {
  const h = await setup(t);
  const action = text => find(h.get("content"),n => n.tag === "button" && n.textContent === text);
  assert.ok(action("▶ 在当前页启用"));
  assert.equal(find(h.get("status"),n => n.tag === "button"),undefined);
  h.dispatch("click",action("▶ 在当前页启用")); await h.tick();
  assert.equal(h.config.profiles[0].enabled,true); assert.deepEqual(h.config.profiles[0].tabIds,[1]);
  assert.ok(action("✓ 当前页已启用（点击停用）"));
  assert.match(h.get("status").textContent,/Development/);
  h.dispatch("click",action("✓ 当前页已启用（点击停用）")); await h.tick();
  assert.deepEqual(h.config.profiles[0].tabIds,[]); assert.equal(h.config.profiles[0].enabled,false);
  assert.ok(action("▶ 在当前页启用"));
});

test("其他页启用不会改变当前页按钮，停用当前页保留其他页",async t => {
  const h = await setup(t), p = h.config.profiles[0];
  p.enabled = true; p.tabIds = [2]; h.snapshot(); await h.tick();
  const action = text => find(h.get("content"),n => n.tag === "button" && n.textContent === text);
  assert.match(h.get("content").textContent,/已在其他 1 个标签页启用/);
  h.dispatch("click",action("▶ 在当前页启用")); await h.tick();
  assert.deepEqual(h.config.profiles[0].tabIds,[2,1]);
  h.dispatch("click",action("✓ 当前页已启用（点击停用）")); await h.tick();
  assert.deepEqual(h.config.profiles[0].tabIds,[2]); assert.equal(h.config.profiles[0].enabled,true);
});

test("Filters 七项设置按卡片组织，切换全局范围后显式全局启用，再回到单页",async t => {
  const h = await setup(t);
  const action = text => find(h.get("content"),n => n.tag === "button" && n.textContent === text);
  h.dispatch("click",find(h.get("content"),n => n.tag === "button" && n.textContent.startsWith("Filters")));
  const cards = find(h.get("content"),n => n.className === "cards");
  assert.deepEqual(cards.children.map(card => card.firstChild.textContent),[
    "已启用标签页（Tabs）","目标接口域名（Request domains）","排除目标域名（Exclude domains）",
    "页面来源域名（Main tab domains）","URL 路径匹配","请求类型（Resource types）","HTTP 方法"
  ]);
  assert.match(cards.children[0].textContent,/自动继承新开子标签页/);
  h.dispatch("click",action("+ 添加当前页")); await h.tick();
  assert.deepEqual(h.config.profiles[0].tabIds,[1]);
  const tabsCard = find(h.get("content"),n => n.className === "cards").children[0];
  h.dispatch("click",find(tabsCard,n => n.tag === "button" && n.textContent === "×")); await h.tick();
  assert.deepEqual(h.config.profiles[0].tabIds,[]);
  h.dispatch("click",action("+ 添加当前页")); await h.tick();
  h.dispatch("click",action("全局所有标签页")); await h.tick();
  assert.equal(h.config.profiles[0].enabled,false);
  h.dispatch("click",action("▶ 全局启用此 Profile")); await h.tick();
  assert.equal(h.config.profiles[0].enabled,true);
  h.dispatch("click",action("Ⅱ 暂停此 Profile")); await h.tick();
  assert.equal(h.config.profiles[0].enabled,false);
  h.dispatch("click",action("按标签页独立启用（推荐）")); await h.tick();
  assert.ok(action("✓ 当前页已启用（点击停用）"));
});

test("独立编辑页的主操作只针对页顶选择的目标，内部页无法启用",async t => {
  const h = await setup(t,"?editor=1&tab=1");
  const selector = h.get("target").children[1];
  selector.value = "2"; selector.onchange();
  const enable = find(h.get("content"),n => n.tag === "button" && n.textContent === "▶ 在当前页启用");
  h.dispatch("click",enable); await h.tick();
  assert.deepEqual(h.config.profiles[0].tabIds,[2]);
  h.tabs[1].url = "chrome://extensions"; h.snapshot(); await h.tick();
  const disabled = find(h.get("content"),n => n.tag === "button" && n.textContent.startsWith("✓ 当前页"));
  assert.equal(disabled.disabled,true);
});

test("全局暂停时 Popup 品牌图标进入灰度样式，恢复后移除",async t => {
  const h = await setup(t);
  assert.equal(document.body.classes.has("global-paused"),false);
  h.config.paused = true; h.snapshot(); await h.tick();
  assert.equal(document.body.classes.has("global-paused"),true);
  h.config.paused = false; h.snapshot(); await h.tick();
  assert.equal(document.body.classes.has("global-paused"),false);
});

test("批量粘贴、预设和备注搜索通过真实 UI 事件更新状态",async t => {
  const h=await setup(t), content=h.get("content");
  const action = text => find(content,n => n.tag === "button" && n.textContent === text);
  const modal=h.get("dialog"); modal.showModal=()=>{modal.open=true}; modal.close=()=>{modal.open=false};
  action("批量粘贴").onclick();
  const area=find(h.get("fields"),n=>n.tag==="textarea");
  area.value="A: one\nB: two";
  await h.get("form").onsubmit({preventDefault(){}}); await h.tick();
  assert.deepEqual(h.config.profiles[0].requestHeaders.map(row=>row.name),["X-Environment","A","B"]);
  const presets=find(content,n=>n.attributes?.["aria-label"]==="常用预设");
  presets.value="cache"; presets.onchange(); await h.tick();
  assert.equal(h.config.profiles[0].requestHeaders.at(-1).name,"Pragma");
  const comment=find(content,n=>n.attributes?.["aria-label"]==="Comment");
  comment.value="needle"; comment.oninput(); await h.tick();
  h.get("search").oninput({target:{value:"needle"}});
  assert.equal(h.get("profiles").children.length,1);
  assert.equal(find(content,n=>n.className==="panel").children.filter(n=>n.className==="grid-row").length,1);
});
test("测试器预填网页与 GET/XHR，切换上下文后呈现命中结果及原生差异",async t => {
  const h=await setup(t), {installTester}=await import("../tester.js");
  const {simulateRequest}=await import("../core/rules-compiler.js");
  const cfg=h.config,p=cfg.profiles[0]; p.enabled=true; p.tabIds=[1];
  const dialog=h.get("tester"); dialog.showModal=()=>{}; dialog.close=()=>{};
  installTester(h.get,()=>h.tabs[0],data=>simulateRequest(data.entries,data.request));
  let last;
  chrome.runtime.sendMessage=async msg=>{
    last=msg;
    return {entries:compileRules(cfg,h.tabs),request:{...msg,type:msg.resourceType},
      nativeIds:[1],names:{[p.id]:p.name}};
  };
  h.get("test-open").onclick();
  assert.equal(h.get("test-url").value,h.tabs[0].url); assert.equal(h.get("test-type").value,"xmlhttprequest");
  assert.equal(h.get("test-method").value,"get");
  await h.get("test-form").onsubmit({preventDefault(){}});
  assert.match(h.get("test-result").textContent,/SET  x-environment: dev/);
  assert.match(h.get("test-result").textContent,/核验一致/);
  h.get("test-context").value="unbound"; h.get("test-method").value="post";
  await h.get("test-form").onsubmit({preventDefault(){}});
  assert.equal(last.tabId,-1); assert.equal(last.method,"post");
  assert.match(h.get("test-result").textContent,/命中 Profile  ·  无/);
  assert.match(h.get("test-result").textContent,/核验有差异/);
});
test("空 Header name 直接粘贴 cURL 就地拆行",async t => {
  const h=await setup(t);
  find(h.get("content"),n=>n.tag==="button" && n.textContent==="+ Add header").onclick(); await h.tick();
  const input=find(h.get("content"),n=>n.attributes?.["aria-label"]==="Header name" && n.value==="");
  let prevented=false;
  input.blur=()=>{};
  input.onpaste({clipboardData:{getData:()=>"curl -H 'X-A: a' --header 'X-B: b'"},preventDefault(){prevented=true}});
  await h.tick();
  assert.ok(prevented); assert.deepEqual(h.config.profiles[0].requestHeaders.map(r=>r.name),["X-Environment","X-A","X-B"]);
});
test("后台快照重绘保留尚未提交的 URL 规则",async t => {
  const h=await setup(t);
  find(h.get("content"),n=>n.tag==="button" && n.textContent.startsWith("Filters")).onclick();
  const field=()=>find(h.get("content"),n=>n.attributes?.["aria-label"]==="URL 匹配规则");
  field().value="*/items/*"; field().oninput();
  h.snapshot(); await h.tick(); assert.equal(field().value,"*/items/*");
  find(h.get("content"),n=>n.tag==="button" && n.textContent==="保存 URL 规则").onclick();
  await h.tick(); assert.equal(h.config.profiles[0].urlPattern,"*/items/*");
});
