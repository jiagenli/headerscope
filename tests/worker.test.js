import test from "node:test";
import assert from "node:assert/strict";

function event() {
  const listeners = [];
  return {addListener(fn) { listeners.push(fn); }, emit(...args) { listeners.forEach(fn => fn(...args)); }};
}
function area() {
  const data = {};
  return {data, async get(keys) {
    return structuredClone(Object.fromEntries([keys].flat().filter(k => k in data).map(k => [k,data[k]])));
  }, async set(changes) { Object.assign(data,structuredClone(changes)); }};
}
function harness() {
  const tabs = [{id:1,url:"https://app.test/",title:"首页"},{id:2,url:"https://app.test/",title:"对照"}];
  const rules = [], texts = new Map(), backgrounds = new Map(), titles = new Map(), icons = new Map();
  let writers = 0;
  const api = {
    tabs:{query:async () => tabs},
    storage:{local:area(),session:area()},action:{
      async setBadgeText({tabId,text}) { texts.set(tabId,text); },
      async setBadgeBackgroundColor({tabId,color}) { backgrounds.set(tabId,color); },
      async setTitle({tabId,title}) { titles.set(tabId,title); },
      async setIcon({tabId,path}) { icons.set(tabId,structuredClone(path)); }
    },runtime:{getURL:path => "chrome-extension://test/"+path},webNavigation:{},declarativeNetRequest:{
      async getSessionRules() { return structuredClone(rules); },
      async updateSessionRules({removeRuleIds,addRules}) {
        assert.equal(++writers,1);
        try {
          await new Promise(resolve => setTimeout(resolve,1));
          assert.deepEqual(removeRuleIds,rules.map(r => r.id)); assert.equal(new Set(addRules.map(r => r.id)).size,addRules.length);
          if (api.refuse) throw Error("DNR refused");
          rules.splice(0,rules.length,...structuredClone(addRules));
        } finally { writers--; }
      }
    }
  };
  for (const [name,events] of Object.entries({runtime:"onMessage onConnect onStartup onInstalled",
    tabs:"onCreated onRemoved onUpdated onReplaced onAttached onDetached",
    webNavigation:"onCreatedNavigationTarget",declarativeNetRequest:"onRuleMatchedDebug"})) {
    for (const key of events.split(" ")) api[name][key] = event();
  }
  globalThis.chrome = api;
  const message = m => new Promise(resolve => api.runtime.onMessage.emit(m,{},resolve));
  const send = async (type, props={}) => {
    const result = await message({type,...props}); assert.ok(!result.error,result.error); return result.snapshot;
  };
  return {api,tabs,rules,texts,backgrounds,titles,icons,send,message};
}
async function boot() {
  const h = harness(); await import("../background.js?test="+crypto.randomUUID()); return h;
}
test("Worker 串行处理重叠编辑、绑定与双继承事件，关闭后清 Badge 和规则",async () => {
  const {api,tabs,rules,texts,backgrounds,send} = await boot();
  const s = await send("read"), id = s.config.profiles[0].id;
  await Promise.all([send("tab",{id,tabId:1,enabled:true}),send("tab",{id,tabId:1,enabled:true})]);
  assert.deepEqual(rules[0].condition.tabIds,[1]); assert.equal(texts.get(1),"De"); assert.equal(texts.get(2),"");
  assert.equal(backgrounds.get(1),"#2563eb");
  tabs.push({id:3,url:"https://app.test/child"});
  api.tabs.onCreated.emit({...tabs[2],openerTabId:1});
  api.webNavigation.onCreatedNavigationTarget.emit({sourceTabId:1,tabId:3});
  const child = await send("read"); assert.deepEqual(child.config.profiles[0].tabIds,[1,3]);
  assert.deepEqual(rules[0].condition.tabIds,[1,3]);
  const removed = tabs.splice(2,1).concat(tabs.splice(0,1));
  removed.forEach(t => api.tabs.onRemoved.emit(t.id));
  const after = await send("read"); assert.deepEqual(rules,[]); assert.deepEqual(after.active,[]); assert.equal(texts.get(2),"");
  await send("undo"); assert.deepEqual(rules,[]);
});

