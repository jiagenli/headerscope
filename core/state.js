import {domainOf, validName, validValue} from "./rules-compiler.js";

import {choices,domainKeys,requestMethods,resourceTypes,validatePattern} from "./filters.js";
import {parseHeaders,presetRows} from "./paste.js";
import {splitValueComment} from "./header-value.js";

export const colors = {
  blue:"#2563eb", orange:"#fa684a", purple:"#8065d8", green:"#17a589", pink:"#d660a0", yellow:"#e3b22e"
};
export const sides = ["requestHeaders","responseHeaders"];
const badgeText = value => Array.from(String(value ?? "").trim()).slice(0,4).join("");
const copy = value => structuredClone(value);
export function header(name = "", value = "", operation = "set") {
  return {id:crypto.randomUUID(), enabled:true, name, value, comment:"", operation};
}
export function profile(name, color = "blue") {
  return {id:crypto.randomUUID(), name, color, badge:"", enabled:false, tabScope:"all",
    groupId:null, groupHint:null, requestDomains:[], excludedRequestDomains:[], initiatorDomains:[],
    urlMode:"wildcard", urlPattern:"", resourceTypes:[], requestMethods:[],
    requestHeaders:[], responseHeaders:[]};
}
export function defaults() {
  const development = profile("Development");
  development.requestHeaders.push(header("X-Environment", "dev"));
  const cors = profile("CORS Testing","green");
  cors.responseHeaders.push(header("Access-Control-Allow-Origin", "*"));
  return {paused:false, profiles:[development,cors]};
}

// A group's title and colour are the only evidence that survives a browser restart.
// Untitled groups cannot be told apart across sessions, so they leave no hint.
export function groupHintOf(group) {
  const title = typeof group?.title === "string" ? group.title.trim() : "";
  return title && typeof group.color === "string" && group.color ? {title, color:group.color} : null;
}

// Select known fields so older stored settings cannot restore removed features.
export function normalize(config) {
  return {paused:config.paused === true, profiles:config.profiles.map(src => {
    const p = profile(src.name, Object.hasOwn(colors,src.color) ? src.color : "blue");
    p.id = src.id;
    p.badge = badgeText(src.badge);
    p.urlPattern = src.urlPattern ?? ""; p.urlMode = src.urlMode ?? "wildcard";
    p.requestMethods = src.requestMethods ?? []; p.resourceTypes = src.resourceTypes ?? [];
    p.tabScope = src.tabScope === "all" ? "all" : "group";
    p.enabled = src.enabled === true;
    p.groupId = ["all","group"].includes(src.tabScope) && Number.isInteger(src.groupId) && src.groupId >= 0 ? src.groupId : null;
    if (p.tabScope === "group" && p.groupId === null) p.enabled = false;
    p.groupHint = groupHintOf(src.groupHint);
    for (const key of domainKeys) p[key] = [...(src[key] || [])];
    for (const key of sides) p[key] = (src[key] || []).map(row => ({
      id:row.id, enabled:row.enabled !== false, name:row.name ?? "", value:row.value ?? "", comment:row.comment ?? "", operation:row.operation ?? "set"
    }));
    return p;
  })};
}
export function normalizeBook(book) {
  return {past:(book.past || []).map(normalize), current:normalize(book.current),
    future:(book.future || []).map(normalize), coalesceKey:book.coalesceKey ?? null};
}

