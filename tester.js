import {resourceTypes,requestMethods} from "./core/filters.js";

function localSimulation(data) {
  // A valid RE2 expression can still backtrack in JS. Isolate the preview.
  const worker = new Worker(new URL("./core/tester-worker.js",import.meta.url),{type:"module"});
  return new Promise((resolve,reject) => {
    function finish(result,error) {
      clearTimeout(timeout);
      worker.terminate();
      if (error) reject(Error(error)); else resolve(result);
    }
    const timeout = setTimeout(() => finish(null,"本地模拟超时，请缩短 URL 或简化正则"),1500);
    worker.onmessage = ({data}) => finish(data.result,data.error);
    worker.onerror = event => finish(null,event.message);
    worker.postMessage({entries:data.entries,request:data.request});
  });
}

export function installTester(get, target, simulate = localSimulation) {
  const dialog = get("tester"), url = get("test-url"), context = get("test-context");
  const type = get("test-type"), method = get("test-method"), output = get("test-result");
  for (const value of resourceTypes) type.add(new Option(value,value));
  for (const value of requestMethods) method.add(new Option(value.toUpperCase(),value));
  context.add(new Option("当前 Tab","current")); context.add(new Option("未绑定普通 Tab","unbound"));
  let serial = 0;
  const clear = () => { serial++; output.textContent = ""; };
  get("test-form").oninput = clear;
  get("test-open").onclick = () => {
    const tab = target(), usable = /^(https?|wss?):\/\//i.test(tab?.url || "");
    clear();
    url.value = usable ? tab.url : ""; type.value = "xmlhttprequest"; method.value = "get";
    context.options[0].disabled = !usable; context.value = usable ? "current" : "unbound";
    dialog.showModal();
  };
  get("test-close").onclick = () => dialog.close();
  dialog.onclose = clear;
  get("test-form").onsubmit = async event => {
    event.preventDefault();
    const sequence = ++serial;
    output.textContent = "正在计算…";
    try {
      const parsed = new URL(url.value);
      if (!["http:","https:","ws:","wss:"].includes(parsed.protocol)) throw Error("请输入 HTTP(S) 或 WS(S) URL");
      const data = await chrome.runtime.sendMessage({type:"testRequest",url:parsed.href,
        resourceType:type.value,method:method.value,tabId:context.value === "current" ? target()?.id : -1});
      if (data.error) throw Error(data.error);
      const result = await simulate(data);
      const lines = ["命中 Profile  ·  " + (result.profileIds.map(id => data.names[id]).join("、") || "无")];
      for (const [side,label] of [["requestHeaders","Request headers"],["responseHeaders","Response headers"]]) {
        lines.push("",label);
        if (!result[side].length) lines.push("无修改");
        for (const op of result[side]) lines.push(op.operation.toUpperCase() + "  " + op.header +
          (op.operation === "remove" ? "" : ": " + op.value) + "  ·  " + data.names[op.profileId]);
      }
      const ids = list => list.slice().sort((a,b) => a-b).join(", ") || "无";
      lines.push("", "模拟规则 ID  ·  " + ids(result.matchedRuleIds));
      if (data.nativeIds === null) lines.push("Chrome 核验不可用" + (data.nativeError ? "  ·  " + data.nativeError : ""));
      else lines.push("Chrome 核验" + (ids(data.nativeIds) === ids(result.matchedRuleIds) ? "一致" : "有差异") + "  ·  " + ids(data.nativeIds));
      if (sequence === serial) output.textContent = lines.join("\n");
    } catch (error) { if (sequence === serial) output.textContent = error.message; }
  };
}