test("会话内 Worker 重载保留绑定，浏览器新会话拒绝 ID 复用和历史恢复",async () => {
  const {api,rules,send} = await boot();
  const p = (await send("read")).config.profiles[0];
  await send("tab",{id:p.id,tabId:1,enabled:true}); await send("tab",{id:p.id,tabId:1,enabled:true});
  const next = harness();
  next.api.storage = api.storage;
  await import("../background.js?restart="+crypto.randomUUID());
  assert.deepEqual((await next.send("read")).config.profiles[0].tabIds,[1]);
  delete next.api.storage.session.data.epoch;
  next.api.runtime.onStartup.emit();
  const s = await next.send("read"); assert.deepEqual(s.config.profiles[0].tabIds,[]); assert.equal(s.canUndo,false);
  assert.deepEqual(next.rules,[]); assert.equal(rules.length,1);
});
test("DNR 拒绝更新后保存原配置，串行队列可以继续",async () => {
  const {api,rules,message,send} = await boot();
  const p = (await send("read")).config.profiles[0];
  api.refuse = true; assert.match((await message({type:"tab",id:p.id,tabId:1,enabled:true})).error,/refused/);
  api.refuse = false; assert.equal((await send("read")).config.profiles[0].enabled,false);
  await send("tab",{id:p.id,tabId:1,enabled:true}); assert.equal(rules.length,1);
});
test("跨域接口限定的 Tab 绑定后立即挂载，导航保留 Badge，全局暂停清空",async () => {
  const {api,texts,titles,send} = await boot(); const p = (await send("read")).config.profiles[0];
  await send("domain",{id:p.id,key:"requestDomains",value:"api.test",add:true});
  const bound = await send("tab",{id:p.id,tabId:1,enabled:true});
  assert.equal(texts.get(1),"De"); assert.equal(texts.get(2),"");
  assert.equal(bound.byTab[1][0].headers,1);
  assert.ok(titles.get(1).includes(p.name)); assert.equal(titles.get(1),"HeaderScope · Development (1 headers)");
  api.declarativeNetRequest.onRuleMatchedDebug.emit({request:{tabId:1},rule:{ruleId:1}});
  await send("read"); assert.equal(texts.get(1),"De");
  api.tabs.onUpdated.emit(1,{status:"loading"}); await send("read"); assert.equal(texts.get(1),"De");
  await send("global",{value:true}); assert.equal(texts.get(1),""); assert.equal(titles.get(1),"HeaderScope · 全局已暂停");
});

test("存储写入失败时恢复已安装规则",async () => {
  const {api,rules,message,send} = await boot();
  const p = (await send("read")).config.profiles[0];
  const save = api.storage.local.set;
  api.storage.local.set = async () => { throw Error("Storage quota"); };
  assert.match((await message({type:"tab",id:p.id,tabId:1,enabled:true})).error,/Storage quota/);
  assert.deepEqual(rules,[]);
  api.storage.local.set = save;
  assert.equal((await send("read")).config.profiles[0].enabled,false);
});

test("无限定的跨域规则等待真实命中，匹配页面域后立即挂载并随域名失配清除",async () => {
  const {api,texts,titles,send} = await boot();
  const p = (await send("read")).config.profiles[0];
  await send("setting",{id:p.id,key:"tabScope",value:"all"});
  await send("domain",{id:p.id,key:"requestDomains",value:"api.test",add:true});
  await send("setting",{id:p.id,key:"enabled",value:true});
  assert.equal(texts.get(1),"");
  api.declarativeNetRequest.onRuleMatchedDebug.emit({request:{tabId:1},rule:{ruleId:1}});
  assert.equal((await send("read")).byTab[1].length,1); assert.equal(texts.get(1),"De");
  api.tabs.onUpdated.emit(1,{status:"loading"}); await send("read");
  assert.equal(texts.get(1),""); assert.equal(titles.get(1),"HeaderScope · 当前页未启用");
  await send("domain",{id:p.id,key:"initiatorDomains",value:"app.test",add:true});
  assert.equal(texts.get(1),"De"); assert.equal(texts.get(2),"De");
  await send("domain",{id:p.id,key:"initiatorDomains",value:"app.test",add:false});
  await send("domain",{id:p.id,key:"initiatorDomains",value:"elsewhere.test",add:true});
  assert.equal(texts.get(1),""); assert.equal(titles.get(1),"HeaderScope · 当前页未启用");
});