function check(ok, message) { if (!ok) throw new Error(message); }
function checkIds(rows) {
  check(rows.every(r => r && typeof r.id === "string" && r.id.length > 0) &&
    new Set(rows.map(r => r.id)).size === rows.length, "配置 ID 为空或重复");
}
export function portable(config) {
  const data = normalize(config);
  for (const p of data.profiles) {
    p.groupId = null;
    p.groupHint = null;
    if (p.tabScope === "group") p.enabled = false;
  }
  return data;
}
// A new browser session invalidates every group ID. Only profiles that were
// enabled on a group keep their hint, so the worker can offer to reconnect them.
export function resetForNewSession(config) {
  const data = normalize(config);
  for (const p of data.profiles) {
    const reconnect = p.tabScope === "group" && p.enabled;
    p.groupId = null;
    if (!reconnect) p.groupHint = null;
    if (p.tabScope === "group") p.enabled = false;
  }
  return data;
}
export function exportConfig(config) {
  return JSON.stringify({version:3, config:portable(config)}, null, 2);
}
function modProfile(src, index, warnings, rejected, candidates) {
  const name = typeof src.title === "string" && src.title.trim() || "Profile " + (index+1);
  const p = profile(name);
  p.badge = badgeText(src.shortTitle);
  const warn = message => warnings.push(name + " · " + message);
  for (const [source,side] of [["headers","requestHeaders"],["respHeaders","responseHeaders"]]) {
    if (src[source] != null && !Array.isArray(src[source])) warn(source + " 格式无效，已跳过");
    for (const item of Array.isArray(src[source]) ? src[source] : []) {
      const name = typeof item?.name === "string" ? item.name.trim() : "";
      if (!validName(name)) { warn("已跳过非法 Header 名称"); continue; }
      const value = String(item.value ?? "").replace(/[\x00-\x08\x0a-\x1f\x7f]/g,"");
      p[side].push({...header(name,value),enabled:item.enabled !== false,
        comment:typeof item.comment === "string" ? item.comment : "",operation:item.appendMode ? "append" : "set"});
    }
  }
  for (const key of ["urlFilters","filters"]) {
    if (src[key] != null && !Array.isArray(src[key])) warn(key + " 格式无效，已跳过");
    for (const f of Array.isArray(src[key]) ? src[key] : []) {
      if (f?.enabled === false) continue;
      const pattern = f?.urlRegex ?? f?.urlPattern;
      try {
        if (!pattern) throw Error("无法识别 URL 条件");
        validatePattern("regex",pattern);
        candidates?.add(pattern);
        if (rejected.has(pattern)) throw Error("浏览器 RE2 不支持");
        if (p.urlPattern) throw Error("仅保留第一条兼容的 URL 正则");
        p.urlPattern = pattern; p.urlMode = "regex";
      } catch (e) { warn("已跳过过滤项：" + e.message); }
    }
  }
  return p;
}
function isModProfile(data) {
  return data && typeof data === "object" && ["title","headers","respHeaders","shortTitle","urlFilters"].some(k => Object.hasOwn(data,k));
}
export function importConfig(json, {warnings = [], rejected = new Set(), candidates} = {}) {
  const data = JSON.parse(json);
  if (Array.isArray(data) || (isModProfile(data) && !Object.hasOwn(data,"config"))) {
    const items = Array.isArray(data) ? data : [data];
    check(items.some(isModProfile),"未找到 ModHeader Profile");
    const profiles = [];
    items.forEach((src,i) => {
      if (isModProfile(src)) profiles.push(modProfile(src,i,warnings,rejected,candidates));
      else warnings.push("已跳过无法识别的 Profile #" + (i+1));
    });
    return {paused:false,profiles};
  }
  const {version,config} = data ?? {};
  check([1,2,3].includes(version) && typeof config?.paused === "boolean" && Array.isArray(config.profiles), "配置格式或版本无效");
  checkIds(config.profiles);
  const profiles = config.profiles.map(src => {
    check(typeof src.name === "string" && src.name.trim() && Object.hasOwn(colors,src.color) &&
      ["all","group","selected"].includes(src.tabScope) && typeof src.enabled === "boolean", "Profile 名称、颜色、开关或作用域无效");
    check(src.groupId == null || Number.isInteger(src.groupId) && src.groupId >= -1,"标签组 ID 无效");
    const p = profile(src.name.trim(),src.color);
    p.id = src.id; p.tabScope = src.tabScope === "all" ? "all" : "group";
    p.enabled = p.tabScope === "all" && src.enabled;
    p.badge = badgeText(src.badge);
    p.urlMode = src.urlMode ?? "wildcard"; p.urlPattern = src.urlPattern ?? "";
    validatePattern(p.urlMode,p.urlPattern);
    p.resourceTypes = choices(src.resourceTypes ?? [],resourceTypes);
    p.requestMethods = choices(src.requestMethods ?? [],requestMethods);
    for (const key of domainKeys) {
      if (key === "excludedRequestDomains" && src[key] === undefined) continue;
      check(Array.isArray(src[key]) && src[key].every(s => typeof s === "string" && domainOf(s)), "域名无效");
      p[key] = [...new Set(src[key].map(domainOf))];
    }
    for (const key of sides) {
      check(Array.isArray(src[key]), "缺少 Header 列表");
      checkIds(src[key]);
      p[key] = src[key].map(({id,enabled,name,value,comment = "",operation}) => {
        check(typeof enabled === "boolean" && typeof name === "string" && (!name || validName(name)) &&
          typeof value === "string" && validValue(value) && ["set","append","remove"].includes(operation), "Header 配置无效");
        check(typeof comment === "string","Header 备注格式无效");
        return {id,enabled,name,value,comment,operation};
      });
    }
    return p;
  });
  return {paused:config.paused, profiles};
}

