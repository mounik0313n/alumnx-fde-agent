"use client";

import { useRouter } from "next/navigation";
import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import type { ChatEvent, ChatMessage, ConversationSummary } from "@/server/types";
import MessageBubble, { type UIMessage } from "./MessageBubble";
import { fmtUsd, relTime } from "./format";
import ThemeToggle from "./ThemeToggle";
import Logo from "./Logo";

const MAX_BYTES = 5 * 1024 * 1024;
const STARTERS = [
  "When does the next cohort start?",
  "How much does the AI FDE Accelerator cost?",
  "What will I learn in the AI FDE Accelerator?",
];
function ArrowIcon() {
  return <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" aria-hidden><path d="M9 6l6 6-6 6" /></svg>;
}
const RESUME_PROMPT = "Here is my resume. Find me matching jobs on Alumnx.";

function isAllowedFile(f: File) {
  const name = f.name.toLowerCase();
  return name.endsWith(".pdf") || name.endsWith(".docx");
}

let seq = 0;
const tmpKey = (p: string) => `tmp-${p}-${Date.now()}-${seq++}`;

export default function ChatApp({ username, isAdmin }: { username: string; isAdmin: boolean }) {
  const router = useRouter();
  const [conversations, setConversations] = useState<ConversationSummary[]>([]);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [title, setTitle] = useState<string>("New chat");
  const [messages, setMessages] = useState<UIMessage[]>([]);
  const [totalCost, setTotalCost] = useState(0);
  const [input, setInput] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [fileError, setFileError] = useState<string | null>(null);
  const [saveProfile, setSaveProfile] = useState(false);
  const [sending, setSending] = useState(false);
  const [loadingConv, setLoadingConv] = useState(false);
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [now, setNow] = useState(() => Date.now());
  const [dragging, setDragging] = useState(false);
  const [query, setQuery] = useState("");
  // Admins see per-chat token analytics and the agent trace by default and can switch them off (to preview the
  // candidate view); candidates never receive them (stripped on the server).
  const [details, setDetails] = useState(true);
  useEffect(() => {
    const t = setTimeout(() => { try { setDetails(localStorage.getItem("agentDetails") !== "off"); } catch { /* private mode */ } }, 0);
    return () => clearTimeout(t);
  }, []);
  const showDetails = isAdmin && details;
  function toggleDetails() {
    const next = !details;
    setDetails(next);
    try { localStorage.setItem("agentDetails", next ? "on" : "off"); } catch { /* private mode */ }
  }

  const abortRef = useRef<AbortController | null>(null);
  const bottomRef = useRef<HTMLDivElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const textRef = useRef<HTMLTextAreaElement>(null);

  const loadConversations = useCallback(async () => {
    try {
      const res = await fetch("/api/conversations", { cache: "no-store" });
      if (res.status === 401) { router.replace("/login"); return; }
      if (res.ok) setConversations(await res.json());
    } catch { /* list stays as is */ }
  }, [router]);

  useEffect(() => {
    const t = setTimeout(loadConversations, 0);
    const i = setInterval(() => setNow(Date.now()), 60_000);
    return () => { clearTimeout(t); clearInterval(i); };
  }, [loadConversations]);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: "smooth", block: "end" });
  }, [messages]);

  const patch = (key: string, fn: (m: UIMessage) => UIMessage) =>
    setMessages((ms) => ms.map((m) => (m.key === key ? fn(m) : m)));

  function newChat() {
    abortRef.current?.abort();
    setActiveId(null);
    setTitle("New chat");
    setMessages([]);
    setTotalCost(0);
    setSidebarOpen(false);
    setSending(false);
    textRef.current?.focus();
  }

  async function openConversation(id: string) {
    if (id === activeId) { setSidebarOpen(false); return; }
    abortRef.current?.abort();
    setSending(false);
    setActiveId(id);
    setSidebarOpen(false);
    setLoadingConv(true);
    setMessages([]);
    try {
      const res = await fetch(`/api/conversations/${id}`, { cache: "no-store" });
      if (res.status === 401) { router.replace("/login"); return; }
      if (!res.ok) throw new Error();
      const data = (await res.json()) as { id: string; title: string; messages: ChatMessage[]; totalCostUsd: number };
      setTitle(data.title || "Chat");
      setMessages(data.messages.map((m) => ({ ...m, meta: m.meta ?? {}, key: m.id })));
      setTotalCost(Number(data.totalCostUsd) || 0);
    } catch {
      setMessages([]);
      setTitle("Could not load this chat");
    } finally {
      setLoadingConv(false);
    }
  }

  function pickFile(f: File | null | undefined) {
    setFileError(null);
    if (!f) return;
    if (!isAllowedFile(f)) { setFileError("Please attach a PDF or DOCX file."); return; }
    if (f.size > MAX_BYTES) { setFileError("That file is over 5 MB. Please attach a smaller one."); return; }
    setFile(f);
    if (!input.trim()) setInput(RESUME_PROMPT);
  }

  function clearFile() {
    setFile(null);
    setSaveProfile(false);
    if (fileRef.current) fileRef.current.value = "";
  }

  async function send(raw?: string) {
    const text = (raw ?? input).trim() || (file ? RESUME_PROMPT : "");
    if (!text || sending) return;

    const ts = new Date().toISOString();
    const uKey = tmpKey("u");
    const aKey = tmpKey("a");
    const base = { category: null, citations: null, jobs: null, feedback: null, createdAt: ts };
    setMessages((ms) => [
      ...ms,
      { ...base, key: uKey, id: uKey, role: "user", content: text, meta: file ? { attachment: file.name } : {} },
      { ...base, key: aKey, id: aKey, role: "assistant", content: "", meta: {}, pending: true, status: "Thinking…" },
    ]);

    const fd = new FormData();
    fd.set("message", text);
    if (activeId) fd.set("conversationId", activeId);
    if (file) fd.set("file", file);
    fd.set("saveProfile", file && saveProfile ? "true" : "false");

    setInput("");
    clearFile();
    setSending(true);
    const ctrl = new AbortController();
    abortRef.current = ctrl;

    const fail = (msg: string) => patch(aKey, (m) => ({ ...m, pending: false, status: undefined, error: msg }));

    try {
      const res = await fetch("/api/chat", { method: "POST", body: fd, signal: ctrl.signal });
      if (res.status === 401) { router.replace("/login"); return; }
      if (!res.ok || !res.body) {
        const body = await res.json().catch(() => ({}));
        fail(body.error ?? (res.status === 429 ? "You are sending messages too fast. Please wait a moment." : "Something went wrong. Please try again."));
        return;
      }
      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let buf = "";
      let finished = false;
      const handle = (ev: ChatEvent) => {
        switch (ev.type) {
          case "meta":
            setActiveId(ev.conversationId);
            setMessages((ms) => ms.map((m) =>
              m.key === uKey ? { ...m, id: ev.userMessageId } : m.key === aKey ? { ...m, id: ev.assistantMessageId } : m));
            break;
          case "status": patch(aKey, (m) => ({ ...m, status: ev.text })); break;
          case "delta": patch(aKey, (m) => ({ ...m, content: m.content + ev.text, status: undefined })); break;
          case "replace": patch(aKey, (m) => ({ ...m, content: ev.text })); break;
          case "jobs": patch(aKey, (m) => ({ ...m, jobs: ev.jobs })); break;
          case "plan": patch(aKey, (m) => ({ ...m, meta: { ...m.meta, plan: ev.plan } })); break;
          case "step": patch(aKey, (m) => {
            const steps = [...(m.meta.steps ?? [])];
            const i = steps.findLastIndex((x) => x.tool === ev.step.tool && x.state === "start");
            if (ev.step.state !== "start" && i >= 0) steps[i] = ev.step; else steps.push(ev.step);
            return { ...m, meta: { ...m.meta, steps } };
          }); break;
          case "done":
            finished = true;
            patch(aKey, (m) => ({
              ...m, pending: false, status: undefined, category: ev.category, citations: ev.citations,
              // Citation markers are cut out mid-stream and can leave "word .": tidy the finished text.
              content: m.content.replace(/[ \t]+([,.;:!?])/g, "$1").replace(/,([.!?])/g, "$1"),
              meta: { ...m.meta, usage: ev.usage, ttfwMs: ev.ttfwMs, grounded: ev.grounded,
                groundingAction: ev.groundingAction, followUps: ev.followUps, guardrails: ev.guardrails,
                model: ev.agent?.model, promptVersion: ev.agent?.promptVersion },
            }));
            setTotalCost((c) => c + (ev.usage?.totalCostUsd ?? 0));
            break;
          case "error": finished = true; fail(ev.message); break;
        }
      };
      for (;;) {
        const { value, done } = await reader.read();
        if (value) buf += decoder.decode(value, { stream: true });
        let idx: number;
        while ((idx = buf.indexOf("\n\n")) >= 0) {
          const chunk = buf.slice(0, idx);
          buf = buf.slice(idx + 2);
          const data = chunk.split("\n").filter((l) => l.startsWith("data:")).map((l) => l.slice(5).trimStart()).join("\n");
          if (!data) continue;
          try { handle(JSON.parse(data) as ChatEvent); } catch { /* skip a malformed event */ }
        }
        if (done) break;
      }
      if (!finished) patch(aKey, (m) => ({ ...m, pending: false, status: undefined,
        error: m.content ? undefined : "The answer was cut off. Please try again." }));
    } catch (e) {
      if ((e as Error).name === "AbortError") return;
      fail("Network error. Check your connection and try again.");
    } finally {
      if (abortRef.current === ctrl) { setSending(false); abortRef.current = null; }
      loadConversations();
    }
  }

  async function sendFeedback(m: UIMessage, rating: NonNullable<ChatMessage["feedback"]>) {
    const prev = m.feedback;
    patch(m.key, (x) => ({ ...x, feedback: rating }));
    try {
      const res = await fetch("/api/feedback", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ messageId: m.id, rating }),
      });
      if (!res.ok) throw new Error();
    } catch {
      patch(m.key, (x) => ({ ...x, feedback: prev }));
    }
  }

  async function reportMessage(m: UIMessage, reason: string) {
    try {
      const res = await fetch("/api/feedback", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ messageId: m.id, rating: "unhappy", comment: `[report] ${reason}`.slice(0, 500) }),
      });
      if (!res.ok) return false;
      patch(m.key, (x) => ({ ...x, feedback: "unhappy" }));
      return true;
    } catch { return false; }
  }

  async function deleteConversation(id: string) {
    if (!window.confirm("Delete this chat permanently? Its messages and ratings cannot be recovered.")) return;
    const res = await fetch(`/api/conversations/${id}`, { method: "DELETE" }).catch(() => null);
    if (res?.ok) { if (id === activeId) newChat(); loadConversations(); }
  }

  async function deleteMyData() {
    if (!window.confirm("Delete ALL your chats, ratings and saved resume profile permanently? This cannot be undone.")) return;
    const res = await fetch("/api/me", { method: "DELETE" }).catch(() => null);
    if (res?.ok) { newChat(); setConversations([]); }
  }

  function stop() {
    abortRef.current?.abort();
    setSending(false);
    setMessages((ms) => ms.map((m) => (m.pending ? { ...m, pending: false, status: undefined, error: m.content ? undefined : "Stopped." } : m)));
  }

  async function logout() {
    await fetch("/api/logout", { method: "POST" }).catch(() => {});
    window.location.assign("/login");
  }

  const shown = query.trim()
    ? conversations.filter((c) => (c.title || "").toLowerCase().includes(query.trim().toLowerCase()))
    : conversations;
  const lastAssistant = [...messages].reverse().find((m) => m.role === "assistant")?.key;

  const activeTitle = activeId ? conversations.find((c) => c.id === activeId)?.title ?? title : "New chat";

  const roleName = isAdmin ? "Admin" : "Candidate";

  return (
    <div className="relative flex h-dvh gap-3 overflow-hidden md:p-3"
      onDragOver={(e) => { if (e.dataTransfer.types.includes("Files")) { e.preventDefault(); setDragging(true); } }}
      onDragLeave={(e) => { if (e.currentTarget === e.target || !e.relatedTarget) setDragging(false); }}
      onDrop={(e) => { e.preventDefault(); setDragging(false); pickFile(e.dataTransfer.files?.[0]); }}>
      {dragging && (
        <div className="fade pointer-events-none absolute inset-0 z-50 flex items-center justify-center bg-app/60 backdrop-blur-md">
          <div className="glass flex flex-col items-center rounded-[2rem] px-12 py-10 text-center">
            <span aria-hidden className="orb float h-16 w-16 rounded-full" />
            <p className="display mt-5 text-3xl font-medium text-ink">Drop your resume</p>
            <p className="mt-1 text-sm text-muted">PDF or DOCX, up to 5 MB · read in memory, not stored</p>
          </div>
        </div>
      )}

      {/* Sidebar */}
      {sidebarOpen && (
        <button aria-label="Close chat list" className="fade fixed inset-0 z-20 bg-ink/30 backdrop-blur-sm md:hidden" onClick={() => setSidebarOpen(false)} />
      )}
      <aside className={`glass fixed inset-y-0 left-0 z-30 flex w-[19rem] max-w-[86vw] flex-col transition-transform duration-300 md:static md:translate-x-0 md:rounded-[1.75rem] ${sidebarOpen ? "translate-x-0" : "-translate-x-full"}`}>
        <div className="flex items-center justify-between px-5 pb-2 pt-5">
          <Logo className="h-7" />
          <ThemeToggle />
        </div>
        <div className="space-y-2.5 px-4 pb-3 pt-2">
          <button type="button" onClick={newChat} className="pill-go w-full justify-between">
            <span className="text-sm">New chat</span>
            <span className="knob"><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" aria-hidden><path d="M12 5v14M5 12h14" /></svg></span>
          </button>
          <div className="flex items-center gap-2 rounded-full bg-panel/60 px-3 ring-1 ring-line/70 focus-within:ring-2 focus-within:ring-accent/40">
            <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className="shrink-0 text-muted" aria-hidden><circle cx="11" cy="11" r="7" /><path d="M20 20l-3.5-3.5" /></svg>
            <label htmlFor="chat-search" className="sr-only">Search chats</label>
            <input id="chat-search" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search chats"
              className="min-w-0 flex-1 bg-transparent py-2 text-sm text-ink outline-none placeholder:text-muted" />
          </div>
        </div>
        <p className="px-5 pb-1 text-[11px] font-medium uppercase tracking-[.14em] text-muted">Recent</p>
        <nav className="flex-1 overflow-y-auto px-2.5 pb-2" aria-label="Conversations">
          {shown.length === 0 && <p className="px-3 py-2 text-sm text-muted">{query ? "No chats match." : "No chats yet."}</p>}
          <ul className="space-y-1">
            {shown.map((c) => {
              const on = c.id === activeId;
              return (
                <li key={c.id} className="group relative">
                  <button type="button" onClick={() => openConversation(c.id)} aria-current={on ? "true" : undefined}
                    className={`w-full rounded-2xl px-3.5 py-2.5 pr-10 text-left transition ${on ? "bg-ink text-app shadow-lg" : "hover:bg-panel/70"}`}>
                    <div className="flex items-baseline justify-between gap-2">
                      <span className={`truncate text-sm font-medium ${on ? "text-app" : "text-ink"}`}>{c.title || "New chat"}</span>
                      <span className={`shrink-0 text-[11px] ${on ? "text-app/60" : "text-muted"}`}>{relTime(c.updatedAt, now)}</span>
                    </div>
                    <div className={`text-xs ${on ? "text-app/60" : "text-muted"}`}>
                      {c.messages} messages{showDetails && c.costUsd !== undefined ? ` · ${fmtUsd(Number(c.costUsd) || 0)}` : ""}
                    </div>
                  </button>
                  <button type="button" onClick={() => deleteConversation(c.id)} aria-label={`Delete chat ${c.title || ""}`} title="Delete chat"
                    className={`absolute right-2 top-1/2 -translate-y-1/2 rounded-full p-1.5 opacity-0 transition hover:text-red-500 focus:opacity-100 group-hover:opacity-100 ${on ? "text-app/70" : "text-muted"}`}>
                    <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden><path d="M3 6h18M8 6V4h8v2M19 6l-1 14H6L5 6" /></svg>
                  </button>
                </li>
              );
            })}
          </ul>
        </nav>
        <div className="m-3 space-y-2 rounded-2xl bg-panel/60 p-3 text-xs text-muted ring-1 ring-line/60">
          <div className="flex items-center gap-2.5">
            <span aria-hidden className="flex h-8 w-8 items-center justify-center rounded-full bg-ink text-sm font-semibold text-app">{roleName.charAt(0)}</span>
            <div className="min-w-0 flex-1">
              <p className="truncate text-sm font-medium text-ink">{roleName}</p>
              <p>{isAdmin ? "Full analytics" : "Private sample account"}</p>
            </div>
            <button type="button" onClick={logout} title="Log out" aria-label="Log out"
              className="rounded-full p-2 text-ink-2 transition hover:bg-ink/5">
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden><path d="M15 3h4a2 2 0 012 2v14a2 2 0 01-2 2h-4M10 17l5-5-5-5M15 12H3" /></svg>
            </button>
          </div>
          {isAdmin && (
            <label className="flex cursor-pointer items-center justify-between gap-2 pt-1">
              <span>Token analytics per chat</span>
              <input type="checkbox" role="switch" checked={details} onChange={toggleDetails} className="peer sr-only" />
              <span aria-hidden className="relative h-5 w-9 shrink-0 rounded-full bg-line transition peer-checked:bg-accent peer-focus-visible:ring-2 peer-focus-visible:ring-accent/50">
                <span className={`absolute top-0.5 h-4 w-4 rounded-full bg-panel shadow transition-all ${details ? "left-[1.15rem]" : "left-0.5"}`} />
              </span>
            </label>
          )}
          <button type="button" onClick={deleteMyData} className="text-muted underline-offset-2 hover:text-red-500 hover:underline">
            Delete my data
          </button>
        </div>
      </aside>

      {/* Main */}
      <main className="glass flex min-w-0 flex-1 flex-col overflow-hidden md:rounded-[1.75rem]">
        <header className="flex items-center gap-3 border-b border-line/50 px-4 py-3 sm:px-6">
          <button type="button" className="rounded-full p-2 text-ink-2 hover:bg-ink/5 md:hidden" aria-label="Open chat list" onClick={() => setSidebarOpen(true)}>
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden><path d="M4 7h16M4 12h10M4 17h16" /></svg>
          </button>
          <div className="min-w-0 flex-1">
            <h1 className="truncate text-lg font-medium tracking-tight text-ink">{activeTitle}</h1>
            <p className="flex items-center gap-1.5 text-xs text-muted">
              <span className={`h-1.5 w-1.5 rounded-full ${sending ? "animate-pulse bg-accent" : "bg-emerald-500"}`} aria-hidden />
              {sending ? "typing…" : showDetails ? `Conversation cost ${fmtUsd(totalCost)}` : "Alumnx AI Labs · online"}
            </p>
          </div>
          {isAdmin && (
            <Link href="/dashboard" className="pill-go text-sm">
              <span>Dashboard</span><span className="knob !h-7 !w-7"><ArrowIcon /></span>
            </Link>
          )}
        </header>

        <div className="chat-bg flex-1 overflow-y-auto">
          <div className="mx-auto flex max-w-3xl flex-col gap-3.5 px-4 py-6">
            {loadingConv && <div className="space-y-3" aria-label="Loading chat"><div className="shimmer h-10 w-2/3 rounded-3xl" /><div className="shimmer ml-auto h-8 w-1/2 rounded-3xl" /><div className="shimmer h-16 w-3/4 rounded-3xl" /></div>}
            {!loadingConv && messages.length === 0 && (
              <div className="rise mx-auto mt-2 w-full max-w-2xl">
                <div className="relative overflow-hidden rounded-[2rem] bg-panel/70 p-7 ring-1 ring-line/60 sm:p-9">
                  <div aria-hidden className="orb float absolute -right-12 -top-12 h-28 w-28 rounded-full opacity-90 sm:-right-14 sm:-top-14 sm:h-48 sm:w-48" />
                  <p className="display relative text-[clamp(2.4rem,7vw,3.75rem)] font-medium text-ink">Hello,</p>
                  <p className="display relative mt-1 text-[clamp(2.4rem,7vw,3.75rem)] font-medium text-muted/70">ask anything</p>
                  <p className="relative mt-5 max-w-md text-[15px] text-ink-2">
                    Programs, fees, cohorts and admissions, answered from the Alumnx Knowledge Base. Or drop your resume to find matching jobs.
                  </p>
                </div>
                <div className="mt-3 grid gap-3 sm:grid-cols-2">
                  {STARTERS.map((q, i) => (
                    <button key={q} type="button" onClick={() => send(q)} disabled={sending}
                      className="rise group flex items-center justify-between gap-3 rounded-[1.5rem] bg-panel/70 px-5 py-4 text-left text-[15px] text-ink ring-1 ring-line/60 transition hover:-translate-y-0.5 hover:bg-panel"
                      style={{ animationDelay: `${0.06 * (i + 1)}s` }}>
                      {q}
                      <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-subtle text-ink-2 transition group-hover:bg-ink group-hover:text-app"><ArrowIcon /></span>
                    </button>
                  ))}
                  <button type="button" onClick={() => { setInput(RESUME_PROMPT); fileRef.current?.click(); }}
                    className="rise flex items-end justify-between gap-3 rounded-[1.5rem] bg-ink px-5 py-4 text-left text-app transition hover:-translate-y-0.5"
                    style={{ animationDelay: ".24s" }}>
                    <span><span className="block text-lg">Resume to jobs</span><span className="text-sm text-app/55">Upload a PDF or DOCX</span></span>
                    <span className="text-sm">Discover</span>
                  </button>
                </div>
              </div>
            )}
            {messages.map((m) => (
              <MessageBubble key={m.key} m={m} onFeedback={sendFeedback} onReport={reportMessage} onAsk={(q) => send(q)} showDetails={showDetails}
                showFollowUps={m.key === lastAssistant && !sending} />
            ))}
            <div ref={bottomRef} />
          </div>
        </div>

        {/* Composer */}
        <form className="px-3 pb-2 pt-2 sm:px-6" onSubmit={(e) => { e.preventDefault(); send(); }}>
          <div className="mx-auto max-w-3xl">
            {(file || fileError) && (
              <div className="rise mb-2 flex flex-wrap items-center gap-2 px-1">
                {file && (
                  <span className="inline-flex max-w-full items-center gap-2 rounded-full bg-ink py-1 pl-1 pr-2 text-sm text-app">
                    <span aria-hidden className="orb h-6 w-6 rounded-full" />
                    <span className="truncate">{file.name}</span>
                    <span className="text-xs text-app/55">{Math.ceil(file.size / 1024)} KB</span>
                    <button type="button" onClick={clearFile} aria-label="Remove attachment" className="rounded-full px-1.5 text-app/70 hover:bg-app/10 hover:text-app">✕</button>
                  </span>
                )}
                {file && (
                  <label className="inline-flex items-center gap-1.5 text-sm text-ink-2">
                    <input type="checkbox" checked={saveProfile} onChange={(e) => setSaveProfile(e.target.checked)} className="h-4 w-4 accent-[var(--accent)]" />
                    Save my skills profile for follow-ups
                  </label>
                )}
                {fileError && <p role="alert" className="text-sm text-red-600">{fileError}</p>}
                {file && (
                  <p className="basis-full text-[11px] text-muted">
                    🔒 Read in memory and not stored. Email, phone, links and address are removed before the AI sees it.
                    Only your skills summary is kept, and only if you tick the box.
                  </p>
                )}
              </div>
            )}
            <div className="flex items-end gap-2 rounded-[1.75rem] bg-panel/80 p-1.5 shadow-[0_14px_40px_-22px_rgba(60,40,20,.45)] ring-1 ring-line/70 transition focus-within:ring-2 focus-within:ring-accent/40">
              <input ref={fileRef} type="file" className="hidden"
                accept=".pdf,.docx,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document"
                onChange={(e) => pickFile(e.target.files?.[0])} />
              <button type="button" onClick={() => fileRef.current?.click()} aria-label="Attach resume (PDF or DOCX, up to 5 MB)"
                title="Attach resume (PDF or DOCX, up to 5 MB)"
                className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-subtle text-ink-2 transition hover:bg-line">
                <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden>
                  <path d="M21.44 11.05l-9.19 9.19a6 6 0 01-8.49-8.49l9.19-9.19a4 4 0 015.66 5.66l-9.2 9.19a2 2 0 01-2.83-2.83l8.49-8.48" />
                </svg>
              </button>
              <label htmlFor="composer" className="sr-only">Message</label>
              <textarea id="composer" ref={textRef} value={input} rows={1} maxLength={4000}
                onChange={(e) => setInput(e.target.value)}
                onPaste={(e) => { const f = e.clipboardData.files?.[0]; if (f) { e.preventDefault(); pickFile(f); } }}
                onKeyDown={(e) => {
                  if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); send(); }
                }}
                placeholder="Type a message"
                className="max-h-40 min-h-[40px] flex-1 resize-none bg-transparent px-1 py-2 text-[15px] text-ink outline-none placeholder:text-muted"
                style={{ fieldSizing: "content" } as React.CSSProperties} />
              {sending ? (
                <button type="button" onClick={stop} aria-label="Stop generating" title="Stop"
                  className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-ink text-app transition hover:opacity-80">
                  <svg width="13" height="13" viewBox="0 0 24 24" fill="currentColor" aria-hidden><rect x="5" y="5" width="14" height="14" rx="3" /></svg>
                </button>
              ) : (
                <button type="submit" disabled={!input.trim() && !file} aria-label="Send"
                  className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-ink text-app transition hover:translate-x-0.5 disabled:opacity-30 disabled:hover:translate-x-0">
                  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" aria-hidden><path d="M5 12h14M13 6l6 6-6 6" /></svg>
                </button>
              )}
            </div>
            <p className="pt-1.5 text-center text-[10px] text-muted">AI assistant · answers come from the Alumnx Knowledge Base and can be wrong</p>
          </div>
        </form>
      </main>
    </div>
  );
}
