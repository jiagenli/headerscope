import test from "node:test";
import assert from "node:assert/strict";
import {event,harness,boot} from "./helpers/fake-chrome.js";

test("Worker 串行处理重复选组，组内新页与拖入拖出自动更新，空组规则归零",async () => {
  const {api,tabs,rules,texts,backgrounds,send} = await boot();
  const id=(await send("read")).config.profiles[0].id;
  await Promise.all([send("setting",{id,key:"groupId",value:10}),send("setting",{id,key:"groupId",value:10})]);
  assert.deepEqual(rules[0].condition.tabIds,[1]); assert.equal(texts.get(1),"De"); assert.equal(texts.get(2),"");
  assert.equal(backgrounds.get(1),"#2563eb");
  tabs.push({id:3,url:"https://app.test/child",groupId:10}); api.tabs.onCreated.emit(tabs[2]);
  await eventually(()=>assert.deepEqual(rules[0].condition.tabIds,[1,3]));
  tabs[1].groupId=10; api.tabs.onUpdated.emit(2,{groupId:10});
  await eventually(()=>{assert.deepEqual(rules[0].condition.tabIds,[1,2,3]);assert.equal(texts.get(2),"De");});
  tabs[0].groupId=-1; api.tabs.onUpdated.emit(1,{groupId:-1});
  await eventually(()=>{assert.deepEqual(rules[0].condition.tabIds,[2,3]);assert.equal(texts.get(1),"");});
  tabs.splice(1).forEach(t=>api.tabs.onRemoved.emit(t.id));
  await eventually(()=>assert.deepEqual(rules,[]));
  const state=await send("read"); assert.equal(state.config.profiles[0].enabled,false); assert.equal(state.config.profiles[0].groupId,null);
  await send("undo"); assert.deepEqual(rules,[]);
});

