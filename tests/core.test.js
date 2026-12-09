import test from "node:test";
import assert from "node:assert/strict";
import {compileRules,compileHeader,domainOf,canAppend,validName,pageMatches,resourceTypes} from "../core/rules-compiler.js";
import {defaults,header,profile,edit,prune,history,commit,step,exportConfig,importConfig,normalize,normalizeBook,resetForNewSession} from "../core/state.js";

const tabs = [{id:1,url:"https://app.example.cn",groupId:7},{id:2,url:"https://app.test",groupId:7},{id:3,url:"https://app.test",groupId:7}];
function setup() {
  const c = defaults(), p = c.profiles[0];
  p.enabled = true; p.tabScope = "group"; p.groupId = 7;
  return {c,p};
}
const groups = [{id:7,title:"Test",color:"blue"}];
const compiled = (c,live=tabs) => compileRules(c,live).map(e => e.rule);

test("首次安装两个示例均暂停，规则数为零",() => {
  const c = defaults();
  assert.equal(c.profiles.length,2);
  assert.ok(c.profiles.every(p => !p.enabled && p.tabScope === "all" && p.groupId === null));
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
  prune(c,[],[]); assert.equal(c.profiles[0].tabScope,"group"); assert.deepEqual(compiled(c),[]);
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
test("组内新页直接匹配，移出立即失配，同名 Tab 按 groupId 区分",() => {
  const {c} = setup();
  const live=[...structuredClone(tabs),{id:4,title:"Same",groupId:7},{id:5,title:"Same",groupId:8}];
  assert.deepEqual(compiled(c,live)[0].condition.tabIds,[1,2,3,4]);
  live[0].groupId=-1;
  assert.deepEqual(compiled(c,live)[0].condition.tabIds,[2,3,4]);
  live[4].groupId=7;
  assert.deepEqual(compiled(c,live)[0].condition.tabIds,[2,3,4,5]);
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
  assert.deepEqual(round.profiles[0],{...p,enabled:false,groupId:null}); assert.deepEqual(compiled(round),[]);
  const payload = JSON.parse(exportConfig(c));
  payload.config.profiles[0].groupId = 7; assert.equal(importConfig(JSON.stringify(payload)).profiles[0].groupId,null);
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

test("选择一个标签组即绑定并启用，暂停保留关联，非法和空组拒绝绑定",() => {
  let c=defaults(); const id=c.profiles[0].id;
  c=edit(c,{type:"setting",id,key:"tabScope",value:"group"},tabs,groups);
  assert.equal(c.profiles[0].enabled,false); assert.deepEqual(compiled(c),[]);
  assert.throws(()=>edit(c,{type:"setting",id,key:"enabled",value:true},tabs,groups),/标签组/);
  for (const value of [-1,"7",8]) assert.throws(()=>edit(c,{type:"setting",id,key:"groupId",value},tabs,groups),/标签组/);
  c=edit(c,{type:"setting",id,key:"groupId",value:7},tabs,groups);
  assert.equal(c.profiles[0].enabled,true); assert.deepEqual(compiled(c)[0].condition.tabIds,[1,2,3]);
  c=edit(c,{type:"setting",id,key:"enabled",value:false},tabs,groups); prune(c,tabs,groups);
  assert.equal(c.profiles[0].enabled,false); assert.equal(c.profiles[0].groupId,7);
  assert.deepEqual(compiled(normalize(c)),[]);
  c=edit(c,{type:"setting",id,key:"groupId",value:null},tabs,groups);
  assert.equal(c.profiles[0].enabled,false); assert.equal(c.profiles[0].groupId,null);
});

test("全局切跟随标签组自动选当前组并保留启用，切回全局仍启用",() => {
  let c=defaults(); const id=c.profiles[0].id; c.profiles[0].enabled=true;
  c=edit(c,{type:"setting",id,key:"tabScope",value:"group",tabId:1},tabs,groups);
  assert.equal(c.profiles[0].groupId,7); assert.equal(c.profiles[0].enabled,true);
  assert.deepEqual(compiled(c)[0].condition.tabIds,[1,2,3]);
  c=edit(c,{type:"setting",id,key:"tabScope",value:"all"},tabs,groups);
  assert.equal(c.profiles[0].enabled,true); assert.equal(compiled(c)[0].condition.tabIds,undefined);
  c=edit(c,{type:"setting",id,key:"tabScope",value:"group",tabId:2},tabs,groups);
  assert.equal(c.profiles[0].groupId,7);
});

test("旧 selected 存储和全部历史安全迁移为未关联 group，丢弃所有手工绑定和继承字段",() => {
  const {c,p}=setup(); Object.assign(p,{tabScope:"selected",tabIds:[1],groupIds:[7],inheritChildTabs:true,removedFeature:true});
  const migrated=normalizeBook({past:[c],current:c,future:[c]});
  for (const cfg of [...migrated.past,migrated.current,...migrated.future]) {
    const q=cfg.profiles[0]; assert.equal(q.tabScope,"group"); assert.equal(q.groupId,null); assert.equal(q.enabled,false);
    assert.deepEqual(q.requestHeaders,p.requestHeaders);
    for (const key of ["tabIds","groupIds","inheritChildTabs","removedFeature"]) assert.ok(!(key in q));
    assert.deepEqual(compiled(cfg),[]);
  }
  assert.deepEqual(normalizeBook(migrated),migrated);
});

test("旧 JSON 导入安全迁移，全局状态保留，复制不关联任何组",() => {
  const {c,p}=setup(); p.tabScope="selected"; p.tabIds=[1]; p.inheritChildTabs=true;
  const imported=importConfig(JSON.stringify({version:1,config:c}));
  assert.equal(imported.profiles[0].tabScope,"group"); assert.equal(imported.profiles[0].groupId,null);
  assert.equal(imported.profiles[0].enabled,false); assert.ok(!("tabIds" in imported.profiles[0]));
  p.tabScope="all";
  assert.equal(importConfig(JSON.stringify({version:1,config:c})).profiles[0].enabled,true);
  const duplicate=edit(c,{type:"duplicate",id:p.id},tabs,groups).profiles.at(-1);
  assert.equal(duplicate.enabled,false); assert.equal(duplicate.groupId,null);
});

test("关组会清除全部历史关联，Undo 或组 ID 重用不能恢复旧组规则",() => {
  const {c}=setup(); const b=history(c); b.past=[structuredClone(c)]; b.future=[structuredClone(c)];
  for (const config of [...b.past,b.current,...b.future]) prune(config,[],[]);
  for (const config of [...b.past,b.current,...b.future]) {
    assert.equal(config.profiles[0].groupId,null); assert.equal(config.profiles[0].enabled,false);
    assert.deepEqual(compiled(config),[]);
  }
  assert.deepEqual(compiled(step(b,"undo").current),[]);
});

test("默认全局，内置示例暂停，新建 Profile 启用后填 Header 立即编译",() => {
  const config = defaults();
  assert.equal(profile("New").tabScope,"all");
  assert.ok(config.profiles.every(p => p.tabScope === "all" && !p.enabled));
  const created = edit(config,{type:"create",name:"New"},tabs), p = created.profiles.at(-1);
  assert.equal(p.enabled,true); assert.equal(p.tabScope,"all");
  p.requestHeaders.push(header("X-Test","yes"));
  assert.equal(compileRules(created,tabs).length,1);
  assert.equal(compileRules(created,tabs)[0].rule.condition.tabIds,undefined);
});

test("未选择组、无效组 ID、空组均编译零规则，切到无组页不扩大作用域",() => {
  const {c,p}=setup();
  for (const groupId of [null,undefined,-1,"7",8]) {p.groupId=groupId; assert.deepEqual(compiled(c),[]);}
  p.groupId=7; assert.deepEqual(compiled(c,[]),[]);
  const all=defaults(); all.profiles[0].enabled=true; const id=all.profiles[0].id;
  const changed=edit(all,{type:"setting",id,key:"tabScope",value:"group",tabId:99},[{id:99,url:"https://app.test/",groupId:-1}],groups);
  assert.equal(changed.profiles[0].groupId,null); assert.equal(changed.profiles[0].enabled,false);
  assert.deepEqual(compiled(changed),[]);
  const normalized=normalize({...all,profiles:[{...p,enabled:true,groupId:-1}]});
  assert.equal(normalized.profiles[0].enabled,false);
});

test("绑定组时记录实际组线索，无标题组不留线索，prune 同步改名并在关组时清除，导出与新会话处理各不相同", () => {
  const {c,p} = setup(), live = [{id:7,title:" Real ",color:"green"}];
  p.enabled = false; p.groupId = null;
  const bound = edit(c,{type:"setting",id:p.id,key:"groupId",value:7},tabs,live).profiles[0];
  assert.deepEqual(bound.groupHint,{title:"Real",color:"green"});
  assert.equal(edit(c,{type:"setting",id:p.id,key:"groupId",value:7},tabs,[{id:7,title:"  ",color:"blue"}]).profiles[0].groupHint,null);
  prune({profiles:[bound]},tabs,[{id:7,title:"Renamed",color:"pink"}]);
  assert.deepEqual(bound.groupHint,{title:"Renamed",color:"pink"});
  const removed = {profiles:[structuredClone(bound)]}; prune(removed,[],[]);
  assert.equal(removed.profiles[0].groupId,null); assert.equal(removed.profiles[0].groupHint,null);
  const waiting = {profiles:[{...structuredClone(bound),groupId:null}]}; prune(waiting,[],[]);
  assert.deepEqual(waiting.profiles[0].groupHint,{title:"Renamed",color:"pink"});
  const config = {paused:false,profiles:[{...structuredClone(bound),enabled:true},{...structuredClone(bound),id:"b",enabled:false}]};
  const exported = JSON.parse(exportConfig(config)).config.profiles;
  assert.ok(exported.every(item => item.groupId === null && item.groupHint === null));
  const fresh = resetForNewSession(config).profiles;
  assert.deepEqual(fresh[0].groupHint,{title:"Renamed",color:"pink"}); assert.equal(fresh[0].enabled,false); assert.equal(fresh[0].groupId,null);
  assert.equal(fresh[1].groupHint,null);
  assert.equal(normalize({paused:false,profiles:[{...bound,groupHint:{title:"  ",color:"blue"}}]}).profiles[0].groupHint,null);
});
