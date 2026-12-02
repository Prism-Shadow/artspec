/**
 * Browser-safe structured RFC Markdown block parser, rich block/inline diff engine,
 * W3C-style bilingual section/block pairing, and diff-source builder (zero DOM / zero `node:*`).
 */
import { compareSemver } from "../semver.js";
import type { InlineDiffSpan } from "./diff.js";
import { rfcDocVersion, type RfcPrRecord, type RfcStatus } from "./meta.js";

export interface RfcVersionSnapshot {
  version: string;
  commit?: string;
  date?: string;
  raw: string;
}

export interface RfcHistoryByLocale {
  en?: RfcVersionSnapshot[];
  zh?: RfcVersionSnapshot[];
}

export type RfcHistoryMap = Record<string, RfcHistoryByLocale>;

export interface RfcDiffSource {
  id: string;
  label: string;
  shortLabel?: string;
  kind: "version" | "pr";
  status?: RfcStatus;
  url?: string;
  rawEn?: string;
  rawZh?: string;
}

export type RfcMdBlock =
  | { kind: "heading"; level: 2 | 3 | 4; id: string; text: string; key: string }
  | { kind: "paragraph"; text: string; key: string }
  | { kind: "blockquote"; text: string; key: string }
  | { kind: "list"; ordered: boolean; items: string[]; key: string }
  | { kind: "code"; lang?: string; text: string; key: string }
  | { kind: "table"; headers: string[]; rows: string[][]; key: string };

export interface RichDiffHunk {
  id: string;
  section: string;
  summary: string;
  kind: "add" | "del" | "mod";
}

export type RichDiffListItem =
  | { status: "equal"; text: string }
  | { status: "add"; hunkId: string; text: string }
  | { status: "del"; hunkId: string; text: string }
  | { status: "mod"; hunkId: string; spans: InlineDiffSpan[] };

export type RichDiffBlock =
  | { status: "equal"; block: RfcMdBlock }
  | { status: "add"; hunkId: string; blocks: RfcMdBlock[] }
  | { status: "del"; hunkId: string; block: RfcMdBlock }
  | { status: "mod-heading"; hunkId: string; level: 2 | 3 | 4; id: string; spans: InlineDiffSpan[] }
  | { status: "mod-paragraph"; hunkId: string; spans: InlineDiffSpan[] }
  | { status: "mod-blockquote"; hunkId: string; spans: InlineDiffSpan[] }
  | { status: "mod-list"; ordered: boolean; items: RichDiffListItem[] }
  | { status: "mod-replace"; hunkId: string; oldBlock: RfcMdBlock; newBlock: RfcMdBlock };

export interface RichDiffResult {
  blocks: RichDiffBlock[];
  hunks: RichDiffHunk[];
  added: number;
  removed: number;
}

export interface BilingualPair {
  en?: RfcMdBlock;
  zh?: RfcMdBlock;
}

export interface ParseRfcMdBlocksOptions {
  stripHeaderFields?: boolean;
  stripChanges?: boolean;
  changesHeadings?: readonly string[];
}

