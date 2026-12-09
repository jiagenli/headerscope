export function localSimulation(data) {
  const worker = new Worker(new URL("core/tester-worker.js", document.baseURI), { type: "module" });
  return new Promise((resolve, reject) => {
    function finish(result, error) {
      clearTimeout(timeout);
      worker.terminate();
      if (error) reject(Error(error));
      else resolve(result);
    }
    const timeout = setTimeout(() => finish(null, "本地模拟超时，请缩短 URL 或简化正则"), 1500);
    worker.onmessage = ({ data }) => finish(data.result, data.error);
    worker.onerror = event => finish(null, event.message);
    worker.postMessage({ entries: data.entries, request: data.request, ruleIds: data.ruleIds });
  });
}
const sortedIds = list => list.slice().sort((a, b) => a - b);
export const sameIds = (a, b) => sortedIds(a).join() === sortedIds(b).join();
export function formatTestResult(data, result, local = result) {
  const lines = ["命中 Profile  ·  " + (result.profileIds.map(id => data.names[id]).join("、") || "无")];
  for (const [side, label] of [["requestHeaders", "Request headers"], ["responseHeaders", "Response headers"]]) {
    lines.push("", label);
    if (!result[side].length) lines.push("无修改");
    for (const operation of result[side]) {
      lines.push(operation.operation.toUpperCase() + "  " + operation.header +
        (operation.operation === "remove" ? "" : ": " + operation.value) + "  ·  " + data.names[operation.profileId]);
    }
  }
  const ids = list => sortedIds(list).join(", ") || "无";
  lines.push("", "模拟规则 ID  ·  " + ids(local.matchedRuleIds));
  if (data.nativeIds === null) lines.push("Chrome 核验不可用" + (data.nativeError ? "  ·  " + data.nativeError : ""));
  else if (sameIds(data.nativeIds, local.matchedRuleIds)) lines.push("Chrome 核验一致  ·  " + ids(data.nativeIds));
  else lines.push("Chrome 核验有差异  ·  " + ids(data.nativeIds), "以上 Header 修改按 Chrome RE2 核验命中的规则计算，以 Chrome 为准。");
  return lines.join("\n");
}