test("Badge 使用 Profile 名称或数量，Tooltip 仅展示 Header 数量",async () => {
  const {texts,titles,send} = await boot(), [p,q] = (await send("read")).config.profiles;
  await send("tab",{id:p.id,tabId:1,enabled:true});
  assert.equal(texts.get(1),"De"); assert.equal(titles.get(1),"HeaderScope · Development (1 headers)");
  await send("row",{id:p.id,side:"requestHeaders",row:p.requestHeaders[0].id,key:"value",value:"private-token"});
  assert.ok(!titles.get(1).includes("private-token"));
  await send("tab",{id:q.id,tabId:1,enabled:true}); assert.equal(texts.get(1),"2");
  await send("tab",{id:p.id,tabId:1,enabled:false}); assert.equal(texts.get(1),"CO");
  await send("setting",{id:q.id,key:"name",value:"测试环境"}); assert.equal(texts.get(1),"测试");
  assert.equal(titles.get(1),"HeaderScope · 测试环境 (1 headers)");
  await send("tab",{id:q.id,tabId:1,enabled:false}); assert.equal(texts.get(1),"");
});

test("字段编辑消息在 Worker 重启后继续合并，失焦重进和跨字段编辑独立撤销",async () => {
  const h = await boot();
  const p = (await h.send("read")).config.profiles[0];
  const msg = {id:p.id,side:"requestHeaders",row:p.requestHeaders[0].id,key:"value",editSession:"focus-1"};
  const before = h.api.storage.local.data.book.past.length;
  for (const value of ["a","ab","abc"]) await h.send("row",{...msg,value});
  assert.equal(h.api.storage.local.data.book.past.length,before+1);
  const next = harness(); next.api.storage = h.api.storage;
  await import("../background.js?edit-restart="+crypto.randomUUID());
  await next.send("row",{...msg,value:"abcd"});
  assert.equal(next.api.storage.local.data.book.past.length,before+1);
  assert.equal((await next.send("undo")).config.profiles[0].requestHeaders[0].value,p.requestHeaders[0].value);
  assert.equal((await next.send("redo")).config.profiles[0].requestHeaders[0].value,"abcd");
  await next.send("row",{...msg,editSession:"focus-2",value:"abcde"});
  await next.send("row",{...msg,key:"name",editSession:"focus-2",value:"X-Api-Key"});
  const undone = await next.send("undo");
  assert.equal(undone.config.profiles[0].requestHeaders[0].name,"X-Environment");
  assert.equal(undone.config.profiles[0].requestHeaders[0].value,"abcde");
  assert.equal((await next.send("undo")).config.profiles[0].requestHeaders[0].value,"abcd");
});

test("不同 Profile、行和编辑窗口的消息不会共享撤销帧",async () => {
  const {api,send} = await boot();
  const p = (await send("read")).config.profiles[0];
  const copied = await send("duplicate",{id:p.id}), q = copied.config.profiles.at(-1);
  const base = api.storage.local.data.book.past.length;
  const msg = {id:p.id,side:"requestHeaders",row:p.requestHeaders[0].id,key:"value",editSession:"editor-a"};
  await send("row",{...msg,value:"one"});
  await send("row",{...msg,id:q.id,value:"two"});
  await send("row",{...msg,editSession:"editor-b",value:"three"});
  assert.equal(api.storage.local.data.book.past.length,base+3);
  const undo = await send("undo");
  assert.equal(undo.config.profiles[0].requestHeaders[0].value,"one");
  assert.equal(undo.config.profiles.at(-1).requestHeaders[0].value,"two");
  const added = await send("addRow",{id:p.id,side:"requestHeaders"});
  const row = added.config.profiles[0].requestHeaders.at(-1).id;
  const beforeRows = api.storage.local.data.book.past.length;
  await send("row",{...msg,value:"four"});
  await send("row",{...msg,row,value:"five"});
  assert.equal(api.storage.local.data.book.past.length,beforeRows+2);
  const reverted = await send("undo");
  assert.equal(reverted.config.profiles[0].requestHeaders[0].value,"four");
  assert.equal(reverted.config.profiles[0].requestHeaders.at(-1).value,"");
});