test("会话内 Worker 重载保留绑定，浏览器新会话拒绝 ID 复用和历史恢复",async () => {
  const {api,rules,send} = await boot();
  const p = (await send("read")).config.profiles[0];
  await send("setting",{id:p.id,key:"groupId",value:10}); await send("setting",{id:p.id,key:"groupId",value:10});
  const next = harness();
  next.api.storage = api.storage;
  await import("../background.js?restart="+crypto.randomUUID());
  assert.equal((await next.send("read")).config.profiles[0].groupId,10);
  delete next.api.storage.session.data.epoch;
  next.groups[0].title = "Id reused by another group";
  next.api.runtime.onStartup.emit();
  const s = await next.send("read"); assert.equal(s.config.profiles[0].groupId,null); assert.equal(s.canUndo,false);
  assert.deepEqual(next.rules,[]); assert.equal(rules.length,1);
});
test("DNR 拒绝更新后保存原配置，串行队列可以继续",async () => {
  const {api,rules,message,send} = await boot();
  const p = (await send("read")).config.profiles[0];
  api.refuse = true; assert.match((await message({type:"setting",id:p.id,key:"groupId",value:10})).error,/refused/);
  api.refuse = false; assert.equal((await send("read")).config.profiles[0].enabled,false);
  await send("setting",{id:p.id,key:"groupId",value:10}); assert.equal(rules.length,1);
});
test("跨域接口限定的 Tab 绑定后立即挂载，导航保留 Badge，全局暂停清空",async () => {
  const {api,texts,titles,send} = await boot(); const p = (await send("read")).config.profiles[0];
  await send("domain",{id:p.id,key:"requestDomains",value:"api.test",add:true});
  const bound = await send("setting",{id:p.id,key:"groupId",value:10});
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
  assert.match((await message({type:"setting",id:p.id,key:"groupId",value:10})).error,/Storage quota/);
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
  await send("setting",{id:p.id,key:"groupId",value:10});
  assert.equal(texts.get(1),"De"); assert.equal(titles.get(1),"HeaderScope · Development (1 headers)");
  await send("row",{id:p.id,side:"requestHeaders",row:p.requestHeaders[0].id,key:"value",value:"private-token"});
  assert.ok(!titles.get(1).includes("private-token"));
  await send("setting",{id:q.id,key:"groupId",value:10}); assert.equal(texts.get(1),"2");
  await send("setting",{id:p.id,key:"groupId",value:null}); assert.equal(texts.get(1),"CO");
  await send("setting",{id:q.id,key:"name",value:"测试环境"}); assert.equal(texts.get(1),"测试");
  assert.equal(titles.get(1),"HeaderScope · 测试环境 (1 headers)");
  await send("setting",{id:q.id,key:"groupId",value:null}); assert.equal(texts.get(1),"");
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

test("全局默认同步激活页，解绑或暂停后图标、Badge 和 Tooltip 同步恢复暗态",async () => {
  const {icons,texts,titles,send} = await boot();
  const p = (await send("read")).config.profiles[0];
  for (const id of [undefined,1,2]) {
    expectIcon(icons,id,false); assert.equal(texts.get(id),"");
    assert.equal(titles.get(id),"HeaderScope · 当前页未启用");
  }
  await send("setting",{id:p.id,key:"groupId",value:10});
  expectIcon(icons,1,true); expectIcon(icons,2,false); expectIcon(icons,undefined,true);
  assert.equal(texts.get(1),"De"); assert.equal(titles.get(1),"HeaderScope · Development (1 headers)");
  await send("setting",{id:p.id,key:"groupId",value:null});
  expectIcon(icons,1,false); assert.equal(texts.get(1),"");
  assert.equal(titles.get(1),"HeaderScope · 当前页未启用");
  await send("setting",{id:p.id,key:"groupId",value:10});
  await send("global",{value:true});
  for (const id of [undefined,1,2]) {
    expectIcon(icons,id,false); assert.equal(texts.get(id),"");
    assert.equal(titles.get(id),"HeaderScope · 全局已暂停");
  }
  await send("global",{value:false});
  expectIcon(icons,1,true); expectIcon(icons,2,false);
  assert.equal(titles.get(undefined),"HeaderScope · Development (1 headers)");
  await send("setting",{id:p.id,key:"groupId",value:null});
  expectIcon(icons,1,false); assert.equal(texts.get(1),"");
});

test("无合法 Header、内部页和页面域失配保持暗灰，跨域挂载及实际匹配可点亮",async () => {
  const {api,tabs,icons,texts,titles,send} = await boot();
  const p = (await send("read")).config.profiles[0];
  await send("domain",{id:p.id,key:"requestDomains",value:"api.test",add:true});
  await send("setting",{id:p.id,key:"groupId",value:10});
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
  await h.send("setting",{id:p.id,key:"groupId",value:10}); expectIcon(h.icons,1,true);
  h.tabs.push({id:3,url:"https://app.test/new"});
  h.api.tabs.onCreated.emit(h.tabs.at(-1)); await h.send("read"); expectIcon(h.icons,3,false);
  await h.send("setting",{id:p.id,key:"groupId",value:null});
  expectIcon(h.icons,1,false);
  await h.send("setting",{id:p.id,key:"groupId",value:20});
  const next = harness(); next.api.storage = h.api.storage;
  await import("../background.js?icons-restart="+crypto.randomUUID());
  await next.send("read"); expectIcon(next.icons,2,true); expectIcon(next.icons,undefined,false);
  next.tabs.length = 0;
  await next.send("global",{value:true}); expectIcon(next.icons,undefined,false);
  assert.equal(next.titles.get(undefined),"HeaderScope · 全局已暂停");
});

test("setIcon 期间 Tab 关闭不会中断同步，配置提交后图标错误不回滚也不阻塞后续命令",async () => {
  const {api,icons,rules,message,send} = await boot();
  const p = (await send("read")).config.profiles[0], original = api.action.setIcon;
  api.action.setIcon = async args => {
    if (args.tabId === 1) throw Error("No tab with id: 1.");
    return original(args);
  };
  await send("setting",{id:p.id,key:"groupId",value:10});
  expectIcon(icons,2,false);
  api.action.setIcon = async () => { throw Error("Could not load action icon"); };
  const unbound = await message({type:"setting",id:p.id,key:"groupId",value:null});
  assert.ok(!unbound.error); assert.equal(unbound.snapshot.config.profiles[0].groupId,null);
  assert.deepEqual(rules,[]);
  const created = await message({type:"create",name:"QA"});
  assert.ok(!created.error); assert.equal(created.snapshot.config.profiles.filter(item => item.name === "QA").length,1);
  api.action.setIcon = original;
  const state = await send("read");
  assert.equal(state.config.profiles.filter(item => item.name === "QA").length,1);
  expectIcon(icons,1,false);
});

test("单个 Profile 更换关联组只命中新组，关组后 Undo 不泄漏",async () => {
  const {api,tabs,groups,rules,icons,send}=await boot(), p=(await send("read")).config.profiles[0];
  await send("setting",{id:p.id,key:"groupId",value:10}); expectIcon(icons,1,true); expectIcon(icons,2,false);
  await send("setting",{id:p.id,key:"groupId",value:20});
  assert.deepEqual(rules[0].condition.tabIds,[2]); expectIcon(icons,1,false); expectIcon(icons,2,true);
  tabs[1].groupId=-1; groups.splice(1,1); api.tabGroups.onRemoved.emit({id:20});
  await eventually(()=>assert.deepEqual(rules,[]));
  const closed=await send("read"); assert.equal(closed.config.profiles[0].groupId,null); assert.equal(closed.config.profiles[0].enabled,false);
  await send("undo"); assert.ok(rules.every(rule=>!rule.condition.tabIds.includes(2)));
});

test("原会话的旧 selected 配置与历史全部安全迁移并持久化，不能恢复旧单页规则",async () => {
  const h=await boot(), initial=await h.send("read");
  const book=h.api.storage.local.data.book, p=book.current.profiles[0];
  Object.assign(p,{name:"Custom",tabScope:"selected",enabled:true,tabIds:[1],groupId:10,inheritChildTabs:true});
  p.requestHeaders[0].value="custom text";
  book.past=[structuredClone(book.current)]; book.future=[structuredClone(book.current)];
  const state=await h.send("read"); assert.deepEqual(h.rules,[]);
  assert.equal(state.config.profiles[0].id,initial.config.profiles[0].id);
  assert.equal(state.config.profiles[0].requestHeaders[0].value,"custom text");
  for (const config of [...h.api.storage.local.data.book.past,h.api.storage.local.data.book.current,...h.api.storage.local.data.book.future]) {
    const q=config.profiles[0]; assert.equal(q.tabScope,"group"); assert.equal(q.groupId,null); assert.equal(q.enabled,false);
    assert.ok(!("tabIds" in q)); assert.ok(!("inheritChildTabs" in q));
  }
  await h.send("undo"); assert.deepEqual(h.rules,[]);
});

test("旧数据在新浏览器会话保留自定义 Header，清除失效 ID 后一键重新启用",async () => {
  const h = await boot(), p = (await h.send("read")).config.profiles[0];
  await h.send("setting",{id:p.id,key:"groupId",value:10});
  const book = h.api.storage.local.data.book;
  book.current.profiles[0].groupIds = [7]; book.current.profiles[0].requestHeaders[0].value = "custom config";
  delete h.api.storage.session.data.epoch; h.groups[0].title = "Renamed after restart";
  h.api.runtime.onStartup.emit();
  const s = await h.send("read"); assert.equal(s.canUndo,false);
  assert.equal(s.config.profiles[0].requestHeaders[0].value,"custom config");
  assert.equal(s.config.profiles[0].enabled,false); assert.deepEqual(h.rules,[]);
  await h.send("setting",{id:p.id,key:"groupId",value:20});
  assert.deepEqual(h.rules[0].condition.tabIds,[2]); expectIcon(h.icons,2,true);
});

test("通用 Tooltip 的 Header 数量随行启停更新，不暴露 Header 值",async () => {
  const {titles,send} = await boot(), p = (await send("read")).config.profiles[0];
  await send("setting",{id:p.id,key:"groupId",value:10});
  const s = await send("addRow",{id:p.id,side:"responseHeaders"});
  const row = s.config.profiles[0].responseHeaders[0].id;
  await send("row",{id:p.id,side:"responseHeaders",row,key:"name",value:"Cache-Control"});
  assert.equal(titles.get(1),"HeaderScope · Development (2 headers)");
  await send("row",{id:p.id,side:"responseHeaders",row,key:"enabled",value:false});
  assert.equal(titles.get(1),"HeaderScope · Development (1 headers)");
});

test("RE2 拒绝时保存的条件、已安装规则和历史均保持可用",async () => {
  const h = await boot(), id = (await h.send("read")).config.profiles[0].id;
  await h.send("setting",{id,key:"groupId",value:10});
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
  await h.send("setting",{id:a.id,key:"groupId",value:10});
  assert.match((await h.message({type:"setting",id:b.id,key:"groupId",value:20})).error,/上限/);
  assert.deepEqual(h.rules[0].condition.tabIds,[1]); assert.equal(h.rules.length,1);
  await h.send("setting",{id:a.id,key:"groupId",value:null});
  await h.send("setting",{id:b.id,key:"groupId",value:20}); assert.deepEqual(h.rules[0].condition.tabIds,[2]);
});
test("自定义角标按 Unicode 字符截断，暂停清空，留空回到名称",async () => {
  const h=await boot(), p=(await h.send("read")).config.profiles[0];
  await h.send("setting",{id:p.id,key:"badge",value:"🧪DEVX"});
  await h.send("setting",{id:p.id,key:"groupId",value:10}); assert.equal(h.texts.get(1),"🧪DEV");
  await h.send("global",{value:true}); assert.equal(h.texts.get(1),"");
  await h.send("global",{value:false}); await h.send("setting",{id:p.id,key:"badge",value:""});
  assert.equal(h.texts.get(1),"De");
});
test("测试器交叉核验使用真实请求维度且不写历史",async () => {
  const h=await boot(), id=(await h.send("read")).config.profiles[0].id;
  await h.send("setting",{id,key:"groupId",value:10});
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
  await h.send("setting",{id:p.id,key:"groupId",value:10});
  await h.send("setting",{id:q.id,key:"groupId",value:20});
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

async function eventually(check) {
  for (let i=0;i<100;i++) {
    try { check(); return; } catch (error) {
      if (i === 99) throw error;
      await new Promise(resolve => setTimeout(resolve,5));
    }
  }
}

test("onActivated 无需消息刷新即可同步无 tabId 图标和角标，onFocusChanged 跟随窗口",async () => {
  const h = await boot(), p = (await h.send("read")).config.profiles[0];
  await h.send("setting",{id:p.id,key:"groupId",value:10});
  expectIcon(h.icons,undefined,true); assert.equal(h.texts.get(undefined),"De");
  h.tabs[0].active=false; h.tabs[1].active=true;
  h.api.tabs.onActivated.emit({tabId:2,windowId:1});
  await eventually(() => {expectIcon(h.icons,undefined,false); assert.equal(h.texts.get(undefined),"");});
  expectIcon(h.icons,1,true);
  h.tabs[0].active=true; h.tabs[0].windowId=2;
  h.api.focusedWindow=2; h.api.windows.onFocusChanged.emit(2);
  await eventually(() => {expectIcon(h.icons,undefined,true); assert.equal(h.texts.get(undefined),"De");});
  assert.equal(h.titles.get(undefined),"HeaderScope · Development (1 headers)");
  h.api.focusedWindow=1; h.api.windows.onFocusChanged.emit(1);
  await eventually(() => {expectIcon(h.icons,undefined,false); assert.equal(h.texts.get(undefined),"");});
});

test("真正首次安装全局示例暂停，开启后在编辑页和内部页也显示全局亮蓝和数量",async () => {
  const h = await boot({groupMode:false}), [p,q] = (await h.send("read")).config.profiles;
  assert.ok([p,q].every(p => !p.enabled && p.tabScope === "all"));
  h.tabs[0].url="chrome-extension://test/index.html?editor=1";
  await h.send("setting",{id:p.id,key:"enabled",value:true});
  expectIcon(h.icons,undefined,true); assert.equal(h.texts.get(undefined),"De"); expectIcon(h.icons,1,false);
  await h.send("setting",{id:q.id,key:"enabled",value:true});
  assert.equal(h.texts.get(undefined),"2");
  h.tabs[0].url="chrome://extensions";
  h.api.tabs.onActivated.emit({tabId:1,windowId:1});
  await eventually(() => {expectIcon(h.icons,undefined,true); assert.equal(h.texts.get(undefined),"2");});
  await h.send("global",{value:true});
  expectIcon(h.icons,undefined,false); assert.equal(h.texts.get(undefined),"");
  await h.send("global",{value:false}); expectIcon(h.icons,undefined,true);
  await h.send("setting",{id:q.id,key:"enabled",value:false});
  await h.send("row",{id:p.id,side:"requestHeaders",row:p.requestHeaders[0].id,key:"name",value:""});
  expectIcon(h.icons,undefined,false); assert.equal(h.texts.get(undefined),"");
  h.tabs.length=0; await h.send("read"); expectIcon(h.icons,undefined,false);
});

test("新建全局启用 Profile，合法 Header 填写后立即点亮，切跟随组自动关联当前组",async () => {
  const h = await boot({groupMode:false});
  const created = await h.send("create",{name:"New"}), p=created.config.profiles.at(-1);
  assert.equal(p.tabScope,"all"); assert.equal(p.enabled,true); expectIcon(h.icons,undefined,false);
  const added = await h.send("addRow",{id:p.id,side:"requestHeaders"}), row=added.config.profiles.at(-1).requestHeaders[0].id;
  await h.send("row",{id:p.id,side:"requestHeaders",row,key:"name",value:"X-Test"});
  expectIcon(h.icons,undefined,true); assert.equal(h.texts.get(undefined),"Ne");
  await h.send("setting",{id:p.id,key:"tabScope",value:"group",tabId:1});
  assert.deepEqual(h.rules[0].condition.tabIds,[1]); expectIcon(h.icons,1,true); expectIcon(h.icons,2,false);
  await h.send("row",{id:p.id,side:"requestHeaders",row,key:"value",value:"yes"});
  h.tabs[0].active=false; h.tabs[1].active=true;
  h.api.tabs.onActivated.emit({tabId:2,windowId:1});
  await eventually(() => expectIcon(h.icons,undefined,false));
  h.tabs.splice(0,1); h.api.tabs.onRemoved.emit(1);
  const closed = await h.send("read");
  assert.equal(closed.config.profiles.at(-1).enabled,false); assert.deepEqual(h.rules,[]);
  await h.send("undo"); assert.deepEqual(h.rules,[]);
});

test("焦点查询无结果时回退 active，缺少 windows API 可启动，实际跨域命中也更新全局图标",async () => {
  const h = harness({groupMode:false}); delete h.api.windows;
  const query = h.api.tabs.query;
  let fallback=0;
  h.api.tabs.query = args => {
    if (args.lastFocusedWindow) return Promise.resolve([]);
    if (args.active) fallback++;
    return query(args);
  };
  await import("../background.js?fallback="+crypto.randomUUID());
  const p = (await h.send("read")).config.profiles[0];
  await h.send("domain",{id:p.id,key:"requestDomains",value:"api.test",add:true});
  await h.send("setting",{id:p.id,key:"enabled",value:true});
  expectIcon(h.icons,undefined,false);
  h.api.declarativeNetRequest.onRuleMatchedDebug.emit({request:{tabId:1},rule:{ruleId:1}});
  await eventually(() => {expectIcon(h.icons,undefined,true); assert.equal(h.texts.get(undefined),"De");});
  assert.ok(fallback>0);
  h.tabs[0].url="chrome-extension://test/index.html";
  await h.send("pattern",{id:p.id,mode:"regex",value:"/api"});
  const next = harness({groupMode:false}); next.api.storage = h.api.storage; next.tabs[0].url=h.tabs[0].url;
  next.api.declarativeNetRequest.isRegexSupported=async()=>({isSupported:false});
  await import("../background.js?invalid-global="+crypto.randomUUID());
  const state=await next.send("read");
  assert.ok(state.errors[p.id]); expectIcon(next.icons,undefined,false); assert.equal(next.texts.get(undefined),"");
});

test("一键建组用 Profile 名称与全部六种原生颜色，关联新组并开启规则",async () => {
  const h=await boot(), p=(await h.send("read")).config.profiles[0];
  for (const color of ["blue","orange","purple","green","pink","yellow"]) {
    await h.send("details",{id:p.id,name:"Environment "+color,color,badge:"QA"});
    await h.send("setting",{id:p.id,key:"enabled",value:false});
    const state=await h.send("createGroup",{id:p.id,tabId:1}), bound=state.config.profiles[0];
    assert.deepEqual(h.groupCalls.at(-1),{tabIds:[1],createProperties:{windowId:1}});
    assert.deepEqual(h.updateCalls.at(-1),{id:bound.groupId,title:"Environment "+color,color});
    assert.ok(state.groups.some(g=>g.id===bound.groupId && g.title==="Environment "+color && g.color===color));
    assert.equal(bound.enabled,true); assert.equal(bound.tabScope,"group");
    assert.equal(state.tabs.find(t=>t.id===1).groupId,bound.groupId);
    assert.deepEqual(h.rules[0].condition.tabIds,[1]); expectIcon(h.icons,1,true); expectIcon(h.icons,undefined,true);
    assert.equal(h.texts.get(undefined),"QA");
    assert.ok(!("tabIds" in bound)); assert.ok(!("inheritChildTabs" in bound));
  }
});

test("建组验证当前页，原生分组/更新失败不启用 Profile，失败后仍可重试",async () => {
  const h=await boot(), p=(await h.send("read")).config.profiles[0];
  for (const tabId of [99,2]) {
    if (tabId===2) h.tabs[1].url="chrome://extensions";
    assert.match((await h.message({type:"createGroup",id:p.id,tabId})).error,/HTTP/);
  }
  assert.equal(h.groupCalls.length,0);
  h.api.refuseGrouping=true;
  assert.match((await h.message({type:"createGroup",id:p.id,tabId:1})).error,/Grouping refused/);
  assert.deepEqual(h.rules,[]);
  h.api.refuseGrouping=false; h.api.refuseGroupUpdate=true;
  assert.match((await h.message({type:"createGroup",id:p.id,tabId:1})).error,/Group update refused/);
  assert.equal(h.tabs[0].groupId,-1);
  assert.equal((await h.send("read")).config.profiles[0].enabled,false); assert.deepEqual(h.rules,[]);
  h.api.refuseGroupUpdate=false;
  const state=await h.send("createGroup",{id:p.id,tabId:1}); assert.equal(state.config.profiles[0].enabled,true);
  await h.send("setting",{id:p.id,key:"tabScope",value:"all"});
  const before=h.groupCalls.length;
  assert.match((await h.message({type:"createGroup",id:p.id,tabId:1})).error,/跟随标签组/); assert.equal(h.groupCalls.length,before);
});

test("原生标签组创建、重命名变色与移除事件直接广播新列表，关组清除规则和历史关联",async () => {
  const h=await boot(), p=(await h.send("read")).config.profiles[0];
  await h.send("setting",{id:p.id,key:"groupId",value:10});
  const snapshots=[];
  h.api.runtime.onConnect.emit({name:"headerscope",onDisconnect:event(),postMessage:msg=>{if(msg.snapshot) snapshots.push(msg.snapshot);}});
  await eventually(()=>assert.ok(snapshots.length));
  h.groups.push({id:30,title:"New",color:"cyan"}); h.api.tabGroups.onCreated.emit(h.groups.at(-1));
  await eventually(()=>assert.ok(snapshots.at(-1).groups.some(g=>g.id===30)));
  Object.assign(h.groups[0],{title:"Renamed",color:"red"}); h.api.tabGroups.onUpdated.emit(h.groups[0]);
  await eventually(()=>assert.equal(snapshots.at(-1).groups.find(g=>g.id===10).title,"Renamed"));
  assert.equal(snapshots.at(-1).groups.find(g=>g.id===10).color,"red");
  h.groups.splice(0,1); h.api.tabGroups.onRemoved.emit({id:10});
  await eventually(()=>{assert.deepEqual(h.rules,[]);assert.equal(snapshots.at(-1).config.profiles[0].groupId,null);});
  for (const cfg of [...h.api.storage.local.data.book.past,h.api.storage.local.data.book.current,...h.api.storage.local.data.book.future]) {
    assert.notEqual(cfg.profiles[0].groupId,10);
  }
});

test("未分组新页不会凭父页或同名标题获得规则，暂停组不会被成员更新误开启",async () => {
  const h=await boot(), p=(await h.send("read")).config.profiles[0];
  await h.send("setting",{id:p.id,key:"groupId",value:10});
  h.tabs.push({id:3,title:h.tabs[0].title,url:h.tabs[0].url,groupId:-1}); h.api.tabs.onCreated.emit(h.tabs.at(-1));
  const state=await h.send("read"); assert.deepEqual(h.rules[0].condition.tabIds,[1]); assert.deepEqual(state.byTab[3],[]);
  await h.send("setting",{id:p.id,key:"enabled",value:false});
  h.tabs[2].groupId=10; h.api.tabs.onUpdated.emit(3,{groupId:10});
  const paused=await h.send("read"); assert.equal(paused.config.profiles[0].enabled,false); assert.deepEqual(h.rules,[]);
  await h.send("setting",{id:p.id,key:"enabled",value:true}); assert.deepEqual(h.rules[0].condition.tabIds,[1,3]);
});

test("浏览器重启自动重连同名同色恢复的标签组（含延迟恢复），未关联组点击启用可自动绑定或建组",async () => {
  const h=await boot(), p=(await h.send("read")).config.profiles[0];
  await h.send("createGroup",{id:p.id,tabId:1});
  assert.equal((await h.send("read")).config.profiles[0].enabled,true);

  const syncRestart=harness();
  Object.assign(syncRestart.api.storage.local.data,structuredClone(h.api.storage.local.data));
  syncRestart.groups.splice(0,syncRestart.groups.length,{id:88,title:"Development",color:"blue",windowId:1});
  syncRestart.tabs[0].groupId=88; syncRestart.tabs[1].groupId=-1;
  await import("../background.js?sync-restore="+crypto.randomUUID());
  const restored=await syncRestart.send("read");
  assert.equal(restored.config.profiles[0].enabled,true);
  assert.equal(restored.config.profiles[0].groupId,88);
  assert.deepEqual(syncRestart.rules[0].condition.tabIds,[1]);
  expectIcon(syncRestart.icons,undefined,true);

  const asyncRestart=harness();
  Object.assign(asyncRestart.api.storage.local.data,structuredClone(h.api.storage.local.data));
  asyncRestart.groups.length=0; asyncRestart.tabs.forEach(t=>t.groupId=-1);
  await import("../background.js?async-restore="+crypto.randomUUID());
  asyncRestart.api.runtime.onStartup.emit();
  const cold=await asyncRestart.send("read");
  assert.equal(cold.config.profiles[0].enabled,false); assert.deepEqual(asyncRestart.rules,[]);
  asyncRestart.groups.push({id:99,title:"Development",color:"blue",windowId:1});
  asyncRestart.tabs[0].groupId=99;
  asyncRestart.api.tabGroups.onCreated.emit(asyncRestart.groups[0]);
  await eventually(()=>{
    assert.equal(asyncRestart.rules.length,1);
    assert.deepEqual(asyncRestart.rules[0].condition.tabIds,[1]);
  });

  const fresh=harness();
  Object.assign(fresh.api.storage.local.data,structuredClone(h.api.storage.local.data));
  fresh.groups.length=0; fresh.tabs.forEach(t=>t.groupId=-1);
  await import("../background.js?click-enable="+crypto.randomUUID());
  const beforeClick=await fresh.send("read");
  assert.equal(beforeClick.config.profiles[0].enabled,false);
  const afterClick=await fresh.send("setting",{id:p.id,key:"enabled",value:true,tabId:1});
  assert.equal(afterClick.config.profiles[0].enabled,true);
  assert.equal(afterClick.config.profiles[0].groupId,100);
  assert.deepEqual(fresh.rules[0].condition.tabIds,[1]);
});

async function restartFrom(h, {groups = [], tabGroups = []} = {}) {
  const next = harness({groupMode:false});
  Object.assign(next.api.storage.local.data,structuredClone(h.api.storage.local.data));
  next.groups.splice(0,next.groups.length,...groups);
  next.tabs.forEach((t,i) => { t.groupId = tabGroups[i] ?? -1; });
  await import("../background.js?restart-from="+crypto.randomUUID());
  return next;
}
const storedProfile = (h,index = 0) => h.api.storage.local.data.book.current.profiles[index];

test("重启后只按实际绑定组的标题与颜色恢复，绝不拿 Profile 自己的名称和颜色猜组",async () => {
  const h = await boot(), p = (await h.send("read")).config.profiles[0];
  Object.assign(h.groups[0],{title:"Manually bound",color:"green"});
  await h.send("setting",{id:p.id,key:"groupId",value:10});
  assert.deepEqual(storedProfile(h).groupHint,{title:"Manually bound",color:"green"});
  const next = await restartFrom(h,{groups:[{id:50,title:"Development",color:"blue",windowId:1},{id:51,title:"Manually bound",color:"green",windowId:1}],tabGroups:[50,51]});
  const state = await next.send("read");
  assert.equal(state.config.profiles[0].groupId,51); assert.equal(state.config.profiles[0].enabled,true);
  assert.deepEqual(next.rules.map(r => r.condition.tabIds),[[2]]);
});

test("同名同色多组、无标题组或线索缺失时重启后保持未启用，歧义消除后才恢复",async () => {
  const h = await boot(), p = (await h.send("read")).config.profiles[0];
  await h.send("setting",{id:p.id,key:"groupId",value:10});
  const dup = await restartFrom(h,{groups:[{id:60,title:"Blue",color:"blue",windowId:1},{id:61,title:"Blue",color:"blue",windowId:1}],tabGroups:[60,61]});
  assert.equal((await dup.send("read")).config.profiles[0].enabled,false); assert.deepEqual(dup.rules,[]);
  assert.deepEqual(dup.api.storage.local.data.pendingRestore,[p.id]);
  dup.groups.pop(); dup.tabs[1].groupId = -1; dup.api.tabGroups.onRemoved.emit({id:61});
  await eventually(() => assert.deepEqual(dup.rules.map(r => r.condition.tabIds),[[1]]));
  assert.deepEqual(dup.api.storage.local.data.pendingRestore,[]);

  const plain = await boot(), q = (await plain.send("read")).config.profiles[0];
  plain.groups[1].title = "";
  await plain.send("setting",{id:q.id,key:"groupId",value:20});
  assert.equal(storedProfile(plain).groupHint,null);
  const untitled = await restartFrom(plain,{groups:[{id:70,title:"",color:"green",windowId:1}],tabGroups:[70]});
  assert.equal((await untitled.send("read")).config.profiles[0].enabled,false); assert.deepEqual(untitled.rules,[]);
  assert.deepEqual(untitled.api.storage.local.data.pendingRestore,[]);
});

test("会话内原生组改名变色同步线索，关组或清空成员后线索清除，导出不带本地线索",async () => {
  const h = await boot(), p = (await h.send("read")).config.profiles[0];
  await h.send("setting",{id:p.id,key:"groupId",value:10});
  Object.assign(h.groups[0],{title:"Renamed",color:"pink"}); h.api.tabGroups.onUpdated.emit(h.groups[0]);
  await eventually(() => assert.deepEqual(storedProfile(h).groupHint,{title:"Renamed",color:"pink"}));
  const {exportConfig} = await import("../core/state.js");
  const exported = JSON.parse(exportConfig(storedProfile(h) && h.api.storage.local.data.book.current)).config.profiles[0];
  assert.equal(exported.groupHint,null); assert.equal(exported.groupId,null);
  h.tabs[0].groupId = -1; h.groups.splice(0,1); h.api.tabGroups.onRemoved.emit({id:10});
  await eventually(() => { assert.equal(storedProfile(h).groupId,null); assert.equal(storedProfile(h).groupHint,null); });
});

test("待恢复队列在规则与配置一并落盘后才确认，失败命令和无关编辑不会消费",async () => {
  const h = await boot(), [p,q] = (await h.send("read")).config.profiles;
  await h.send("setting",{id:p.id,key:"groupId",value:10});
  const next = await restartFrom(h);
  await next.send("read");
  assert.deepEqual(next.api.storage.local.data.pendingRestore,[p.id]);
  assert.ok((await next.message({type:"pattern",id:p.id,mode:"regex",value:"("})).error);
  assert.ok((await next.message({type:"row",id:"missing",side:"requestHeaders",row:"x",key:"value",value:"1"})).error);
  await next.send("setting",{id:q.id,key:"badge",value:"QA"});
  assert.deepEqual(next.api.storage.local.data.pendingRestore,[p.id]);
  next.groups.push({id:99,title:"Blue",color:"blue",windowId:1}); next.tabs[0].groupId = 99;
  next.api.refuse = true;
  assert.match((await next.message({type:"read"})).error,/refused/);
  assert.deepEqual(next.api.storage.local.data.pendingRestore,[p.id]); assert.equal(storedProfile(next).enabled,false);
  next.api.refuse = false;
  const state = await next.send("read");
  assert.equal(state.config.profiles[0].groupId,99); assert.deepEqual(next.rules.map(r => r.condition.tabIds),[[1]]);
  assert.deepEqual(next.api.storage.local.data.pendingRestore,[]);
});

test("只有对该 Profile 的启停、选组、范围切换、删除或整表导入才取消其待恢复项",async () => {
  const h = await boot(), [p,q] = (await h.send("read")).config.profiles;
  await h.send("setting",{id:p.id,key:"groupId",value:10}); await h.send("setting",{id:q.id,key:"groupId",value:20});
  const start = () => restartFrom(h);
  const pending = async next => { await next.send("read"); return next.api.storage.local.data.pendingRestore; };
  let next = await start(); assert.equal((await pending(next)).length,2);
  await next.send("setting",{id:p.id,key:"enabled",value:false});
  assert.deepEqual(next.api.storage.local.data.pendingRestore,[q.id]);
  await next.send("delete",{id:q.id}); assert.deepEqual(next.api.storage.local.data.pendingRestore,[]);
  next = await start(); await pending(next);
  await next.send("setting",{id:p.id,key:"tabScope",value:"all"});
  assert.deepEqual(next.api.storage.local.data.pendingRestore,[q.id]);
  await next.send("import",{json:(await import("../core/state.js")).exportConfig(next.api.storage.local.data.book.current)});
  assert.deepEqual(next.api.storage.local.data.pendingRestore,[]);
});

test("启用只由后台决策：显式 tabId 已关闭时报错，绝不回退到焦点页",async () => {
  const h = await boot(), p = (await h.send("read")).config.profiles[0];
  h.tabs[0].groupId = -1;
  const reply = await h.message({type:"setting",id:p.id,key:"enabled",value:true,tabId:404});
  assert.match(reply.error,/目标标签页已关闭/);
  assert.equal(h.groupCalls.length,0); assert.deepEqual(h.rules,[]); assert.equal(h.tabs[0].groupId,-1);
});

test("未分组目标页原地建组并启用，不吸纳另一窗口的同名同色组",async () => {
  const tabs = [{id:1,url:"https://app.test/",title:"one",groupId:-1,active:true,windowId:1},{id:2,url:"https://other.test/",title:"two",groupId:20,active:false,windowId:2}];
  const groups = [{id:20,title:"Development",color:"blue",windowId:2}];
  const h = await boot({tabs,groups}), p = (await h.send("read")).config.profiles[0];
  const state = await h.send("setting",{id:p.id,key:"enabled",value:true,tabId:1});
  assert.deepEqual(h.groupCalls,[{tabIds:[1],createProperties:{windowId:1}}]);
  assert.notEqual(state.config.profiles[0].groupId,20); assert.equal(state.config.profiles[0].enabled,true);
  assert.deepEqual(h.rules.map(r => r.condition.tabIds),[[1]]);
});

test("没有网页目标时仅凭唯一线索重连，否则给出明确提示",async () => {
  const h = await boot(), p = (await h.send("read")).config.profiles[0];
  await h.send("setting",{id:p.id,key:"groupId",value:10});
  const next = await restartFrom(h,{groups:[{id:60,title:"Blue",color:"blue",windowId:1},{id:61,title:"Blue",color:"blue",windowId:1}],tabGroups:[60,61]});
  await next.send("read");
  await next.send("setting",{id:p.id,key:"tabScope",value:"all"});
  await next.send("setting",{id:p.id,key:"tabScope",value:"group",tabId:null});
  assert.match((await next.message({type:"setting",id:p.id,key:"enabled",value:true,tabId:null})).error,/请先切到目标网页标签页/);
  next.groups.pop(); next.tabs[1].groupId = -1;
  const state = await next.send("setting",{id:p.id,key:"enabled",value:true,tabId:null});
  assert.equal(state.config.profiles[0].groupId,60); assert.equal(next.groupCalls.length,0);
});

test("导航使单 Tab 的原生角标覆盖被清除后，未命中页也会强制重绘空角标",async () => {
  const h = await boot(), p = (await h.send("read")).config.profiles[0];
  await h.send("setting",{id:p.id,key:"groupId",value:10});
  assert.equal(h.texts.get(2),"");
  h.texts.delete(2); h.icons.delete(2);
  h.api.tabs.onUpdated.emit(2,{status:"loading"});
  await eventually(() => { assert.equal(h.texts.get(2),""); expectIcon(h.icons,2,false); });
});

test("存储配额写满时裁剪撤销历史，全局暂停和关闭规则仍能提交",async () => {
  const h = await boot(), p = (await h.send("read")).config.profiles[0];
  await h.send("setting",{id:p.id,key:"groupId",value:10});
  for (const value of ["a","b","c","d"]) await h.send("row",{id:p.id,side:"requestHeaders",row:p.requestHeaders[0].id,key:"comment",value:value.repeat(2000)});
  const pastBefore = h.api.storage.local.data.book.past.length;
  h.api.storage.local.limit = JSON.stringify(h.api.storage.local.data).length + 200;
  assert.equal(h.rules.length,1);
  const state = await h.send("global",{value:true});
  assert.equal(state.config.paused,true); assert.deepEqual(h.rules,[]);
  assert.equal(h.api.storage.local.data.book.current.paused,true);
  assert.ok(h.api.storage.local.data.book.past.length < pastBefore + 1);
});

test("建组前预检 RE2，建组后失败把标签页移回原组，原本无组才取消分组",async () => {
  const h = await boot({}), p = (await h.send("read")).config.profiles[0];
  h.tabs.push({id:3,url:"https://app.test/c",title:"three",groupId:10,active:false,windowId:1});
  h.api.refuse = true;
  assert.match((await h.message({type:"createGroup",id:p.id,tabId:1})).error,/refused/);
  assert.equal(h.tabs[0].groupId,10); assert.ok(h.groups.some(g => g.id === 10)); assert.ok(!h.groups.some(g => g.id >= 100));
  assert.equal(storedProfile(h).groupId,null);
  h.tabs[0].groupId = -1;
  assert.match((await h.message({type:"createGroup",id:p.id,tabId:1})).error,/refused/);
  assert.equal(h.tabs[0].groupId,-1); assert.ok(!h.groups.some(g => g.id >= 100));
  h.api.refuse = false;
  await h.send("pattern",{id:p.id,mode:"regex",value:"/api"});
  h.api.declarativeNetRequest.isRegexSupported = async () => ({isSupported:false,reason:"syntaxError"});
  const calls = h.groupCalls.length;
  assert.match((await h.message({type:"createGroup",id:p.id,tabId:1})).error,/RE2/);
  assert.equal(h.groupCalls.length,calls);
});

test("建组后配置落盘失败同样移回原组并恢复规则",async () => {
  const h = await boot({}), p = (await h.send("read")).config.profiles[0];
  h.tabs.push({id:3,url:"https://app.test/c",title:"three",groupId:10,active:false,windowId:1});
  const save = h.api.storage.local.set;
  h.api.storage.local.set = async () => { throw Error("disk failure"); };
  assert.match((await h.message({type:"createGroup",id:p.id,tabId:1})).error,/disk failure/);
  assert.equal(h.tabs[0].groupId,10); assert.deepEqual(h.rules,[]);
  h.api.storage.local.set = save;
  assert.equal((await h.send("createGroup",{id:p.id,tabId:1})).config.profiles[0].enabled,true);
});

test("复选框单项增删不会覆盖另一窗口刚勾选的项",async () => {
  const h = await boot(), p = (await h.send("read")).config.profiles[0];
  await Promise.all([
    h.send("toggleChoice",{id:p.id,key:"requestMethods",value:"post",checked:true}),
    h.send("toggleChoice",{id:p.id,key:"requestMethods",value:"get",checked:true}),
    h.send("toggleChoice",{id:p.id,key:"resourceTypes",value:"webtransport",checked:true})
  ]);
  const saved = storedProfile(h);
  assert.deepEqual(saved.requestMethods,["get","post"]); assert.deepEqual(saved.resourceTypes,["webtransport"]);
  await h.send("toggleChoice",{id:p.id,key:"requestMethods",value:"post",checked:false});
  assert.deepEqual(storedProfile(h).requestMethods,["get"]);
  assert.ok((await h.message({type:"toggleChoice",id:p.id,key:"requestMethods",value:"TRACE",checked:true})).error);
  assert.ok((await h.message({type:"toggleChoice",id:p.id,key:"constructor",value:"x",checked:true})).error);
});

test("重排期间入队的旧规则命中事件按入队时的签名丢弃，不会记到新 Profile",async () => {
  const h = await boot({groupMode:false}), [a,b] = (await h.send("read")).config.profiles;
  for (const [p,domain] of [[a,"a.test"],[b,"b.test"]]) {
    await h.send("domain",{id:p.id,key:"requestDomains",value:domain,add:true});
    await h.send("setting",{id:p.id,key:"enabled",value:true});
  }
  const dnr = h.api.declarativeNetRequest, update = dnr.updateSessionRules.bind(dnr);
  let release; const gate = new Promise(resolve => { release = resolve; });
  let entered; const started = new Promise(resolve => { entered = resolve; });
  dnr.updateSessionRules = async args => { entered(); await gate; return update(args); };
  const moving = h.message({type:"moveProfile",id:a.id,delta:1});
  await started;
  dnr.onRuleMatchedDebug.emit({request:{tabId:1},rule:{ruleId:1}});
  release(); assert.ok(!(await moving).error);
  const state = await h.send("read");
  assert.deepEqual(state.byTab[1],[]); assert.deepEqual(h.api.storage.session.data.observations.hits,{});
});

test("测试器对未绑定 Tab 不伪造 initiator，已绑定 Tab 使用其来源",async () => {
  const h = await boot(), id = (await h.send("read")).config.profiles[0].id;
  await h.send("setting",{id,key:"groupId",value:10});
  const seen = [];
  h.api.declarativeNetRequest.testMatchOutcome = async request => { seen.push(request); return {matchedRules:[]}; };
  const base = {type:"testRequest",url:"https://api.test/data",resourceType:"xmlhttprequest",method:"get"};
  await h.message({...base,tabId:-1}); await h.message({...base,tabId:1});
  assert.ok(!("initiator" in seen[0])); assert.equal(seen[0].tabId,-1);
  assert.equal(seen[1].initiator,"https://app.test");
});
