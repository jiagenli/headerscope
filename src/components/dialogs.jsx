import { useEffect, useRef, useState } from "react";
import { FlaskConical } from "lucide-react";
import { colors } from "../../core/state.js";
import { requestMethods, resourceTypes } from "../../core/filters.js";
import { Dialog, DialogContent } from "./ui/dialog.jsx";
import { Button } from "./ui/button.jsx";
import { Input } from "./ui/input.jsx";
import { Choice } from "./ui/select.jsx";
import { isPage } from "../use-extension.js";
import { formatTestResult, sameIds, localSimulation } from "../tester.js";

function Field({ label, children }) {
  return <label className="grid gap-1.5 text-xs font-medium">{label}{children}</label>;
}
export function ProfileDialog({ model, profile, close, send }) {
  const editing = model.type === "edit";
  const [name, setName] = useState(editing ? profile.name : "");
  const [badge, setBadge] = useState(editing ? profile.badge : "");
  const [color, setColor] = useState(editing ? profile.color : "blue");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  return <Dialog open onOpenChange={open => !open && close()}><DialogContent title={editing ? "编辑 Profile" : "新建 Profile"}>
    <form className="space-y-4" onSubmit={async event => {
      event.preventDefault();
      if (busy) return;
      if (Array.from(badge.trim()).length > 4) { setError("角标最多 4 个字符"); return; }
      setBusy(true);
      const reply = await send(editing ? "details" : "create", { id: profile?.id, name, badge, color });
      setBusy(false);
      if (reply) close();
    }}>
      <Field label="Profile 名称"><Input required value={name} onChange={event => setName(event.target.value)} /></Field>
      <Field label="自定义角标（1–4 字符，可留空）"><Input value={badge} onChange={event => setBadge(event.target.value)} /></Field>
      <div className="flex gap-3" role="group" aria-label="Profile 颜色">
        {Object.entries(colors).map(([key, hex]) => <button key={key} type="button" aria-label={key} aria-pressed={color === key}
          style={{ backgroundColor: hex }} className={"size-6 rounded-full border-2 border-surface outline-offset-2 " + (color === key ? "outline-2 outline-primary" : "")}
          onClick={() => setColor(key)} />)}
      </div>
      {error && <p role="alert" className="text-xs text-danger">{error}</p>}
      <div className="dialog-actions"><Button onClick={close}>取消</Button><Button type="submit" variant="primary" disabled={busy}>保存</Button></div>
    </form>
  </DialogContent></Dialog>;
}
export function ActionDialog({ model, close, send }) {
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const paste = model.type === "paste", report = model.type === "report";
  const title = paste ? "批量粘贴" : report ? "导入完成 · 请检查过滤条件" : model.type === "import" ? "导入并替换 Profiles？" : "删除 Profile？";
  return <Dialog open onOpenChange={open => !open && close()}><DialogContent title={title}
    description={paste ? "粘贴每行一个 Header，或带 -H / --header 的 cURL 命令。" : undefined}>
    <form className="space-y-4" onSubmit={async event => {
      event.preventDefault();
      if (busy) return;
      if (report) { close(); return; }
      setBusy(true);
      const reply = await send(paste ? "paste" : model.type === "import" ? "import" : "delete",
        paste ? { id: model.id, side: model.side, text } : model.type === "import" ? { json: model.json } : { id: model.id });
      setBusy(false);
      if (reply) close();
    }}>
      {paste ? <textarea required aria-label="Raw HTTP 或 cURL" placeholder="Cache-Control: no-cache" rows={7}
        className="w-full rounded-md border bg-surface p-3 font-mono text-xs" value={text} onChange={event => setText(event.target.value)} />
        : <p className="whitespace-pre-wrap text-xs leading-relaxed text-secondary">{report ? model.text : model.type === "import" ?
          "将替换现有配置。标签组模式需重新选组，全局模式保留文件中的启停状态。" : model.name}</p>}
      <div className="dialog-actions">{!report && <Button onClick={close}>取消</Button>}
        <Button type="submit" variant={report ? "outline" : "primary"} disabled={busy}>{report ? "关闭" : "确定"}</Button>
      </div>
    </form>
  </DialogContent></Dialog>;
}
export function TesterDialog({ target, close, simulate = localSimulation }) {
  const usable = isPage(target);
  const [url, setUrl] = useState(usable ? target.url : "");
  const [type, setType] = useState("xmlhttprequest");
  const [method, setMethod] = useState("get");
  const [context, setContext] = useState(usable ? "current" : "unbound");
  const [output, setOutput] = useState("");
  const [busy, setBusy] = useState(false);
  const serial = useRef(0);
  useEffect(() => () => { serial.current++; }, []);
  function change(setter, value) {
    serial.current++;
    setter(value);
    setOutput("");
    setBusy(false);
  }
  return <Dialog open onOpenChange={open => !open && close()}><DialogContent title={<span className="flex items-center gap-2"><FlaskConical strokeWidth={1.75} size={18} />测试命中</span>}
    description="模拟 Header 规则，并与 Chrome 的命中结果核对。">
    <form className="space-y-4" onSubmit={async event => {
      event.preventDefault();
      const sequence = ++serial.current;
      setBusy(true);
      setOutput("正在计算…");
      try {
        const parsed = new URL(url);
        if (!["http:", "https:", "ws:", "wss:"].includes(parsed.protocol)) throw Error("请输入 HTTP(S) 或 WS(S) URL");
        const data = await chrome.runtime.sendMessage({ type: "testRequest", url: parsed.href,
          resourceType: type, method, tabId: context === "current" && usable ? target.id : -1 });
        if (data.error) throw Error(data.error);
        const local = await simulate(data);
        const useNative = data.nativeIds !== null && !sameIds(data.nativeIds, local.matchedRuleIds);
        const result = useNative ? await simulate({ ...data, ruleIds: data.nativeIds }) : local;
        if (sequence === serial.current) setOutput(formatTestResult(data, result, local));
      } catch (error) {
        if (sequence === serial.current) setOutput(error.message);
      } finally { if (sequence === serial.current) setBusy(false); }
    }}>
      <Field label="请求 URL"><Input required aria-label="请求 URL" value={url} onChange={event => change(setUrl, event.target.value)} /></Field>
      <div className="grid grid-cols-3 gap-2">
        <Field label="请求类型"><Choice label="请求类型" value={type} onChange={value => change(setType, value)} options={resourceTypes.map(value => [value, value])} /></Field>
        <Field label="方法"><Choice label="方法" value={method} onChange={value => change(setMethod, value)} options={requestMethods.map(value => [value, value.toUpperCase()])} /></Field>
        <Field label="模拟上下文"><Choice label="模拟上下文" value={context} onChange={value => change(setContext, value)}
          options={[["current", "当前 Tab", !usable], ["unbound", "未绑定普通 Tab"]]} /></Field>
      </div>
      <pre className="test-output" aria-live="polite">{output || "输入请求信息，查看匹配结果。"}</pre>
      <div className="dialog-actions"><Button onClick={close}>关闭</Button><Button variant="primary" type="submit" disabled={busy}><FlaskConical strokeWidth={1.75} size={14} />测试命中</Button></div>
    </form>
  </DialogContent></Dialog>;
}