function expectIcon(icons,tabId,active) {
  assert.deepEqual(icons.get(tabId),Object.fromEntries([16,32,48,128].map(size =>
    [size,"chrome-extension://test/icons/icon"+size+(active ? "" : "-off")+".png"])));
}

test("全局默认暗灰，绑定页亮蓝，解绑或暂停后图标、Badge 和 Tooltip 同步恢复暗态",async () => {
  const {icons,texts,titles,send} = await boot();
  const p = (await send("read")).config.profiles[0];
  for (const id of [undefined,1,2]) {
    expectIcon(icons,id,false); assert.equal(texts.get(id),"");
    assert.equal(titles.get(id),"HeaderScope · 当前页未启用");
  }
  await send("tab",{id:p.id,tabId:1,enabled:true});
  expectIcon(icons,1,true); expectIcon(icons,2,false); expectIcon(icons,undefined,false);
  assert.equal(texts.get(1),"De"); assert.equal(titles.get(1),"HeaderScope · Development (1 headers)");
  await send("tab",{id:p.id,tabId:1,enabled:false});
  expectIcon(icons,1,false); assert.equal(texts.get(1),"");
  assert.equal(titles.get(1),"HeaderScope · 当前页未启用");
  await send("tab",{id:p.id,tabId:1,enabled:true});
  await send("global",{value:true});
  for (const id of [undefined,1,2]) {
    expectIcon(icons,id,false); assert.equal(texts.get(id),"");
    assert.equal(titles.get(id),"HeaderScope · 全局已暂停");
  }
  await send("global",{value:false});
  expectIcon(icons,1,true); expectIcon(icons,2,false);
  assert.equal(titles.get(undefined),"HeaderScope · 当前页未启用");
  await send("tab",{id:p.id,tabId:1,enabled:false});
  expectIcon(icons,1,false); assert.equal(texts.get(1),"");
});

test("无合法 Header、内部页和页面域失配保持暗灰，跨域挂载及实际匹配可点亮",async () => {
  const {api,tabs,icons,texts,titles,send} = await boot();
  const p = (await send("read")).config.profiles[0];
  await send("domain",{id:p.id,key:"requestDomains",value:"api.test",add:true});
  await send("tab",{id:p.id,tabId:1,enabled:true});
  expectIcon(icons,1,true); assert.equal(titles.get(1),"HeaderScope · Development (1 headers)");
  await send("row",{id:p.id,side:"requestHeaders",row:p.requestHeaders[0].id,key:"enabled",value:false});
  expectIcon(icons,1,false); assert.equal(texts.get(1),"");
  await send("row",{id:p.id,side:"requestHeaders",row:p.requestHeaders[0].id,key:"enabled",value:true});
  tabs[0].url = "chrome://extensions";
  api.tabs.onUpdated.emit(1,{url:tabs[0].url}); await send("read"); expectIcon(icons,1,false);
  tabs[0].url = "https://app.test";
  api.tabs.onUpdated.emit(1,{url:tabs[0].url}); await send("read"); expectIcon(icons,1,true);
  await send("domain",{id:p.id,key:"initiatorDomains",value:"elsewhere.test",add:true});
  expectIcon(icons,1,false);
  await send("domain",{id:p.id,key:"initiatorDomains",value:"elsewhere.test",add:false});
  await send("setting",{id:p.id,key:"tabScope",value:"all"}); expectIcon(icons,1,false);
  await send("setting",{id:p.id,key:"enabled",value:true}); expectIcon(icons,1,false);
  api.declarativeNetRequest.onRuleMatchedDebug.emit({request:{tabId:1},rule:{ruleId:1}});
  await send("read"); expectIcon(icons,1,true);
  api.tabs.onUpdated.emit(1,{status:"loading"}); await send("read"); expectIcon(icons,1,false);
});

