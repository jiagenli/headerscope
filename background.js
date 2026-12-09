import {compileRules,pageMatches} from "./core/rules-compiler.js";
import {colors,history,commit,step,edit,prune,resetForNewSession,normalize,normalizeBook,importConfig,groupAvailable,groupHintOf} from "./core/state.js";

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

const isPage = tab => /^(https?|wss?):\/\//i.test(tab?.url || "");
// A hint names exactly one live group, or nothing: two groups with the same title and colour prove nothing.
function hintedGroup(hint, tabs, groups) {
  if (!hint?.title) return null;
  const matches = groups.filter(g => g.title.trim() === hint.title && g.color === hint.color);
  return matches.length === 1 && tabs.some(t => t.groupId === matches[0].id) ? matches[0] : null;
}
function restoreGroups(config, ids, tabs, groups) {
  const remaining = [];
  for (const id of ids) {
    const p = config.profiles.find(item => item.id === id);
    if (!p || p.tabScope !== "group" || p.enabled || p.groupId !== null || !p.groupHint) continue;
    const group = hintedGroup(p.groupHint,tabs,groups);
    if (group) { p.groupId = group.id; p.groupHint = groupHintOf(group); p.enabled = true; }
    else remaining.push(id);
  }
  return remaining;
}
// Pure read. The caller commits book, epoch and pendingRestore together.
async function loadBook(tabs = [], groups = [], {restore = true} = {}) {
  const [stored, {epoch:live}] = await Promise.all([local.get(["epoch","book","pendingRestore"]), session.get("epoch")]);
  const storedPending = Array.isArray(stored.pendingRestore) ? stored.pendingRestore : [];
  const base = {liveEpoch:live, storedEpoch:stored.epoch, storedPending};
  if (stored.book && live && stored.epoch === live) {
    const book = normalizeBook(stored.book);
    const migrated = stable(book) !== stable(stored.book);
    const pending = restore && storedPending.length ? restoreGroups(book.current,storedPending,tabs,groups) : storedPending;
    return {...base,book,epoch:live,pending,migrated};
  }
  const wanted = stored.book ? normalize(stored.book.current).profiles
    .filter(p => p.tabScope === "group" && p.enabled && p.groupHint).map(p => p.id) : [];
  const fresh = stored.book ? resetForNewSession(stored.book.current) : undefined;
  const pending = restore && fresh ? restoreGroups(fresh,wanted,tabs,groups) : wanted;
  return {...base,book:history(fresh),epoch:live || crypto.randomUUID(),pending,migrated:false};
}
async function saveBook(book, epoch, pendingRestore) {
  for (;;) {
    try { await local.set({book,epoch,pendingRestore}); return; }
    catch (error) {
      if (!/quota/i.test(error?.message ?? "") || !(book.past.length || book.future.length)) throw error;
      book.past = book.past.slice(Math.ceil(book.past.length / 2));
      book.future = book.future.slice(Math.ceil(book.future.length / 2));
    }
  }
}
function remainingRestores(pending, msg) {
  if (msg.type === "import") return [];
  const touched = msg.type === "delete" || msg.type === "setting" && ["enabled","groupId","tabScope"].includes(msg.key);
  return touched ? pending.filter(id => id !== msg.id) : pending;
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
function assertRuleLimits(rules) {
  const limit = api.MAX_NUMBER_OF_SESSION_RULES ?? api.MAX_NUMBER_OF_DYNAMIC_AND_SESSION_RULES;
  if (rules.length > limit) throw new Error("启用的 Header 超出浏览器会话规则上限 " + limit);
  const regexRules = rules.filter(rule => rule.condition.regexFilter);
  if (regexRules.length > (api.MAX_NUMBER_OF_REGEX_RULES ?? 1000)) throw Error("正则规则超出浏览器上限");
}
async function syncRules(entries) {
  const old = await api.getSessionRules();
  const rules = entries.map(e => e.rule);
  assertRuleLimits(rules);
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
    globalHits = isPage(activeTab)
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
// Enabling a group-scoped profile has one decision point. The target page wins, and only a
// restart hint may reconnect a group the user did not point at.
async function resolveEnable(msg, p, tabs, groups) {
  let target = null;
  if (msg.tabId === undefined) {
    let [activeTab] = await chrome.tabs.query({active:true,lastFocusedWindow:true});
    if (!activeTab) [activeTab] = await chrome.tabs.query({active:true});
    target = tabs.find(t => t.id === activeTab?.id) ?? null;
  } else if (msg.tabId !== null) {
    target = tabs.find(t => t.id === msg.tabId);
    if (!target) throw Error("目标标签页已关闭，请重新选择");
  }
  if (isPage(target)) {
    return groupAvailable(target.groupId,tabs,groups)
      ? {type:"setting",id:p.id,key:"groupId",value:target.groupId}
      : {type:"createGroup",id:p.id,tabId:target.id};
  }
  const group = hintedGroup(p.groupHint,tabs,groups);
  if (group) return {type:"setting",id:p.id,key:"groupId",value:group.id};
  throw Error("请先切到目标网页标签页再启用标签组规则，或改选「全局生效」");
}
// Dry run the rules a new group would install, so a rule error cannot strand a half-made group.
async function precheckGroup(config, p, target, tabs) {
  const probe = Number.MAX_SAFE_INTEGER, trial = structuredClone(config);
  Object.assign(trial.profiles.find(item => item.id === p.id),{groupId:probe,enabled:true});
  const {entries,errors} = await availableRules(trial,tabs.map(t => t.id === target.id ? {...t,groupId:probe} : t));
  if (Object.hasOwn(errors,p.id)) throw Error(errors[p.id]);
  assertRuleLimits(entries.map(e => e.rule));
}
async function restoreTabGroup({tabId, groupId, prevGroupId}) {
  try {
    const [tabs,groups] = await Promise.all([chrome.tabs.query({}),chrome.tabGroups.query({})]);
    if (tabs.find(t => t.id === tabId)?.groupId !== groupId) return;
    if (prevGroupId >= 0 && groups.some(g => g.id === prevGroupId)) await chrome.tabs.group({tabIds:[tabId],groupId:prevGroupId});
    else await chrome.tabs.ungroup([tabId]);
  } catch (error) { console.error(error); }
}
async function observe(signature, tabs, event) {
  const saved = (await session.get("observations")).observations;
  const hits = saved?.signature === signature ? structuredClone(saved.hits) : {};
  for (const key of Object.keys(hits)) {
    if (!tabs.some(t => t.id === +key) || event.clearTab === +key) delete hits[key];
  }
  if (saved?.signature !== signature || stable(saved.hits) !== stable(hits)) await session.set({observations:{signature,hits}});
  return hits;
}
// The command is already committed here. A failure to paint must never turn it into a failed reply.
async function present({book, tabs, groups, entries, errors, changed, event}) {
  const hash = await crypto.subtle.digest("SHA-256",new TextEncoder().encode(stable(entries)));
  const signature = Array.from(new Uint8Array(hash),byte => byte.toString(16).padStart(2,"0")).join("");
  let hits = {};
  try { hits = await observe(signature,tabs,event); } catch (error) { console.error(error); }
  const snapshot = {config:book.current,tabs,groups,errors,canUndo:!!book.past.length,canRedo:!!book.future.length,
    active:[...new Set(entries.map(e => e.profileId))], byTab:{}};
  for (const t of tabs) snapshot.byTab[t.id] = summary(entries,hits[t.id],t);
  try {
    await Promise.all(tabs.map(async t => {
      if (!view?.painted || changed || event.clearTab === t.id || stable(view.snapshot.byTab[t.id]) !== stable(snapshot.byTab[t.id])) {
        await badge(t.id,snapshot.byTab[t.id],book.current);
      }
    }));
    await syncToolbar(snapshot,entries);
    view = {snapshot,entries,signature,hits,painted:true};
  } catch (error) {
    console.error(error);
    view = {snapshot,entries,signature,hits,painted:false};
  }
  broadcast({snapshot});
  return snapshot;
}
async function run(msg = {type:"read"}, event = {}, warnings = []) {
  let {tabs,groups} = await inventory();
  const loaded = await loadBook(tabs,groups);
  let {book,epoch,pending} = loaded;
  const before = stable(book);
  let moved = null, entries, errors, changed;
  try {
    if (msg.type === "setting" && msg.key === "enabled" && msg.value) {
      const p = book.current.profiles.find(item => item.id === msg.id);
      if (p?.tabScope === "group" && !groupAvailable(p.groupId,tabs,groups)) msg = await resolveEnable(msg,p,tabs,groups);
    }
    if (msg.type === "createGroup") {
      const p = book.current.profiles.find(p => p.id === msg.id), target = tabs.find(t => t.id === msg.tabId);
      if (!p || p.tabScope !== "group") throw Error("请先选择跟随标签组");
      if (!isPage(target)) throw Error("请选择可用的 HTTP 标签页");
      await precheckGroup(book.current,p,target,tabs);
      const groupId = await chrome.tabs.group(target.windowId !== undefined ? {tabIds:[target.id],createProperties:{windowId:target.windowId}} : {tabIds:[target.id]});
      moved = {tabId:target.id,groupId,prevGroupId:target.groupId ?? -1};
      await chrome.tabGroups.update(groupId,{title:p.name,color:p.color});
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
      pending = remainingRestores(pending,msg);
    }
    for (const config of [...book.past,book.current,...book.future]) prune(config,tabs,groups);
    ({entries,errors} = await availableRules(book.current,tabs));
    if ((msg.type === "setting" && (msg.key === "enabled" && msg.value || msg.key === "groupId" && msg.value !== null))
        && Object.hasOwn(errors,msg.id)) throw Error(errors[msg.id]);
    await syncRules(entries);
    changed = before !== stable(book);
    if (changed || loaded.storedEpoch !== epoch || loaded.migrated || stable(pending) !== stable(loaded.storedPending)) {
      try {
        if (loaded.liveEpoch !== epoch) await session.set({epoch});
        await saveBook(book,epoch,pending);
      } catch (error) {
        try {
          const committed = await loadBook(tabs,groups,{restore:false});
          await syncRules((await availableRules(committed.book.current,tabs)).entries);
        } catch (rollbackError) { console.error(rollbackError); }
        throw error;
      }
    }
  } catch (error) {
    if (moved) await restoreTabGroup(moved);
    throw error;
  }
  return present({book,tabs,groups,entries,errors,changed,event});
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
      if (isPage(tab)) request.initiator = new URL(tab.url).origin;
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
  const seenSignature = view?.signature;
  enqueue(async () => {
    if (!view) await run();
    if (seenSignature && view.signature !== seenSignature) return;
    if (!observable(view,tabId,ruleId)) return;
    const tab = view.snapshot.tabs.find(t => t.id === tabId);
    if (!tab) return;
    const hits = {...view.hits,[tabId]:[...(view.hits[tabId] || []),ruleId]};
    await session.set({observations:{signature:view.signature,hits}});
    view.hits = hits;
    const matches = summary(view.entries,hits[tabId],tab);
    view.snapshot.byTab[tabId] = matches;
    await badge(tabId,matches,view.snapshot.config);
    await syncToolbar(view.snapshot,view.entries);
    broadcast({snapshot:view.snapshot});
  }).catch(e => console.error(e));
});
