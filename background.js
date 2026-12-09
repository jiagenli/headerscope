import {compileRules,pageMatches} from "./core/rules-compiler.js";
import {colors,history,commit,step,edit,prune,portable,normalizeBook,importConfig} from "./core/state.js";

const api = chrome.declarativeNetRequest;
const local = chrome.storage.local, session = chrome.storage.session;
const ports = new Set();
let tail = Promise.resolve();
let view;
function enqueue(task) {
  const result = tail.then(task);
  tail = result.catch(() => {});
  return result;
}
function post(port, msg) { try { port.postMessage(msg); } catch { ports.delete(port); } }
function broadcast(msg) { for (const port of ports) post(port,msg); }
const stable = value => JSON.stringify(value, function(_, v) {
  return v && typeof v === "object" && !Array.isArray(v)
    ? Object.fromEntries(Object.keys(v).sort().map(k => [k,v[k]])) : v;
});
async function inventory() {
  const [tabs,groups] = await Promise.all([chrome.tabs.query({}),chrome.tabGroups.query({})]);
  return {tabs:tabs.map(({id,title,url,groupId,windowId}) => ({id,title,url,groupId,windowId})),
    groups:groups.map(({id,title,color,windowId}) => ({id,title,color,windowId}))};
}

function restoreGroups(config, ids, tabs, groups) {
  const remaining = [];
  for (const id of ids) {
    const p = config.profiles.find(item => item.id === id);
    if (!p || p.tabScope !== "group" || p.enabled || p.groupId !== null) continue;
    const title = p.name.trim();
    const matches = title ? groups.filter(g => g.title.trim() === title && g.color === p.color && tabs.some(t => t.groupId === g.id)) : [];
    if (matches.length === 1) { p.groupId = matches[0].id; p.enabled = true; }
    else remaining.push(id);
  }
  return remaining;
}