test("新建 Tab、停用当前页和 Worker 重启都会同步图标，零 Tab 时也更新全局默认",async () => {
  const h = await boot(), p = (await h.send("read")).config.profiles[0];
  await h.send("tab",{id:p.id,tabId:1,enabled:true}); expectIcon(h.icons,1,true);
  h.tabs.push({id:3,url:"https://app.test/new"});
  h.api.tabs.onCreated.emit(h.tabs.at(-1)); await h.send("read"); expectIcon(h.icons,3,false);
  await h.send("tab",{id:p.id,tabId:1,enabled:false});
  expectIcon(h.icons,1,false);
  await h.send("tab",{id:p.id,tabId:2,enabled:true});
  const next = harness(); next.api.storage = h.api.storage;
  await import("../background.js?icons-restart="+crypto.randomUUID());
  await next.send("read"); expectIcon(next.icons,2,true); expectIcon(next.icons,undefined,false);
  next.tabs.length = 0;
  await next.send("global",{value:true}); expectIcon(next.icons,undefined,false);
  assert.equal(next.titles.get(undefined),"HeaderScope · 全局已暂停");
});

test("setIcon 期间 Tab 关闭不会中断同步，其他图标错误会返回调用方",async () => {
  const {api,icons,message,send} = await boot();
  const p = (await send("read")).config.profiles[0], original = api.action.setIcon;
  api.action.setIcon = async args => {
    if (args.tabId === 1) throw Error("No tab with id: 1.");
    return original(args);
  };
  await send("tab",{id:p.id,tabId:1,enabled:true});
  expectIcon(icons,2,false);
  api.action.setIcon = async () => { throw Error("Could not load action icon"); };
  const result = await message({type:"tab",id:p.id,tabId:1,enabled:false});
  assert.match(result.error,/Could not load action icon/);
  api.action.setIcon = original;
  await send("read"); expectIcon(icons,1,false);
});

test("Worker 单页开关只影响当前目标，最后一页关闭后历史和规则都不能泄漏",async () => {
  const {api,tabs,rules,icons,send} = await boot(), p = (await send("read")).config.profiles[0];
  await send("tab",{id:p.id,tabId:1,enabled:true});
  expectIcon(icons,1,true); expectIcon(icons,2,false);
  await send("tab",{id:p.id,tabId:2,enabled:true});
  await send("tab",{id:p.id,tabId:1,enabled:false});
  assert.deepEqual(rules[0].condition.tabIds,[2]); expectIcon(icons,1,false); expectIcon(icons,2,true);
  tabs.splice(1,1); api.tabs.onRemoved.emit(2);
  const closed = await send("read"); assert.deepEqual(rules,[]);
  assert.equal(closed.config.profiles[0].enabled,false);
  await send("undo"); assert.ok(rules.every(rule => rule.condition.tabIds.length > 0));
  assert.ok(rules.every(rule => !rule.condition.tabIds.includes(2)));
});

test("旧 local book 在原会话中平滑迁移并持久化，旧组目标不会扩展到其他页面",async () => {
  const h = await boot(), initial = await h.send("read");
  const book = h.api.storage.local.data.book, p = book.current.profiles[0];
  p.name = "My custom setup"; p.requestHeaders[0].value = "custom text";
  p.enabled = true; p.tabIds = [1]; p.groupIds = [9];
  const q = book.current.profiles[1]; q.enabled = true; q.groupIds = [9];
  book.past = [structuredClone(book.current)]; book.future = [structuredClone(book.current)];
  const migrated = await h.send("read");
  assert.equal(migrated.config.profiles[0].name,p.name);
  assert.deepEqual(migrated.config.profiles[0].requestHeaders,p.requestHeaders);
  assert.deepEqual(h.rules[0].condition.tabIds,[1]);
  assert.equal(migrated.config.profiles[1].enabled,false);
  expectIcon(h.icons,1,true); expectIcon(h.icons,2,false);
  const saved = h.api.storage.local.data.book;
  for (const config of [...saved.past,saved.current,...saved.future]) {
    assert.ok(config.profiles.every(item => !("groupIds" in item)));
  }
  await h.send("undo"); assert.deepEqual(h.rules[0].condition.tabIds,[1]);
  assert.equal((await h.send("read")).config.profiles[0].id,initial.config.profiles[0].id);
});

