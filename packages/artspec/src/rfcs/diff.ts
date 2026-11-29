export interface InlineDiffSpan {
  type: "equal" | "add" | "del";
  text: string;
}

export interface DiffLine {
  type: "equal" | "add" | "del";
  oldLine?: number;
  newLine?: number;
  text: string;
  spans?: InlineDiffSpan[];
}

export interface LineDiffResult {
  lines: DiffLine[];
  added: number;
  removed: number;
}

function lcsMatrix(a: readonly string[], b: readonly string[]): Uint32Array {
  const m = a.length;
  const n = b.length;
  const cols = n + 1;
  const dp = new Uint32Array((m + 1) * cols);
  for (let i = m - 1; i >= 0; i--) {
    const rowOff = i * cols;
    const nextOff = (i + 1) * cols;
    const ai = a[i];
    for (let j = n - 1; j >= 0; j--) {
      if (ai === b[j]) {
        dp[rowOff + j] = dp[nextOff + j + 1]! + 1;
      } else {
        const down = dp[nextOff + j]!;
        const right = dp[rowOff + j + 1]!;
        dp[rowOff + j] = down >= right ? down : right;
      }
    }
  }
  return dp;
}

function tokenizeInline(line: string): string[] {
  // Split into CJK characters, ASCII words/numbers, whitespace, or punctuation for clean intra-line diffs
  return line.match(/[\u4e00-\u9fff\u3040-\u30ff]|[A-Za-z0-9_]+|\s+|[^\sA-Za-z0-9_\u4e00-\u9fff\u3040-\u30ff]/g) ?? [];
}

/** Compute word/character-level inline diff spans for a paired deleted/added line. */
export function computeInlineSpans(
  oldLine: string,
  newLine: string,
): { oldSpans: InlineDiffSpan[]; newSpans: InlineDiffSpan[] } {
  const a = tokenizeInline(oldLine);
  const b = tokenizeInline(newLine);
  if (a.length * b.length > 60_000) {
    return {
      oldSpans: [{ type: "del", text: oldLine }],
      newSpans: [{ type: "add", text: newLine }],
    };
  }
  const dp = lcsMatrix(a, b);
  const cols = b.length + 1;
  const oldSpans: InlineDiffSpan[] = [];
  const newSpans: InlineDiffSpan[] = [];

  const push = (list: InlineDiffSpan[], type: InlineDiffSpan["type"], text: string) => {
    const last = list[list.length - 1];
    if (last && last.type === type) last.text += text;
    else list.push({ type, text });
  };

  let i = 0;
  let j = 0;
  while (i < a.length && j < b.length) {
    if (a[i] === b[j]) {
      push(oldSpans, "equal", a[i]!);
      push(newSpans, "equal", b[j]!);
      i++;
      j++;
    } else if (dp[(i + 1) * cols + j]! >= dp[i * cols + j + 1]!) {
      push(oldSpans, "del", a[i]!);
      i++;
    } else {
      push(newSpans, "add", b[j]!);
      j++;
    }
  }
  while (i < a.length) push(oldSpans, "del", a[i++]!);
  while (j < b.length) push(newSpans, "add", b[j++]!);

  return { oldSpans, newSpans };
}

/** Compute a clean line-level LCS diff with intra-line word highlights for adjacent replacements. */
export function computeLineDiff(oldText: string, newText: string): LineDiffResult {
  const a = oldText.replace(/\r\n/g, "\n").split("\n");
  const b = newText.replace(/\r\n/g, "\n").split("\n");
  const dp = lcsMatrix(a, b);
  const cols = b.length + 1;

  const lines: DiffLine[] = [];
  let i = 0;
  let j = 0;
  let oldNum = 1;
  let newNum = 1;
  let added = 0;
  let removed = 0;

  while (i < a.length && j < b.length) {
    if (a[i] === b[j]) {
      lines.push({ type: "equal", oldLine: oldNum++, newLine: newNum++, text: a[i]! });
      i++;
      j++;
    } else if (dp[(i + 1) * cols + j]! >= dp[i * cols + j + 1]!) {
      lines.push({ type: "del", oldLine: oldNum++, text: a[i]! });
      removed++;
      i++;
    } else {
      lines.push({ type: "add", newLine: newNum++, text: b[j]! });
      added++;
      j++;
    }
  }
  while (i < a.length) {
    lines.push({ type: "del", oldLine: oldNum++, text: a[i++]! });
    removed++;
  }
  while (j < b.length) {
    lines.push({ type: "add", newLine: newNum++, text: b[j++]! });
    added++;
  }

  // Pair contiguous del+add blocks to attach intra-line highlights
  let idx = 0;
  while (idx < lines.length) {
    if (lines[idx]!.type !== "del") {
      idx++;
      continue;
    }
    const delStart = idx;
    while (idx < lines.length && lines[idx]!.type === "del") idx++;
    const addStart = idx;
    while (idx < lines.length && lines[idx]!.type === "add") idx++;
    const pairCount = Math.min(addStart - delStart, idx - addStart);
    for (let k = 0; k < pairCount; k++) {
      const d = lines[delStart + k]!;
      const ad = lines[addStart + k]!;
      const { oldSpans, newSpans } = computeInlineSpans(d.text, ad.text);
      d.spans = oldSpans;
      ad.spans = newSpans;
    }
  }

  return { lines, added, removed };
}
