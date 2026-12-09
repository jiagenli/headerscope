import {resourceTypes, requestMethods, domainKeys, validatePattern, choices, matchesCondition} from "./filters.js";
export {resourceTypes} from "./filters.js";
const appendNames = new Set((
  "accept accept-encoding accept-language access-control-request-headers cache-control " +
  "connection content-language cookie forwarded if-match if-none-match keep-alive range te " +
  "trailer transfer-encoding upgrade user-agent via want-digest x-forwarded-for"
).split(" "));
export const canAppend = name => appendNames.has(name.toLowerCase());
export const validName = name => typeof name === "string" && /^[!#$%&'*+\-.^_\x60|~0-9A-Za-z]+$/.test(name);
export const validValue = value => typeof value === "string" && !/[\x00-\x08\x0a-\x1f\x7f]/.test(value);

export function domainOf(input) {
  if (typeof input !== "string") return "";
  if (/^[a-z][a-z0-9+.-]*:\/\//i.test(input.trim()) && !/^(https?|wss?):\/\//i.test(input.trim())) return "";
  const raw = input.trim().replace(/^(?:https?|wss?):\/\//i, "").replace(/^\.+/, "");
  if (!raw || /^[/?#]/.test(raw) || /[\s\\]/.test(raw) || raw.split(/[/?#]/)[0].includes("@")) return "";
  try {
    const host = new URL("http://" + raw).hostname.replace(/^\.+|\.+$/g, "").toLowerCase();
    if (host.length > 253 || !host.split(".").every(s => /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(s))) return "";
    return host;
  } catch { return ""; }
}

export function compileHeader(row, side) {
  if (!row.enabled || !validName(row.name) || !["set","append","remove"].includes(row.operation)) return null;
  const header = row.name.toLowerCase();
  if (row.operation === "remove") return {header, operation:"remove"};
  if (!validValue(row.value)) return null;
  const operation = side === "requestHeaders" && row.operation === "append" && !canAppend(header) ? "set" : row.operation;
  return {header, operation, value:row.value};
}

export function targets(profile, tabs) {
  if (!Number.isInteger(profile.groupId) || profile.groupId < 0) return [];
  return [...new Set(tabs.filter(t => t.groupId === profile.groupId).map(t => t.id))];
}

// Earlier profiles take priority. Within a profile the first matching row wins
// for Set/Remove. Individual rules also allow repeated Append rows.
export function compileRules(config, tabs) {
  const rules = [];
  if (config.paused) return rules;
  for (const p of config.profiles) {
    if (!p.enabled) continue;
    const condition = {};
    const mode = p.urlMode ?? "wildcard", pattern = p.urlPattern ?? "";
    try {
      const types = choices(p.resourceTypes ?? [],resourceTypes);
      condition.resourceTypes = types.length ? types : [...resourceTypes];
      const methods = choices(p.requestMethods ?? [],requestMethods);
      if (methods.length) condition.requestMethods = methods;
      validatePattern(mode,pattern);
      if (pattern) condition[mode === "regex" ? "regexFilter" : "urlFilter"] = pattern;
    } catch { continue; }
    if (p.tabScope === "group") {
      const ids = targets(p, tabs);
      if (!ids.length) continue;
      condition.tabIds = ids;
    } else if (p.tabScope !== "all") continue;
    let invalidFilter = false;
    for (const key of domainKeys) {
      if (!p[key]?.length) continue;
      const domains = [...new Set(p[key].map(domainOf))];
      if (domains.includes("")) { invalidFilter = true; break; }
      condition[key] = domains;
    }
    if (invalidFilter) continue;
    for (const side of ["requestHeaders","responseHeaders"]) {
      for (const row of p[side]) {
        const header = compileHeader(row, side);
        if (!header) continue;
        rules.push({profileId:p.id, rule:{
          id:rules.length + 1, priority:1000000 - rules.length, condition,
          action:{type:"modifyHeaders", [side]:[header]}
        }});
      }
    }
  }
  return rules;
}

// Entries arrive in descending DNR priority. A set or append admits only
// lower appends from this extension. A remove locks the name completely.
// `ruleIds` replaces local condition matching with a trusted list, such as Chrome's own match result.
export function simulateRequest(entries, request, ruleIds) {
  const url = new URL(request.url);
  if (!["http:","https:","ws:","wss:"].includes(url.protocol)) throw Error("请输入 HTTP(S) 或 WS(S) URL");
  url.hash = "";
  url.username = url.password = "";
  const host = request.initiator ? new URL(request.initiator).hostname : "";
  const context = {...request,method:(request.method || "get").toLowerCase(),type:request.type || "xmlhttprequest"};
  const profileIds = new Set(), matchedRuleIds = [];
  const operations = {requestHeaders:[], responseHeaders:[]};
  const locks = {requestHeaders:new Map(),responseHeaders:new Map()};
  for (const {profileId,rule} of entries) {
    if (ruleIds ? !ruleIds.includes(rule.id) : !matchesCondition(rule.condition,context,url,host)) continue;
    matchedRuleIds.push(rule.id);
    profileIds.add(profileId);
    const side = rule.action.requestHeaders ? "requestHeaders" : "responseHeaders";
    for (const op of rule.action[side]) {
      const previous = locks[side].get(op.header);
      if (previous === "remove" || (previous && op.operation !== "append")) continue;
      operations[side].push({...op,profileId,ruleId:rule.id});
      locks[side].set(op.header,op.operation);
    }
  }
  return {profileIds:[...profileIds],matchedRuleIds,...operations};
}

export function pageMatches(entries, tab) {
  if (!tab || !/^(https?|wss?):\/\//i.test(tab.url || "")) return [];
  const host = new URL(tab.url).hostname.toLowerCase();
  const matches = domains => !domains || domains.some(d => host === d || host.endsWith("." + d));
  return entries.filter(({rule:{condition:c}}) =>
    (!c.tabIds || c.tabIds.includes(tab.id)) && matches(c.initiatorDomains) &&
    ((matches(c.requestDomains) && !(c.excludedRequestDomains && matches(c.excludedRequestDomains))) ||
      c.tabIds?.includes(tab.id) || c.initiatorDomains?.length));
}