test("旧数据在新浏览器会话保留自定义 Header，清除失效 ID 后一键重新启用",async () => {
  const h = await boot(), p = (await h.send("read")).config.profiles[0];
  await h.send("tab",{id:p.id,tabId:1,enabled:true});
  const book = h.api.storage.local.data.book;
  book.current.profiles[0].groupIds = [7]; book.current.profiles[0].requestHeaders[0].value = "custom config";
  delete h.api.storage.session.data.epoch;
  h.api.runtime.onStartup.emit();
  const s = await h.send("read"); assert.equal(s.canUndo,false);
  assert.equal(s.config.profiles[0].requestHeaders[0].value,"custom config");
  assert.equal(s.config.profiles[0].enabled,false); assert.deepEqual(h.rules,[]);
  await h.send("tab",{id:p.id,tabId:2,enabled:true});
  assert.deepEqual(h.rules[0].condition.tabIds,[2]); expectIcon(h.icons,2,true);
});

test("通用 Tooltip 的 Header 数量随行启停更新，不暴露 Header 值",async () => {
  const {titles,send} = await boot(), p = (await send("read")).config.profiles[0];
  await send("tab",{id:p.id,tabId:1,enabled:true});
  const s = await send("addRow",{id:p.id,side:"responseHeaders"});
  const row = s.config.profiles[0].responseHeaders[0].id;
  await send("row",{id:p.id,side:"responseHeaders",row,key:"name",value:"Cache-Control"});
  assert.equal(titles.get(1),"HeaderScope · Development (2 headers)");
  await send("row",{id:p.id,side:"responseHeaders",row,key:"enabled",value:false});
  assert.equal(titles.get(1),"HeaderScope · Development (1 headers)");
});

