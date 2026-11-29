import type { BilingualPair } from "@artspec/ui-astro/RfcBilingualReader.astro";
import { withBase } from "./rfcs";

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function rewriteHref(href: string): string {
  const zhRfc = /^(?:\.\/)?(RFC-\d{4}-[a-z0-9-]+)\.zh\.md$/i.exec(href);
  if (zhRfc) return withBase(`zh/rfcs/${zhRfc[1]!.toLowerCase()}/`);
  const enRfc = /^(?:\.\/)?(RFC-\d{4}-[a-z0-9-]+)\.md$/i.exec(href);
  if (enRfc) return withBase(`rfcs/${enRfc[1]!.toLowerCase()}/`);
  return href;
}

function renderInline(raw: string): string {
  const tokens: string[] = [];
  const placeholder = (html: string) => {
    const id = tokens.length;
    tokens.push(html);
    return `\u0000${id}\u0000`;
  };

  let s = raw.replace(/`([^`]+)`/g, (_, code: string) => placeholder(`<code>${escapeHtml(code)}</code>`));
  s = escapeHtml(s);
  s = s.replace(/\[([^\]]+)\]\(([^)]+)\)/g, (_, label: string, url: string) => {
    const target = rewriteHref(url);
    const ext = /^https?:\/\//.test(target);
    const attrs = ext ? ' target="_blank" rel="noopener noreferrer"' : "";
    return placeholder(`<a href="${escapeHtml(target)}"${attrs}>${label}</a>`);
  });
  s = s.replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>");
  s = s.replace(/(^|[^*])\*([^*]+)\*(?!\*)/g, "$1<em>$2</em>");
  return s.replace(/\u0000(\d+)\u0000/g, (_, idx: string) => tokens[Number(idx)] ?? "");
}

function slugifyHeading(text: string): string {
  return text
    .toLowerCase()
    .replace(/[`*_~]/g, "")
    .replace(/[^\p{L}\p{N}\s-]/gu, "")
    .trim()
    .replace(/\s+/g, "-");
}

export interface TocHeading {
  depth: number;
  slug: string;
  text: string;
}

