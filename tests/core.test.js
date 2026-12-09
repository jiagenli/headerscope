import test from "node:test";
import assert from "node:assert/strict";
import {compileRules,compileHeader,domainOf,canAppend,validName,pageMatches,resourceTypes} from "../core/rules-compiler.js";
import {defaults,header,profile,inherit,edit,prune,history,commit,step,exportConfig,importConfig,normalize,normalizeBook} from "../core/state.js";

const tabs = [{id:1,url:"https://app.example.cn"},{id:2,url:"https://app.test"},{id:3,url:"https://app.test"}];
function setup() {
  const c = defaults(), p = c.profiles[0];
  p.enabled = true; p.tabIds = [1,2,3,3,99];
  return {c,p};
}
const compiled = (c,live=tabs) => compileRules(c,live).map(e => e.rule);

test("首次安装两个示例均暂停，规则数为零",() => {
  const c = defaults();
  assert.equal(c.profiles.length,2);
  assert.ok(c.profiles.every(p => !p.enabled && p.inheritChildTabs));
  assert.deepEqual(compiled(c),[]);
});
test("多 Profile 独立启停和全局暂停",() => {
  const {c} = setup(), q = c.profiles[1];
  q.enabled = true; q.tabScope = "all";
  assert.equal(compiled(c).length,2);
  assert.ok(!("tabIds" in compiled(c)[1].condition));
  c.profiles[0].enabled = false; assert.equal(compiled(c).length,1);
  c.paused = true; assert.deepEqual(compiled(c),[]);
});
test("限定标签页去重，全部关闭后绝不扩大作用域",() => {
  const {c} = setup();
  assert.deepEqual(compiled(c)[0].condition.tabIds,[1,2,3]);
  assert.deepEqual(compiled(c,[{id:7}]),[]);
  assert.deepEqual(compiled(c,[]),[]);
  prune(c,[]); assert.equal(c.profiles[0].tabScope,"selected"); assert.deepEqual(compiled(c),[]);
});
test("条件数组均非空，显式涵盖顶层导航和各类子资源",() => {
  const {c,p} = setup(); p.tabScope = "all";
  const [r] = compiled(c);
  assert.deepEqual(Object.keys(r.condition),["resourceTypes"]);
  for (const t of "main_frame sub_frame xmlhttprequest script stylesheet image font object ping csp_report media websocket other".split(" ")) assert.ok(resourceTypes.includes(t));
  for (const v of Object.values(r.condition)) assert.ok(v.length);
});
test("域名清洗、去重、非法过滤器保守跳过",() => {
  const {c,p} = setup();
  p.requestDomains = [" https://.EXAMPLE.com.:8080/path?q=1 ", "example.com"];
  p.initiatorDomains = ["App.Example.com."];
  const [r] = compiled(c);
  assert.deepEqual(r.condition.requestDomains,["example.com"]);
  assert.deepEqual(r.condition.initiatorDomains,["app.example.com"]);
  assert.equal(domainOf("https://中文.测试/"),"xn--fiq228c.xn--0zwm56d");
  for (const bad of ["","///","*.abc","https://a@b.com","ftp://foo.cn","-foo.test"]) assert.equal(domainOf(bad),"");
  p.requestDomains = ["*.bad"]; assert.deepEqual(compiled(c),[]);
});
test("请求 Append 白名单，大小写统一，响应 Append 保留",() => {
  const r = {...header("X-Environment","x"),operation:"append"};
  assert.equal(compileHeader(r,"requestHeaders").operation,"set");
  assert.equal(compileHeader(r,"responseHeaders").operation,"append");
  for (const n of "accept accept-encoding accept-language access-control-request-headers cache-control connection content-language cookie forwarded if-match if-none-match keep-alive range te trailer transfer-encoding upgrade user-agent via want-digest x-forwarded-for".split(" ")) {
    assert.ok(canAppend(n.toUpperCase())); assert.deepEqual(compileHeader({...r,name:n.toUpperCase()},"requestHeaders"),{header:n,operation:"append",value:"x"});
  }
});
test("Remove 不带 value，非法 token 或换行值不进入 DNR",() => {
  const r = {...header("X-Test","x"),operation:"remove"};
  assert.deepEqual(compileHeader(r,"responseHeaders"),{header:"x-test",operation:"remove"});
  for (const name of ["","foo:bar"," x","x ","坏","a(b)","a\nz"]) assert.equal(compileHeader({...r,name},"requestHeaders"),null);
  assert.ok(validName("x!#$%&'*+-.^_\x60|~12"));
  for (const value of ["a\r","b\n","\0z"]) assert.equal(compileHeader({...r,operation:"set",value},"requestHeaders"),null);
});
test("openerTabId 与 sourceTabId 继承幂等，可多跳且可关闭自动继承",() => {
  const {c,p} = setup();
  for (const key of ["openerTabId","sourceTabId"]) inherit(c,tabs,{[key]:1,tabId:4});
  assert.equal(p.tabIds.filter(x => x === 4).length,1);
  inherit(c,[...tabs,{id:4}],{sourceTabId:4,tabId:5});
  assert.ok(p.tabIds.includes(5));
  p.inheritChildTabs = false; inherit(c,tabs,{sourceTabId:1,tabId:6}); assert.ok(!p.tabIds.includes(6));
  p.inheritChildTabs = true; inherit(c,tabs,{sourceTabId:42,tabId:6}); assert.ok(!p.tabIds.includes(6));
});

