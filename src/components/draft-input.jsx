import { useEffect, useRef, useState } from "react";
import { Input } from "./ui/input.jsx";

// Keep the DOM node and local text stable while background snapshots acknowledge keystrokes.
export function DraftInput({ value, save, validate = () => true, ...props }) {
  const [draft, setDraft] = useState(value);
  const [revision, refresh] = useState(0);
  const focused = useRef(false);
  const pending = useRef(0);
  const session = useRef(null);

  useEffect(() => {
    if (!focused.current && !pending.current) setDraft(value);
  }, [value, revision]);

  return <Input {...props} value={draft} onFocus={() => {
    focused.current = true;
    session.current = crypto.randomUUID();
  }} onBlur={event => {
    event.currentTarget.setCustomValidity("");
    focused.current = false;
    refresh(version => version + 1);
  }} onChange={event => {
    const next = event.target.value;
    setDraft(next);
    const valid = validate(next);
    event.target.setCustomValidity(valid ? "" : "Header 包含非法字符");
    if (!valid) {
      event.target.reportValidity();
      return;
    }
    session.current ||= crypto.randomUUID();
    pending.current++;
    Promise.resolve(save(next, session.current)).finally(() => {
      pending.current--;
      refresh(version => version + 1);
    });
  }} />;
}