function slugify(text: string): string {
  return text
    .toLowerCase()
    .replace(/[`*_~]/g, "")
    .replace(/[^\p{L}\p{N}\s-]/gu, "")
    .trim()
    .replace(/\s+/g, "-");
}

function lcsMatrix(a: readonly string[], b: readonly string[]): Uint32Array {
  const m = a.length;
  const n = b.length;
  const cols = n + 1;
  const dp = new Uint32Array((m + 1) * cols);
  for (let i = m - 1; i >= 0; i--) {
    const r = i * cols;
    const nr = (i + 1) * cols;
    const ai = a[i];
    for (let j = n - 1; j >= 0; j--) {
      if (ai === b[j]) dp[r + j] = dp[nr + j + 1]! + 1;
      else dp[r + j] = dp[nr + j]! >= dp[r + j + 1]! ? dp[nr + j]! : dp[r + j + 1]!;
    }
  }
  return dp;
}

function tokenizeRich(str: string): string[] {
  const re =
    /`[^`]+`|\[[^\]]+\]\([^)]+\)|\*\*[^*]+\*\*|[\u4e00-\u9fff\u3040-\u30ff]|[A-Za-z0-9_]+|\s+|[^\sA-Za-z0-9_\u4e00-\u9fff\u3040-\u30ff]/g;
  return str.match(re) ?? [];
}

/** Ratio of shared non-whitespace tokens (0..1) to decide inline word diff vs. clean block replacement. */
function richTokenSimilarity(oldStr: string, newStr: string): number {
  const a = tokenizeRich(oldStr).filter((t) => t.trim().length > 0);
  const b = tokenizeRich(newStr).filter((t) => t.trim().length > 0);
  const maxLen = Math.max(a.length, b.length);
  if (maxLen === 0) return 1;
  if (a.length * b.length > 50_000) return 0;
  const dp = lcsMatrix(a, b);
  return (dp[0] ?? 0) / maxLen;
}

/** Compute word/CJK/code/link-aware inline diff spans between two strings. */
export function computeRichInlineSpans(oldStr: string, newStr: string): InlineDiffSpan[] {
  const a = tokenizeRich(oldStr);
  const b = tokenizeRich(newStr);
  if (a.length * b.length > 50_000) {
    return [
      { type: "del", text: oldStr },
      { type: "equal", text: " " },
      { type: "add", text: newStr },
    ];
  }
  const dp = lcsMatrix(a, b);
  const cols = b.length + 1;
  const spans: InlineDiffSpan[] = [];
  const push = (type: InlineDiffSpan["type"], text: string) => {
    const last = spans[spans.length - 1];
    if (last && last.type === type) last.text += text;
    else spans.push({ type, text });
  };
  let i = 0;
  let j = 0;
  while (i < a.length && j < b.length) {
    if (a[i] === b[j]) {
      push("equal", a[i]!);
      i++;
      j++;
    } else if (dp[(i + 1) * cols + j]! >= dp[i * cols + j + 1]!) {
      push("del", a[i++]!);
    } else {
      push("add", b[j++]!);
    }
  }
  while (i < a.length) push("del", a[i++]!);
  while (j < b.length) push("add", b[j++]!);
  return spans;
}

const STANDALONE_REF_DEF_RE = /^\[[^\]]+\]:\s*#\S+\s*$/;
const HR_RE = /^(?:---+|\*\*\*+|___+)\s*$/;