test("RE2 拒绝时保存的条件、已安装规则和历史均保持可用",async () => {
  const h = await boot(), id = (await h.send("read")).config.profiles[0].id;
  await h.send("tab",{id,tabId:1,enabled:true});
  const installed = structuredClone(h.rules), before = structuredClone(h.api.storage.local.data.book);
  h.api.declarativeNetRequest.isRegexSupported = async ({regex}) => ({isSupported:!regex.includes("(?="),reason:"syntaxError"});
  const reject = await h.message({type:"pattern",id,mode:"regex",value:"a(?=b)"});
  assert.match(reject.error,/RE2/);
  assert.deepEqual(h.rules,installed); assert.deepEqual(h.api.storage.local.data.book,before);
  await h.send("pattern",{id,mode:"regex",value:"/api"});
  assert.equal(h.rules[0].condition.regexFilter,"/api");
});
test("ModHeader 导入在未启用时也检查 RE2，回退至下一条兼容规则",async () => {
  const h = await boot();
  h.api.declarativeNetRequest.isRegexSupported = async ({regex}) => ({isSupported:regex !== "(?=x)"});
  const r = await h.message({type:"import",json:JSON.stringify([{title:"A",filters:[{urlRegex:"(?=x)"},{urlRegex:"ok"}]},
    {title:"B",headers:[{name:"Accept",value:"json"}]}])});
  assert.equal(r.snapshot.config.profiles.length,2);
  assert.match(r.warnings.join(" "),/RE2/);
  assert.equal(r.snapshot.config.profiles[0].urlPattern,"ok"); assert.deepEqual(h.rules,[]);
});
test("规则超额保留已有安装，关闭其他行后可继续",async () => {
  const h=await boot(), [a,b]=(await h.send("read")).config.profiles;
  h.api.declarativeNetRequest.MAX_NUMBER_OF_SESSION_RULES=1;
  await h.send("tab",{id:a.id,tabId:1,enabled:true});
  assert.match((await h.message({type:"tab",id:b.id,tabId:2,enabled:true})).error,/上限/);
  assert.deepEqual(h.rules[0].condition.tabIds,[1]); assert.equal(h.rules.length,1);
  await h.send("tab",{id:a.id,tabId:1,enabled:false});
  await h.send("tab",{id:b.id,tabId:2,enabled:true}); assert.deepEqual(h.rules[0].condition.tabIds,[2]);
});
test("自定义角标按 Unicode 字符截断，暂停清空，留空回到名称",async () => {
  const h=await boot(), p=(await h.send("read")).config.profiles[0];
  await h.send("setting",{id:p.id,key:"badge",value:"🧪DEVX"});
  await h.send("tab",{id:p.id,tabId:1,enabled:true}); assert.equal(h.texts.get(1),"🧪DEV");
  await h.send("global",{value:true}); assert.equal(h.texts.get(1),"");
  await h.send("global",{value:false}); await h.send("setting",{id:p.id,key:"badge",value:""});
  assert.equal(h.texts.get(1),"De");
});
test("测试器交叉核验使用真实请求维度且不写历史",async () => {
  const h=await boot(), id=(await h.send("read")).config.profiles[0].id;
  await h.send("tab",{id,tabId:1,enabled:true});
  let details;
  h.api.declarativeNetRequest.testMatchOutcome = async req => {
    details = req; return {matchedRules:[{ruleId:1,rulesetId:"_session"}]};
  };
  const book=structuredClone(h.api.storage.local.data.book);
  const test={type:"testRequest",url:"https://api.test/data",resourceType:"xmlhttprequest",method:"post",tabId:1};
  const r=await h.message(test);
  assert.deepEqual(details,{url:test.url,type:"xmlhttprequest",method:"post",tabId:1,initiator:"https://app.test"});
  assert.deepEqual(r.nativeIds,[1]); assert.equal(r.entries[0].profileId,id);
  h.api.declarativeNetRequest.testMatchOutcome=async () => { throw Error("unavailable"); };
  const failed=await h.message({...test,tabId:-1});
  assert.equal(failed.nativeIds,null); assert.equal(failed.nativeError,"unavailable"); assert.equal(failed.request.tabId,-1);
  assert.deepEqual(h.api.storage.local.data.book,book);
});
test("备注连续编辑合并为一步撤销",async () => {
  const h=await boot(), p=(await h.send("read")).config.profiles[0];
  const fields={id:p.id,side:"requestHeaders",row:p.requestHeaders[0].id,key:"comment",editSession:"field"};
  for (const value of ["A","Admin","Admin JWT"]) await h.send("row",{...fields,value});
  assert.equal(h.api.storage.local.data.book.past.length,1);
  assert.equal((await h.send("undo")).config.profiles[0].requestHeaders[0].comment,"");
  assert.equal((await h.send("redo")).config.profiles[0].requestHeaders[0].comment,"Admin JWT");
});
test("冷启动时旧正则失去支持，仅跳过受影响的 Profile，其他规则和编辑继续可用",async () => {
  const h=await boot(), [p,q]=(await h.send("read")).config.profiles;
  await h.send("tab",{id:p.id,tabId:1,enabled:true});
  await h.send("tab",{id:q.id,tabId:2,enabled:true});
  await h.send("pattern",{id:p.id,mode:"regex",value:"/api"});
  const next=harness();
  for (const key of ["local","session"]) Object.assign(next.api.storage[key].data,structuredClone(h.api.storage[key].data));
  next.api.declarativeNetRequest.isRegexSupported=async()=>({isSupported:false,reason:"memoryLimitExceeded"});
  await import("../background.js?cold="+crypto.randomUUID());
  const state=await next.send("read");
  assert.match(state.errors[p.id],/RE2/); assert.deepEqual(state.active,[q.id]);
  assert.equal(next.rules.length,1); assert.deepEqual(next.rules[0].condition.tabIds,[2]);
  const fixed=await next.send("pattern",{id:p.id,mode:"wildcard",value:"*/api/*"});
  assert.deepEqual(Object.keys(fixed.errors),[]); assert.equal(next.rules.length,2);
});