test("Undo、Redo、分叉和历史容量",() => {
  const c = defaults(), next = {...c,paused:true};
  const b = commit(history(c),next), undo = step(b,"undo");
  assert.equal(undo.current.paused,false); assert.equal(step(undo,"redo").current.paused,true);
  assert.equal(commit(undo,{...c,profiles:[]}).future.length,0);
  let book = history(c);
  for (let i=0;i<60;i++) book = commit(book,{...c,paused:!book.current.paused});
  assert.equal(book.past.length,40);
});
test("导出导入验证、清除临时 ID、保留选择范围与草稿",() => {
  const {c,p} = setup(); p.requestHeaders.push(header());
  const round = importConfig(exportConfig(c));
  assert.deepEqual(round.profiles[0],{...p,enabled:false,tabIds:[]}); assert.deepEqual(compiled(round),[]);
  const payload = JSON.parse(exportConfig(c));
  payload.config.profiles[0].tabIds = [1]; assert.deepEqual(importConfig(JSON.stringify(payload)).profiles[0].tabIds,[]);
  for (const mutate of [x=>x.version++,x=>x.config.profiles.push(x.config.profiles[0]),
    x=>x.config.profiles[0].tabScope="oops",x=>x.config.profiles[0].requestDomains=["/"],
    x=>x.config.profiles[0].requestHeaders[0].value="a\r\nb"]) {
    const x = structuredClone(payload); mutate(x); assert.throws(() => importConfig(JSON.stringify(x)));
  }
});
test("域名状态匹配区分边界与内部页",() => {
  const {c,p} = setup(); p.requestDomains = ["example.cn"]; p.tabScope = "all";
  const entries = compileRules(c,tabs);
  assert.equal(pageMatches(entries,tabs[0]).length,1);
  for (const url of ["https://notexample.cn","chrome://extensions","about:blank"]) assert.deepEqual(pageMatches(entries,{id:1,url}),[]);
});



test("跨域接口规则在限定 Tab 或匹配页面域时立即挂载，其他全局页面等待实际请求",() => {
  const {c,p} = setup();
  p.requestDomains = ["api.example.com"];
  const tab = {id:1,url:"https://app.example.test/home"};
  assert.equal(pageMatches(compileRules(c,tabs),tab).length,1);
  assert.deepEqual(pageMatches(compileRules(c,tabs),{...tab,id:77}),[]);
  for (const url of ["chrome://extensions","about:blank","file:///x"]) {
    assert.deepEqual(pageMatches(compileRules(c,tabs),{...tab,url}),[]);
  }
  p.initiatorDomains = ["other.test"];
  assert.deepEqual(pageMatches(compileRules(c,tabs),tab),[]);
  p.initiatorDomains = ["example.test"];
  assert.equal(pageMatches(compileRules(c,tabs),tab).length,1);
  p.tabScope = "all";
  assert.equal(pageMatches(compileRules(c,tabs),tab).length,1);
  p.initiatorDomains = [];
  assert.deepEqual(pageMatches(compileRules(c,tabs),tab),[]);
  assert.equal(pageMatches(compileRules(c,tabs),{...tab,url:"https://api.api.example.com"}).length,1);
  p.enabled = false;
  assert.deepEqual(pageMatches(compileRules(c,tabs),tab),[]);
});

test("一次字段编辑合并撤销整段文本，重做、无变化输入和旧历史均可用",() => {
  const initial = defaults(), id = initial.profiles[0].id, row = initial.profiles[0].requestHeaders[0].id;
  let book = history(initial);
  const value = "development-environment-value";
  for (let i=1;i<=value.length;i++) {
    const next = edit(book.current,{type:"row",id,side:"requestHeaders",row,key:"value",value:value.slice(0,i)},[],[]);
    book = commit(book,next,"session-1");
  }
  assert.equal(book.past.length,1);
  const undo = step(book,"undo");
  assert.deepEqual(undo.current,initial);
  assert.deepEqual(step(undo,"redo").current,book.current);
  const changed = {...initial,paused:true};
  const noop = commit(history(initial),initial,"session-2");
  assert.equal(commit(noop,changed,"session-2").past.length,1);
  assert.equal(commit({past:[],current:initial,future:[]},changed,"session-3").past.length,1);
});

