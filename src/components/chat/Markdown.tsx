import { Fragment, type ReactNode } from "react";

// Markdown-lite for model text: paragraphs, line breaks, headings, lists, **bold**, *italic*,
// `code` and links. Everything renders as React text nodes, so model output is always escaped.

const INLINE = /(\*\*[^*\n]+\*\*|\[[^\]\n]+\]\([^)\s]+\)|https?:\/\/[^\s<>()]+[^\s<>().,;:!?'"]|`[^`\n]+`|\*[^*\s][^*\n]*\*)/g;

function safeHref(url: string): string | null {
  try {
    const u = new URL(url);
    return u.protocol === "https:" || u.protocol === "http:" || u.protocol === "mailto:" ? u.toString() : null;
  } catch {
    return null;
  }
}

function link(href: string, label: ReactNode, key: number) {
  return (
    <a key={key} href={href} target="_blank" rel="noopener noreferrer"
      className="break-words font-medium text-accent-ink underline decoration-accent/40 underline-offset-2 hover:decoration-accent">
      {label}
    </a>
  );
}

function inline(text: string): ReactNode[] {
  const out: ReactNode[] = [];
  let last = 0;
  let k = 0;
  for (const m of text.matchAll(INLINE)) {
    const t = m[0];
    const i = m.index ?? 0;
    if (i > last) out.push(text.slice(last, i));
    last = i + t.length;
    if (t.startsWith("**")) out.push(<strong key={k++} className="font-semibold">{t.slice(2, -2)}</strong>);
    else if (t.startsWith("`")) out.push(<code key={k++} className="rounded bg-black/5 px-1 font-mono text-[0.9em]">{t.slice(1, -1)}</code>);
    else if (t.startsWith("[")) {
      const mm = /^\[([^\]]+)\]\(([^)]+)\)$/.exec(t);
      const href = mm ? safeHref(mm[2]) : null;
      out.push(href && mm ? link(href, mm[1], k++) : t);
    } else if (t.startsWith("*")) out.push(<em key={k++}>{t.slice(1, -1)}</em>);
    else {
      const href = safeHref(t);
      out.push(href ? link(href, t, k++) : t);
    }
  }
  if (last < text.length) out.push(text.slice(last));
  return out;
}

type Block =
  | { kind: "p"; lines: string[] }
  | { kind: "h"; text: string }
  | { kind: "ul" | "ol"; items: string[] };

const asP = (b: Block) => b as Extract<Block, { kind: "p" }>;

function parse(src: string): Block[] {
  const blocks: Block[] = [];
  let cur = null as Block | null;
  const flush = () => { if (cur) blocks.push(cur); cur = null; };
  for (const raw of src.replace(/\r\n/g, "\n").split("\n")) {
    const line = raw.trimEnd();
    if (!line.trim()) { flush(); continue; }
    const h = /^\s{0,3}#{1,6}\s+(.*)$/.exec(line);
    const ul = /^\s*[-*•]\s+(.*)$/.exec(line);
    const ol = /^\s*\d+[.)]\s+(.*)$/.exec(line);
    if (h) { flush(); blocks.push({ kind: "h", text: h[1] }); }
    else if (ul || ol) {
      const kind = ul ? "ul" : "ol";
      const text = (ul ?? ol)![1];
      if (cur && cur.kind === kind) cur.items.push(text);
      else { flush(); cur = { kind, items: [text] }; }
    } else if (cur && (cur.kind === "ul" || cur.kind === "ol") && /^\s{2,}/.test(raw)) {
      cur.items[cur.items.length - 1] += " " + line.trim();
    } else if (cur && cur.kind === "p") cur.lines.push(line);
    else { flush(); cur = { kind: "p", lines: [line] }; }
  }
  flush();
  return blocks;
}

export default function Markdown({ text }: { text: string }) {
  return (
    <div className="space-y-2 break-words text-[15px] leading-relaxed">
      {parse(text).map((b, i) => {
        if (b.kind === "h") return <p key={i} className="font-semibold">{inline(b.text)}</p>;
        if (b.kind === "ul")
          return <ul key={i} className="list-disc space-y-1 pl-5">{b.items.map((t, j) => <li key={j}>{inline(t)}</li>)}</ul>;
        if (b.kind === "ol")
          return <ol key={i} className="list-decimal space-y-1 pl-5">{b.items.map((t, j) => <li key={j}>{inline(t)}</li>)}</ol>;
        return (
          <p key={i}>
            {asP(b).lines.map((l, j) => <Fragment key={j}>{j > 0 && <br />}{inline(l)}</Fragment>)}
          </p>
        );
      })}
    </div>
  );
}
