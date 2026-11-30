/**
 * Browser-safe, zero-dependency section-level search over an RFC index and every landed RFC.
 * Uses NFKC normalization + `Intl.Segmenter` source mapping for accurate CJK/Unicode highlight ranges.
 */
import { rfcDocForLocale, rfcEntryTitle, type RfcEntry } from "./catalog.js";
import { stripRfcMarkdown } from "./meta.js";

export interface RfcSearchRange {
  start: number;
  end: number;
}

export interface RfcSearchRecord {
  href: string;
  anchor: string;
  pageTitle: string;
  heading: string;
  text: string;
  normalizedTitle: string;
  normalizedHeading: string;
  normalizedText: string;
}

export interface RfcSearchHit {
  record: RfcSearchRecord;
  score: number;
  snippet: string;
}

const GRAPHEME_SEGMENTER = new Intl.Segmenter(undefined, { granularity: "grapheme" });

/** Default GitHub-style heading slugifier used when no custom slugifier is provided. */
export function defaultSlugifyHeading(heading: string): string {
  return heading
    .normalize("NFKC")
    .toLowerCase()
    .trim()
    .replace(/[^\p{L}\p{N}\s-]/gu, "")
    .replace(/\s+/g, "-");
}

function normalizeSearch(value: string): string {
  return value.normalize("NFKC").toLowerCase().replace(/\s+/g, " ").trim();
}

function normalizeWithSourceMap(text: string): {
  value: string;
  starts: number[];
  ends: number[];
} {
  let value = "";
  const starts: number[] = [];
  const ends: number[] = [];
  let pendingSpace: RfcSearchRange | null = null;
  const append = (ch: string, s: number, e: number) => {
    value += ch;
    for (let i = 0; i < ch.length; i += 1) {
      starts.push(s);
      ends.push(e);
    }
  };
  for (const { segment, index: s } of GRAPHEME_SEGMENTER.segment(text)) {
    const e = s + segment.length;
    for (const ch of segment.normalize("NFKC").toLowerCase()) {
      if (/\s/u.test(ch)) {
        if (value) {
          pendingSpace ??= { start: s, end: e };
          pendingSpace.end = e;
        }
        continue;
      }
      if (pendingSpace) {
        append(" ", pendingSpace.start, pendingSpace.end);
        pendingSpace = null;
      }
      append(ch, s, e);
    }
  }
  return { value, starts, ends };
}

/** Find sorted, merged character ranges in `text` matching all space-separated terms in `rawQuery`. */
export function findRfcSearchMatchRanges(text: string, rawQuery: string): RfcSearchRange[] {
  const terms = normalizeSearch(rawQuery).split(" ").filter(Boolean);
  if (terms.length === 0 || !text) return [];
  const { value, starts, ends } = normalizeWithSourceMap(text);
  const ranges: RfcSearchRange[] = [];
  for (const term of terms) {
    let from = 0;
    while (from < value.length) {
      const at = value.indexOf(term, from);
      if (at < 0) break;
      const start = starts[at];
      const end = ends[at + term.length - 1];
      if (start !== undefined && end !== undefined) ranges.push({ start, end });
      from = at + Math.max(1, term.length);
    }
  }
  return ranges
    .sort((a, b) => a.start - b.start || a.end - b.end)
    .reduce<RfcSearchRange[]>((merged, range) => {
      const prev = merged[merged.length - 1];
      if (prev && range.start <= prev.end) prev.end = Math.max(prev.end, range.end);
      else merged.push({ ...range });
      return merged;
    }, []);
}

