import { useRef, useState } from "react";
import {
  ArrowDown, ArrowUp, Check, Copy, Download, ExternalLink, FlaskConical, Moon, MoreHorizontal,
  PanelLeftClose, PanelLeftOpen, Pause, Pencil, Play, Plus, Redo2, Search, Sun, Trash2, Undo2, Upload
} from "lucide-react";
import { colors, exportConfig } from "../core/state.js";
import { targets } from "../core/rules-compiler.js";
import { useExtension, isPage } from "./use-extension.js";
import { Headers, titles } from "./components/headers.jsx";
import { Filters } from "./components/filters.jsx";
import { ActionDialog, ProfileDialog, TesterDialog } from "./components/dialogs.jsx";
import { Button, IconButton } from "./components/ui/button.jsx";
import { Input } from "./components/ui/input.jsx";
import { Badge } from "./components/ui/badge.jsx";
import { Choice } from "./components/ui/select.jsx";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "./components/ui/dropdown-menu.jsx";

function MoreMenu({ label, children, className }) {
  return <DropdownMenu><DropdownMenuTrigger asChild><IconButton label={label} icon={MoreHorizontal} className={className} /></DropdownMenuTrigger>
    <DropdownMenuContent>{children}</DropdownMenuContent>
  </DropdownMenu>;
}
function filterCount(profile) {
  return profile.tabIds.length + profile.requestDomains.length + profile.excludedRequestDomains.length + profile.initiatorDomains.length +
    Number(!!profile.urlPattern) + Number(!!profile.resourceTypes.length) + Number(!!profile.requestMethods.length);
}
export function App({ simulate }) {
  const api = useExtension();
  const { snapshot, full, targetId, setTargetId, theme, toggleTheme, notice, setNotice } = api;
  const [selected, setSelected] = useState("");
  const [section, setSection] = useState("requestHeaders");
  const [query, setQuery] = useState("");
  const [collapsed, setCollapsed] = useState(false);
  const [dialog, setDialog] = useState(null);
  const [drafts, setDrafts] = useState({});
  const file = useRef(null);
  const profile = snapshot?.config.profiles.find(item => item.id === selected) ?? snapshot?.config.profiles[0];
  const target = snapshot?.tabs.find(tab => tab.id === targetId);
  const paused = snapshot?.config.paused ?? false;
  const contains = value => String(value).toLowerCase().includes(query.trim().toLowerCase());
  const matches = item => [item.name, item.badge, item.urlPattern, ...item.requestDomains, ...item.excludedRequestDomains,
    ...item.initiatorDomains, ...[...item.requestHeaders, ...item.responseHeaders].flatMap(row => [row.name, row.value, row.comment])].some(contains);

  async function send(type, data = {}) {
    const reply = await api.send(type, { id: profile?.id, ...data });
    if (!reply) return null;
    if (["create", "duplicate"].includes(type)) {
      setSelected(reply.snapshot.config.profiles.at(-1).id);
      setQuery("");
    }
    if (["undo", "redo", "import"].includes(type)) setDrafts({});
    if (reply.warnings?.length) setDialog({ type: "report", text: [...new Set(reply.warnings)].join("\n") });
    return reply;
  }
  function closeDialog(model) {
    setDialog(current => current === model ? null : current);
  }
  function openProfile(type, item = profile) {
    if (type === "edit" && item) setSelected(item.id);
    setDialog({ type, id: item?.id });
  }
  function download() {
    const url = URL.createObjectURL(new Blob([exportConfig(snapshot.config)], { type: "application/json" }));
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = "headerscope-profiles.json";
    anchor.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
  const onPage = profile?.tabScope === "selected" && profile.enabled && profile.tabIds.includes(targetId);
  const enabled = profile?.tabScope === "all" ? profile.enabled : onPage;
  const hits = snapshot?.byTab[targetId] || [];
  const other = profile?.tabScope === "selected" ? targets(profile, snapshot.tabs).filter(id => id !== targetId).length : 0;
  const banners = [];
  if (profile && Object.hasOwn(snapshot.errors ?? {}, profile.id)) banners.push("此 Profile 已跳过：" + snapshot.errors[profile.id]);
  if (paused) banners.push("全局已暂停，恢复后规则才会生效。");
  if (other) banners.push("已在其他 " + other + " 个标签页启用");
  if (profile && enabled && !paused && !snapshot.errors?.[profile.id] && !hits.some(hit => hit.id === profile.id)) {
    banners.push("当前页暂无匹配规则，请检查 Header 行和域名过滤条件。");
  }
  return <div className={"app " + (full ? "editor " : "") + (collapsed ? "collapsed " : "") + (paused ? "global-paused" : "")}>
    <header className="topbar">
      <div className="brand"><img src="icons/icon32.png" width="26" height="26" alt="" /><strong>HeaderScope</strong></div>
      <div className="flex min-w-0 items-center gap-1">
        <IconButton icon={Undo2} label="撤销" disabled={!snapshot?.canUndo} onClick={() => send("undo")} />
        <IconButton icon={Redo2} label="重做" disabled={!snapshot?.canRedo} onClick={() => send("redo")} />
        <span className="mx-1 h-5 border-l" />
        <IconButton icon={theme === "dark" ? Sun : Moon} label="切换明暗主题" onClick={toggleTheme} />
        <label className="search-box"><Search strokeWidth={1.75} size={14} /><Input type="search" placeholder="Search" aria-label="搜索 Profile、Header 或域名"
          value={query} onChange={event => setQuery(event.target.value)} /></label>
        <Button className="rounded-full" variant={paused ? "outline" : "success"} disabled={!snapshot}
          onClick={() => send("global", { value: !paused })}>{paused ? <Play strokeWidth={1.75} size={14} /> : <Pause strokeWidth={1.75} size={14} />}{paused ? "全局已暂停" : "全局运行中"}</Button>
        <MoreMenu label="更多操作">
          <DropdownMenuItem icon={ExternalLink} onSelect={() => chrome.tabs.create({ url: chrome.runtime.getURL("index.html?editor=1" + (target ? "&tab=" + targetId : "")) })}>在独立标签页打开</DropdownMenuItem>
          <DropdownMenuItem icon={FlaskConical} disabled={!snapshot} onSelect={() => setDialog({ type: "tester" })}>测试命中</DropdownMenuItem>
          <DropdownMenuItem icon={Upload} onSelect={() => file.current.click()}>导入 JSON</DropdownMenuItem>
          <DropdownMenuItem icon={Download} disabled={!snapshot} onSelect={download}>导出 JSON</DropdownMenuItem>
        </MoreMenu>
      </div>
    </header>
    <div className="workspace">
      <aside className="sidebar">
        <div className="sidebar-heading">
          {!collapsed && <span className="mr-auto text-[10px] font-semibold tracking-[.16em] text-secondary">PROFILES</span>}
          {!collapsed && <IconButton icon={Plus} label="新建 Profile" onClick={() => openProfile("new")} />}
          <IconButton icon={collapsed ? PanelLeftOpen : PanelLeftClose} label="折叠或展开侧栏" onClick={() => setCollapsed(value => !value)} />
        </div>
        <div className="profile-list">
          {snapshot?.config.profiles.filter(matches).map(item => <div className={"profile-item group " + (item.id === profile.id ? "selected" : "")} key={item.id}>
            <button title={item.name} aria-label={item.name} aria-pressed={item.id === profile.id} className="profile-button" onClick={() => setSelected(item.id)}>
              <span className="profile-dot" style={{ backgroundColor: colors[item.color], boxShadow: "0 0 0 3px " + colors[item.color] + "18" }} />
              {!collapsed && <><span className="truncate">{item.name}</span><span className={"activity-dot " + (snapshot.active.includes(item.id) ? "active" : "")} title={snapshot.active.includes(item.id) ? "有生效规则" : "无生效规则"} /></>}
            </button>
            {!collapsed && <MoreMenu label={"操作 " + item.name} className="profile-menu">
              <DropdownMenuItem icon={Pencil} onSelect={() => openProfile("edit", item)}>编辑 Profile</DropdownMenuItem>
              <DropdownMenuItem icon={ArrowUp} disabled={snapshot.config.profiles.indexOf(item) === 0} onSelect={() => send("moveProfile", { id: item.id, delta: -1 })}>上移</DropdownMenuItem>
              <DropdownMenuItem icon={ArrowDown} disabled={snapshot.config.profiles.indexOf(item) === snapshot.config.profiles.length - 1} onSelect={() => send("moveProfile", { id: item.id, delta: 1 })}>下移</DropdownMenuItem>
              <DropdownMenuItem icon={Copy} onSelect={() => send("duplicate", { id: item.id })}>复制</DropdownMenuItem>
              <DropdownMenuItem icon={Trash2} onSelect={() => setDialog({ type: "delete", id: item.id, name: item.name })}>删除</DropdownMenuItem>
            </MoreMenu>}
          </div>)}
          {collapsed && <IconButton className="mt-2" icon={Plus} label="新建 Profile" onClick={() => openProfile("new")} />}
          {snapshot && !snapshot.config.profiles.filter(matches).length && !collapsed && <p className="p-3 text-xs text-secondary">暂无匹配的 Profile</p>}
        </div>
        {!collapsed && <section className="target-status" aria-label="当前页生效的 Profile">
          <h2 className="text-[11px] font-semibold">当前页生效的 Profile</h2>
          {target && <p className="mt-1 truncate text-[11px]" title={target.title}>{target.title || "#" + target.id}</p>}
          {hits.map(hit => <p key={hit.id} className="mt-2 text-[11px] text-success">{snapshot.config.profiles.find(item => item.id === hit.id)?.name} · {hit.headers} headers</p>)}
          {!hits.length && <p className="mt-2 text-[11px] text-secondary">{target ? "当前页未启用规则" : "请选择目标标签页"}</p>}
        </section>}
      </aside>
      <main className="main-scroll">
        <div className="main-content">
          {full && <div className="target-picker"><span className="text-xs text-secondary">目标标签页</span>
            <Choice label="目标标签页" value={target && isPage(target) ? String(targetId) : "none"} placeholder="选择网页标签页"
              onChange={value => setTargetId(value === "none" ? null : Number(value))} options={[["none", "选择网页标签页"], ...(snapshot?.tabs || []).filter(isPage).map(tab => [String(tab.id), (tab.title || "Tab") + " · #" + tab.id])]} />
          </div>}
          {!snapshot ? <p className="py-12 text-center text-xs text-secondary" role="status">正在加载 Profiles…</p> : !profile ?
            <Button onClick={() => openProfile("new")}><Plus strokeWidth={1.75} size={14} />新建 Profile</Button> : <>
              <div className="title-row">
                <h1 className="min-w-0 flex-1 truncate text-xl font-semibold tracking-tight" title={profile.name}>{profile.name}</h1>
                <Button onClick={() => openProfile("edit")}><Pencil strokeWidth={1.75} size={14} />编辑</Button>
                <Button variant={enabled ? "success" : "primary"} disabled={profile.tabScope === "selected" && !isPage(target)} onClick={() =>
                  profile.tabScope === "selected" ? send("tab", { tabId: targetId, enabled: !onPage }) : send("setting", { key: "enabled", value: !profile.enabled })}>
                  {enabled ? profile.tabScope === "all" ? <Pause strokeWidth={1.75} size={14} /> : <Check strokeWidth={1.75} size={14} /> : <Play strokeWidth={1.75} size={14} />}
                  {profile.tabScope === "selected" ? onPage ? "当前页已启用（点击停用）" : "在当前页启用" : profile.enabled ? "暂停此 Profile" : "全局启用此 Profile"}
                </Button>
              </div>
              <nav className="tabs" aria-label="Profile 设置">{Object.entries(titles).map(([key, title]) =>
                <button key={key} aria-current={section === key ? "page" : undefined} onClick={() => setSection(key)}>{title}<Badge>{key === "filters" ? filterCount(profile) : profile[key].length}</Badge></button>)}</nav>
              {banners.length > 0 && <div className="status-banner" role="status"><span>{banners.join(" ")}</span>{paused && <Button onClick={() => send("global", { value: false })}>恢复全局</Button>}</div>}
              <div className="panel">
                {section === "filters" ? <Filters key={profile.id} profile={profile} target={target} tabs={snapshot.tabs} send={send} notify={setNotice}
                  draft={drafts[profile.id]} changeDraft={draft => setDrafts(current => ({ ...current, [profile.id]: draft }))}
                  clearDraft={saved => setDrafts(current => {
                    if (current[profile.id] !== saved) return current;
                    const next = { ...current };
                    delete next[profile.id];
                    return next;
                  })} /> :
                  <Headers key={profile.id + section} profile={profile} side={section} query={query.trim().toLowerCase()} send={send} notify={setNotice} openDialog={setDialog} />}
              </div>
            </>}
        </div>
      </main>
    </div>
    {notice && <output className="notice" role="status">{notice}</output>}
    <input ref={file} type="file" accept="application/json,.json" hidden aria-label="导入文件" onChange={async event => {
      const selectedFile = event.target.files[0];
      event.target.value = "";
      if (!selectedFile) return;
      try { setDialog({ type: "import", json: await selectedFile.text() }); }
      catch (error) { setNotice(error.message); }
    }} />
    {dialog?.type === "tester" && <TesterDialog target={target} simulate={simulate} close={() => closeDialog(dialog)} />}
    {["edit", "new"].includes(dialog?.type) && <ProfileDialog key={dialog.type + dialog.id} model={dialog}
      profile={snapshot?.config.profiles.find(item => item.id === dialog.id)} send={send} close={() => closeDialog(dialog)} />}
    {["paste", "delete", "import", "report"].includes(dialog?.type) && <ActionDialog key={dialog.type} model={dialog} send={send} close={() => closeDialog(dialog)} />}
  </div>;
}
