import { useMemo } from "react";
import { computeBilingualPairs, type BilingualPair } from "artspec/browser";
import { renderInlineMarkdownJsx, renderMdBlockJsx } from "./RfcDiffPanel.js";

export type BilingualPrimary = "en" | "zh";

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
