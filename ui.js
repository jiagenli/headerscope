import {colors,exportConfig} from "./core/state.js";
import {compileHeader,canAppend,validName,validValue,domainOf,targets} from "./core/rules-compiler.js";
import {createRenderScheduler} from "./core/render-scheduler.js";

import {requestMethods,resourceTypes,validatePattern} from "./core/filters.js";
import {parseHeaders} from "./core/paste.js";
import {installTester} from "./tester.js";

const $ = id => document.getElementById(id);
const params = new URLSearchParams(location.search);
const full = params.has("editor");
document.body.classList.toggle("full",full);
let targetId = null, snap, selected = "", section = "requestHeaders", query = "";
let timer, dialogAction;
const patternDrafts = new Map();
const updates = createRenderScheduler({render,
  isEditing:() => document.activeElement?.matches(".grid-row input,.card input:not([type=checkbox]),#target select"),
  defer:fn => setTimeout(fn,0)});
const titles = {requestHeaders:"Request headers",responseHeaders:"Response headers",filters:"Filters"};
const el = (tag,cls = "",txt = "") => {
  const n = document.createElement(tag);
  n.className = cls; n.textContent = txt;
  return n;
};
function button(label, fn, cls = "", title = label) {
  const b = el("button",cls,label);
  b.type = "button"; b.title = title; b.setAttribute("aria-label",title);
  b.onclick = fn;
  return b;
}
function notice(message) {
  if ($("dialog").open) { $("dialog-notice").textContent = message; return; }
  $("notice").textContent = message; $("notice").hidden = false;
  clearTimeout(timer); timer = setTimeout(() => $("notice").hidden = true,4500);
}
function replaceSnapshot(s) {
  snap = s;
  $("undo").disabled = !snap.canUndo; $("redo").disabled = !snap.canRedo;
  updates.request();
}
document.addEventListener("pointerdown",e => { if (e.button === 0) updates.pointerDown(); },true);
document.addEventListener("pointerup",e => {
  if (e.button === 0) updates.pointerUp(!!e.target.closest("button:not(:disabled),summary,a,input:not(:disabled),select:not(:disabled),label"));
},true);
document.addEventListener("click",() => updates.click(),true);
document.addEventListener("pointercancel",() => updates.pointerCancel(),true);
document.addEventListener("focusout",() => updates.focusOut(),true);
async function send(type, data = {}) {
  try {
    const reply = await chrome.runtime.sendMessage({id:selected,type,...data});
    if (reply.error) throw new Error(reply.error);
    if (["create","duplicate"].includes(type)) {selected = reply.snapshot.config.profiles.at(-1).id; query = $("search").value = "";}
    if (["import","undo","redo"].includes(type)) patternDrafts.clear();
    if (type === "delete") patternDrafts.delete(data.id);
    replaceSnapshot(reply.snapshot);
    if (reply.warnings?.length) {
      dialog("导入完成 · 请检查过滤条件",[el("pre","import-report",[...new Set(reply.warnings)].join("\n"))],() => {});
    }
    return true;
  } catch (e) { notice(e.message); return false; }
}
const current = () => snap?.config.profiles.find(p => p.id === selected);
const target = () => snap?.tabs.find(t => t.id === targetId);
installTester($,target);
const setting = (key,value) => send("setting",{key,value});
const isPage = tab => /^(https?|wss?):\/\//i.test(tab?.url || "");
function withTarget(fn) {
  const t = target();
  if (!isPage(t)) return notice("请选择 HTTP 网页标签页");
  return fn(t);
}
const enablePage = (p,enabled) => withTarget(t => send("tab",{id:p.id,tabId:t.id,enabled}));
function toggle(label, checked, fn) {
  const b = button("",fn,"switch",label);
  b.setAttribute("role","switch"); b.setAttribute("aria-checked",String(checked));
  return b;
}
function dialog(title, fields, action) {
  $("dialog-title").textContent = title;
  $("dialog-notice").textContent = "";
  $("fields").replaceChildren(...fields);
  dialogAction = action; if (!$("dialog").open) $("dialog").showModal();
}
function field(label,initial,required = true) {
  const wrap = el("label","field",label);
  const input = el("input"); input.value = initial; input.required = required;
  wrap.append(input); return {wrap,input};
}
function profileDialog(mode) {
  const p = current(), editing = mode === "edit";
  const name = field("Profile 名称",editing ? p.name : "");
  const badge = field("自定义角标（1–4 字符，可留空）",editing ? p.badge : "",false);
  let chosen = editing ? p.color : "blue";
  const palette = el("div","palette"); palette.setAttribute("aria-label","Profile 颜色");
  for (const [color,hex] of Object.entries(colors)) {
    const b = button("",() => {
      chosen = color;
      for (const item of palette.children) item.classList.toggle("selected",item === b);
    },"",color);
    b.style.backgroundColor = hex; b.classList.toggle("selected",chosen === color); palette.append(b);
  }
  dialog(editing ? "编辑 Profile" : "新建 Profile",
    [name.wrap,badge.wrap,palette],() => {
      if (Array.from(badge.input.value.trim()).length > 4) { notice("角标最多 4 个字符"); return false; }
      return send(editing ? "details" : "create",{id:p?.id,name:name.input.value,color:chosen,badge:badge.input.value});
    });
}
let submitting = false;
$("form").onsubmit = async e => {
  e.preventDefault();
  if (submitting) return;
  const action = dialogAction;
  submitting = true;
  try {
    if (await action?.() !== false && action === dialogAction) $("dialog").close();
  } catch (error) { notice(error.message); }
  finally { submitting = false; }
};
$("cancel").onclick = () => $("dialog").close();
$("new").onclick = () => profileDialog("new");
$("collapse").onclick = () => {
  const compact = document.body.classList.toggle("collapsed");
  $("collapse").textContent = compact ? "›" : "‹";
};
$("undo").onclick = () => send("undo"); $("redo").onclick = () => send("redo");
$("global").onclick = () => send("global",{value:!snap.config.paused});
$("search").oninput = e => { query = e.target.value.trim().toLowerCase(); if (snap) render(); };
function theme(value) {
  document.documentElement.dataset.theme = value;
  $("theme").textContent = value === "light" ? "☾" : "☀";
  $("theme").title = value === "light" ? "切换到 Dark" : "切换到 Light";
}
$("theme").onclick = () => {
  const value = document.documentElement.dataset.theme === "light" ? "dark" : "light";
  theme(value); chrome.storage.local.set({theme:value});
};
$("menu").addEventListener("click",e => { if (e.target.closest("button")) $("menu").open = false; });
$("open-tab").onclick = () => chrome.tabs.create({url:chrome.runtime.getURL("index.html?editor=1" + (target() ? "&tab=" + targetId : ""))});
$("export").onclick = () => {
  const url = URL.createObjectURL(new Blob([exportConfig(snap.config)],{type:"application/json"}));
  const a = el("a"); a.href = url; a.download = "headerscope-profiles.json"; a.click();
  setTimeout(() => URL.revokeObjectURL(url),1000);
};
$("import").onclick = () => $("file").click();
$("file").onchange = async e => {
  const file = e.target.files[0]; e.target.value = "";
  if (!file) return;
  try {
    const json = await file.text();
    dialog("导入并替换 Profiles？",[el("p","","将替换现有配置。按标签页模式需重新启用，全局模式保留文件中的启停状态。")],() => send("import",{json}));
  } catch (err) { notice(err.message); }
};
const includes = val => String(val).toLowerCase().includes(query);
function matchProfile(p) {
  return includes(p.name) || [...p.requestHeaders,...p.responseHeaders].some(r => includes(r.name) || includes(r.value) || includes(r.comment)) ||
    [...p.requestDomains,...p.excludedRequestDomains,...p.initiatorDomains,p.urlPattern,p.badge].some(includes);
}
function moveButtons(items,item,move,label) {
  const i = items.indexOf(item);
  return [[-1,"↑","上移"],[1,"↓","下移"]].map(([delta,arrow,verb]) => {
    const b = button(arrow,() => move(delta),"",verb + label);
    b.disabled = i+delta < 0 || i+delta >= items.length;
    return b;
  });
}
function renderSidebar(p) {
  $("profiles").replaceChildren(...snap.config.profiles.filter(matchProfile).map(item => {
    const b = button("",() => { selected = item.id; render(); },"profile" + (item === p ? " active" : ""),item.name);
    const dot = el("span","dot"); dot.style.color = colors[item.color];
    const light = el("span","light" + (snap.active.includes(item.id) ? " on" : ""));
    light.title = snap.active.includes(item.id) ? "有生效规则" : "无生效规则";
    b.append(dot,el("span","profile-name",item.name),light);
    const wrap = el("div","profile-wrap"), actions = el("div","profile-actions");
    actions.append(button("●",() => { selected = item.id; render(); profileDialog("edit"); },"","名称和颜色"),
      ...moveButtons(snap.config.profiles,item,delta => send("moveProfile",{id:item.id,delta}),item.name),
      button("⧉",() => send("duplicate",{id:item.id}),"","复制 "+item.name),
      button("×",() => dialog("删除 Profile？",[el("p","",item.name)],() => send("delete",{id:item.id})),"","删除 "+item.name));
    actions.firstChild.style.color = colors[item.color];
    wrap.append(b,actions); return wrap;
  }));
  const t = target(), hits = snap.byTab[targetId] || [];
  const card = $("status");
  card.replaceChildren(el("b","","当前页生效的 Profile"));
  if (t) {const name = el("div","truncate",t.title || "#" + t.id); name.title = t.title; card.append(name);}
  for (const hit of hits) {
    const item = snap.config.profiles.find(x => x.id === hit.id);
    card.append(el("p","",item.name + " · " + hit.headers + " headers"));
  }
  if (!hits.length) card.append(el("p","",t ? "当前页未启用规则" : "请选择目标标签页"));
}
function renderTarget() {
  if (!full) return;
  const selector = el("select"); selector.setAttribute("aria-label","目标标签页");
  selector.add(new Option("选择网页标签页",""));
  for (const t of snap.tabs.filter(isPage)) {
    selector.add(new Option((t.title || "Tab") + " · #" + t.id,t.id));
  }
  selector.value = target() ? String(targetId) : "";
  selector.onchange = () => { targetId = selector.value ? Number(selector.value) : null; render(); };
  $("target").replaceChildren(el("b","","目标标签页"),selector);
}
function render() {
  if (!snap) return;
  updates.painted();
  if (!current()) selected = snap.config.profiles[0]?.id || "";
  const p = current(), main = $("content");
  $("undo").disabled = !snap.canUndo; $("redo").disabled = !snap.canRedo;
  $("global").disabled = false; $("global").className = snap.config.paused ? "" : "live";
  $("global").textContent = snap.config.paused ? "▶ 全局已暂停" : "Ⅱ 全局运行中";
  document.body.classList.toggle("global-paused",snap.config.paused);
  renderSidebar(p); renderTarget();
  if (!p) { main.replaceChildren(button("+ 新建 Profile",() => profileDialog("new"),"dashed")); return; }
  const top = el("div","title-row");
  const heading = el("h1","",p.name); heading.title = p.name;
  let action;
  const onPage = p.tabScope === "selected" && p.enabled && p.tabIds.includes(targetId);
  if (p.tabScope === "selected") {
    action = button(onPage ? "✓ 当前页已启用（点击停用）" : "▶ 在当前页启用",
      () => enablePage(p,!onPage),onPage ? "page-active" : "primary");
    action.disabled = !isPage(target());
  } else {
    action = button(p.enabled ? "Ⅱ 暂停此 Profile" : "▶ 全局启用此 Profile",
      () => setting("enabled",!p.enabled),p.enabled ? "page-active" : "primary");
  }
  top.append(heading,button("编辑",() => profileDialog("edit")),action);
  const tabs = el("nav","tabs"); tabs.setAttribute("aria-label","Profile 设置");
  for (const [key,name] of Object.entries(titles)) {
    const n = key === "filters" ? p.tabIds.length+p.requestDomains.length+p.excludedRequestDomains.length+p.initiatorDomains.length+Number(!!p.urlPattern)+Number(!!p.resourceTypes.length)+Number(!!p.requestMethods.length) : p[key].length;
    const b = button(name,() => {section = key; render();},key === section ? "active" : "");
    b.append(el("span","count",String(n))); tabs.append(b);
  }
  const panel = el("section","panel");
  if (section === "filters") renderFilters(panel,p); else renderHeaders(panel,p);
  const banner = el("div","status-banner"); banner.setAttribute("role","status");
  if (snap.errors && Object.hasOwn(snap.errors,p.id)) banner.append(el("span","","此 Profile 已跳过：" + snap.errors[p.id]));
  if (snap.config.paused) banner.append(el("span","","全局已暂停，恢复后规则才会生效。"),
    button("恢复全局",() => send("global",{value:false})));
  if (p.tabScope === "selected") {
    const other = targets(p,snap.tabs).filter(id => id !== targetId).length;
    if (other) banner.append(el("span","","已在其他 " + other + " 个标签页启用"));
  }
  if (!snap.config.paused && !Object.hasOwn(snap.errors ?? {},p.id) && (onPage || (p.tabScope === "all" && p.enabled)) &&
      !snap.byTab[targetId]?.some(hit => hit.id === p.id)) {
    banner.append(el("span","","当前页暂无匹配规则，请检查 Header 行和域名过滤条件。"));
  }
  main.replaceChildren(top,tabs,...(banner.childNodes.length ? [banner] : []),panel);
}
function renderHeaders(panel,p) {
  const side = section, rows = p[side], req = side === "requestHeaders";
  const head = el("div","section-head");
  head.append(el("h2","",titles[side]),el("span","pill",rows.filter(r => compileHeader(r,side)).length+" enabled"));
  panel.append(head,el("p","sub",req ? "Modify headers before requests leave your browser." : "Modify headers before responses reach your browser."));
  const labels = el("div","grid-row labels");
  for (const text of ["","NAME","VALUE","COMMENT","OPERATION",""]) labels.append(el("span","",text));
  panel.append(labels);
  for (const r of rows.filter(r => includes(p.name) || includes(r.name) || includes(r.value) || includes(r.comment))) {
    const line = el("div","grid-row");
    const update = (key,value,editSession) => send("row",{id:p.id,side,row:r.id,key,value,editSession});
    line.append(toggle("启用 Header",r.enabled,() => update("enabled",!r.enabled)));
    const op = el("select"); op.setAttribute("aria-label","Operation");
    for (const kind of ["set","append","remove"]) op.add(new Option(kind[0].toUpperCase()+kind.slice(1),kind));
    function updateOperation(name) {
      const blocked = req && !canAppend(name);
      op.options[1].disabled = blocked;
      op.title = blocked ? "此请求头不支持 Append，将使用 Set" : "Operation";
      op.value = blocked && r.operation === "append" ? "set" : r.operation;
    }
    updateOperation(r.name);
    for (const key of ["name","value","comment"]) {
      const input = el("input"); input.value = r[key]; input.spellcheck = false;
      input.setAttribute("aria-label",key === "name" ? "Header name" : key === "comment" ? "Comment" : "Header value");
      if (key === "name") {
        input.setAttribute("list","header-names");
        input.onpaste = e => {
          const text = e.clipboardData?.getData("text/plain") || "";
          if (input.value || !/[:\n]|(?:^|\s)(?:-H|--header)/.test(text)) return;
          e.preventDefault();
          try { parseHeaders(text); } catch (error) { notice(error.message); return; }
          input.blur(); send("paste",{id:p.id,side,row:r.id,text});
        };
      }
      input.placeholder = key === "name" ? "Header name" : key === "comment" ? "备注" : "Value";
      input.disabled = key === "value" && r.operation === "remove";
      let editSession;
      input.onfocus = () => { editSession = crypto.randomUUID(); };
      input.onblur = () => { editSession = undefined; };
      input.oninput = () => {
        const valid = key === "name" ? (!input.value || validName(input.value)) : key === "comment" || validValue(input.value);
        input.setCustomValidity(valid ? "" : "Header 包含非法字符");
        if (!valid) { input.reportValidity(); return; }
        if (key === "name") updateOperation(input.value);
        editSession ||= crypto.randomUUID();
        update(key,input.value,editSession);
      };
      line.append(input);
    }
    op.onchange = () => update("operation",op.value);
    const controls = el("div","row-controls");
    controls.append(...moveButtons(rows,r,delta => send("moveRow",{side,row:r.id,delta})," Header"),
      button("×",() => send("removeRow",{side,row:r.id}),"","删除 Header"));
    line.append(op,controls); panel.append(line);
  }
  const actions = el("div","row-actions");
  actions.append(button("+ Add header",() => send("addRow",{side}),"dashed"));
  actions.append(button("批量粘贴",() => {
    const input = el("textarea"); input.rows = 7; input.required = true;
    input.placeholder = "Cache-Control: no-cache"; input.setAttribute("aria-label","Raw HTTP 或 cURL");
    dialog("批量粘贴",[el("p","sub","粘贴每行一个 Header，或带 -H / --header 的 cURL 命令。"),input],
      () => send("paste",{id:p.id,side,text:input.value}));
  },"text-btn"));
  const presets = el("select","preset"); presets.setAttribute("aria-label","常用预设");
  presets.add(new Option("+ 常用预设",""));
  for (const [key,label] of req ? [["cache","禁用缓存 (No-Cache)"],["id","随机请求 ID"]] : [["cors","允许跨域 (CORS *)"]]) {
    presets.add(new Option(label,key));
  }
  presets.onchange = () => {
    const preset = presets.value; presets.value = "";
    if (preset) send("preset",{side,preset});
  };
  actions.append(presets); panel.append(actions);
}
function chip(text,remove) {
  const c = el("span","chip"); c.title = text;
  c.append(el("span","truncate",text),button("×",remove,"","移除 "+text)); return c;
}
function renderFilters(panel,p) {
  panel.append(el("h2","","Target exactly where headers run"));
  const scope = el("div","scope");
  for (const [key,name] of [["selected","按标签页独立启用（推荐）"],["all","全局所有标签页"]]) {
    scope.append(button(name,() => setting("tabScope",key),p.tabScope === key ? "active" : ""));
  }
  const cards = el("div","cards");
  function card(title) { const node = el("section","card"); node.append(el("h3","",title)); cards.append(node); return node; }
  const tc = card("已启用标签页（Tabs）"), list = el("div","chips");
  tc.classList.toggle("tabs-card",true);
  for (const id of p.tabIds) {
    const t = snap.tabs.find(t => t.id === id);
    list.append(chip((t?.title || "Tab")+" #"+id,() => send("tab",{id:p.id,tabId:id,enabled:false})));
  }
  const inherit = el("label"), cb = el("input");
  cb.type = "checkbox"; cb.checked = p.inheritChildTabs;
  cb.onchange = () => setting("inheritChildTabs",cb.checked);
  inherit.append(cb,el("span","","自动继承新开子标签页"));
  const add = button("+ 添加当前页",() => enablePage(p,true),"text-btn");
  add.disabled = p.tabScope !== "selected" || !isPage(target());
  tc.append(list,add,inherit);
  for (const [key,title,label] of [["requestDomains","目标接口域名（Request domains）","Use current domain"],["excludedRequestDomains","排除目标域名（Exclude domains）","Use current domain"],["initiatorDomains","页面来源域名（Main tab domains）","Use current tab domain"]]) {
    const c = card(title), list = el("div","chips");
    const change = (value,add) => send("domain",{key,value,add});
    for (const d of p[key].filter(d => includes(p.name) || includes(d))) list.append(chip(d,() => change(d,false)));
    const input = el("input"); input.placeholder = "域名 + Enter"; input.setAttribute("aria-label",title);
    input.onkeydown = e => { if (e.key === "Enter" && !e.isComposing) {
      if (!domainOf(input.value)) return notice("请输入有效域名");
      const value = input.value; input.value = ""; input.blur(); change(value,true);
    }};
    c.append(list,input,button(label,() => withTarget(t => {
      if (!/^https?:\/\//i.test(t.url || "")) return notice("当前页没有可用的 HTTP 域名");
      change(t.url,true);
    }),"text-btn"));
  }
  const patternCard = card("URL 路径匹配");
  const mode = el("select"); mode.setAttribute("aria-label","匹配模式");
  mode.add(new Option("通配符 (Wildcard)","wildcard")); mode.add(new Option("正则表达式 (Regex)","regex"));
  const draft = patternDrafts.get(p.id);
  mode.value = draft?.mode ?? p.urlMode;
  const pattern = el("input"); pattern.value = draft?.value ?? p.urlPattern;
  const keepDraft = () => patternDrafts.set(p.id,{mode:mode.value,value:pattern.value});
  mode.onchange = keepDraft; pattern.oninput = keepDraft;
  pattern.setAttribute("aria-label","URL 匹配规则"); pattern.placeholder = "*/api/v1/*"; pattern.spellcheck = false;
  const save = async () => {
    try { validatePattern(mode.value,pattern.value); } catch (error) { notice(error.message); return; }
    const savedDraft = patternDrafts.get(p.id);
    if (await send("pattern",{id:p.id,mode:mode.value,value:pattern.value}) && patternDrafts.get(p.id) === savedDraft) patternDrafts.delete(p.id);
  };
  pattern.onkeydown = event => { if (event.key === "Enter" && !event.isComposing) save(); };
  patternCard.append(mode,pattern,button("保存 URL 规则",save,"text-btn"));
  function filterChoices(title,key,allowed,presets) {
    const c = card(title), pills = el("div","scope"), options = el("div","check-grid");
    c.classList.toggle("tabs-card",true);
    for (const [label,values] of presets) {
      const active = values.length === p[key].length && values.every(v => p[key].includes(v));
      pills.append(button(label,() => setting(key,values),active ? "active" : ""));
    }
    const details = el("details"), summary = el("summary","","自定义");
    details.open = p[key].length > 0 && !presets.some(([,vs]) => vs.length === p[key].length && vs.every(v => p[key].includes(v)));
    const inputs = [];
    for (const value of allowed) {
      const label = el("label"), cb = el("input"); cb.type = "checkbox"; cb.checked = p[key].includes(value);
      inputs.push([value,cb]);
      cb.onchange = () => setting(key,inputs.filter(([,node]) => node.checked).map(([v]) => v));
      label.append(cb,el("span","",key === "requestMethods" ? value.toUpperCase() : value)); options.append(label);
    }
    details.append(summary,options); c.append(pills,details);
  }
  filterChoices("请求类型（Resource types）","resourceTypes",resourceTypes,[
    ["全部",[]],["仅接口 (XHR/Fetch)",["xmlhttprequest"]],["仅页面文档",["main_frame","sub_frame"]]
  ]);
  filterChoices("HTTP 方法","requestMethods",requestMethods,[["全部",[]]]);
  panel.append(scope,cards);
}

async function start() {
  const [prefs,tabs] = await Promise.all([chrome.storage.local.get("theme"),chrome.tabs.query({active:true,currentWindow:true})]);
  theme(prefs.theme || "light");
  targetId = full ? (params.has("tab") ? Number(params.get("tab")) : null) : tabs[0]?.id;
  function connect() {
    const port = chrome.runtime.connect({name:"headerscope"});
    port.onMessage.addListener(msg => msg.error ? notice(msg.error) : replaceSnapshot(msg.snapshot));
    port.onDisconnect.addListener(() => { if (chrome.runtime.id) setTimeout(connect,200); });
  }
  connect();
}
start().catch(e => notice(e.message));

