import { ArrowDown, ArrowUp, ChevronDown, ClipboardPaste, Plus, Sparkles, Trash2 } from "lucide-react";
import { canAppend, compileHeader, validName, validValue } from "../../core/rules-compiler.js";
import { parseHeaders } from "../../core/paste.js";
import { hasNonAscii, splitValueComment } from "../../core/header-value.js";
import { Button, IconButton } from "./ui/button.jsx";
import { Badge } from "./ui/badge.jsx";
import { Choice } from "./ui/select.jsx";
import { Switch } from "./ui/switch.jsx";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "./ui/dropdown-menu.jsx";
import { DraftInput } from "./draft-input.jsx";

export const headerNames = [
  "X-Environment", "X-Api-Key", "Authorization", "Accept", "Accept-Language", "Cache-Control",
  "Content-Type", "Origin", "Access-Control-Allow-Origin", "Access-Control-Expose-Headers", "User-Agent"
];
export const titles = { requestHeaders: "Request headers", responseHeaders: "Response headers", filters: "Filters" };

function HeaderRow({ row, index, count, side, send, notify }) {
  const update = (key, value, editSession) => send("row", { side, row: row.id, key, value, editSession });
  const blocked = side === "requestHeaders" && !canAppend(row.name);
  function paste(event) {
    const text = event.clipboardData?.getData("text/plain") || "";
    if (event.currentTarget.value || !/[:\n]|(?:^|\s)(?:-H|--header)/.test(text)) return;
    event.preventDefault();
    try { parseHeaders(text); }
    catch (error) { notify(error.message); return; }
    event.currentTarget.blur();
    send("paste", { side, row: row.id, text });
  }
  return <div className="header-grid header-row" data-row={row.id}>
    <Switch aria-label="启用 Header" checked={row.enabled} onCheckedChange={value => update("enabled", value)} />
    <DraftInput aria-label="Header name" placeholder="Header name" list="header-names" spellCheck={false}
      value={row.name} validate={value => !value || validName(value)} onPaste={paste}
      save={(value, session) => update("name", value, session)} />
    <DraftInput aria-label="Header value" placeholder="Value" spellCheck={false} disabled={row.operation === "remove"}
      value={row.value} validate={validValue} save={(value, session) => update("value", value, session)} />
    <DraftInput aria-label="Comment" placeholder="备注" value={row.comment} save={(value, session) => update("comment", value, session)} />
    <Choice label="Operation" value={blocked && row.operation === "append" ? "set" : row.operation}
      title={blocked ? "此请求头不支持 Append，将使用 Set" : "Operation"}
      onChange={value => update("operation", value)} options={[["set", "Set"], ["append", "Append", blocked], ["remove", "Remove"]]} />
    <div className="flex w-full justify-end gap-0.5">
      <IconButton size="mini" icon={ArrowUp} label="上移 Header" disabled={index === 0} onClick={() => send("moveRow", { side, row: row.id, delta: -1 })} />
      <IconButton size="mini" icon={ArrowDown} label="下移 Header" disabled={index === count - 1} onClick={() => send("moveRow", { side, row: row.id, delta: 1 })} />
      <IconButton size="mini" icon={Trash2} label="删除 Header" className="hover:text-danger" onClick={() => send("removeRow", { side, row: row.id })} />
    </div>
    {row.operation !== "remove" && hasNonAscii(row.value) && <div className="header-value-hint" role="note">
      <span>提示：Value 中包含非 ASCII 字符（如中文说明），部分网关可能拒绝请求</span>
      {splitValueComment(row.value,row.comment) && <Button variant="ghost" className="h-6 shrink-0 px-1 text-[10px]"
        onClick={() => send("splitValueComment", { side, row: row.id })}>拆分中文到备注</Button>}
    </div>}
  </div>;
}

export function Headers({ profile, side, query, send, notify, openDialog }) {
  const rows = profile[side];
  const visible = text => String(text).toLowerCase().includes(query);
  const request = side === "requestHeaders";
  return <section aria-label={titles[side]} className="space-y-4">
    <div>
      <div className="flex items-center justify-between gap-3">
        <h2 className="text-sm font-semibold">{titles[side]}</h2>
        <Badge className="border border-success/20 bg-success-soft px-2.5 py-1 text-success">
          {rows.filter(row => compileHeader(row, side)).length} enabled
        </Badge>
      </div>
      <p className="mt-1 text-xs text-secondary">{request ? "Modify headers before requests leave your browser." : "Modify headers before responses reach your browser."}</p>
    </div>
    <div>
      <div className="header-grid header-labels" aria-hidden="true">
        {["", "NAME", "VALUE", "COMMENT", "OPERATION", ""].map((title, index) => <span key={index}>{title}</span>)}
      </div>
      {rows.map((row, index) => (visible(profile.name) || [row.name, row.value, row.comment].some(visible)) &&
        <HeaderRow key={row.id} row={row} index={index} count={rows.length} side={side} send={send} notify={notify} />)}
      {!rows.length && <p className="py-8 text-center text-xs text-secondary">添加 Header 开始配置</p>}
    </div>
    <div className="flex flex-wrap items-center gap-2" data-testid="header-actions">
      <Button onClick={() => send("addRow", { side })}><Plus strokeWidth={1.75} size={14} />Add header</Button>
      <Button onClick={() => openDialog({ type: "paste", id: profile.id, side })}><ClipboardPaste strokeWidth={1.75} size={14} />批量粘贴</Button>
      <DropdownMenu><DropdownMenuTrigger asChild>
        <Button><Sparkles strokeWidth={1.75} size={14} />常用预设<ChevronDown strokeWidth={1.75} size={14} className="opacity-50" /></Button>
      </DropdownMenuTrigger><DropdownMenuContent align="start">
        {(request ? [["cache", "禁用缓存 (No-Cache)"], ["id", "随机请求 ID"]] : [["cors", "允许跨域 (CORS *)"]]).map(([preset, title]) =>
          <DropdownMenuItem key={preset} icon={Sparkles} onSelect={() => send("preset", { side, preset })}>{title}</DropdownMenuItem>)}
      </DropdownMenuContent></DropdownMenu>
    </div>
    <datalist id="header-names">{headerNames.map(value => <option key={value} value={value} />)}</datalist>
  </section>;
}