test("切换编辑会话、执行其他动作或 Undo 后的分叉会拆分历史",() => {
  const initial = defaults();
  const one = {...initial,paused:true}, two = {...initial,profiles:[]};
  const a = commit(history(initial),one,"session-a");
  assert.equal(commit(a,two,"session-b").past.length,2);
  const boundary = commit(a,one);
  assert.equal(commit(boundary,two,"session-a").past.length,2);
  const undone = step(a,"undo"), branch = commit(undone,two,"session-a");
  assert.equal(branch.past.length,1); assert.equal(branch.future.length,0);
  assert.deepEqual(step(branch,"undo").current,initial);
});

test("单页启用幂等，停用一个页面不影响其他页面，最后一个停用后规则归零",() => {
  let c = defaults(); const id = c.profiles[0].id;
  const set = (tabId,enabled) => { c = edit(c,{type:"tab",id,tabId,enabled},tabs); };
  set(1,true); set(1,true); set(2,true);
  assert.deepEqual(c.profiles[0].tabIds,[1,2]); assert.equal(c.profiles[0].enabled,true);
  set(1,false); assert.deepEqual(compiled(c)[0].condition.tabIds,[2]);
  set(2,false); assert.equal(c.profiles[0].enabled,false); assert.equal(c.profiles[0].tabScope,"selected");
  assert.deepEqual(compiled(c),[]);
  assert.throws(() => edit(c,{type:"tab",id,tabId:9,enabled:true},tabs),/HTTP/);
  assert.throws(() => edit(c,{type:"tab",id,tabId:1,enabled:true},[{id:1,url:"chrome://extensions"}]),/HTTP/);
  assert.throws(() => edit(c,{type:"setting",id,key:"enabled",value:true},tabs),/未知设置/);
});

test("切换全局需要显式启用，切回单页恢复已选目标，重复选择作用域不改变启停",() => {
  let c = defaults(); const id = c.profiles[0].id;
  c = edit(c,{type:"tab",id,tabId:1,enabled:true},tabs);
  c = edit(c,{type:"setting",id,key:"tabScope",value:"all"},tabs);
  assert.equal(c.profiles[0].enabled,false); assert.deepEqual(compiled(c),[]);
  c = edit(c,{type:"setting",id,key:"enabled",value:true},tabs);
  assert.ok(!("tabIds" in compiled(c)[0].condition));
  c = edit(c,{type:"setting",id,key:"tabScope",value:"all"},tabs);
  assert.equal(c.profiles[0].enabled,true);
  c = edit(c,{type:"setting",id,key:"tabScope",value:"selected"},tabs);
  assert.deepEqual(compiled(c)[0].condition.tabIds,[1]);
});

test("迁移旧配置与全部历史会丢弃废弃字段，保留用户配置及直接启用页面",() => {
  const {c,p} = setup();
  p.name = "My custom profile"; p.requestHeaders[0].value = "custom value";
  p.groupIds = [7]; p.removedFeature = true;
  const old = {past:[c],current:c,future:[c]};
  const migrated = normalizeBook(old);
  for (const config of [...migrated.past,migrated.current,...migrated.future]) {
    const q = config.profiles[0];
    assert.equal(q.name,p.name); assert.deepEqual(q.requestHeaders,p.requestHeaders);
    assert.deepEqual(q.tabIds,[1,2,3,99]);
    assert.ok(!("groupIds" in q)); assert.ok(!("removedFeature" in q));
  }
  assert.deepEqual(normalizeBook(migrated),migrated);
  assert.ok("groupIds" in p);
  p.tabIds = []; p.enabled = true;
  assert.equal(normalize(c).profiles[0].enabled,false);
  assert.deepEqual(compiled(normalize(c)),[]);
  p.enabled = false; p.tabIds = [1];
  assert.equal(normalize(c).profiles[0].enabled,false);
  assert.deepEqual(normalize(c).profiles[0].tabIds,[]);
});

test("旧 JSON 导入忽略废弃字段，保留全局启停，复制不会继承已启用页面",() => {
  const {c,p} = setup(); p.groupIds = [7];
  const imported = importConfig(JSON.stringify({version:1,config:c}));
  assert.ok(!("groupIds" in imported.profiles[0])); assert.equal(imported.profiles[0].enabled,false);
  assert.deepEqual(imported.profiles[0].requestHeaders,p.requestHeaders);
  p.tabScope = "all";
  assert.equal(importConfig(JSON.stringify({version:1,config:c})).profiles[0].enabled,true);
  const duplicate = edit(c,{type:"duplicate",id:p.id},tabs).profiles.at(-1);
  assert.equal(duplicate.enabled,false); assert.deepEqual(duplicate.tabIds,[]);
});

test("未启用父页与关闭继承开关均不扩展页面，关闭目标后历史不能恢复旧目标",() => {
  const c = defaults(), p = c.profiles[0]; p.tabIds = [1];
  inherit(c,tabs,{sourceTabId:1,tabId:4}); assert.deepEqual(p.tabIds,[1]);
  p.enabled = true; p.inheritChildTabs = false;
  inherit(c,tabs,{openerTabId:1,tabId:4}); assert.deepEqual(p.tabIds,[1]);
  prune(c,[]); assert.equal(p.enabled,false); assert.deepEqual(p.tabIds,[]);
});