/** Extract `##` and `###` headings with anchor slugs matching `renderRfcMarkdown`. */
export function extractTocHeadings(raw: string): TocHeading[] {
  const cleaned = raw.replace(/\r\n/g, "\n").replace(/<!--[\s\S]*?-->/g, "");
  const out: TocHeading[] = [];
  let inFence = false;
  for (const line of cleaned.split("\n")) {
    const t = line.trim();
    if (/^```/.test(t)) {
      inFence = !inFence;
      continue;
    }
    if (inFence) continue;
    const m = /^(#{2,3})\s+(.+)$/.exec(t);
    if (!m) continue;
    const text = m[2]!.trim().replace(/\*\*([^*]+)\*\*/g, "$1").replace(/`([^`]+)`/g, "$1");
    out.push({ depth: m[1]!.length, slug: slugifyHeading(m[2]!.trim()), text });
  }
  return out;
}

export interface RenderRfcMarkdownOptions {
  /** Strip leading `- Key: Value` header bullets before the first `##` heading (rendered inside `<RfcMeta>`). */
  stripHeaderFields?: boolean;
  /** Strip `## Changes` / `## 变更记录` section (rendered separately via `<RfcChanges>`). */
  stripChangesSection?: boolean;
}

/**
 * Render an RFC Markdown document into an array of top-level HTML blocks, stripping HTML comments,
 * the leading H1, and optional header fields / Changes section.
 */
export function renderRfcBlocks(raw: string, options: RenderRfcMarkdownOptions = {}): string[] {
  let cleaned = raw.replace(/\r\n/g, "\n").replace(/<!--[\s\S]*?-->/g, "");
  if (options.stripChangesSection) {
    const m = /^##\s+(?:Changes|变更记录)\s*$/m.exec(cleaned);
    if (m) {
      const before = cleaned.slice(0, m.index).trimEnd();
      const after = cleaned.slice(m.index + m[0].length);
      const next = after.search(/\n##\s+/);
      cleaned = next >= 0 ? `${before}\n\n${after.slice(next + 1)}` : before;
    }
  }
  const lines = cleaned.split("\n");
  const out: string[] = [];
  let i = 0;

  // Skip leading blank lines, leading H1, and optional sibling language switcher line
  while (i < lines.length && lines[i]!.trim() === "") i++;
  if (i < lines.length && /^#\s+/.test(lines[i]!)) i++;
  while (i < lines.length && lines[i]!.trim() === "") i++;
  if (i < lines.length && /^\[(?:中文版|English)\]\(RFC-[^)]+\.md\)\s*$/.test(lines[i]!.trim())) {
    i++;
  }
  if (options.stripHeaderFields) {
    while (i < lines.length && lines[i]!.trim() === "") i++;
    while (i < lines.length) {
      const t = lines[i]!.trim();
      if (t === "" || /^##\s+/.test(t)) break;
      if (!/^[-*]\s+([^:：]+)[:：]\s*(.+)$/.test(t)) break;
      i++;
    }
  }

  while (i < lines.length) {
    const line = lines[i]!;
    const trimmed = line.trim();

    if (trimmed === "") {
      i++;
      continue;
    }

    // Fenced code block
    if (/^```/.test(trimmed)) {
      const codeLines: string[] = [];
      i++;
      while (i < lines.length && !/^```/.test(lines[i]!.trim())) {
        codeLines.push(lines[i]!);
        i++;
      }
      if (i < lines.length) i++;
      out.push(`<pre><code>${escapeHtml(codeLines.join("\n"))}</code></pre>`);
      continue;
    }

    // Headings (##, ###, ####)
    const hMatch = /^(#{2,4})\s+(.+)$/.exec(trimmed);
    if (hMatch) {
      const level = hMatch[1]!.length;
      const text = hMatch[2]!.trim();
      const id = slugifyHeading(text);
      out.push(`<h${level} id="${escapeHtml(id)}">${renderInline(text)}</h${level}>`);
      i++;
      continue;
    }

    // Blockquote
    if (/^>\s?/.test(trimmed)) {
      const qLines: string[] = [];
      while (i < lines.length && /^>\s?/.test(lines[i]!.trim())) {
        qLines.push(lines[i]!.trim().replace(/^>\s?/, ""));
        i++;
      }
      out.push(`<blockquote><p>${renderInline(qLines.join(" "))}</p></blockquote>`);
      continue;
    }

    // Table
    if (trimmed.includes("|") && i + 1 < lines.length && /^\|?[\s:-]+\|[\s|:-]*$/.test(lines[i + 1]!.trim())) {
      const splitRow = (r: string) =>
        r
          .trim()
          .replace(/^\|/, "")
          .replace(/\|$/, "")
          .split("|")
          .map((c) => c.trim());
      const headers = splitRow(line);
      i += 2;
      const rows: string[][] = [];
      while (i < lines.length && lines[i]!.trim().includes("|") && lines[i]!.trim() !== "") {
        rows.push(splitRow(lines[i]!));
        i++;
      }
      const thead = `<thead><tr>${headers.map((h) => `<th>${renderInline(h)}</th>`).join("")}</tr></thead>`;
      const tbody = `<tbody>${rows.map((r) => `<tr>${r.map((c) => `<td>${renderInline(c)}</td>`).join("")}</tr>`).join("")}</tbody>`;
      out.push(`<table>${thead}${tbody}</table>`);
      continue;
    }

    // Unordered list
    if (/^[-*]\s+/.test(trimmed)) {
      const items: string[] = [];
      while (i < lines.length && /^[-*]\s+/.test(lines[i]!.trim())) {
        items.push(`<li>${renderInline(lines[i]!.trim().replace(/^[-*]\s+/, ""))}</li>`);
        i++;
      }
      out.push(`<ul>${items.join("")}</ul>`);
      continue;
    }

    // Ordered list
    if (/^\d+\.\s+/.test(trimmed)) {
      const items: string[] = [];
      while (i < lines.length && /^\d+\.\s+/.test(lines[i]!.trim())) {
        items.push(`<li>${renderInline(lines[i]!.trim().replace(/^\d+\.\s+/, ""))}</li>`);
        i++;
      }
      out.push(`<ol>${items.join("")}</ol>`);
      continue;
    }

    // Paragraph
    const pLines: string[] = [];
    while (
      i < lines.length &&
      lines[i]!.trim() !== "" &&
      !/^(#{2,4}\s+|```|>\s?|[-*]\s+|\d+\.\s+)/.test(lines[i]!.trim())
    ) {
      pLines.push(lines[i]!.trim());
      i++;
    }
    out.push(`<p>${renderInline(pLines.join(" "))}</p>`);
  }

  return out;
}

export function renderRfcMarkdown(raw: string, options: RenderRfcMarkdownOptions = {}): string {
  return renderRfcBlocks(raw, options).join("\n");
}

function splitIntoSections(blocks: readonly string[]): string[][] {
  const sections: string[][] = [];
  let cur: string[] = [];
  for (const b of blocks) {
    if (/^<h2[\s>]/i.test(b) && cur.length > 0) {
      sections.push(cur);
      cur = [b];
    } else {
      cur.push(b);
    }
  }
  if (cur.length > 0) sections.push(cur);
  return sections;
}

/**
 * Align English and Chinese HTML blocks section-by-section (snapping on every `<h2>`)
 * for W3C-style parallel bilingual rendering.
 */
export function alignBilingualBlocks(
  enBlocks: readonly string[],
  zhBlocks: readonly string[],
): BilingualPair[] {
  const enSecs = splitIntoSections(enBlocks);
  const zhSecs = splitIntoSections(zhBlocks);
  const count = Math.max(enSecs.length, zhSecs.length);
  const pairs: BilingualPair[] = [];

  for (let s = 0; s < count; s++) {
    const eb = enSecs[s] ?? [];
    const zb = zhSecs[s] ?? [];
    const rows = Math.max(eb.length, zb.length);
    for (let r = 0; r < rows; r++) {
      pairs.push({
        isSectionStart: s > 0 && r === 0,
        enHtml: eb[r] ?? "",
        zhHtml: zb[r] ?? "",
      });
    }
  }
  return pairs;
}
