import { useEffect, useRef, useState } from "react";

export const isPage = tab => /^(https?|wss?):\/\//i.test(tab?.url || "");

export function useExtension() {
  const [snapshot, setSnapshot] = useState(null);
  const [targetId, setTargetId] = useState(null);
  const [theme, setTheme] = useState("light");
  const [notice, setNotice] = useState("");
  const mounted = useRef(true);
  const full = new URLSearchParams(location.search).has("editor");

  useEffect(() => {
    mounted.current = true;
    let port, reconnect, stopped = false;
    function connect() {
      if (stopped) return;
      port = chrome.runtime.connect({ name: "headerscope" });
      port.onMessage.addListener(message => {
        if (stopped) return;
        if (message.error) setNotice(message.error);
        else setSnapshot(message.snapshot);
      });
      port.onDisconnect.addListener(() => {
        if (!stopped && chrome.runtime.id) reconnect = setTimeout(connect, 200);
      });
    }
    Promise.all([
      chrome.storage.local.get("theme"),
      chrome.tabs.query({ active: true, currentWindow: true })
    ]).then(([prefs, tabs]) => {
      if (stopped) return;
      setTheme(prefs.theme === "dark" ? "dark" : "light");
      const params = new URLSearchParams(location.search);
      setTargetId(full ? (params.has("tab") ? Number(params.get("tab")) : null) : tabs[0]?.id ?? null);
      connect();
    }).catch(error => setNotice(error.message));
    return () => {
      stopped = true;
      mounted.current = false;
      clearTimeout(reconnect);
      port?.disconnect();
    };
  }, [full]);

  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    document.documentElement.classList.toggle("dark", theme === "dark");
    document.body.classList.toggle("full", full);
  }, [theme, full]);

  useEffect(() => {
    if (!notice) return;
    const timer = setTimeout(() => setNotice(""), 4500);
    return () => clearTimeout(timer);
  }, [notice]);

  async function send(type, data = {}) {
    try {
      const reply = await chrome.runtime.sendMessage({ type, ...data });
      if (reply.error) throw new Error(reply.error);
      if (mounted.current && reply.snapshot) setSnapshot(reply.snapshot);
      return reply;
    } catch (error) {
      if (mounted.current) setNotice(error.message);
      return null;
    }
  }

  async function toggleTheme() {
    const next = theme === "dark" ? "light" : "dark";
    setTheme(next);
    try { await chrome.storage.local.set({ theme: next }); }
    catch (error) { setNotice(error.message); }
  }

  return { snapshot, targetId, setTargetId, theme, toggleTheme, notice, setNotice, send, full };
}
