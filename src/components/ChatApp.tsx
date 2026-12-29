"use client";

import { useRouter } from "next/navigation";
import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import type { ChatEvent, ChatMessage, ConversationSummary } from "@/server/types";
import MessageBubble, { type UIMessage } from "./MessageBubble";
import { fmtUsd, relTime } from "./format";
import ThemeToggle from "./ThemeToggle";

const MAX_BYTES = 5 * 1024 * 1024;
const STARTERS = [
  "When does the next cohort start?",
  "How much does the AI FDE Accelerator cost?",
  "What will I learn in the AI FDE Accelerator?",
];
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
  // Admins can switch the agent trace off (e.g. to see the learner view); learners never get it.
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
                groundingAction: ev.groundingAction, followUps: ev.followUps, guardrails: ev.guardrails },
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
    router.replace("/login");
  }

  const shown = query.trim()
    ? conversations.filter((c) => (c.title || "").toLowerCase().includes(query.trim().toLowerCase()))
    : conversations;
  const lastAssistant = [...messages].reverse().find((m) => m.role === "assistant")?.key;

  const activeTitle = activeId ? conversations.find((c) => c.id === activeId)?.title ?? title : "New chat";

  return (
    <div className="relative flex h-dvh overflow-hidden bg-app"
      onDragOver={(e) => { if (e.dataTransfer.types.includes("Files")) { e.preventDefault(); setDragging(true); } }}
      onDragLeave={(e) => { if (e.currentTarget === e.target || !e.relatedTarget) setDragging(false); }}
      onDrop={(e) => { e.preventDefault(); setDragging(false); pickFile(e.dataTransfer.files?.[0]); }}>
      {dragging && (
        <div className="pointer-events-none absolute inset-0 z-50 flex items-center justify-center bg-wa-dark/70 backdrop-blur-sm">
          <div className="rounded-2xl border-2 border-dashed border-white/80 px-8 py-6 text-center text-white">
            <div className="text-3xl" aria-hidden>📄</div>
            <p className="mt-1 font-semibold">Drop your resume here</p>
            <p className="text-sm text-white/80">PDF or DOCX, up to 5 MB</p>
          </div>
        </div>
      )}
      {/* Sidebar */}
      {sidebarOpen && (
        <button aria-label="Close chat list" className="fixed inset-0 z-20 bg-black/30 md:hidden" onClick={() => setSidebarOpen(false)} />
      )}
      <aside className={`fixed inset-y-0 left-0 z-30 flex w-72 max-w-[85vw] flex-col border-r border-line bg-panel transition-transform md:static md:translate-x-0 ${sidebarOpen ? "translate-x-0" : "-translate-x-full"}`}>
        <div className="flex items-center justify-between bg-head px-4 py-3 text-white">
          <div className="flex items-center gap-2">
            <span aria-hidden className="flex h-8 w-8 items-center justify-center rounded-full bg-wa-green font-bold text-wa-dark">A</span>
            <span className="font-semibold">Alumnx Assistant</span>
          </div>
          <ThemeToggle />
        </div>
        <div className="space-y-2 p-3">
          <button type="button" onClick={newChat}
            className="w-full rounded-full bg-wa-teal px-4 py-2 text-sm font-semibold text-white hover:bg-wa-dark">
            + New chat
          </button>
          <label htmlFor="chat-search" className="sr-only">Search chats</label>
          <input id="chat-search" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search chats"
            className="w-full rounded-full border border-line bg-subtle px-3 py-1.5 text-sm outline-none focus:ring-2 focus:ring-wa-teal/40" />
        </div>
        <nav className="flex-1 overflow-y-auto" aria-label="Conversations">
          {shown.length === 0 && <p className="px-4 py-2 text-sm text-muted">{query ? "No chats match." : "No chats yet."}</p>}
          <ul>
            {shown.map((c) => (
              <li key={c.id} className="group relative">
                <button type="button" onClick={() => openConversation(c.id)} aria-current={c.id === activeId ? "true" : undefined}
                  className={`w-full border-b border-line px-4 py-2.5 pr-10 text-left hover:bg-subtle ${c.id === activeId ? "bg-accent-soft" : ""}`}>
                  <div className="flex items-baseline justify-between gap-2">
                    <span className="truncate text-sm font-medium text-ink">{c.title || "New chat"}</span>
                    <span className="shrink-0 text-[11px] text-muted">{relTime(c.updatedAt, now)}</span>
                  </div>
                  <div className="text-xs text-muted">{c.messages} messages{showDetails && c.costUsd !== undefined ? ` · ${fmtUsd(Number(c.costUsd) || 0)}` : ""}</div>
                </button>
                <button type="button" onClick={() => deleteConversation(c.id)} aria-label={`Delete chat ${c.title || ""}`}
                  title="Delete chat"
                  className="absolute right-2 top-1/2 -translate-y-1/2 rounded p-1 text-muted opacity-0 transition hover:text-red-600 focus:opacity-100 group-hover:opacity-100">
                  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden><path d="M3 6h18M8 6V4h8v2M19 6l-1 14H6L5 6" /></svg>
                </button>
              </li>
            ))}
          </ul>
        </nav>
        <div className="space-y-1 border-t border-line px-4 py-3 text-xs text-muted">
          <div>Signed in as <span className="font-medium text-ink">{username}</span>{isAdmin && <span className="ml-1 rounded bg-accent-soft px-1 text-[10px] font-semibold uppercase text-wa-teal">admin</span>}</div>
          {isAdmin && (
            <label className="flex cursor-pointer items-center gap-1.5">
              <input type="checkbox" checked={details} onChange={toggleDetails} className="h-3.5 w-3.5 accent-[#128c7e]" />
              Show agent details (tools, tokens, cost)
            </label>
          )}
          <button type="button" onClick={deleteMyData} className="text-muted underline-offset-2 hover:text-red-600 hover:underline">
            Delete my data
          </button>
        </div>
      </aside>

      {/* Main */}
      <main className="flex min-w-0 flex-1 flex-col">
        <header className="flex items-center gap-2 bg-head px-3 py-2.5 text-white shadow-sm">
          <button type="button" className="rounded p-1.5 hover:bg-white/10 md:hidden" aria-label="Open chat list" onClick={() => setSidebarOpen(true)}>
            <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden><path d="M4 6h16M4 12h16M4 18h16" /></svg>
          </button>
          <div className="min-w-0 flex-1">
            <h1 className="truncate font-semibold">{activeTitle}</h1>
            <p className="text-xs text-white/80">
              {sending ? <span className="inline-flex items-center gap-1"><span className="h-1.5 w-1.5 animate-pulse rounded-full bg-wa-green" /> agent working…</span>
                : showDetails ? <>Conversation cost {fmtUsd(totalCost)}</> : <>Answers from the Alumnx Knowledge Base</>}
            </p>
          </div>
          {isAdmin && (
            <Link href="/dashboard" className="rounded-full px-3 py-1 text-sm hover:bg-white/10">Dashboard</Link>
          )}
          <button type="button" onClick={logout} className="rounded-full px-3 py-1 text-sm hover:bg-white/10">Log out</button>
        </header>

        <div className="chat-bg flex-1 overflow-y-auto">
          <div className="mx-auto flex max-w-3xl flex-col gap-3 px-3 py-4">
            {loadingConv && <div className="space-y-3" aria-label="Loading chat"><div className="shimmer h-10 w-2/3 rounded-2xl" /><div className="shimmer ml-auto h-8 w-1/2 rounded-2xl" /><div className="shimmer h-16 w-3/4 rounded-2xl" /></div>}
            {!loadingConv && messages.length === 0 && (
              <div className="rise mx-auto mt-6 max-w-md rounded-2xl bg-panel/90 p-5 text-center shadow-sm ring-1 ring-line">
                <div aria-hidden className="mx-auto mb-2 flex h-12 w-12 items-center justify-center rounded-full bg-gradient-to-br from-wa-green to-wa-teal text-xl font-bold text-white shadow">A</div>
                <h2 className="text-lg font-semibold text-ink">Hi {username}, how can I help?</h2>
                <p className="mt-1 text-sm text-muted">
                  Ask about Alumnx AI Labs programs, fees, cohorts and admissions, or upload your resume to find matching jobs.
                </p>
                <div className="mt-4 flex flex-col gap-2">
                  {STARTERS.map((s) => (
                    <button key={s} type="button" onClick={() => send(s)} disabled={sending}
                      className="rounded-full bg-accent-soft px-4 py-2 text-sm text-wa-dark hover:bg-accent-soft-2 dark:text-emerald-200">{s}</button>
                  ))}
                  <button type="button" onClick={() => { setInput(RESUME_PROMPT); fileRef.current?.click(); }}
                    className="rounded-full bg-accent-soft px-4 py-2 text-sm text-wa-dark hover:bg-accent-soft-2 dark:text-emerald-200">
                    📎 Upload my resume and find jobs
                  </button>
                </div>
                <p className="mt-4 text-[11px] text-muted">Tip: drag a resume anywhere onto this window. Answers come only from the Alumnx Knowledge Base.</p>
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
        <form className="border-t border-line bg-app px-2 py-2 sm:px-4"
          onSubmit={(e) => { e.preventDefault(); send(); }}>
          <div className="mx-auto max-w-3xl">
            {(file || fileError) && (
              <div className="mb-2 flex flex-wrap items-center gap-2 px-1">
                {file && (
                  <span className="inline-flex max-w-full items-center gap-1 rounded-full bg-panel px-3 py-1 text-sm shadow-sm ring-1 ring-line">
                    <span aria-hidden>📎</span>
                    <span className="truncate">{file.name}</span>
                    <span className="text-xs text-muted">({Math.ceil(file.size / 1024)} KB)</span>
                    <button type="button" onClick={clearFile} aria-label="Remove attachment"
                      className="ml-1 rounded-full px-1 text-muted hover:bg-subtle hover:text-ink">✕</button>
                  </span>
                )}
                {file && (
                  <label className="inline-flex items-center gap-1.5 text-sm text-ink-2">
                    <input type="checkbox" checked={saveProfile} onChange={(e) => setSaveProfile(e.target.checked)}
                      className="h-4 w-4 accent-[#128c7e]" />
                    Save my skills profile for follow-ups
                  </label>
                )}
                {fileError && <p role="alert" className="text-sm text-red-700">{fileError}</p>}
                {file && (
                  <p className="basis-full text-[11px] text-muted">
                    🔒 Your resume is read in memory and not stored. Email, phone, links and address are removed before the AI sees it.
                    Only your skills summary is kept, and only if you tick the box. You can delete your data at any time.
                  </p>
                )}
              </div>
            )}
            <div className="flex items-end gap-2">
              <input ref={fileRef} type="file" className="hidden"
                accept=".pdf,.docx,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document"
                onChange={(e) => pickFile(e.target.files?.[0])} />
              <button type="button" onClick={() => fileRef.current?.click()} aria-label="Attach resume (PDF or DOCX, up to 5 MB)"
                title="Attach resume (PDF or DOCX, up to 5 MB)"
                className="mb-0.5 rounded-full p-2.5 text-muted hover:bg-subtle">
                <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden>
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
                className="max-h-40 min-h-[44px] flex-1 resize-none rounded-3xl border-0 bg-panel text-ink placeholder:text-muted px-4 py-2.5 text-[15px] shadow-sm outline-none focus:ring-2 focus:ring-wa-teal/40"
                style={{ fieldSizing: "content" } as React.CSSProperties} />
              {sending ? (
                <button type="button" onClick={stop} aria-label="Stop generating" title="Stop"
                  className="mb-0.5 flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-red-600 text-white hover:bg-red-700">
                  <svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor" aria-hidden><rect x="6" y="6" width="12" height="12" rx="2" /></svg>
                </button>
              ) : (
              <button type="submit" disabled={!input.trim() && !file} aria-label="Send"
                className="mb-0.5 flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-wa-teal text-white hover:bg-wa-dark disabled:opacity-50">
                <svg width="20" height="20" viewBox="0 0 24 24" fill="currentColor" aria-hidden><path d="M2 21l21-9L2 3v7l15 2-15 2z" /></svg>
              </button>
              )}
            </div>
          </div>
        </form>
      </main>
    </div>
  );
}
