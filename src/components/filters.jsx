import { Plus, X } from "lucide-react";
import { resourceTypes, requestMethods, validatePattern } from "../../core/filters.js";
import { domainOf } from "../../core/rules-compiler.js";
import { isPage } from "../use-extension.js";
import { Button, IconButton } from "./ui/button.jsx";
import { Input } from "./ui/input.jsx";
import { Choice } from "./ui/select.jsx";
import { Switch } from "./ui/switch.jsx";

function Chip({ children, remove, label = children }) {
  return <span className="inline-flex max-w-full items-center gap-1 rounded-md border bg-muted py-0.5 pl-2 text-xs">
    <span className="truncate">{children}</span><IconButton icon={X} size="mini" label={"移除 " + label} onClick={remove} />
  </span>;
}
function Card({ title, children, className = "" }) {
  return <section className={"filter-card " + className}><h3 className="mb-3 text-xs font-semibold">{title}</h3>{children}</section>;
}
function Pills({ options, selected, choose, label }) {
  return <div className="flex flex-wrap gap-1" role="group" aria-label={label}>
    {options.map(([text, value]) => <Button key={text} variant={selected(value) ? "primary" : "ghost"}
      className="h-7 rounded-full px-2 text-[11px]" aria-pressed={selected(value)} onClick={() => choose(value)}>{text}</Button>)}
  </div>;
}
function ChoiceCard({ title, field, allowed, presets, profile, setting }) {
  const matches = values => values.length === profile[field].length && values.every(value => profile[field].includes(value));
  return <Card title={title} className="col-span-full">
    <Pills label={title + "预设"} options={presets} selected={matches} choose={value => setting(field, value)} />
    <div className="mt-3 grid grid-cols-3 gap-x-3 gap-y-2" role="group" aria-label={title}>
      {allowed.map(value => <label key={value} className="flex min-w-0 items-center gap-2 text-[11px]">
        <input type="checkbox" checked={profile[field].includes(value)} onChange={event =>
          setting(field, event.target.checked ? [...profile[field], value] : profile[field].filter(item => item !== value))} />
        <span className="truncate">{field === "requestMethods" ? value.toUpperCase() : value}</span>
      </label>)}
    </div>
  </Card>;
}
export function Filters({ profile, tabs, target, send, notify, draft, changeDraft, clearDraft }) {
  const setting = (key, value) => send("setting", { key, value });
  const pattern = draft ?? { mode: profile.urlMode, value: profile.urlPattern };
  async function savePattern() {
    try { validatePattern(pattern.mode, pattern.value); }
    catch (error) { notify(error.message); return; }
    if (await send("pattern", { mode: pattern.mode, value: pattern.value })) clearDraft(draft);
  }
  async function addDomain(key, value) {
    if (!domainOf(value)) { notify("请输入有效域名"); return false; }
    return send("domain", { key, value, add: true });
  }
  return <section className="space-y-4" aria-label="Filters">
    <Pills label="生效范围" options={[["按标签页独立启用（推荐）", "selected"], ["全局所有标签页", "all"]]}
      selected={value => value === profile.tabScope} choose={value => setting("tabScope", value)} />
    <div className="grid grid-cols-2 gap-3">
      <Card title="已启用标签页（Tabs）" className="col-span-full">
        <div className="mb-2 flex flex-wrap gap-1.5">{profile.tabIds.map(id => <Chip key={id} label={"Tab #" + id}
          remove={() => send("tab", { tabId: id, enabled: false })}>{tabs.find(tab => tab.id === id)?.title || "Tab"} #{id}</Chip>)}</div>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <Button disabled={profile.tabScope !== "selected" || !isPage(target)} onClick={() => send("tab", { tabId: target.id, enabled: true })}><Plus strokeWidth={1.75} size={14} />添加当前页</Button>
          <label className="flex items-center gap-2 text-xs">
            <Switch checked={profile.inheritChildTabs} onCheckedChange={value => setting("inheritChildTabs", value)} />自动继承新开子标签页
          </label>
        </div>
      </Card>
      {[
        ["requestDomains", "目标接口域名（Request domains）"],
        ["excludedRequestDomains", "排除目标域名（Exclude domains）"],
        ["initiatorDomains", "页面来源域名（Main tab domains）"]
      ].map(([key, title]) => <Card key={key} title={title}>
        <div className="mb-2 flex flex-wrap gap-1.5">{profile[key].map(domain => <Chip key={domain}
          remove={() => send("domain", { key, value: domain, add: false })}>{domain}</Chip>)}</div>
        <form onSubmit={async event => {
          event.preventDefault();
          const input = event.currentTarget.elements.domain;
          if (await addDomain(key, input.value)) input.value = "";
        }}>
          <Input name="domain" aria-label={title} placeholder="域名 + Enter" onKeyDown={event => {
            if (event.key === "Enter" && event.nativeEvent.isComposing) event.preventDefault();
          }} />
        </form>
        <Button variant="ghost" className="mt-1 text-primary" disabled={!/^https?:\/\//i.test(target?.url || "")}
          onClick={() => addDomain(key, target.url)}>Use current domain</Button>
      </Card>)}
      <Card title="URL 路径匹配">
        <div className="space-y-2">
          <Choice label="匹配模式" value={pattern.mode} options={[["wildcard", "通配符 (Wildcard)"], ["regex", "正则表达式 (Regex)"]]}
            onChange={mode => changeDraft({ ...pattern, mode })} />
          <Input aria-label="URL 匹配规则" placeholder="*/api/v1/*" spellCheck={false} value={pattern.value}
            onChange={event => changeDraft({ ...pattern, value: event.target.value })}
            onKeyDown={event => { if (event.key === "Enter" && !event.nativeEvent.isComposing) savePattern(); }} />
          <Button onClick={savePattern}>保存 URL 规则</Button>
        </div>
      </Card>
      <ChoiceCard title="请求类型（Resource types）" field="resourceTypes" allowed={resourceTypes} profile={profile} setting={setting}
        presets={[["全部", []], ["仅接口 (XHR/Fetch)", ["xmlhttprequest"]], ["仅页面文档", ["main_frame", "sub_frame"]]]} />
      <ChoiceCard title="HTTP 方法" field="requestMethods" allowed={requestMethods} profile={profile} setting={setting} presets={[["全部", []]]} />
    </div>
  </section>;
}