export function history(current = defaults()) { return {past:[],current,future:[]}; }
export function commit(book, next, coalesceKey = null) {
  if (JSON.stringify(book.current) === JSON.stringify(next)) {
    return {...book,coalesceKey:coalesceKey === book.coalesceKey ? coalesceKey : null};
  }
  const merge = coalesceKey && coalesceKey === book.coalesceKey && !book.future.length;
  return {past:merge ? book.past : [...book.past,book.current].slice(-40),
    current:next, future:[], coalesceKey};
}
export function step(book, direction) {
  const undo = direction === "undo";
  const from = undo ? "past" : "future", to = undo ? "future" : "past";
  if (!book[from].length) return {...book,coalesceKey:null};
  return {current:book[from].at(-1), [from]:book[from].slice(0,-1),
    [to]:[...book[to],book.current], coalesceKey:null};
}
export function prune(config, tabs, groups) {
  for (const p of config.profiles) {
    if (groupAvailable(p.groupId,tabs,groups)) {
      p.groupHint = groupHintOf(groups.find(g => g.id === p.groupId));
      continue;
    }
    if (p.groupId !== null) p.groupHint = null;
    p.groupId = null;
    if (p.tabScope === "group") p.enabled = false;
  }
}
function bindGroup(p, groupId, groups) {
  p.groupId = groupId;
  p.groupHint = groupId === null ? null : groupHintOf(groups.find(g => g.id === groupId));
}

