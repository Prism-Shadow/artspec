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

export type MdBlock =
  | { kind: "heading"; level: number; id: string; html: string }
  | { kind: "paragraph"; html: string }
  | { kind: "blockquote"; html: string }
  | { kind: "list"; ordered: boolean; items: string[] }
  | { kind: "code"; raw: string; html: string }
  | { kind: "table"; html: string };

/** Parse an RFC Markdown document into structured blocks. */
export function parseRfcBlocks(raw: string, options: RenderRfcMarkdownOptions = {}): MdBlock[] {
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
  const out: MdBlock[] = [];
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
      const codeRaw = codeLines.join("\n");
      out.push({ kind: "code", raw: codeRaw, html: `<pre><code>${escapeHtml(codeRaw)}</code></pre>` });
      continue;
    }

    // Headings (##, ###, ####)
    const hMatch = /^(#{2,4})\s+(.+)$/.exec(trimmed);
    if (hMatch) {
      const level = hMatch[1]!.length;
      const text = hMatch[2]!.trim();
      out.push({ kind: "heading", level, id: slugifyHeading(text), html: renderInline(text) });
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
      out.push({ kind: "blockquote", html: renderInline(qLines.join(" ")) });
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
      out.push({ kind: "table", html: `<table>${thead}${tbody}</table>` });
      continue;
    }

    // Unordered list
    if (/^[-*]\s+/.test(trimmed)) {
      const items: string[] = [];
      while (i < lines.length && /^[-*]\s+/.test(lines[i]!.trim())) {
        items.push(renderInline(lines[i]!.trim().replace(/^[-*]\s+/, "")));
        i++;
      }
      out.push({ kind: "list", ordered: false, items });
      continue;
    }

    // Ordered list
    if (/^\d+\.\s+/.test(trimmed)) {
      const items: string[] = [];
      while (i < lines.length && /^\d+\.\s+/.test(lines[i]!.trim())) {
        items.push(renderInline(lines[i]!.trim().replace(/^\d+\.\s+/, "")));
        i++;
      }
      out.push({ kind: "list", ordered: true, items });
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
    out.push({ kind: "paragraph", html: renderInline(pLines.join(" ")) });
  }

  return out;
}

export function renderBlockToHtml(block: MdBlock): string {
  switch (block.kind) {
    case "heading":
      return `<h${block.level} id="${escapeHtml(block.id)}">${block.html}</h${block.level}>`;
    case "paragraph":
      return `<p>${block.html}</p>`;
    case "blockquote":
      return `<blockquote><p>${block.html}</p></blockquote>`;
    case "list": {
      const tag = block.ordered ? "ol" : "ul";
      return `<${tag}>${block.items.map((it) => `<li>${it}</li>`).join("")}</${tag}>`;
    }
    case "code":
    case "table":
      return block.html;
  }
}

export function renderRfcMarkdown(raw: string, options: RenderRfcMarkdownOptions = {}): string {
  return parseRfcBlocks(raw, options).map(renderBlockToHtml).join("\n");
}

function splitSections(blocks: readonly MdBlock[]): MdBlock[][] {
  const sections: MdBlock[][] = [];
  let cur: MdBlock[] = [];
  for (const b of blocks) {
    if (b.kind === "heading" && b.level === 2 && cur.length > 0) {
      sections.push(cur);
      cur = [b];
    } else {
      cur.push(b);
    }
  }
  if (cur.length > 0) sections.push(cur);
  return sections;
}

function renderMergedPair(en: MdBlock | undefined, zh: MdBlock | undefined): string {
  if (!en && !zh) return "";
  if (!zh && en) return renderBlockToHtml(en);
  if (!en && zh) return `<div class="bilingual-zh-only">${renderBlockToHtml(zh)}</div>`;

  // Both present: merge cleanly by block kind for W3C vertical (top-to-bottom) bilingual layout
  if (en!.kind === "heading" && zh!.kind === "heading" && en!.level === zh!.level) {
    return (
      `<h${en!.level} id="${escapeHtml(en!.id)}" class="bilingual-heading">` +
      `<span class="bilingual-heading-en">${en!.html}</span>` +
      `<span class="bilingual-heading-zh">${zh!.html}</span>` +
      `</h${en!.level}>`
    );
  }

  if (en!.kind === "blockquote" && zh!.kind === "blockquote") {
    return (
      `<blockquote class="bilingual-quote">` +
      `<p class="bilingual-en">${en!.html}</p>` +
      `<p class="bilingual-zh">${zh!.html}</p>` +
      `</blockquote>`
    );
  }

  if (en!.kind === "list" && zh!.kind === "list" && en!.ordered === zh!.ordered) {
    const tag = en!.ordered ? "ol" : "ul";
    const n = Math.max(en!.items.length, zh!.items.length);
    const items: string[] = [];
    for (let k = 0; k < n; k++) {
      const eItem = en!.items[k];
      const zItem = zh!.items[k];
      if (eItem && zItem) {
        items.push(
          `<li class="bilingual-li">` +
            `<span class="bilingual-li-en">${eItem}</span>` +
            `<span class="bilingual-li-zh">${zItem}</span>` +
            `</li>`,
        );
      } else if (eItem) {
        items.push(`<li>${eItem}</li>`);
      } else if (zItem) {
        items.push(`<li class="bilingual-zh-only">${zItem}</li>`);
      }
    }
    return `<${tag} class="bilingual-list">${items.join("")}</${tag}>`;
  }

  if (en!.kind === "paragraph" && zh!.kind === "paragraph") {
    return (
      `<div class="bilingual-pair">` +
      `<p class="bilingual-en">${en!.html}</p>` +
      `<p class="bilingual-zh">${zh!.html}</p>` +
      `</div>`
    );
  }

  if (en!.kind === "code" && zh!.kind === "code" && en!.raw.trim() === zh!.raw.trim()) {
    return en!.html;
  }

  return `${renderBlockToHtml(en!)}\n<div class="bilingual-zh-block">${renderBlockToHtml(zh!)}</div>`;
}

/**
 * Produce W3C-style top-to-bottom merged bilingual HTML:
 * - Headings combine EN + ZH cleanly on one anchor
 * - Paragraphs pair EN above ZH
 * - Lists (`<ol>` / `<ul>`) merge item-by-item inside each `<li>`
 * - Blockquotes / references merge EN + ZH inside a single unified quote box
 */
export function renderMergedBilingualHtml(
  enBlocks: readonly MdBlock[],
  zhBlocks: readonly MdBlock[],
): string {
  const enSecs = splitSections(enBlocks);
  const zhSecs = splitSections(zhBlocks);
  const count = Math.max(enSecs.length, zhSecs.length);
  const chunks: string[] = [];

  for (let s = 0; s < count; s++) {
    const eb = enSecs[s] ?? [];
    const zb = zhSecs[s] ?? [];
    const rows = Math.max(eb.length, zb.length);
    for (let r = 0; r < rows; r++) {
      const html = renderMergedPair(eb[r], zb[r]);
      if (html) chunks.push(html);
    }
  }
  return chunks.join("\n");
}