function markdownToPlain(markdown: string): string {
  return markdown
    .replace(/```[\s\S]*?```/g, " ")
    .replace(/`([^`]+)`/g, "$1")
    .replace(/\[([^\]]+)\]\([^)]+\)/g, "$1")
    .replace(/^\s{0,3}(?:#{1,6}|>|[-+*]|\d+[.)])\s+/gm, "")
    .replace(/(\*\*|~~|__|\*)/g, "")
    .replace(/(^|[^\w])_|_([^\w]|$)/g, "$1$2")
    .replace(/\|/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function splitMarkdownSections(
  body: string,
  slugify: (heading: string) => string,
): { heading: string; anchor: string; text: string }[] {
  const sections: { heading: string; anchor: string; lines: string[] }[] = [
    { heading: "", anchor: "", lines: [] },
  ];
  let current = sections[0]!;
  let fence: { char: string; len: number } | null = null;
  for (const line of body.split("\n")) {
    if (!fence) {
      const openFence = /^\s{0,3}(`{3,}[^`]*|~{3,}.*)$/.exec(line);
      if (openFence) {
        const seqMatch = /^(`+|~+)/.exec(openFence[1]!);
        const seq = seqMatch![1]!;
        fence = { char: seq[0]!, len: seq.length };
        continue;
      }
    } else {
      const closeFence = /^\s{0,3}(`{3,}|~{3,})\s*$/.exec(line);
      if (closeFence) {
        const seq = closeFence[1]!;
        if (seq[0] === fence.char && seq.length >= fence.len) {
          fence = null;
        }
      }
      continue;
    }
    const match = /^(#{2,3})\s+(.+?)\s*$/.exec(line);
    if (match) {
      const heading = markdownToPlain(match[2]!);
      current = { heading, anchor: slugify(heading), lines: [] };
      sections.push(current);
      continue;
    }
    if (!/^\[[^\]]+\]:\s*#/.test(line)) current.lines.push(line);
  }
  const introProse = sections[0]!.lines.filter(
    (line) => !/^\s*>/.test(line) && !/^\s*-\s+[^:\n]+:/.test(line),
  );
  const resolved = sections.map((s, idx) => ({
    heading: s.heading,
    anchor: s.anchor,
    text: markdownToPlain((idx === 0 ? introProse : s.lines).join("\n")),
  }));
  if (resolved[0] && !resolved[0].text && resolved[1]?.text) {
    resolved[0].text = resolved[1].text;
  }
  return resolved;
}

function createRfcSearchSnippet(text: string, query: string, maxLength = 140): string {
  if (text.length <= maxLength) return text;
  const { value: normalized, starts } = normalizeWithSourceMap(text);
  const terms = query.split(" ").filter(Boolean);
  let match = normalized.indexOf(query);
  if (match < 0) {
    for (const term of terms) {
      const idx = normalized.indexOf(term);
      if (idx >= 0 && (match < 0 || idx < match)) match = idx;
    }
  }
  const matchStart = match < 0 ? 0 : (starts[match] ?? 0);
  const start = Math.max(0, matchStart - Math.floor(maxLength / 3));
  const end = Math.min(text.length, start + maxLength);
  return `${start > 0 ? "…" : ""}${text.slice(start, end).trim()}${end < text.length ? "…" : ""}`;
}

/** Build section-level search records across the index page and every landed RFC in `entries`. */
export function buildRfcSearchRecords(
  entries: readonly RfcEntry[],
  locale: string,
  indexPage: { title: string; body: string },
  options?: { basePath?: string; slugifyHeading?: (heading: string) => string },
): RfcSearchRecord[] {
  const base = (options?.basePath ?? "/rfcs").replace(/\/+$/, "");
  const slugify = options?.slugifyHeading ?? defaultSlugifyHeading;
  const pages = [
    { href: base, title: indexPage.title, body: indexPage.body },
    ...entries
      .filter((entry) => entry.status === "merged" && rfcDocForLocale(entry, locale))
      .map((entry) => ({
        href: `${base}/${entry.id}`,
        title: rfcEntryTitle(entry, locale),
        body: stripRfcMarkdown(rfcDocForLocale(entry, locale)!.raw),
      })),
  ];
  return pages.flatMap((page) =>
    splitMarkdownSections(page.body, slugify).map((sec) => ({
      href: page.href,
      anchor: sec.anchor,
      pageTitle: page.title,
      heading: sec.heading,
      text: sec.text,
      normalizedTitle: normalizeSearch(page.title),
      normalizedHeading: normalizeSearch(sec.heading),
      normalizedText: normalizeSearch(sec.text),
    })),
  );
}

/** Rank and return up to `limit` matching section records for `rawQuery`. */
export function searchRfcRecords(
  records: readonly RfcSearchRecord[],
  rawQuery: string,
  limit = 10,
): RfcSearchHit[] {
  const query = normalizeSearch(rawQuery);
  if (!query) return [];
  const terms = query.split(" ").filter(Boolean);
  const hits: (RfcSearchHit & { order: number })[] = [];
  records.forEach((rec, order) => {
    const combined = `${rec.normalizedTitle} ${rec.normalizedHeading} ${rec.normalizedText}`;
    if (!terms.every((t) => combined.includes(t))) return;
    const content = `${rec.normalizedHeading} ${rec.normalizedText}`;
    if (rec.heading && !terms.some((t) => content.includes(t))) return;
    let score = 0;
    const isPage = rec.heading === "";
    if (rec.normalizedTitle.includes(query)) score += isPage ? 120 : 20;
    if (rec.normalizedHeading.includes(query)) score += 100;
    if (rec.normalizedText.includes(query)) score += 45;
    for (const t of terms) {
      if (rec.normalizedTitle.includes(t)) score += isPage ? 20 : 5;
      if (rec.normalizedHeading.includes(t)) score += 25;
      if (rec.normalizedText.includes(t)) score += 8;
    }
    const snippet = createRfcSearchSnippet(rec.text, query);
    hits.push({ record: rec, score, snippet, order });
  });
  return hits
    .sort((a, b) => b.score - a.score || a.order - b.order)
    .slice(0, limit)
    .map(({ record, score, snippet }) => ({ record, score, snippet }));
}
