import assert from "node:assert/strict";
import {defaults,history} from "../../core/state.js";

export function event() {
  const listeners = [];
  return {addListener(fn) { listeners.push(fn); }, emit(...args) { listeners.forEach(fn => fn(...args)); }};
}
function storageArea() {
  const data = {};
  return {data, limit:Infinity, async get(keys) {
    return structuredClone(Object.fromEntries([keys].flat().filter(k => k in data).map(k => [k,data[k]])));
  }, async set(changes) {
    const next = {...data,...structuredClone(changes)};
    if (JSON.stringify(next).length > this.limit) throw Error("Resource::kQuotaBytes quota exceeded");
    Object.assign(data,next);
  }};
}
const domainHit = (host,domains) => domains.some(d => host === d || host.endsWith("." + d));
// Deliberately simpler than core/filters.js so UI tests cross-check two implementations.
function nativeMatch(request,rules) {
  const host = new URL(request.url).hostname;
  const initiator = request.initiator ? new URL(request.initiator).hostname : "";
  return rules.filter(({condition:c}) =>
    (!c.tabIds || c.tabIds.includes(request.tabId)) && c.resourceTypes.includes(request.type) &&
    (!c.requestMethods || c.requestMethods.includes(request.method)) &&
    (!c.requestDomains || domainHit(host,c.requestDomains)) &&
    (!c.excludedRequestDomains || !domainHit(host,c.excludedRequestDomains)) &&
    (!c.initiatorDomains || domainHit(initiator,c.initiatorDomains)) &&
    (!c.regexFilter || new RegExp(c.regexFilter,"i").test(request.url))).map(r => r.id);
}

// In-memory chrome.* used by every test that boots the real background.js.
// Failure hooks (api.refuse, refuseGrouping, refuseGroupUpdate, storage.local.limit,
// declarativeNetRequest.testMatchOutcome) stay public so tests can inject faults.
export function createFakeChrome({groupMode = true, tabs, groups, epoch} = {}) {
  tabs ??= [{id:1,url:"https://app.test/",title:"同名页面",groupId:10,active:true,windowId:1},
    {id:2,url:"https://app.test/",title:"同名页面",groupId:20,active:false,windowId:1}];
  groups ??= [{id:10,title:"Blue",color:"blue",windowId:1},{id:20,title:"Green",color:"green",windowId:1}];
  const groupCalls = [], updateCalls = [], sentMessages = [], disconnects = [], ports = [];
  let nextGroupId = 100;
  const rules = [], texts = new Map(), backgrounds = new Map(), titles = new Map(), icons = new Map();
  let writers = 0;
  const dropEmptyGroup = id => {
    const i = groups.findIndex(g => g.id === id);
    if (i >= 0 && !tabs.some(t => t.groupId === id)) groups.splice(i,1);
  };
  const api = {
    tabs:{query:async query => query.active ? tabs.filter(t => t.active && (!query.lastFocusedWindow || t.windowId === api.focusedWindow)) : tabs,
      async create(value) { api.createdTab = value.url; },
      async group(args) {
        groupCalls.push(args); if (api.refuseGrouping) throw Error("Grouping refused");
        const moving = tabs.filter(t => args.tabIds.includes(t.id));
        const previous = new Set(moving.map(t => t.groupId));
        let id = args.groupId;
        if (id === undefined) {
          id = nextGroupId++;
          groups.push({id,title:"",color:"grey",windowId:args.createProperties?.windowId ?? moving[0]?.windowId ?? 1});
        }
        for (const tab of moving) tab.groupId = id;
        for (const old of previous) if (old !== id) dropEmptyGroup(old);
        return id;
      },
      async ungroup(ids) {
        const previous = new Set(tabs.filter(t => ids.includes(t.id)).map(t => t.groupId));
        for (const tab of tabs) if (ids.includes(tab.id)) tab.groupId = -1;
        for (const old of previous) dropEmptyGroup(old);
      }
    },
    tabGroups:{query:async () => groups,async update(id,props) {
      updateCalls.push({id,...props}); if (api.refuseGroupUpdate) throw Error("Group update refused");
      Object.assign(groups.find(g => g.id === id),props);
    }},
    windows:{},focusedWindow:1,
    storage:{local:storageArea(),session:storageArea()},action:{
      async setBadgeText({tabId,text}) { texts.set(tabId,text); },
      async setBadgeBackgroundColor({tabId,color}) { backgrounds.set(tabId,color); },
      async setTitle({tabId,title}) { titles.set(tabId,title); },
      async setIcon({tabId,path}) { icons.set(tabId,structuredClone(path)); }
    },runtime:{id:"test",getURL:path => "chrome-extension://test/"+path,
      connect({name}) {
        const client = {onMessage:event(),onDisconnect:event(),disconnect() {
          disconnects.push(name); server.onDisconnect.emit();
        }};
        const server = {name,onDisconnect:event(),postMessage:msg => client.onMessage.emit(structuredClone(msg))};
        client.server = server; ports.push(client);
        api.runtime.onConnect.emit(server);
        return client;
      },
      sendMessage: message => {
        sentMessages.push(structuredClone(message));
        return new Promise(resolve => api.runtime.onMessage.emit(structuredClone(message),{},resolve));
      }
    },declarativeNetRequest:{
      async getSessionRules() { return structuredClone(rules); },
      async updateSessionRules({removeRuleIds = [],addRules = []}) {
        assert.equal(++writers,1);
        try {
          await new Promise(resolve => setTimeout(resolve,1));
          if (api.refuse) throw Error("DNR refused");
          const next = rules.filter(r => !removeRuleIds.includes(r.id)).concat(structuredClone(addRules));
          assert.equal(new Set(next.map(r => r.id)).size,next.length,"duplicate session rule id");
          rules.splice(0,rules.length,...next.sort((a,b) => a.id - b.id));
        } finally { writers--; }
      },
      async testMatchOutcome(request) {
        return {matchedRules:nativeMatch(request,rules).map(ruleId => ({ruleId,rulesetId:"_session"}))};
      }
    }
  };
  for (const [name,events] of Object.entries({runtime:"onMessage onConnect onStartup onInstalled",
    tabs:"onCreated onRemoved onUpdated onReplaced onAttached onDetached onActivated",windows:"onFocusChanged",
    tabGroups:"onCreated onUpdated onRemoved",declarativeNetRequest:"onRuleMatchedDebug"})) {
    for (const key of events.split(" ")) api[name][key] = event();
  }
  if (groupMode) {
    const config = defaults();
    for (const p of config.profiles) p.tabScope = "group";
    api.storage.local.data.book = history(config);
  }
  if (epoch) { api.storage.local.data.epoch = epoch; api.storage.session.data.epoch = epoch; }
  const message = m => new Promise(resolve => api.runtime.onMessage.emit(m,{},resolve));
  const send = async (type, props = {}) => {
    const result = await message({type,...props}); assert.ok(!result.error,result.error); return result.snapshot;
  };
  return {api,tabs,groups,groupCalls,updateCalls,sentMessages,disconnects,ports,rules,texts,backgrounds,titles,icons,send,message};
}

export function harness(options) {
  const h = createFakeChrome(options);
  globalThis.chrome = h.api;
  return h;
}
export async function boot(options) {
  const h = harness(options);
  await import("../../background.js?test=" + crypto.randomUUID());
  return h;
}
