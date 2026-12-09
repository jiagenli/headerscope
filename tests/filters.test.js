import test from "node:test";
import assert from "node:assert/strict";
import {defaults, edit, header} from "../core/state.js";
import {compileRules,simulateRequest} from "../core/rules-compiler.js";
import {resourceTypes,validatePattern} from "../core/filters.js";

const tabs = [{id:12,url:"https://app.example.org",groupId:7}];
const base = {url:"https://api.example.org/v1/x?q=a",initiator:tabs[0].url,tabId:12,type:"xmlhttprequest",method:"post"};
function fixture(settings = {}) {
  const config = defaults(), p = config.profiles[0];
  Object.assign(p,{enabled:true,tabScope:"group",groupId:7},settings);
  return {config,p,entries:compileRules(config,tabs)};
}
for (const [name,settings,overrides,expected] of [
  ["子域可被包含",{requestDomains:["example.org"]},{},true],
  ["排除优先",{requestDomains:["example.org"],excludedRequestDomains:["api.example.org"]},{},false],
  ["排除覆盖后代",{excludedRequestDomains:["example.org"]},{},false],
  ["不会排除同后缀兄弟",{excludedRequestDomains:["pi.example.org"]},{},true],
  ["跨域来源用 initiator",{initiatorDomains:["app.example.org"]},{},true],
  ["未知来源不能匹配",{initiatorDomains:["app.example.org"]},{initiator:undefined},false],
  ["标签页隔离",{},{tabId:-1},false],
  ["全局可匹配未绑定页",{tabScope:"all"},{tabId:-1},true],
  ["仅接口排除图片",{resourceTypes:["xmlhttprequest"]},{type:"image"},false],
  ["仅接口排除导航",{resourceTypes:["xmlhttprequest"]},{type:"main_frame"},false],
  ["允许 POST",{requestMethods:["post"]},{method:"POST"},true],
  ["拒绝 GET",{requestMethods:["post"]},{method:"GET"},false],
  ["路径通配",{urlPattern:"*/v1/*"},{},true],
  ["域名锚点",{urlPattern:"||example.org^"},{},true],
  ["域名锚点不匹配路径",{urlPattern:"||example.org^"},{url:"https://other.org/example.org/a"},false],
  ["分隔符匹配端口",{urlPattern:"||example.org^"},{url:"https://www.example.org:8080/"},true],
  ["分隔符不匹配点",{urlPattern:"||example.org^"},{url:"https://example.org.evil.test/"},false],
  ["结束锚点不匹配后缀",{urlPattern:"v1/x|"},{},false],
  ["起始锚点不匹配路径",{urlPattern:"|http:"},{},false],
  ["完整 URL 忽略片段",{urlPattern:"|https://api.example.org/v1/x?q=a|"},{url:base.url+"#here"},true],
  ["默认正则忽略大小写",{urlMode:"regex",urlPattern:"/V[12]/"},{},true],
  ["正则版本不匹配",{urlMode:"regex",urlPattern:"/v[23]/"},{},false],
  ["URL 编码为网络形式",{urlPattern:"*%E4%B8%AD*"},{url:"https://example.org/中"},true]
]) test(name,() => {
  const {entries} = fixture(settings);
  assert.equal(simulateRequest(entries,{...base,...overrides}).requestHeaders.length,Number(expected));
});

test("默认完整 15 类型（含 webtransport 与 webbundle）并省略空数组",() => {
  const {entries} = fixture({tabScope:"all"});
  assert.deepEqual(entries[0].rule.condition,{resourceTypes});
  assert.equal(resourceTypes.length,15);
  for (const type of ["webtransport","webbundle"]) assert.ok(entries[0].rule.condition.resourceTypes.includes(type));
});
test("两种 URL 模式不可能编译在同一条规则",() => {
  for (const [mode,key,absent] of [["regex","regexFilter","urlFilter"],["wildcard","urlFilter","regexFilter"]]) {
    const {entries} = fixture({urlMode:mode,urlPattern:"/api"});
    assert.equal(entries[0].rule.condition[key],"/api");
    assert.ok(!(absent in entries[0].rule.condition));
  }
});
for (const [mode,pattern] of [["wildcard","中"],["regex","\n"],["regex","("],["regex","a".repeat(2049)],["wildcard","||*bad"]]) {
  test("拒绝非法 "+mode+" 规则 "+JSON.stringify(pattern.slice(0,5)),() => {
    assert.throws(() => validatePattern(mode,pattern));
    assert.deepEqual(fixture({urlMode:mode,urlPattern:pattern}).entries,[]);
  });
}
test("移动 Profile 改变同名 Header 胜者，行移动同理",() => {
  const {config,p} = fixture(), q = config.profiles[1];
  p.requestHeaders = [header("X-Order","first"),header("X-Order","second")];
  Object.assign(q,{tabScope:"all",enabled:true,requestHeaders:[header("x-order","third")]});
  const winner = c => simulateRequest(compileRules(c,tabs),base).requestHeaders.map(op => op.value);
  assert.deepEqual(winner(config),["first"]);
  const moved = edit(config,{type:"moveRow",side:"requestHeaders",id:p.id,row:p.requestHeaders[1].id,delta:-1},tabs);
  assert.deepEqual(winner(moved),["second"]);
  assert.deepEqual(winner(edit(moved,{type:"moveProfile",id:q.id,delta:-1},tabs)),["third"]);
});
for (const [sequence,expected] of [
  [["remove","append","set"],["remove"]],[["set","remove","append"],["set","append"]],
  [["append","set","append"],["append","append"]],[["set","set"],["set"]]
]) test("冲突顺序 "+sequence.join("/"),() => {
  const rows = sequence.map(operation => ({...header("Accept","text/plain"),operation}));
  const {entries} = fixture({requestHeaders:rows,responseHeaders:rows});
  const result = simulateRequest(entries,base);
  assert.equal(result.matchedRuleIds.length,sequence.length*2);
  for (const side of ["requestHeaders","responseHeaders"]) assert.deepEqual(result[side].map(o => o.operation),expected);
});
