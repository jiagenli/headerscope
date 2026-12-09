import { useState } from "react";
import { Folder, Globe, Plus } from "lucide-react";
import { colors } from "../../core/state.js";
import { isPage } from "../use-extension.js";
import { Button } from "./ui/button.jsx";
import { Choice } from "./ui/select.jsx";

const groupColors = { ...colors, grey: "#6b7280", red: "#dc2626", cyan: "#06b6d4" };
const colorNames = { blue: "蓝", orange: "橙", purple: "紫", green: "绿", pink: "粉", yellow: "黄", grey: "灰", red: "红", cyan: "青" };

export function ScopeControls({ profile, groups = [], tabs = [], target, send }) {
  const [busy, setBusy] = useState(false);
  const options = groups.map(group => [String(group.id), <span className="inline-flex items-center gap-1.5" key={group.id}>
    <span aria-hidden="true" className="size-2 shrink-0 rounded-full" style={{ backgroundColor: groupColors[group.color] }} />
    {group.title || `未命名${colorNames[group.color] || ""}组`} ({tabs.filter(tab => tab.groupId === group.id).length} 个标签页)
  </span>]);
  return <div className="scope-row">
    <div className="scope-pills" role="group" aria-label="生效范围">
      {[["all", "全局生效", Globe], ["group", "跟随标签组", Folder]].map(([value, label, Icon]) =>
        <Button key={value} variant="ghost" aria-pressed={profile.tabScope === value}
          onClick={() => send("setting", { key: "tabScope", value, tabId: target?.id })}><Icon size={13} />{label}</Button>)}
    </div>
    {profile.tabScope === "group" && <>
      <Choice label="目标标签组" className="group-picker" value={profile.groupId === null ? "none" : String(profile.groupId)}
        onChange={value => send("setting", { key: "groupId", value: value === "none" ? null : Number(value) })}
        options={[["none", "选择标签组"], ...options]} />
      <Button disabled={busy || !isPage(target)} onClick={async () => {
        if (busy) return;
        setBusy(true);
        try { await send("createGroup", { tabId: target.id }); }
        finally { setBusy(false); }
      }}><Plus size={14} />将当前页建组并绑定</Button>
    </>}
  </div>;
}