function move(items, item, delta) {
  check(delta === -1 || delta === 1,"移动方向无效");
  const from = items.indexOf(item), to = from + delta;
  if (to >= 0 && to < items.length) [items[to],items[from]] = [item,items[to]];
}
export function groupAvailable(groupId, tabs, groups) {
  return Number.isInteger(groupId) && groupId >= 0 && groups.some(g => g.id === groupId) && tabs.some(t => t.groupId === groupId);
}
export function edit(config, m, tabs, groups = []) {
  if (m.type === "import") return importConfig(m.json);
  const next = copy(config);
  if (m.type === "global") { next.paused = !!m.value; return next; }
  if (m.type === "create") {
    const p = profile(m.name.trim() || "New profile", m.color || "blue");
    p.enabled = true;
    p.badge = badgeText(m.badge);
    next.profiles.push(p);
    return next;
  }
  const p = next.profiles.find(item => item.id === m.id);
  check(p, "Profile 已删除");
  switch (m.type) {
    case "moveProfile": move(next.profiles,p,m.delta); break;
    case "details":
      check(typeof m.name === "string" && m.name.trim() && Object.hasOwn(colors,m.color),"Profile 名称或颜色无效");
      Object.assign(p,{name:m.name.trim(),color:m.color,badge:badgeText(m.badge)});
      break;
    case "pattern":
      validatePattern(m.mode,m.value);
      p.urlMode = m.mode; p.urlPattern = m.value;
      break;
    case "duplicate": {
      const dup = copy(p);
      Object.assign(dup,{id:crypto.randomUUID(),name:p.name + " 副本",enabled:false,groupId:null,groupHint:null});
      next.profiles.push(dup);
      break;
    }
    case "delete": next.profiles = next.profiles.filter(item => item !== p); break;
    case "setting":
      if (m.key === "name") { check(m.value.trim(), "请输入名称"); p.name = m.value.trim(); }
      else if (m.key === "badge") p.badge = badgeText(m.value);
      else if (m.key === "resourceTypes") p.resourceTypes = choices(m.value,resourceTypes);
      else if (m.key === "requestMethods") p.requestMethods = choices(m.value,requestMethods);
      else if (m.key === "color" && Object.hasOwn(colors,m.value)) p.color = m.value;
      else if (m.key === "tabScope" && ["all","group"].includes(m.value)) {
        if (p.tabScope !== m.value) {
          p.tabScope = m.value;
          if (m.value === "group") {
            const target = tabs.find(t => t.id === m.tabId);
            if (p.groupId === null && /^(https?|wss?):\/\//i.test(target?.url || "") && groupAvailable(target.groupId,tabs,groups)) bindGroup(p,target.groupId,groups);
            if (!groupAvailable(p.groupId,tabs,groups)) p.enabled = false;
          }
        }
      }
      else if (m.key === "enabled") {
        if (m.value && p.tabScope === "group") check(groupAvailable(p.groupId,tabs,groups),"请先选择现存标签组");
        p.enabled = !!m.value;
      }
      else if (m.key === "groupId") {
        check(p.tabScope === "group","请先选择跟随标签组");
        check(m.value === null || groupAvailable(m.value,tabs,groups),"请选择现存标签组");
        bindGroup(p,m.value,groups);
        p.enabled = m.value !== null;
      }
      else throw new Error("未知设置");
      break;
    case "toggleChoice": {
      const allowed = {resourceTypes,requestMethods};
      check(Object.hasOwn(allowed,m.key),"未知过滤类型");
      check(allowed[m.key].includes(m.value) && typeof m.checked === "boolean","过滤选项无效");
      const others = p[m.key].filter(v => v !== m.value);
      p[m.key] = m.checked ? allowed[m.key].filter(v => v === m.value || others.includes(v)) : others;
      break;
    }
    case "domain": {
      check(domainKeys.includes(m.key),"未知域名类型");
      const d = domainOf(m.value);
      check(d,"请输入有效域名");
      if (m.add && !p[m.key].includes(d)) p[m.key].push(d);
      if (!m.add) p[m.key] = p[m.key].filter(s => s !== d);
      break;
    }
    case "paste":
    case "preset": {
      check(sides.includes(m.side),"未知 Header 类型");
      const rows = p[m.side];
      const parsed = m.type === "paste" ? parseHeaders(m.text) : presetRows(m.side,m.preset);
      const insert = parsed.map(({name,value,operation}) => header(name,value,operation));
      if (m.row) {
        const i = rows.findIndex(r => r.id === m.row);
        check(i >= 0 && !rows[i].name,"目标行已更改");
        insert[0] = {...rows[i],name:insert[0].name,value:insert[0].value,operation:parsed[0].operation ?? rows[i].operation};
        rows.splice(i,1,...insert);
      } else rows.push(...insert);
      break;
    }
    case "moveRow":
    case "addRow":
    case "removeRow":
    case "splitValueComment":
    case "row": {
      check(sides.includes(m.side),"未知 Header 类型");
      const rows = p[m.side];
      if (m.type === "addRow") { rows.push(header()); break; }
      const i = rows.findIndex(r => r.id === m.row);
      check(i >= 0,"Header 已删除");
      if (m.type === "moveRow") { move(rows,rows[i],m.delta); break; }
      if (m.type === "removeRow") { rows.splice(i,1); break; }
      const r = rows[i];
      if (m.type === "splitValueComment") {
        const split = splitValueComment(r.value,r.comment);
        check(split,"没有可拆分的中文备注");
        Object.assign(r,split);
        break;
      }
      if (m.key === "enabled") r.enabled = !!m.value;
      else if (m.key === "operation" && ["set","append","remove"].includes(m.value)) r.operation = m.value;
      else if (m.key === "comment" && typeof m.value === "string") r.comment = m.value;
      else if (m.key === "value" && validValue(m.value)) r.value = m.value;
      else if (m.key === "name" && (!m.value || validName(m.value))) r.name = m.value;
      else throw new Error("Header 名称、值或操作无效");
      break;
    }
    default: throw new Error("未知操作");
  }
  return next;
}

