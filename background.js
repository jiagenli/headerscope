import {compileRules,pageMatches} from "./core/rules-compiler.js";
import {colors,history,commit,step,edit,prune,inherit,portable,normalizeBook,importConfig} from "./core/state.js";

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
  const tabs = await chrome.tabs.query({});
  return tabs.map(({id,title,url}) => ({id,title,url}));
}

async function loadBook() {
  const [{epoch:old,book}, {epoch:live}] = await Promise.all([local.get(["epoch","book"]),session.get("epoch")]);
  if (book && live && old === live) {
    const normalized = normalizeBook(book);
    return {book:normalized,epoch:live,migrated:stable(normalized) !== stable(book)};
  }
  const epoch = live || crypto.randomUUID();
  if (!live) await session.set({epoch});
  return {book:history(book ? portable(book.current) : undefined),epoch};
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
  const result = new Map();
  for (const entry of matches) {
    if (!result.has(entry.profileId)) result.set(entry.profileId,{id:entry.profileId,headers:0});
    result.get(entry.profileId).headers++;
  }
  return [...result.values()];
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
  let {book,epoch,migrated} = await loadBook();
  const before = stable(book);
  const tabs = await inventory();
  if (["undo","redo"].includes(msg.type)) book = step(book,msg.type);
  else if (msg.type !== "read") {
    const coalesceKey = msg.type === "row" && ["name","value","comment"].includes(msg.key) &&
      typeof msg.editSession === "string" && msg.editSession.length > 0
      ? JSON.stringify([msg.id,msg.side,msg.row,msg.key,msg.editSession]) : null;
    const next = msg.type === "import" ? await prepareImport(msg.json,warnings) : edit(book.current,msg,tabs);
    if (msg.type === "pattern" && msg.mode === "regex" && msg.value) await requireRegex(msg.value);
    book = commit(book,next,coalesceKey);
  }
  if (event.child) {
    for (const config of [...book.past,book.current,...book.future]) inherit(config,tabs,event.child);
  }
  for (const config of [...book.past,book.current,...book.future]) prune(config,tabs);
  const {entries,errors} = await availableRules(book.current,tabs);
  if ((msg.type === "tab" && msg.enabled || msg.type === "setting" && msg.key === "enabled" && msg.value)
      && Object.hasOwn(errors,msg.id)) throw Error(errors[msg.id]);
  await syncRules(entries);
  const {epoch:saved} = await local.get("epoch");
  const changed = before !== stable(book);
  if (changed || saved !== epoch || migrated) {
    try { await local.set({book,epoch}); }
    catch (e) {
      const stored = await loadBook();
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
  const snapshot = {config:book.current,tabs,errors,canUndo:!!book.past.length,canRedo:!!book.future.length,
    active:[...new Set(entries.map(e => e.profileId))], byTab:{}};
  // New tabs inherit an inactive default until their own rules have been evaluated.
  if (!view || view.snapshot.config.paused !== book.current.paused) await badge(undefined,[],book.current);
  await Promise.all(tabs.map(async t => {
    const matches = summary(entries,hits[t.id],t);
    snapshot.byTab[t.id] = matches;
    if (!view || stable(view.snapshot.byTab[t.id]) !== stable(matches) ||
        changed) await badge(t.id,matches,book.current);
  }));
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
chrome.tabs.onCreated.addListener(t => refresh({child:{tabId:t.id,openerTabId:t.openerTabId}}));
chrome.webNavigation.onCreatedNavigationTarget.addListener(d => refresh({child:d}));
chrome.tabs.onUpdated.addListener((id,c) => {
  if ("url" in c || c.status === "loading") refresh({clearTab:id});
  else if ("title" in c) refresh();
});
chrome.tabs.onRemoved.addListener(() => refresh());
chrome.tabs.onReplaced.addListener(() => refresh());
for (const event of [chrome.tabs.onAttached,chrome.tabs.onDetached,chrome.runtime.onStartup,chrome.runtime.onInstalled]) {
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
    broadcast({snapshot:view.snapshot});
  }).catch(e => console.error(e));
});

