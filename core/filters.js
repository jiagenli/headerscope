export const resourceTypes = [
  "main_frame", "sub_frame", "xmlhttprequest", "script", "stylesheet", "image",
  "font", "object", "ping", "csp_report", "media", "websocket", "webtransport", "webbundle", "other"
];
export const requestMethods = ["get","post","put","delete","patch","options","head"];
export const domainKeys = ["requestDomains","excludedRequestDomains","initiatorDomains"];

export function validatePattern(mode, pattern) {
  if (!["wildcard","regex"].includes(mode)) throw Error("URL 模式无效");
  if (typeof pattern !== "string" || /[^\x20-\x7e]/.test(pattern)) throw Error("URL 规则须为可打印 ASCII");
  if (pattern.length > 2048) throw Error("URL 规则最多 2048 个字符");
  if (mode === "regex") {
    try { new RegExp(pattern); } catch { throw Error("URL 正则表达式语法无效"); }
  } else if (pattern.startsWith("||*")) throw Error("域名锚点后不能紧跟 *");
}
export function choices(values, allowed) {
  if (!Array.isArray(values) || values.some(v => !allowed.includes(v))) throw Error("过滤选项无效");
  return [...new Set(values)];
}

function domainMatches(host, domains) {
  return domains.some(d => host === d || host.endsWith("." + d));
}

// Match a domain anchor only at a hostname label boundary, never in the path.
function wildcardMatches(pattern, url) {
  const domain = pattern.startsWith("||");
  const start = domain || pattern.startsWith("|");
  let body = pattern.slice(domain ? 2 : Number(start));
  const end = body.endsWith("|");
  if (end) body = body.slice(0,-1);
  const expression = Array.from(body, c => {
    if (c === "*") return ".*";
    if (c === "^") return "(?:[^A-Za-z0-9_%.\\-]|$)";
    return c.replace(/[.*+?^\x24{}()|[\]\\]/g,"\\$&");
  }).join("");
  const re = new RegExp((start ? "^" : "") + expression + (end ? "$" : ""), "i");
  if (!domain) return re.test(url.href);
  const labels = url.hostname.split(".");
  const rest = (url.port ? ":" + url.port : "") + url.pathname + url.search;
  return labels.some((_,i) => re.test(labels.slice(i).join(".") + rest));
}

export function matchesCondition(c, request, url, initiatorHost) {
  if (c.tabIds && !c.tabIds.includes(request.tabId)) return false;
  if (!c.resourceTypes.includes(request.type) || (c.requestMethods && !c.requestMethods.includes(request.method))) return false;
  if (c.excludedRequestDomains && domainMatches(url.hostname,c.excludedRequestDomains)) return false;
  if (c.requestDomains && !domainMatches(url.hostname,c.requestDomains)) return false;
  if (c.initiatorDomains && !domainMatches(initiatorHost,c.initiatorDomains)) return false;
  if (c.regexFilter) return new RegExp(c.regexFilter,"i").test(url.href);
  return !c.urlFilter || wildcardMatches(c.urlFilter,url);
}
