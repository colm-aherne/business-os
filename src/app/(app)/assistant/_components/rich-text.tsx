import { Fragment } from "react";
import { cn } from "@/lib/utils";

/*
 * A tiny, safe formatter for assistant replies: paragraphs, "-"/"*"/"1." lists, ### headings, **bold** and `code`.
 * It builds React elements from text only (never HTML), so nothing in a reply can inject markup.
 * Lines starting "Suggestion:" are set apart, so recommendations read differently from facts (PRD 5.2).
 */

function inline(text: string, key: string) {
  const parts = text.split(/(\*\*[^*]+\*\*|`[^`]+`)/g);
  return parts.map((p, i) => {
    if (p.startsWith("**") && p.endsWith("**") && p.length > 4) return <strong key={`${key}-${i}`}>{p.slice(2, -2)}</strong>;
    if (p.startsWith("`") && p.endsWith("`") && p.length > 2)
      return (
        <code key={`${key}-${i}`} className="rounded bg-muted px-1 py-0.5 font-mono text-[0.85em]">
          {p.slice(1, -1)}
        </code>
      );
    return <Fragment key={`${key}-${i}`}>{p}</Fragment>;
  });
}

type Block = { kind: "p" | "ul" | "ol" | "h" | "suggest"; lines: string[] };

function blocks(text: string): Block[] {
  const out: Block[] = [];
  for (const raw of text.replace(/\r/g, "").split("\n")) {
    const line = raw.trimEnd();
    if (!line.trim()) {
      out.push({ kind: "p", lines: [] });
      continue;
    }
    const ul = line.match(/^\s*[-*•]\s+(.*)$/);
    const ol = line.match(/^\s*\d+[.)]\s+(.*)$/);
    const h = line.match(/^#{1,4}\s+(.*)$/);
    const sug = line.match(/^\s*(?:\*\*)?suggestion:?(?:\*\*)?:?\s*(.*)$/i);
    const last = out[out.length - 1];
    if (h) out.push({ kind: "h", lines: [h[1]] });
    else if (sug) out.push({ kind: "suggest", lines: [sug[1]] });
    else if (ul) {
      if (last?.kind === "ul") last.lines.push(ul[1]);
      else out.push({ kind: "ul", lines: [ul[1]] });
    } else if (ol) {
      if (last?.kind === "ol") last.lines.push(ol[1]);
      else out.push({ kind: "ol", lines: [ol[1]] });
    }
    else if (last?.kind === "p" && last.lines.length) last.lines.push(line);
    else out.push({ kind: "p", lines: [line] });
  }
  return out.filter((b) => b.lines.length);
}

export function RichText({ text, className }: { text: string; className?: string }) {
  return (
    <div className={cn("grid gap-2.5 text-sm leading-relaxed", className)}>
      {blocks(text).map((b, i) => {
        const k = `b${i}`;
        if (b.kind === "h") return <p key={k} className="font-semibold">{inline(b.lines[0], k)}</p>;
        if (b.kind === "suggest")
          return (
            <p key={k} className="rounded-md border-l-2 border-ai bg-ai-muted px-3 py-2">
              <span className="mr-1.5 text-xs font-medium text-ai uppercase">Suggestion</span>
              {inline(b.lines[0], k)}
            </p>
          );
        if (b.kind === "ul" || b.kind === "ol") {
          const List = b.kind === "ul" ? "ul" : "ol";
          return (
            <List key={k} className={cn("grid gap-1 pl-5", b.kind === "ul" ? "list-disc" : "list-decimal")}>
              {b.lines.map((l, j) => (
                <li key={`${k}-${j}`}>{inline(l, `${k}-${j}`)}</li>
              ))}
            </List>
          );
        }
        return (
          <p key={k} className="whitespace-pre-wrap">
            {inline(b.lines.join("\n"), k)}
          </p>
        );
      })}
    </div>
  );
}