async function loadBook(tabs = [], groups = []) {
  const [{epoch:old,book}, {epoch:live,pendingRestore = []}] = await Promise.all([
    local.get(["epoch","book"]),
    session.get(["epoch","pendingRestore"])
  ]);
  if (book && live && old === live) {
    const normalized = normalizeBook(book);
    let nextPending = pendingRestore;
    if (pendingRestore.length) {
      nextPending = restoreGroups(normalized.current,pendingRestore,tabs,groups);
      if (nextPending.length !== pendingRestore.length) await session.set({pendingRestore:nextPending});
    }
    return {book:normalized,epoch:live,migrated:stable(normalized) !== stable(book)};
  }
  const epoch = live || crypto.randomUUID();
  const candidates = (book?.current?.profiles || []).filter(p => p.tabScope === "group" && p.enabled).map(p => p.id);
  const fresh = book ? portable(book.current) : undefined;
  const remaining = fresh ? restoreGroups(fresh,candidates,tabs,groups) : [];
  await session.set({epoch,pendingRestore:remaining});
  return {book:history(fresh),epoch};
}
// Only cache successful checks, and bound the cache for long-lived sessions.
const supported = new Set();
async function regexIssue(regex) {
  if (!api.isRegexSupported || supported.has(regex)) return "";
  const result = await api.isRegexSupported({regex,isCaseSensitive:false});
  if (!result.isSupported) return "RE2 不支持此正则（" + (result.reason || "语法或内存限制") + "）";
  if (supported.size >= 256) supported.clear();
  supported.add(regex);
  return "";
}
async function requireRegex(regex) {
  const issue = await regexIssue(regex);
  if (issue) throw Error(issue);
}
async function prepareImport(json,warnings) {
  const candidates = new Set(), rejected = new Set();
  let config = importConfig(json,{warnings,candidates});
  for (const pattern of candidates) if (await regexIssue(pattern)) rejected.add(pattern);
  if (rejected.size) {
    warnings.length = 0;
    config = importConfig(json,{warnings,rejected});
  }
  for (const p of config.profiles) {
    if (p.urlMode === "regex" && p.urlPattern) await requireRegex(p.urlPattern);
  }
  return config;
}
async function availableRules(config,tabs) {
  const compiled = compileRules(config,tabs), issues = new Map(), errors = Object.create(null);
  for (const pattern of new Set(compiled.map(e => e.rule.condition.regexFilter).filter(Boolean))) {
    const issue = await regexIssue(pattern);
    if (issue) issues.set(pattern,issue);
  }
  const entries = compiled.filter(e => {
    const issue = issues.get(e.rule.condition.regexFilter);
    if (issue) errors[e.profileId] = issue;
    return !issue;
  });
  return {entries,errors};
}
async function syncRules(entries) {
  const old = await api.getSessionRules();
  const rules = entries.map(e => e.rule);
  const limit = api.MAX_NUMBER_OF_SESSION_RULES ?? api.MAX_NUMBER_OF_DYNAMIC_AND_SESSION_RULES;
  if (rules.length > limit) throw new Error("启用的 Header 超出浏览器会话规则上限 " + limit);
  const regexRules = rules.filter(rule => rule.condition.regexFilter);
  if (regexRules.length > (api.MAX_NUMBER_OF_REGEX_RULES ?? 1000)) throw Error("正则规则超出浏览器上限");
  if (stable(old.sort((a,b) => a.id-b.id)) === stable(rules)) return;
  await api.updateSessionRules({removeRuleIds:old.map(r => r.id),addRules:rules});
}
function summary(entries, observed, tab) {
  const page = pageMatches(entries,tab);
  const matches = new Set(page);
  for (const entry of entries) if (observed?.includes(entry.rule.id)) matches.add(entry);
  return summarize(matches);
}
function summarize(entries) {
  const result = new Map();
  for (const entry of entries) {
    if (!result.has(entry.profileId)) result.set(entry.profileId,{id:entry.profileId,headers:0});
    result.get(entry.profileId).headers++;
  }
  return [...result.values()];
}
async function syncToolbar(snapshot, entries) {
  let globalHits = [];
  if (!snapshot.config.paused) {
    let [activeTab] = await chrome.tabs.query({active:true,lastFocusedWindow:true});
    if (!activeTab) [activeTab] = await chrome.tabs.query({active:true});
    globalHits = /^(https?|wss?):\/\//i.test(activeTab?.url || "")
      ? snapshot.byTab[activeTab.id] || []
      : summarize(entries.filter(entry => snapshot.config.profiles.some(p => p.id === entry.profileId && p.enabled && p.tabScope === "all")));
  }
  await badge(undefined,globalHits,snapshot.config);
}
async function badge(tabId, hits, config) {
  try {
    const scope = tabId === undefined ? {} : {tabId};
    if (config.paused) hits = [];
    const profiles = hits.map(hit => config.profiles.find(p => p.id === hit.id));
    let text = "", title = config.paused ? "HeaderScope · 全局已暂停" : "HeaderScope · 当前页未启用";
    if (hits.length) {
      text = hits.length > 1 ? String(hits.length) : profiles[0].badge || Array.from(profiles[0].name.trim()).slice(0,2).join("");
      title = "HeaderScope · " + hits.map((hit,i) => profiles[i].name + " (" + hit.headers + " headers)").join("\n");
      await chrome.action.setBadgeBackgroundColor({...scope,color:colors[profiles[0].color]});
    }
    const path = Object.fromEntries([16,32,48,128].map(size => [size,
      chrome.runtime.getURL("icons/icon" + size + (hits.length ? "" : "-off") + ".png")]));
    await chrome.action.setIcon({...scope,path});
    await chrome.action.setBadgeText({...scope,text});
    await chrome.action.setTitle({...scope,title});
  } catch (e) {
    // A tab can disappear between query and painting its badge.
    if (tabId === undefined || !/No tab with id|Invalid tab ID|tab (?:was |is |has been )?closed/i.test(e.message)) throw e;
  }
}
async function run(msg = {type:"read"}, event = {}, warnings = []) {
  let {tabs,groups} = await inventory();
  let {book,epoch,migrated} = await loadBook(tabs,groups);
  const before = stable(book);
  if (msg.type !== "read") await session.set({pendingRestore:[]});
  if (msg.type === "setting" && msg.key === "enabled" && msg.value) {
    const p = book.current.profiles.find(item => item.id === msg.id);
    const liveGroup = p && Number.isInteger(p.groupId) && p.groupId >= 0 && groups.some(g => g.id === p.groupId) && tabs.some(t => t.groupId === p.groupId);
    if (p?.tabScope === "group" && !liveGroup) {
      let target = tabs.find(t => t.id === msg.tabId);
      if (!target) {
        let [activeTab] = await chrome.tabs.query({active:true,lastFocusedWindow:true});
        if (!activeTab) [activeTab] = await chrome.tabs.query({active:true});
        target = tabs.find(t => t.id === activeTab?.id) || activeTab;
      }
      const usable = /^(https?|wss?):\/\//i.test(target?.url || "");
      const targetGrouped = usable && Number.isInteger(target.groupId) && target.groupId >= 0 && groups.some(g => g.id === target.groupId);
      const sameNamed = p.name.trim() ? groups.filter(g => g.title.trim() === p.name.trim() && tabs.some(t => t.groupId === g.id)) : [];
      if (targetGrouped) msg = {type:"setting",id:p.id,key:"groupId",value:target.groupId};
      else if (sameNamed.length === 1) msg = {type:"setting",id:p.id,key:"groupId",value:sameNamed[0].id};
      else if (usable) msg = {type:"createGroup",id:p.id,tabId:target.id};
      else throw Error("请先切到目标网页标签页再启用标签组规则，或改选「全局生效」");
    }
  }
  if (msg.type === "createGroup") {
    const p = book.current.profiles.find(p => p.id === msg.id), target = tabs.find(t => t.id === msg.tabId);
    if (!p || p.tabScope !== "group") throw Error("请先选择跟随标签组");
    if (!/^(https?|wss?):\/\//i.test(target?.url || "")) throw Error("请选择可用的 HTTP 标签页");
    const groupId = await chrome.tabs.group(target.windowId !== undefined ? {tabIds:[target.id],createProperties:{windowId:target.windowId}} : {tabIds:[target.id]});
    try { await chrome.tabGroups.update(groupId,{title:p.name,color:p.color}); }
    catch (error) {
      try { await chrome.tabs.ungroup([target.id]); } catch (cleanupError) { console.error(cleanupError); }
      throw error;
    }
    ({tabs,groups} = await inventory());
    msg = {type:"setting",id:p.id,key:"groupId",value:groupId};
  }
  if (["undo","redo"].includes(msg.type)) book = step(book,msg.type);
  else if (msg.type !== "read") {
    const coalesceKey = msg.type === "row" && ["name","value","comment"].includes(msg.key) &&
      typeof msg.editSession === "string" && msg.editSession.length > 0
      ? JSON.stringify([msg.id,msg.side,msg.row,msg.key,msg.editSession]) : null;
    const next = msg.type === "import" ? await prepareImport(msg.json,warnings) : edit(book.current,msg,tabs,groups);
    if (msg.type === "pattern" && msg.mode === "regex" && msg.value) await requireRegex(msg.value);
    book = commit(book,next,coalesceKey);
  }
  for (const config of [...book.past,book.current,...book.future]) prune(config,tabs,groups);
  const {entries,errors} = await availableRules(book.current,tabs);
  if ((msg.type === "setting" && (msg.key === "enabled" && msg.value || msg.key === "groupId" && msg.value !== null))
      && Object.hasOwn(errors,msg.id)) throw Error(errors[msg.id]);
  await syncRules(entries);
  const {epoch:saved} = await local.get("epoch");
  const changed = before !== stable(book);
  if (changed || saved !== epoch || migrated) {
    try { await local.set({book,epoch}); }
    catch (e) {
      const stored = await loadBook(tabs,groups);
      await syncRules((await availableRules(stored.book.current,tabs)).entries);
      throw e;
    }
  }
  // Only record observed cross-domain matches for the currently installed rules.
  const hash = await crypto.subtle.digest("SHA-256",new TextEncoder().encode(stable(entries)));
  const signature = Array.from(new Uint8Array(hash),byte => byte.toString(16).padStart(2,"0")).join("");
  const savedHits = (await session.get("observations")).observations;
  const hits = savedHits?.signature === signature ? {...savedHits.hits} : {};
  for (const key of Object.keys(hits)) {
    if (!tabs.some(t => t.id === +key) || event.clearTab === +key) delete hits[key];
  }
  if (savedHits?.signature !== signature || stable(savedHits.hits) !== stable(hits)) {
    await session.set({observations:{signature,hits}});
  }
  const snapshot = {config:book.current,tabs,groups,errors,canUndo:!!book.past.length,canRedo:!!book.future.length,
    active:[...new Set(entries.map(e => e.profileId))], byTab:{}};
  await Promise.all(tabs.map(async t => {
    const matches = summary(entries,hits[t.id],t);
    snapshot.byTab[t.id] = matches;
    if (!view || stable(view.snapshot.byTab[t.id]) !== stable(matches) ||
        changed) await badge(t.id,matches,book.current);
  }));
  await syncToolbar(snapshot,entries);
  view = {snapshot,entries,signature,hits};
  broadcast({snapshot});
  return snapshot;
}
function refresh(event) {
  enqueue(() => run(undefined,event)).catch(e => { console.error(e); broadcast({error:e.message}); });
}
chrome.runtime.onConnect.addListener(port => {
  if (port.name !== "headerscope") return;
  ports.add(port);
  port.onDisconnect.addListener(() => ports.delete(port));
  refresh();
});
chrome.runtime.onMessage.addListener((msg,_sender,respond) => {
  enqueue(async () => {
    if (msg.type === "testRequest") {
      if (!view) await run();
      const {url,resourceType:type,method,tabId} = msg;
      const tab = view.snapshot.tabs.find(t => t.id === tabId);
      const request = {url,type,method,tabId:tab?.id ?? -1};
      const initiator = tab?.url ?? url;
      if (/^(https?|wss?):\/\//i.test(initiator)) request.initiator = new URL(initiator).origin;
      let nativeIds = null, nativeError = "";
      try {
        if (api.testMatchOutcome) {
          const result = await api.testMatchOutcome(request);
          nativeIds = result.matchedRules.map(r => r.ruleId);
        }
      } catch (e) { nativeError = e.message; }
      return {entries:view.entries,request,nativeIds,nativeError,
        names:Object.fromEntries(view.snapshot.config.profiles.map(p => [p.id,p.name]))};
    }
    const warnings = [];
    return {snapshot:await run(msg,{},warnings),warnings};
  }).then(respond,e => respond({error:e.message}));
  return true;
});
chrome.tabs.onCreated.addListener(() => refresh());
chrome.tabs.onUpdated.addListener((id,c) => {
  if ("url" in c || "groupId" in c || c.status === "loading") refresh({clearTab:id});
  else if ("title" in c) refresh();
});
chrome.tabs.onRemoved.addListener(() => refresh());
chrome.tabs.onActivated.addListener(() => refresh());
chrome.windows?.onFocusChanged?.addListener(() => refresh());
chrome.tabs.onReplaced.addListener(() => refresh());
for (const event of [chrome.tabs.onAttached,chrome.tabs.onDetached,chrome.runtime.onStartup,chrome.runtime.onInstalled]) {
  event.addListener(() => refresh());
}
for (const event of [chrome.tabGroups.onCreated,chrome.tabGroups.onUpdated,chrome.tabGroups.onRemoved]) {
  event.addListener(() => refresh());
}
function observable(v, tabId, ruleId) {
  const entry = v?.entries.find(e => e.rule.id === ruleId);
  return entry && (entry.rule.condition.requestDomains || entry.rule.condition.excludedRequestDomains || entry.rule.condition.initiatorDomains) &&
    (!entry.rule.condition.tabIds || entry.rule.condition.tabIds.includes(tabId)) && !v.hits[tabId]?.includes(ruleId);
}
api.onRuleMatchedDebug?.addListener(({request,rule}) => {
  const tabId = request.tabId, ruleId = rule.ruleId;
  if (tabId < 0 || (view && !observable(view,tabId,ruleId))) return;
  enqueue(async () => {
    if (!view) await run();
    if (!observable(view,tabId,ruleId)) return;
    const tab = view.snapshot.tabs.find(t => t.id === tabId);
    if (!tab) return;
    (view.hits[tabId] ||= []).push(ruleId);
    await session.set({observations:{signature:view.signature,hits:view.hits}});
    const matches = summary(view.entries,view.hits[tabId],tab);
    view.snapshot.byTab[tabId] = matches;
    await badge(tabId,matches,view.snapshot.config);
    await syncToolbar(view.snapshot,view.entries);
    broadcast({snapshot:view.snapshot});
  }).catch(e => console.error(e));
});

