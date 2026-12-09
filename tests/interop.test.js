import test from "node:test";
import assert from "node:assert/strict";
import {defaults,edit,exportConfig,importConfig,normalizeBook} from "../core/state.js";
import {parseHeaders,presetRows} from "../core/paste.js";
import {compileRules} from "../core/rules-compiler.js";

const read = (data,options) => importConfig(JSON.stringify(data),options);
test("单个带版本的 ModHeader Profile 映射备注、角标及两侧行",() => {
  const [p] = read({version:2,title:"QA",shortTitle:"ABCDE",headers:[
    {name:"Accept",enabled:false,appendMode:true,value:"json",comment:"说明"}],
    respHeaders:[{name:"X-Reply",appendMode:true,value:"ok"}]}).profiles;
  assert.equal(p.name,"QA"); assert.equal(p.badge,"ABCD");
  assert.deepEqual(p.requestHeaders.map(({id,...fields}) => fields),[
    {name:"Accept",enabled:false,operation:"append",value:"json",comment:"说明"}]);
  assert.equal(p.responseHeaders[0].operation,"append"); assert.equal(p.responseHeaders[0].enabled,true);
});
test("批量导入保持顺序，所有 Profile 均无绑定、无全局规则",() => {
  const cfg = read(Array.from({length:20},(_,i) => ({title:String(i),enabled:true,tabScope:"all",headers:[{name:"X-Test",value:"x"}]})));
  assert.equal(cfg.profiles[19].name,"19");
  assert.ok(cfg.profiles.every(p => !p.enabled && p.tabScope === "all" && p.groupId === null));
  assert.deepEqual(compileRules(cfg,[{id:1}]),[]);
});
test("脏行和坏 Profile 可跳过，值中 CRLF 与控制字符清洗",() => {
  const warnings = [];
  const cfg = read([null,{title:"test",headers:[null,{name:"bad:name"},{name:"X-Test",value:"a\r\nb\u0000c"}]}],{warnings});
  assert.equal(cfg.profiles.length,1); assert.equal(warnings.length,3);
  assert.equal(cfg.profiles[0].requestHeaders[0].value,"abc");
});
test("从两类过滤项中选第一条兼容正则并给出忽略说明",() => {
  const warnings = [];
  const [p] = read({title:"Patterns",urlFilters:[{urlPattern:"off",enabled:false},{urlRegex:"("},{urlRegex:"中"}],
    filters:[{urlPattern:"^https:"},{urlRegex:"/other"}]},{warnings}).profiles;
  assert.equal(p.urlMode,"regex"); assert.equal(p.urlPattern,"^https:"); assert.equal(warnings.length,3);
});
test("未知 JSON 不替换配置",() => {
  for (const data of [null,{},[],[null,{}],{version:9,config:defaults()}]) assert.throws(() => read(data));
});
test("真实 v1 字段集通过存储、历史与原生导入迁移",() => {
  const v1 = defaults(), p = v1.profiles[0];
  for (const item of v1.profiles) {
    for (const k of ["urlMode","urlPattern","excludedRequestDomains","requestMethods","resourceTypes","badge"]) delete item[k];
    for (const row of [...item.requestHeaders,...item.responseHeaders]) delete row.comment;
  }
  p.tabScope="selected"; p.tabIds=[1]; p.inheritChildTabs=true; p.enabled=true;
  const book = normalizeBook({past:[v1],current:v1,future:[v1]});
  for (const cfg of [book.current,...book.past,...book.future]) {
    assert.equal(cfg.profiles[0].id,p.id); assert.equal(cfg.profiles[0].groupId,null); assert.equal(cfg.profiles[0].tabScope,"group"); assert.equal(cfg.profiles[0].enabled,false);
    assert.equal(cfg.profiles[0].requestHeaders[0].comment,""); assert.equal(cfg.profiles[0].urlMode,"wildcard");
  }
  assert.deepEqual(normalizeBook(book),book);
  assert.equal(read({version:1,config:v1}).profiles[0].groupId,null);
});
test("v3 原生往返保留过滤器、备注、角标与排序",() => {
  const config=defaults(), p=config.profiles[0];
  Object.assign(p,{badge:"Dev",urlMode:"regex",urlPattern:"/test",excludedRequestDomains:["auth.example.org"],resourceTypes:["image"],requestMethods:["get"]});
  p.requestHeaders[0].comment="备注";
  assert.equal(JSON.parse(exportConfig(config)).version,3);
  assert.deepEqual(importConfig(exportConfig(config)),config);
});
for (const [name,source,expected] of [
  ["Raw CRLF","X-A: one\r\nX-B: a:b",["one","a:b"]],
  ["重复与空值","X-A:\nX-A: 2",["","2"]],
  ["单双引号",'curl https://example.org -H \'X-A: one two\' --header "X-B: three"',["one two","three"]],
  ["折行","curl \\\n -H 'X-A: 1' \\\r\n --header='X-B: 2'",["1","2"]],
  ["转义双引号",'curl -H "X-A: say \\"hi\\""', ['say "hi"']],
  ["拼接短参数","curl -H'X-A: yes'",["yes"]],
  ["嵌入单引号","curl -H 'X-A: it'\\''s literal'",["it's literal"]],
  ["保留反斜杠",'curl -H "X-A: a\\db"',["a\\db"]],
  ["请求体内的单独 -H 是普通数据","curl -d '-H' 'https://example.org' -H 'X-A: yes'",["yes"]],
  ["引号内的选项样文本","curl --data 'ignore -H fake' -H 'X-A: yes'",["yes"]]
]) test("智能粘贴 · "+name,() => assert.deepEqual(parseHeaders(source).map(r => r.value),expected));
test("缺少 Header、畸形或跨行参数不会部分写入",() => {
  for (const source of ["curl https://example.org","curl -H 'X-A: unfinished","A: 1\nbad key: 2","curl -H 'X-A: a\nb'","curl -H @file","curl -H 'A: 1' --header"]) {
    assert.throws(() => parseHeaders(source));
  }
});
test("直接粘贴在目标位置展开并保留其备注和 ID",() => {
  const config=defaults(), p=config.profiles[0], target=p.requestHeaders[0];
  target.name=""; target.comment="原备注";
  const msg={type:"paste",id:p.id,row:target.id,side:"requestHeaders",text:"X-A: 1\nX-B: 2"};
  const result=edit(config,msg,[]).profiles[0].requestHeaders;
  assert.equal(result[0].id,target.id); assert.equal(result[0].comment,target.comment);
  assert.equal(result[1].name,"X-B"); assert.notEqual(result[0].id,result[1].id);
});
test("预设按侧生成标准值，UUID 在插入时刷新",() => {
  assert.deepEqual(presetRows("requestHeaders","cache").map(r=>r.name),["Cache-Control","Pragma"]);
  const id=() => presetRows("requestHeaders","id")[0].value;
  assert.match(id(),/^[0-9a-f-]{36}$/); assert.notEqual(id(),id());
  assert.deepEqual(presetRows("responseHeaders","cors").map(r=>r.value),["*","GET, POST, PUT, DELETE, PATCH, OPTIONS","*"]);
  assert.throws(()=>presetRows("responseHeaders","cache"));
});

test("cURL 的 `Name:` 表示不发送，`Name;` 表示发送空值，原始文本的空值语义不变", () => {
  assert.deepEqual(parseHeaders("curl -H 'X-A:' -H 'X-B;' -H 'X-C: c' --header 'X-D :  '"),[
    {name:"X-A",value:"",operation:"remove"},{name:"X-B",value:"",operation:"set"},{name:"X-C",value:"c"},{name:"X-D",value:"",operation:"remove"}
  ]);
  assert.deepEqual(parseHeaders("X-A:\nX-B: b"),[{name:"X-A",value:""},{name:"X-B",value:"b"}]);
  assert.throws(() => parseHeaders("X-B;"));
  const base = defaults(), id = base.profiles[0].id;
  const rows = edit(base,{type:"paste",id,side:"requestHeaders",text:"curl -H 'X-A:' -H 'X-B;'"},[]).profiles[0].requestHeaders.slice(1);
  assert.deepEqual(rows.map(r => [r.name,r.value,r.operation]),[["X-A","","remove"],["X-B","","set"]]);
});
