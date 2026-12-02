import { useEffect, useMemo, useRef, useState } from "react";
import { computeBilingualPairs, type BilingualPair } from "artspec/browser";
import { renderInlineMarkdownJsx, renderMdBlockJsx } from "./RfcDiffPanel.js";

export type BilingualPrimary = "en" | "zh";

export interface RfcBilingualPickerLabels {
  button?: string;
  off?: string;
  enFirst?: string;
  zhFirst?: string;
  enFirstShort?: string;
  zhFirstShort?: string;
}

export interface RfcBilingualPickerProps {
  mode: BilingualPrimary | null;
  onSelect: (mode: BilingualPrimary | null) => void;
  locale?: "en" | "zh";
  labels?: RfcBilingualPickerLabels;
}

/** Compact header dropdown for switching between Single language, EN-first bilingual, and ZH-first bilingual. */
export function RfcBilingualPicker({
  mode,
  onSelect,
  locale = "en",
  labels = {},
}: RfcBilingualPickerProps) {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onDocClick = (e: MouseEvent) => {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    document.addEventListener("mousedown", onDocClick);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDocClick);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  const lBtn = labels.button ?? (locale === "zh" ? "中英对照" : "Bilingual");
  const lOff = labels.off ?? (locale === "zh" ? "关闭（单语阅读）" : "Off (Single language)");
  const lEnShort = labels.enFirstShort ?? "EN → 中";
  const lZhShort = labels.zhFirstShort ?? "中 → EN";
  const lEnOption =
    labels.enFirst ?? (locale === "zh" ? "EN → 中（英文优先）" : "EN → 中 (English first)");
  const lZhOption =
    labels.zhFirst ?? (locale === "zh" ? "中 → EN（中文优先）" : "中 → EN (Chinese first)");

  const triggerText =
    mode === "en" ? `${lBtn} · ${lEnShort}` : mode === "zh" ? `${lBtn} · ${lZhShort}` : lBtn;

  const choose = (val: BilingualPrimary | null) => {
    setOpen(false);
    onSelect(val);
  };

  const itemCls = (selected: boolean) =>
    `flex w-full cursor-pointer items-center justify-between gap-2 rounded-md px-2.5 py-1.5 text-left font-mono text-xs transition-colors ${
      selected
        ? "bg-gray-100 font-medium text-gray-900 dark:bg-gray-800 dark:text-gray-100"
        : "text-gray-600 hover:bg-gray-50 hover:text-gray-900 dark:text-gray-400 dark:hover:bg-gray-900 dark:hover:text-gray-100"
    }`;

  return (
    <div ref={rootRef} className="relative">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        aria-haspopup="menu"
        className={`inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-lg border px-2.5 font-mono text-xs transition-colors ${
          mode
            ? "border-brand-500 bg-brand-50 text-brand-700 dark:border-brand-400 dark:bg-brand-950/50 dark:text-brand-300"
            : "border-gray-200 bg-white text-gray-700 hover:bg-gray-50 hover:text-gray-950 dark:border-gray-800 dark:bg-gray-900 dark:text-gray-300 dark:hover:bg-gray-800 dark:hover:text-white"
        }`}
      >
        <span>{triggerText}</span>
        <svg
          viewBox="0 0 16 16"
          width="10"
          height="10"
          fill="currentColor"
          className="opacity-60"
          aria-hidden="true"
        >
          <path d="M4.427 6.427a.75.75 0 0 1 1.06 0L8 8.94l2.513-2.513a.75.75 0 1 1 1.06 1.06l-3.043 3.044a.75.75 0 0 1-1.06 0L4.427 7.487a.75.75 0 0 1 0-1.06Z" />
        </svg>
      </button>

      {open ? (
        <div
          role="menu"
          className="absolute right-0 z-30 mt-1.5 w-56 rounded-lg border border-gray-200 bg-white p-1.5 shadow-lg dark:border-gray-800 dark:bg-gray-950"
        >
          <button type="button" role="menuitem" onClick={() => choose(null)} className={itemCls(!mode)}>
            <span>{lOff}</span>
          </button>
          <div className="mt-1.5 space-y-0.5 border-t border-gray-200 pt-1.5 dark:border-gray-800">
            <button type="button" role="menuitem" onClick={() => choose("en")} className={itemCls(mode === "en")}>
              <span>{lEnOption}</span>
            </button>
            <button type="button" role="menuitem" onClick={() => choose("zh")} className={itemCls(mode === "zh")}>
              <span>{lZhOption}</span>
            </button>
          </div>
        </div>
      ) : null}
    </div>
  );
}

export interface RfcBilingualReaderProps {
  enRaw: string;
  zhRaw: string;
  /** Which language appears first (primary) in each interleaved block (`"en"` or `"zh"`). Defaults to `"en"`. */
  primary?: BilingualPrimary;
  stripHeaderFields?: boolean;
  stripChanges?: boolean;
  className?: string;
}

