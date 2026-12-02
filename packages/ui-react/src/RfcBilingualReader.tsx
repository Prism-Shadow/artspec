import { useMemo } from "react";
import { computeBilingualPairs, type BilingualPair } from "artspec/browser";
import { renderInlineMarkdownJsx, renderMdBlockJsx } from "./RfcDiffPanel.js";

export interface RfcBilingualReaderProps {
  enRaw: string;
  zhRaw: string;
  stripHeaderFields?: boolean;
  stripChanges?: boolean;
  className?: string;
}

function renderPair(pair: BilingualPair, idx: number) {
  const key = `bp-${idx}`;
  const { en, zh } = pair;
  if (!en && !zh) return null;
  if (!zh && en) return renderMdBlockJsx(en, key);
  if (!en && zh) {
    return (
      <div key={key} className="text-gray-600 dark:text-gray-400">
        {renderMdBlockJsx(zh, key)}
      </div>
    );
  }

  if (en!.kind === "heading" && zh!.kind === "heading" && en!.level === zh!.level) {
    const sameHeading = en!.text.trim().toLowerCase() === zh!.text.trim().toLowerCase();
    const cls =
      en!.level === 2
        ? "mt-8 mb-3 flex flex-wrap items-baseline gap-x-3 gap-y-1 border-b border-gray-200 pb-2 text-xl font-semibold tracking-tight text-gray-900 dark:border-gray-800 dark:text-gray-100"
        : en!.level === 3
          ? "mt-6 mb-2 flex flex-wrap items-baseline gap-x-2.5 gap-y-0.5 text-base font-semibold tracking-tight text-gray-900 dark:text-gray-100"
          : "mt-4 mb-1.5 flex flex-wrap items-baseline gap-x-2 text-sm font-semibold text-gray-900 dark:text-gray-100";
    const inner = (
      <>
        <span>{renderInlineMarkdownJsx(en!.text, `${key}-en`)}</span>
        {!sameHeading ? (
          <span className="text-[0.82em] font-normal text-gray-500 dark:text-gray-400">
            {renderInlineMarkdownJsx(zh!.text, `${key}-zh`)}
          </span>
        ) : null}
      </>
    );
    if (en!.level === 2) return <h2 key={key} id={en!.id} className={cls}>{inner}</h2>;
    if (en!.level === 3) return <h3 key={key} id={en!.id} className={cls}>{inner}</h3>;
    return <h4 key={key} id={en!.id} className={cls}>{inner}</h4>;
  }

  if (en!.kind === "paragraph" && zh!.kind === "paragraph") {
    return (
      <div key={key} className="my-4 space-y-1.5">
        <p className="text-[15px] leading-7 text-gray-900 dark:text-gray-100">
          {renderInlineMarkdownJsx(en!.text, `${key}-en`)}
        </p>
        <p className="border-l-2 border-gray-200 pl-3 text-[14px] leading-7 text-gray-600 dark:border-gray-800 dark:text-gray-400">
          {renderInlineMarkdownJsx(zh!.text, `${key}-zh`)}
        </p>
      </div>
    );
  }

  if (en!.kind === "blockquote" && zh!.kind === "blockquote") {
    return (
      <blockquote
        key={key}
        className="my-4 space-y-1.5 border-l-2 border-brand-500/60 bg-gray-50/70 py-2.5 pr-3 pl-4 dark:bg-gray-900/50"
      >
        <p className="text-[15px] leading-7 text-gray-800 dark:text-gray-200">
          {renderInlineMarkdownJsx(en!.text, `${key}-en`)}
        </p>
        <p className="text-[14px] leading-7 text-gray-600 dark:text-gray-400">
          {renderInlineMarkdownJsx(zh!.text, `${key}-zh`)}
        </p>
      </blockquote>
    );
  }

  if (en!.kind === "list" && zh!.kind === "list" && en!.ordered === zh!.ordered) {
    const Tag = en!.ordered ? "ol" : "ul";
    const count = Math.max(en!.items.length, zh!.items.length);
    return (
      <Tag
        key={key}
        className={`my-3 space-y-2.5 pl-5 text-[15px] leading-7 ${
          en!.ordered ? "list-decimal" : "list-disc"
        }`}
      >
        {Array.from({ length: count }, (_, i) => {
          const eItem = en!.items[i];
          const zItem = zh!.items[i];
          return (
            <li key={`${key}-li-${i}`}>
              {eItem ? (
                <span className="block text-gray-900 dark:text-gray-100">
                  {renderInlineMarkdownJsx(eItem, `${key}-li-e-${i}`)}
                </span>
              ) : null}
              {zItem ? (
                <span className="mt-0.5 block text-[14px] text-gray-600 dark:text-gray-400">
                  {renderInlineMarkdownJsx(zItem, `${key}-li-z-${i}`)}
                </span>
              ) : null}
            </li>
          );
        })}
      </Tag>
    );
  }

  if (en!.kind === "code" && zh!.kind === "code" && en!.text.trim() === zh!.text.trim()) {
    return renderMdBlockJsx(en!, `${key}-code`);
  }

  return (
    <div key={key} className="my-3 space-y-2">
      {renderMdBlockJsx(en!, `${key}-en`)}
      <div className="opacity-80">{renderMdBlockJsx(zh!, `${key}-zh`)}</div>
    </div>
  );
}

/** Pure JSX W3C-style top-to-bottom interleaved EN / 中文 bilingual RFC reader. */
export function RfcBilingualReader({
  enRaw,
  zhRaw,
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
      {pairs.map(renderPair)}
    </div>
  );
}