/** Parse an RFC Markdown document into structured blocks (stripping H1, language link, and optional header/changes). */
export function parseRfcMdBlocks(
  raw: string,
  options: ParseRfcMdBlocksOptions = {},
): RfcMdBlock[] {
  const stripHeaderFields = options.stripHeaderFields ?? true;
  const stripChanges = options.stripChanges ?? false;
  let cleaned = raw.replace(/\r\n/g, "\n").replace(/<!--[\s\S]*?-->/g, "");

  if (stripChanges) {
    const headings = options.changesHeadings ?? ["Changes", "变更记录"];
    const escaped = headings.map((h) => h.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"));
    const re = new RegExp(`^##\\s+(?:${escaped.join("|")})\\s*$`, "m");
    const m = re.exec(cleaned);
    if (m) {
      const before = cleaned.slice(0, m.index).trimEnd();
      const after = cleaned.slice(m.index + m[0].length);
      const next = after.search(/\n##\s+/);
      cleaned = next >= 0 ? `${before}\n\n${after.slice(next + 1)}` : before;
    }
  }

  const lines = cleaned.split("\n");
  const out: RfcMdBlock[] = [];
  let i = 0;

  while (i < lines.length && lines[i]!.trim() === "") i++;
  if (i < lines.length && /^#\s+/.test(lines[i]!)) i++;
  while (i < lines.length && lines[i]!.trim() === "") i++;
  if (i < lines.length && /^\[(?:中文版|English)\]\([^)\n]+\.md\)\s*$/.test(lines[i]!.trim())) i++;
  while (i < lines.length && lines[i]!.trim() === "") i++;

  if (stripHeaderFields) {
    while (i < lines.length) {
      const t = lines[i]!.trim();
      if (/^##\s+/.test(t)) break;
      if (
        t === "" ||
        /^[-*]\s+([^:：]+)[:：]\s*(.+)$/.test(t) ||
        /^>\s*(?:-\s*)?\*\*(?:Rev|修订|Source|来源|Unmerged revision|未合并修订)\*\*/i.test(t)
      ) {
        i++;
        continue;
      }
      break;
    }
  }

  while (i < lines.length) {
    const line = lines[i]!;
    const trimmed = line.trim();
    if (trimmed === "" || STANDALONE_REF_DEF_RE.test(trimmed) || HR_RE.test(trimmed)) {
      i++;
      continue;
    }

    const fenceMatch = /^(`{3,}|~{3,})(.*)$/.exec(trimmed);
    if (fenceMatch) {
      const fenceChar = fenceMatch[1]![0]!;
      const fenceLen = fenceMatch[1]!.length;
      const lang = fenceMatch[2]!.trim() || undefined;
      const closeRe = new RegExp(`^${fenceChar}{${fenceLen},}\\s*$`);
      const codeLines: string[] = [];
      i++;
      while (i < lines.length && !closeRe.test(lines[i]!.trim())) {
        codeLines.push(lines[i]!);
        i++;
      }
      if (i < lines.length) i++;
      const text = codeLines.join("\n");
      out.push({ kind: "code", ...(lang ? { lang } : {}), text, key: `code:${text}` });
      continue;
    }

    const hm = /^(#{2,4})\s+(.+)$/.exec(trimmed);
    if (hm) {
      const level = hm[1]!.length as 2 | 3 | 4;
      const text = hm[2]!.trim();
      out.push({ kind: "heading", level, id: slugify(text), text, key: `h${level}:${text}` });
      i++;
      continue;
    }

    if (/^>\s?/.test(trimmed)) {
      const q: string[] = [];
      while (i < lines.length && /^>\s?/.test(lines[i]!.trim())) {
        q.push(lines[i]!.trim().replace(/^>\s?/, ""));
        i++;
      }
      const text = q.join(" ");
      out.push({ kind: "blockquote", text, key: `quote:${text}` });
      continue;
    }

    if (
      trimmed.includes("|") &&
      i + 1 < lines.length &&
      /^\|?[\s:-]+\|[\s|:-]*$/.test(lines[i + 1]!.trim())
    ) {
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
      out.push({
        kind: "table",
        headers,
        rows,
        key: `table:${headers.join("|")}:${rows.map((r) => r.join("|")).join(";")}`,
      });
      continue;
    }

    if (/^[-*]\s+/.test(trimmed)) {
      const items: string[] = [];
      while (i < lines.length) {
        const cur = lines[i]!.trim();
        if (/^[-*]\s+/.test(cur)) {
          items.push(cur.replace(/^[-*]\s+/, ""));
          i++;
        } else if (cur !== "" && /^\s{2,}\S/.test(lines[i]!) && items.length > 0) {
          items[items.length - 1] += ` ${cur}`;
          i++;
        } else {
          break;
        }
      }
      out.push({ kind: "list", ordered: false, items, key: `ul:${items.join("\n")}` });
      continue;
    }

    if (/^\d+\.\s+/.test(trimmed)) {
      const items: string[] = [];
      while (i < lines.length) {
        const cur = lines[i]!.trim();
        if (/^\d+\.\s+/.test(cur)) {
          items.push(cur.replace(/^\d+\.\s+/, ""));
          i++;
        } else if (cur !== "" && /^\s{2,}\S/.test(lines[i]!) && items.length > 0) {
          items[items.length - 1] += ` ${cur}`;
          i++;
        } else {
          break;
        }
      }
      out.push({ kind: "list", ordered: true, items, key: `ol:${items.join("\n")}` });
      continue;
    }

    const p: string[] = [];
    while (
      i < lines.length &&
      lines[i]!.trim() !== "" &&
      !STANDALONE_REF_DEF_RE.test(lines[i]!.trim()) &&
      !HR_RE.test(lines[i]!.trim()) &&
      !/^(#{2,4}\s+|`{3,}|~{3,}|>\s?|[-*]\s+|\d+\.\s+)/.test(lines[i]!.trim())
    ) {
      p.push(lines[i]!.trim());
      i++;
    }
    const text = p.join(" ");
    if (text) out.push({ kind: "paragraph", text, key: `p:${text}` });
  }
  return out;
}

function snippet(text: string, max = 38): string {
  const plain = text
    .replace(/\[([^\]]+)\]\([^)]*\)/g, "$1")
    .replace(/[`*_~]/g, "")
    .trim();
  return plain.length > max ? `${plain.slice(0, max)}…` : plain;
}

function blockSummary(block: RfcMdBlock): string {
  switch (block.kind) {
    case "heading":
    case "paragraph":
    case "blockquote":
      return snippet(block.text);
    case "list":
      return snippet(block.items[0] ?? "List");
    case "code":
      return "Code block";
    case "table":
      return "Table";
  }
}

/**
 * Compute a structured block + inline rich diff between two RFC Markdown versions.
 * Produces pure data (`blocks`, `hunks`, `added`, `removed`) ready for React JSX rendering.
 */
export function computeRichRfcDiff(
  oldText: string,
  newText: string,
  options: ParseRfcMdBlocksOptions = {},
): RichDiffResult {
  const a = parseRfcMdBlocks(oldText, options);
  const b = parseRfcMdBlocks(newText, options);

  const aLines = oldText.replace(/\r\n/g, "\n").split("\n");
  const bLines = newText.replace(/\r\n/g, "\n").split("\n");
  const dpL = lcsMatrix(aLines, bLines);
  const commonLines = dpL[0] ?? 0;
  const removed = aLines.length - commonLines;
  const added = bLines.length - commonLines;

  const aKeys = a.map((x) => x.key);
  const bKeys = b.map((x) => x.key);
  const dp = lcsMatrix(aKeys, bKeys);
  const cols = b.length + 1;

  type BlockOp =
    | { type: "equal"; block: RfcMdBlock }
    | { type: "del"; block: RfcMdBlock }
    | { type: "add"; block: RfcMdBlock };

  const ops: BlockOp[] = [];
  let i = 0;
  let j = 0;
  while (i < a.length && j < b.length) {
    if (aKeys[i] === bKeys[j]) {
      ops.push({ type: "equal", block: a[i]! });
      i++;
      j++;
    } else if (dp[(i + 1) * cols + j]! >= dp[i * cols + j + 1]!) {
      ops.push({ type: "del", block: a[i++]! });
    } else {
      ops.push({ type: "add", block: b[j++]! });
    }
  }
  while (i < a.length) ops.push({ type: "del", block: a[i++]! });
  while (j < b.length) ops.push({ type: "add", block: b[j++]! });

  const hunks: RichDiffHunk[] = [];
  const blocks: RichDiffBlock[] = [];
  let currentSection = "Overview";

  const nextHunk = (kind: RichDiffHunk["kind"], summary: string): string => {
    const id = `diff-${hunks.length + 1}`;
    hunks.push({ id, section: currentSection, summary, kind });
    return id;
  };

  const diffList = (oldItems: string[], newItems: string[], ordered: boolean): RichDiffBlock => {
    const ldp = lcsMatrix(oldItems, newItems);
    const lcols = newItems.length + 1;
    type Op = { type: "equal" | "add" | "del"; text: string };
    const lops: Op[] = [];
    let li = 0;
    let lj = 0;
    while (li < oldItems.length && lj < newItems.length) {
      if (oldItems[li] === newItems[lj]) {
        lops.push({ type: "equal", text: oldItems[li]! });
        li++;
        lj++;
      } else if (ldp[(li + 1) * lcols + lj]! >= ldp[li * lcols + lj + 1]!) {
        lops.push({ type: "del", text: oldItems[li++]! });
      } else {
        lops.push({ type: "add", text: newItems[lj++]! });
      }
    }
    while (li < oldItems.length) lops.push({ type: "del", text: oldItems[li++]! });
    while (lj < newItems.length) lops.push({ type: "add", text: newItems[lj++]! });

    const items: RichDiffListItem[] = [];
    let k = 0;
    while (k < lops.length) {
      const op = lops[k]!;
      if (op.type === "equal") {
        items.push({ status: "equal", text: op.text });
        k++;
        continue;
      }
      if (op.type === "del") {
        const ds = k;
        while (k < lops.length && lops[k]!.type === "del") k++;
        const as = k;
        while (k < lops.length && lops[k]!.type === "add") k++;
        const delSl = lops.slice(ds, as);
        const addSl = lops.slice(as, k);
        const paired = Math.min(delSl.length, addSl.length);
        for (let m = 0; m < paired; m++) {
          const hunkId = nextHunk("mod", snippet(addSl[m]!.text));
          items.push({
            status: "mod",
            hunkId,
            spans: computeRichInlineSpans(delSl[m]!.text, addSl[m]!.text),
          });
        }
        for (let m = paired; m < delSl.length; m++) {
          const hunkId = nextHunk("del", snippet(delSl[m]!.text));
          items.push({ status: "del", hunkId, text: delSl[m]!.text });
        }
        for (let m = paired; m < addSl.length; m++) {
          const hunkId = nextHunk("add", snippet(addSl[m]!.text));
          items.push({ status: "add", hunkId, text: addSl[m]!.text });
        }
      } else {
        const hunkId = nextHunk("add", snippet(op.text));
        items.push({ status: "add", hunkId, text: op.text });
        k++;
      }
    }
    return { status: "mod-list", ordered, items };
  };

  let idx = 0;
  while (idx < ops.length) {
    const op = ops[idx]!;
    if (op.type === "equal") {
      if (op.block.kind === "heading" && op.block.level === 2) {
        currentSection = op.block.text;
      }
      blocks.push({ status: "equal", block: op.block });
      idx++;
      continue;
    }

    if (op.type === "del") {
      const delStart = idx;
      while (idx < ops.length && ops[idx]!.type === "del") idx++;
      const addStart = idx;
      while (idx < ops.length && ops[idx]!.type === "add") idx++;
      const dels = ops.slice(delStart, addStart).map((o) => o.block);
      const adds = ops.slice(addStart, idx).map((o) => o.block);

      const usedAdd = new Set<number>();
      const delHandled = new Set<number>();
      const pairedByAdd = new Map<number, RichDiffBlock>();

      dels.forEach((db, di) => {
        const ai = adds.findIndex(
          (ab, k) =>
            !usedAdd.has(k) &&
            ab.kind === db.kind &&
            (db.kind !== "heading" || (ab.kind === "heading" && ab.level === db.level)) &&
            (db.kind !== "list" || (ab.kind === "list" && ab.ordered === db.ordered)),
        );
        if (ai < 0) return;
        usedAdd.add(ai);
        delHandled.add(di);
        const ab = adds[ai]!;
        if (ab.kind === "heading" && ab.level === 2) currentSection = ab.text;

        if (db.kind === "list" && ab.kind === "list") {
          pairedByAdd.set(ai, diffList(db.items, ab.items, db.ordered));
        } else if (db.kind === "heading" && ab.kind === "heading") {
          const hunkId = nextHunk("mod", snippet(ab.text));
          pairedByAdd.set(ai, {
            status: "mod-heading",
            hunkId,
            level: ab.level,
            id: ab.id,
            spans: computeRichInlineSpans(db.text, ab.text),
          });
        } else if (db.kind === "paragraph" && ab.kind === "paragraph") {
          const hunkId = nextHunk("mod", snippet(ab.text));
          if (richTokenSimilarity(db.text, ab.text) < 0.35) {
            pairedByAdd.set(ai, { status: "mod-replace", hunkId, oldBlock: db, newBlock: ab });
          } else {
            pairedByAdd.set(ai, {
              status: "mod-paragraph",
              hunkId,
              spans: computeRichInlineSpans(db.text, ab.text),
            });
          }
        } else if (db.kind === "blockquote" && ab.kind === "blockquote") {
          const hunkId = nextHunk("mod", snippet(ab.text));
          if (richTokenSimilarity(db.text, ab.text) < 0.35) {
            pairedByAdd.set(ai, { status: "mod-replace", hunkId, oldBlock: db, newBlock: ab });
          } else {
            pairedByAdd.set(ai, {
              status: "mod-blockquote",
              hunkId,
              spans: computeRichInlineSpans(db.text, ab.text),
            });
          }
        } else {
          const hunkId = nextHunk("mod", blockSummary(ab));
          pairedByAdd.set(ai, { status: "mod-replace", hunkId, oldBlock: db, newBlock: ab });
        }
      });

      dels.forEach((db, di) => {
        if (delHandled.has(di)) return;
        const hunkId = nextHunk("del", blockSummary(db));
        blocks.push({ status: "del", hunkId, block: db });
      });

      for (let ai = 0; ai < adds.length; ai++) {
        const paired = pairedByAdd.get(ai);
        if (paired) {
          blocks.push(paired);
        } else {
          const ab = adds[ai]!;
          if (ab.kind === "heading" && ab.level === 2) currentSection = ab.text;
          const hunkId = nextHunk("add", blockSummary(ab));
          blocks.push({ status: "add", hunkId, blocks: [ab] });
        }
      }
      continue;
    }

    const addRun: RfcMdBlock[] = [];
    while (idx < ops.length && ops[idx]!.type === "add") {
      addRun.push(ops[idx]!.block);
      idx++;
    }
    const first = addRun[0]!;
    if (first.kind === "heading" && first.level === 2) currentSection = first.text;
    const hunkId = nextHunk("add", blockSummary(first));
    blocks.push({ status: "add", hunkId, blocks: addRun });
  }

  return { blocks, hunks, added, removed };
}

function splitSections(blocks: readonly RfcMdBlock[]): RfcMdBlock[][] {
  const out: RfcMdBlock[][] = [];
  let cur: RfcMdBlock[] = [];
  for (const b of blocks) {
    if (b.kind === "heading" && b.level === 2 && cur.length > 0) {
      out.push(cur);
      cur = [b];
    } else {
      cur.push(b);
    }
  }
  if (cur.length > 0) out.push(cur);
  return out;
}

/** Pair EN and ZH RFC blocks section-by-section for W3C-style top-to-bottom bilingual reading. */
export function computeBilingualPairs(
  enRaw: string,
  zhRaw: string,
  options: ParseRfcMdBlocksOptions = {},
): BilingualPair[] {
  const enSecs = splitSections(parseRfcMdBlocks(enRaw, options));
  const zhSecs = splitSections(parseRfcMdBlocks(zhRaw, options));
  const count = Math.max(enSecs.length, zhSecs.length);
  const pairs: BilingualPair[] = [];
  for (let s = 0; s < count; s++) {
    const eb = enSecs[s] ?? [];
    const zb = zhSecs[s] ?? [];
    const rows = Math.max(eb.length, zb.length);
    for (let r = 0; r < rows; r++) {
      const en = eb[r];
      const zh = zb[r];
      if (en || zh) pairs.push({ en, zh });
    }
  }
  return pairs;
}

/**
 * Assemble diff sources for one RFC: active open/draft revision PRs followed by newest-first
 * SemVer version snapshots (starting with the working-tree current version).
 */
export function buildRfcDiffSources({
  id,
  number,
  currentEnRaw,
  currentZhRaw,
  enSnapshots = [],
  zhSnapshots = [],
  prRecords = [],
  changesHeadings = ["Changes", "变更记录"],
}: {
  id: string;
  number: string;
  currentEnRaw?: string;
  currentZhRaw?: string;
  enSnapshots?: readonly RfcVersionSnapshot[];
  zhSnapshots?: readonly RfcVersionSnapshot[];
  prRecords?: readonly RfcPrRecord[];
  changesHeadings?: readonly string[];
}): RfcDiffSource[] {
  const byVer = new Map<string, { version: string; date?: string; rawEn?: string; rawZh?: string }>();

  for (const s of enSnapshots) {
    byVer.set(s.version, { version: s.version, ...(s.date ? { date: s.date } : {}), rawEn: s.raw });
  }
  for (const s of zhSnapshots) {
    const cur = byVer.get(s.version);
    if (cur) {
      cur.rawZh = s.raw;
      if (!cur.date && s.date) cur.date = s.date;
    } else {
      byVer.set(s.version, { version: s.version, ...(s.date ? { date: s.date } : {}), rawZh: s.raw });
    }
  }

  // Ensure the working-tree current version is always present even when git history is empty.
  const currentVer =
    (currentEnRaw ? rfcDocVersion(currentEnRaw, changesHeadings) : undefined) ??
    (currentZhRaw ? rfcDocVersion(currentZhRaw, changesHeadings) : undefined) ??
    "current";
  if (currentEnRaw || currentZhRaw) {
    const cur = byVer.get(currentVer);
    if (cur) {
      if (currentEnRaw && !cur.rawEn) cur.rawEn = currentEnRaw;
      if (currentZhRaw && !cur.rawZh) cur.rawZh = currentZhRaw;
    } else {
      byVer.set(currentVer, {
        version: currentVer,
        ...(currentEnRaw ? { rawEn: currentEnRaw } : {}),
        ...(currentZhRaw ? { rawZh: currentZhRaw } : {}),
      });
    }
  }

  const sortedVersions = [...byVer.values()].sort((a, b) => compareSemver(b.version, a.version));
  const versionSources: RfcDiffSource[] = sortedVersions.map((v, idx) => ({
    id: `ver:${v.version}`,
    shortLabel: v.version,
    label: idx === 0 ? `${v.version} (current)` : v.date ? `${v.version} · ${v.date}` : v.version,
    kind: "version",
    ...(v.rawEn ? { rawEn: v.rawEn } : {}),
    ...(v.rawZh ? { rawZh: v.rawZh } : {}),
  }));

  const openPrSources: RfcDiffSource[] = prRecords
    .filter(
      (pr) =>
        (pr.status === "open" || pr.status === "draft") &&
        (pr.rfcs ?? []).some((r) => (r.id === id || r.number === number) && (r.raw || r.rawZh)),
    )
    .sort((a, b) => b.number - a.number)
    .map((pr) => {
      const ref = pr.rfcs.find((r) => r.id === id || r.number === number)!;
      const tag = pr.status === "draft" ? "Draft PR" : "Open PR";
      return {
        id: `pr:${pr.number}`,
        shortLabel: `PR #${pr.number}`,
        label: `${tag} #${pr.number}${ref.version ? ` (${ref.version})` : ""} · ${pr.title}`,
        kind: "pr",
        status: pr.status,
        url: pr.url,
        ...(ref.raw ? { rawEn: ref.raw } : {}),
        ...(ref.rawZh ? { rawZh: ref.rawZh } : {}),
      };
    });

  return [...openPrSources, ...versionSources];
}