function renderPair(pair: BilingualPair, idx: number, primary: BilingualPrimary) {
  const key = `bp-${idx}`;
  const first = primary === "zh" ? pair.zh : pair.en;
  const second = primary === "zh" ? pair.en : pair.zh;
  if (!first && !second) return null;
  if (!second && first) return renderMdBlockJsx(first, key);
  if (!first && second) {
    return (
      <div key={key} className="text-gray-600 dark:text-gray-400">
        {renderMdBlockJsx(second, key)}
      </div>
    );
  }

  if (first!.kind === "heading" && second!.kind === "heading" && first!.level === second!.level) {
    const sameHeading = first!.text.trim().toLowerCase() === second!.text.trim().toLowerCase();
    const anchorId = (pair.en?.kind === "heading" ? pair.en.id : first!.id) || first!.id;
    const cls =
      first!.level === 2
        ? "mt-8 mb-3 flex flex-wrap items-baseline gap-x-3 gap-y-1 border-b border-gray-200 pb-2 text-xl font-semibold tracking-tight text-gray-900 dark:border-gray-800 dark:text-gray-100"
        : first!.level === 3
          ? "mt-6 mb-2 flex flex-wrap items-baseline gap-x-2.5 gap-y-0.5 text-base font-semibold tracking-tight text-gray-900 dark:text-gray-100"
          : "mt-4 mb-1.5 flex flex-wrap items-baseline gap-x-2 text-sm font-semibold text-gray-900 dark:text-gray-100";
    const inner = (
      <>
        <span>{renderInlineMarkdownJsx(first!.text, `${key}-1`)}</span>
        {!sameHeading ? (
          <span className="text-[0.82em] font-normal text-gray-500 dark:text-gray-400">
            {renderInlineMarkdownJsx(second!.text, `${key}-2`)}
          </span>
        ) : null}
      </>
    );
    if (first!.level === 2) return <h2 key={key} id={anchorId} className={cls}>{inner}</h2>;
    if (first!.level === 3) return <h3 key={key} id={anchorId} className={cls}>{inner}</h3>;
    return <h4 key={key} id={anchorId} className={cls}>{inner}</h4>;
  }

  if (first!.kind === "paragraph" && second!.kind === "paragraph") {
    return (
      <div key={key} className="my-4 space-y-1.5">
        <p className="text-[15px] leading-7 text-gray-900 dark:text-gray-100">
          {renderInlineMarkdownJsx(first!.text, `${key}-1`)}
        </p>
        <p className="border-l-2 border-gray-200 pl-3 text-[14px] leading-7 text-gray-600 dark:border-gray-800 dark:text-gray-400">
          {renderInlineMarkdownJsx(second!.text, `${key}-2`)}
        </p>
      </div>
    );
  }

  if (first!.kind === "blockquote" && second!.kind === "blockquote") {
    return (
      <blockquote
        key={key}
        className="my-4 space-y-1.5 border-l-2 border-brand-500/60 bg-gray-50/70 py-2.5 pr-3 pl-4 dark:bg-gray-900/50"
      >
        <p className="text-[15px] leading-7 text-gray-800 dark:text-gray-200">
          {renderInlineMarkdownJsx(first!.text, `${key}-1`)}
        </p>
        <p className="text-[14px] leading-7 text-gray-600 dark:text-gray-400">
          {renderInlineMarkdownJsx(second!.text, `${key}-2`)}
        </p>
      </blockquote>
    );
  }

  if (first!.kind === "list" && second!.kind === "list" && first!.ordered === second!.ordered) {
    const Tag = first!.ordered ? "ol" : "ul";
    const count = Math.max(first!.items.length, second!.items.length);
    return (
      <Tag
        key={key}
        className={`my-3 space-y-2.5 pl-5 text-[15px] leading-7 ${
          first!.ordered ? "list-decimal" : "list-disc"
        }`}
      >
        {Array.from({ length: count }, (_, i) => {
          const item1 = first!.items[i];
          const item2 = second!.items[i];
          return (
            <li key={`${key}-li-${i}`}>
              {item1 ? (
                <span className="block text-gray-900 dark:text-gray-100">
                  {renderInlineMarkdownJsx(item1, `${key}-li-1-${i}`)}
                </span>
              ) : null}
              {item2 ? (
                <span className="mt-0.5 block text-[14px] text-gray-600 dark:text-gray-400">
                  {renderInlineMarkdownJsx(item2, `${key}-li-2-${i}`)}
                </span>
              ) : null}
            </li>
          );
        })}
      </Tag>
    );
  }

  if (first!.kind === "code" && second!.kind === "code" && first!.text.trim() === second!.text.trim()) {
    return renderMdBlockJsx(first!, `${key}-code`);
  }

  return (
    <div key={key} className="my-3 space-y-2">
      {renderMdBlockJsx(first!, `${key}-1`)}
      <div className="opacity-80">{renderMdBlockJsx(second!, `${key}-2`)}</div>
    </div>
  );
}

/** Pure JSX W3C-style top-to-bottom interleaved bilingual RFC reader supporting `en`-first and `zh`-first order. */
export function RfcBilingualReader({
  enRaw,
  zhRaw,
  primary = "en",
  stripHeaderFields = true,
  stripChanges = true,
  className = "",
}: RfcBilingualReaderProps) {
  const pairs = useMemo(
    () => computeBilingualPairs(enRaw, zhRaw, { stripHeaderFields, stripChanges }),
    [enRaw, zhRaw, stripHeaderFields, stripChanges],
  );

  return (
    <div className={`artspec-bilingual ${className}`.trim()}>
      {pairs.map((pair, idx) => renderPair(pair, idx, primary))}
    </div>
  );
}
