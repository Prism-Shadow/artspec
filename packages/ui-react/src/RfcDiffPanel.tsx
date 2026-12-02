import { useEffect, useRef, useState, type ReactNode } from "react";
import type {
  InlineDiffSpan,
  RfcDiffSource,
  RfcMdBlock,
  RichDiffBlock,
  RichDiffHunk,
  RichDiffResult,
} from "artspec/browser";

export interface RfcDiffLabels {
  diffButton?: string;
  off?: string;
  openPrs?: string;
  versions?: string;
  diffsHeading?: string;
  noDifferences?: string;
  prevDiff?: string;
  nextDiff?: string;
  viewPr?: string;
  exitDiff?: string;
  prBadge?: (count: number) => string;
}

/** Pure JSX inline Markdown renderer (code, links, bold, italic) — zero `dangerouslySetInnerHTML`. */
export function renderInlineMarkdownJsx(text: string, keyPrefix = "md"): ReactNode[] {
  const out: ReactNode[] = [];
  const re = /`([^`]+)`|\[([^\]]+)\]\(([^)\s]+)\)|\*\*([^*]+)\*\*|(?<!\*)\*([^*]+)\*(?!\*)/g;
  let last = 0;
  let m: RegExpExecArray | null;
  let idx = 0;

  while ((m = re.exec(text)) !== null) {
    if (m.index > last) out.push(text.slice(last, m.index));
    const key = `${keyPrefix}-${idx++}`;
    if (m[1] !== undefined) {
      out.push(
        <code
          key={key}
          className="rounded bg-gray-100 px-1 py-0.5 font-mono text-[0.85em] text-gray-800 dark:bg-gray-900 dark:text-gray-200"
        >
          {m[1]}
        </code>,
      );
    } else if (m[2] !== undefined && m[3] !== undefined) {
      const ext = /^https?:\/\//.test(m[3]);
      out.push(
        <a
          key={key}
          href={m[3]}
          target={ext ? "_blank" : undefined}
          rel={ext ? "noopener noreferrer" : undefined}
          className="text-brand-700 underline decoration-brand-400/40 underline-offset-2 hover:decoration-brand-600 dark:text-brand-400"
        >
          {m[2]}
        </a>,
      );
    } else if (m[4] !== undefined) {
      out.push(<strong key={key}>{m[4]}</strong>);
    } else if (m[5] !== undefined) {
      out.push(<em key={key}>{m[5]}</em>);
    }
    last = re.lastIndex;
  }
  if (last < text.length) out.push(text.slice(last));
  return out;
}

function renderInlineSpansJsx(spans: readonly InlineDiffSpan[], keyPrefix: string): ReactNode[] {
  return spans.map((sp, i) => {
    const content = renderInlineMarkdownJsx(sp.text, `${keyPrefix}-s${i}`);
    if (sp.type === "add") {
      return (
        <ins
          key={`${keyPrefix}-${i}`}
          className="rounded-xs bg-emerald-500/18 px-0.5 text-emerald-900 no-underline dark:bg-emerald-500/22 dark:text-emerald-200"
        >
          {content}
        </ins>
      );
    }
    if (sp.type === "del") {
      return (
        <del
          key={`${keyPrefix}-${i}`}
          className="rounded-xs bg-rose-500/15 px-0.5 text-rose-800 line-through decoration-rose-500/70 dark:bg-rose-500/22 dark:text-rose-200"
        >
          {content}
        </del>
      );
    }
    return <span key={`${keyPrefix}-${i}`}>{content}</span>;
  });
}

function headingClass(level: 2 | 3 | 4): string {
  if (level === 2) {
    return "mt-8 mb-3 border-b border-gray-200 pb-2 text-xl font-semibold tracking-tight text-gray-900 dark:border-gray-800 dark:text-gray-100";
  }
  if (level === 3) {
    return "mt-6 mb-2 text-base font-semibold tracking-tight text-gray-900 dark:text-gray-100";
  }
  return "mt-4 mb-1.5 text-sm font-semibold text-gray-900 dark:text-gray-100";
}

export function renderMdBlockJsx(block: RfcMdBlock, key: string): ReactNode {
  switch (block.kind) {
    case "heading": {
      const cls = headingClass(block.level);
      const children = renderInlineMarkdownJsx(block.text, key);
      if (block.level === 2) return <h2 key={key} id={block.id} className={cls}>{children}</h2>;
      if (block.level === 3) return <h3 key={key} id={block.id} className={cls}>{children}</h3>;
      return <h4 key={key} id={block.id} className={cls}>{children}</h4>;
    }
    case "paragraph":
      return (
        <p key={key} className="my-3 text-[15px] leading-7 text-gray-800 dark:text-gray-200">
          {renderInlineMarkdownJsx(block.text, key)}
        </p>
      );
    case "blockquote":
      return (
        <blockquote
          key={key}
          className="my-4 border-l-2 border-brand-500/60 bg-gray-50/70 py-2 pr-3 pl-4 text-[15px] leading-7 text-gray-700 dark:bg-gray-900/50 dark:text-gray-300"
        >
          <p>{renderInlineMarkdownJsx(block.text, key)}</p>
        </blockquote>
      );
    case "list": {
      const Tag = block.ordered ? "ol" : "ul";
      return (
        <Tag
          key={key}
          className={`my-3 space-y-1.5 pl-5 text-[15px] leading-7 text-gray-800 dark:text-gray-200 ${
            block.ordered ? "list-decimal" : "list-disc"
          }`}
        >
          {block.items.map((item, i) => (
            <li key={`${key}-li-${i}`}>{renderInlineMarkdownJsx(item, `${key}-li-${i}`)}</li>
          ))}
        </Tag>
      );
    }
    case "code":
      return (
        <pre
          key={key}
          className="my-4 overflow-x-auto rounded-lg border border-gray-200 bg-gray-50 p-3.5 font-mono text-xs leading-6 text-gray-800 dark:border-gray-800 dark:bg-gray-900/80 dark:text-gray-200"
        >
          <code>{block.text}</code>
        </pre>
      );
    case "table":
      return (
        <div key={key} className="my-4 overflow-x-auto">
          <table className="w-full border-collapse text-left text-sm">
            <thead>
              <tr className="border-b border-gray-200 dark:border-gray-800">
                {block.headers.map((h, i) => (
                  <th
                    key={`${key}-th-${i}`}
                    className="px-3 py-2 font-semibold text-gray-900 dark:text-gray-100"
                  >
                    {renderInlineMarkdownJsx(h, `${key}-th-${i}`)}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-200/70 dark:divide-gray-800/70">
              {block.rows.map((row, ri) => (
                <tr key={`${key}-tr-${ri}`}>
                  {row.map((cell, ci) => (
                    <td
                      key={`${key}-td-${ri}-${ci}`}
                      className="px-3 py-2 text-gray-700 dark:text-gray-300"
                    >
                      {renderInlineMarkdownJsx(cell, `${key}-td-${ri}-${ci}`)}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      );
  }
}

export interface RfcDiffPanelProps {
  diff: RichDiffResult;
  activeHunkId?: string | null;
  className?: string;
}

/** Frameless pure-JSX inline rich diff view rendering full RFC prose with block & word highlights. */
export function RfcDiffPanel({ diff, activeHunkId, className = "" }: RfcDiffPanelProps) {
  const ringFor = (hunkId: string) =>
    activeHunkId === hunkId
      ? "ring-2 ring-brand-500/60 dark:ring-brand-400/60"
      : "";

  const addBlockCls =
    "my-3 rounded-r-md border-l-[3px] border-emerald-500 bg-emerald-500/[0.07] py-1 pr-3 pl-3.5 dark:bg-emerald-500/[0.11]";
  const delBlockCls =
    "my-3 rounded-r-md border-l-[3px] border-rose-500 bg-rose-500/[0.07] py-1 pr-3 pl-3.5 opacity-85 dark:bg-rose-500/[0.11]";
  const modBlockCls =
    "my-3 rounded-r-md border-l-[3px] border-brand-500 bg-brand-500/[0.05] py-1 pr-3 pl-3.5 dark:border-brand-400 dark:bg-brand-400/[0.08]";

  const renderBlock = (item: RichDiffBlock, idx: number): ReactNode => {
    const key = `rdb-${idx}`;
    switch (item.status) {
      case "equal":
        return renderMdBlockJsx(item.block, key);
      case "add":
        return (
          <div
            key={key}
            id={item.hunkId}
            data-diff-hunk=""
            className={`scroll-mt-24 transition-shadow ${addBlockCls} ${ringFor(item.hunkId)}`}
          >
            {item.blocks.map((b, bi) => renderMdBlockJsx(b, `${key}-a-${bi}`))}
          </div>
        );
      case "del":
        return (
          <div
            key={key}
            id={item.hunkId}
            data-diff-hunk=""
            className={`scroll-mt-24 transition-shadow ${delBlockCls} ${ringFor(item.hunkId)}`}
          >
            <div className="line-through decoration-rose-500/50">
              {renderMdBlockJsx(item.block, `${key}-d`)}
            </div>
          </div>
        );
      case "mod-heading": {
        const cls = `${headingClass(item.level)} scroll-mt-24 rounded-r-md border-l-[3px] border-brand-500 bg-brand-500/[0.05] py-1 pl-3 transition-shadow dark:border-brand-400 dark:bg-brand-400/[0.08] ${ringFor(item.hunkId)}`;
        const inner = (
          <>
            <span id={item.hunkId} className="scroll-mt-24" />
            {renderInlineSpansJsx(item.spans, key)}
          </>
        );
        if (item.level === 2) return <h2 key={key} id={item.id} data-diff-hunk="" className={cls}>{inner}</h2>;
        if (item.level === 3) return <h3 key={key} id={item.id} data-diff-hunk="" className={cls}>{inner}</h3>;
        return <h4 key={key} id={item.id} data-diff-hunk="" className={cls}>{inner}</h4>;
      }
      case "mod-paragraph":
        return (
          <p
            key={key}
            id={item.hunkId}
            data-diff-hunk=""
            className={`scroll-mt-24 text-[15px] leading-7 text-gray-800 transition-shadow dark:text-gray-200 ${modBlockCls} ${ringFor(item.hunkId)}`}
          >
            {renderInlineSpansJsx(item.spans, key)}
          </p>
        );
      case "mod-blockquote":
        return (
          <blockquote
            key={key}
            id={item.hunkId}
            data-diff-hunk=""
            className={`scroll-mt-24 text-[15px] leading-7 text-gray-700 transition-shadow dark:text-gray-300 ${modBlockCls} ${ringFor(item.hunkId)}`}
          >
            <p>{renderInlineSpansJsx(item.spans, key)}</p>
          </blockquote>
        );
      case "mod-list": {
        const Tag = item.ordered ? "ol" : "ul";
        return (
          <Tag
            key={key}
            className={`my-3 space-y-1.5 pl-5 text-[15px] leading-7 text-gray-800 dark:text-gray-200 ${
              item.ordered ? "list-decimal" : "list-disc"
            }`}
          >
            {item.items.map((li, liIdx) => {
              const liKey = `${key}-li-${liIdx}`;
              if (li.status === "equal") {
                return <li key={liKey}>{renderInlineMarkdownJsx(li.text, liKey)}</li>;
              }
              if (li.status === "add") {
                return (
                  <li
                    key={liKey}
                    id={li.hunkId}
                    data-diff-hunk=""
                    className={`scroll-mt-24 rounded-r border-l-2 border-emerald-500 bg-emerald-500/[0.08] py-0.5 pr-2 pl-2 transition-shadow ${ringFor(li.hunkId)}`}
                  >
                    {renderInlineMarkdownJsx(li.text, liKey)}
                  </li>
                );
              }
              if (li.status === "del") {
                return (
                  <li
                    key={liKey}
                    id={li.hunkId}
                    data-diff-hunk=""
                    className={`scroll-mt-24 rounded-r border-l-2 border-rose-500 bg-rose-500/[0.08] py-0.5 pr-2 pl-2 line-through decoration-rose-500/60 opacity-85 transition-shadow ${ringFor(li.hunkId)}`}
                  >
                    {renderInlineMarkdownJsx(li.text, liKey)}
                  </li>
                );
              }
              return (
                <li
                  key={liKey}
                  id={li.hunkId}
                  data-diff-hunk=""
                  className={`scroll-mt-24 rounded-r border-l-2 border-brand-500 bg-brand-500/[0.06] py-0.5 pr-2 pl-2 transition-shadow dark:border-brand-400 ${ringFor(li.hunkId)}`}
                >
                  {renderInlineSpansJsx(li.spans, liKey)}
                </li>
              );
            })}
          </Tag>
        );
      }
      case "mod-replace":
        return (
          <div
            key={key}
            id={item.hunkId}
            data-diff-hunk=""
            className={`my-3 scroll-mt-24 space-y-2 transition-shadow ${ringFor(item.hunkId)}`}
          >
            <div className={delBlockCls}>{renderMdBlockJsx(item.oldBlock, `${key}-old`)}</div>
            <div className={addBlockCls}>{renderMdBlockJsx(item.newBlock, `${key}-new`)}</div>
          </div>
        );
    }
  };

  return (
    <div className={`artspec-rich-diff ${className}`.trim()}>
      {diff.blocks.map(renderBlock)}
    </div>
  );
}

export interface RfcDiffPickerProps {
  sources: readonly RfcDiffSource[];
  activeChoice: string | null;
  onSelect: (choice: string | null) => void;
  locale?: "en" | "zh";
  labels?: RfcDiffLabels;
}

/** Compact header dropdown for switching between Reading mode, Open/Draft PR diffs, and Historical SemVer diffs. */
export function RfcDiffPicker({
  sources,
  activeChoice,
  onSelect,
  locale = "en",
  labels = {},
}: RfcDiffPickerProps) {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);

  const openPrs = sources.filter((s) => s.kind === "pr");
  const versions = sources.filter((s) => s.kind === "version");
  const baseVersions = versions.slice(1);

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

  if (openPrs.length === 0 && baseVersions.length === 0) return null;

  const chosen = activeChoice ? sources.find((s) => s.id === activeChoice) : undefined;
  const lDiff = labels.diffButton ?? "Diff";
  const lOff = labels.off ?? (locale === "zh" ? "关闭（阅读模式）" : "Off (Reading mode)");
  const lOpenPrs = labels.openPrs ?? (locale === "zh" ? "进行中的修订 PR" : "Open PRs");
  const lVersions = labels.versions ?? (locale === "zh" ? "历史版本" : "Versions");
  const lPrBadge =
    labels.prBadge ?? ((n: number) => (locale === "zh" ? `${n} PR` : `${n} PR`));

  const triggerText = chosen
    ? chosen.kind === "pr"
      ? `${lDiff} · ${chosen.shortLabel ?? chosen.label}`
      : `${lDiff} · vs ${chosen.shortLabel ?? chosen.label}`
    : lDiff;

  const choose = (val: string | null) => {
    setOpen(false);
    onSelect(val);
  };

  return (
    <div ref={rootRef} className="relative">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        aria-haspopup="menu"
        className={`inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-lg border px-2.5 font-mono text-xs transition-colors ${
          chosen
            ? "border-brand-500 bg-brand-50 text-brand-700 dark:border-brand-400 dark:bg-brand-950/50 dark:text-brand-300"
            : "border-gray-200 bg-white text-gray-700 hover:bg-gray-50 hover:text-gray-950 dark:border-gray-800 dark:bg-gray-900 dark:text-gray-300 dark:hover:bg-gray-800 dark:hover:text-white"
        }`}
      >
        <svg viewBox="0 0 16 16" width="12" height="12" fill="currentColor" aria-hidden="true">
          <path d="M8.75 1.75V5H12a.75.75 0 0 1 0 1.5H8.75v3.25a.75.75 0 0 1-1.5 0V6.5H4A.75.75 0 0 1 4 5h3.25V1.75a.75.75 0 0 1 1.5 0ZM4 13h8a.75.75 0 0 1 0 1.5H4A.75.75 0 0 1 4 13Z" />
        </svg>
        <span>{triggerText}</span>
        {openPrs.length > 0 && !chosen ? (
          <span className="rounded-full bg-emerald-500/15 px-1.5 py-0.5 text-[10px] leading-none text-emerald-700 tabular-nums dark:text-emerald-400">
            {lPrBadge(openPrs.length)}
          </span>
        ) : null}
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
          className="absolute right-0 z-30 mt-1.5 w-72 rounded-lg border border-gray-200 bg-white p-1.5 shadow-lg dark:border-gray-800 dark:bg-gray-950"
        >
          <button
            type="button"
            role="menuitem"
            onClick={() => choose(null)}
            className={`flex w-full cursor-pointer items-center justify-between rounded-md px-2.5 py-1.5 text-left font-mono text-xs transition-colors ${
              !activeChoice
                ? "bg-gray-100 font-medium text-gray-900 dark:bg-gray-800 dark:text-gray-100"
                : "text-gray-600 hover:bg-gray-50 hover:text-gray-900 dark:text-gray-400 dark:hover:bg-gray-900 dark:hover:text-gray-100"
            }`}
          >
            <span>{lOff}</span>
          </button>

          {openPrs.length > 0 ? (
            <div className="mt-1.5 border-t border-gray-200 pt-1.5 dark:border-gray-800">
              <div className="px-2.5 py-1 font-mono text-[10px] tracking-wider text-gray-400 uppercase dark:text-gray-500">
                {lOpenPrs}
              </div>
              {openPrs.map((pr) => {
                const selected = activeChoice === pr.id;
                return (
                  <button
                    key={pr.id}
                    type="button"
                    role="menuitem"
                    onClick={() => choose(pr.id)}
                    className={`flex w-full cursor-pointer items-center gap-2 rounded-md px-2.5 py-1.5 text-left font-mono text-xs transition-colors ${
                      selected
                        ? "bg-gray-100 font-medium text-gray-900 dark:bg-gray-800 dark:text-gray-100"
                        : "text-gray-700 hover:bg-gray-50 dark:text-gray-300 dark:hover:bg-gray-900"
                    }`}
                  >
                    <span
                      className={`h-1.5 w-1.5 shrink-0 rounded-full ${
                        pr.status === "draft" ? "bg-gray-400" : "bg-emerald-500"
                      }`}
                    />
                    <span className="truncate">{pr.label}</span>
                  </button>
                );
              })}
            </div>
          ) : null}

          {baseVersions.length > 0 ? (
            <div className="mt-1.5 border-t border-gray-200 pt-1.5 dark:border-gray-800">
              <div className="px-2.5 py-1 font-mono text-[10px] tracking-wider text-gray-400 uppercase dark:text-gray-500">
                {lVersions}
              </div>
              {baseVersions.map((ver) => {
                const selected = activeChoice === ver.id;
                return (
                  <button
                    key={ver.id}
                    type="button"
                    role="menuitem"
                    onClick={() => choose(ver.id)}
                    className={`flex w-full cursor-pointer items-center justify-between rounded-md px-2.5 py-1.5 text-left font-mono text-xs transition-colors ${
                      selected
                        ? "bg-gray-100 font-medium text-gray-900 dark:bg-gray-800 dark:text-gray-100"
                        : "text-gray-700 hover:bg-gray-50 dark:text-gray-300 dark:hover:bg-gray-900"
                    }`}
                  >
                    <span className="truncate">vs {ver.label}</span>
                  </button>
                );
              })}
            </div>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}

export interface RfcDiffRailProps {
  hunks: readonly RichDiffHunk[];
  added: number;
  removed: number;
  compareSummary: string;
  prUrl?: string;
  activeHunkIdx: number;
  onJump: (index: number) => void;
  onExit: () => void;
  locale?: "en" | "zh";
  labels?: RfcDiffLabels;
}

/** Right sticky rail replacing the page TOC while Diff Mode is active: stats, ↑/↓ jump controls, and hunk list. */
export function RfcDiffRail({
  hunks,
  added,
  removed,
  compareSummary,
  prUrl,
  activeHunkIdx,
  onJump,
  onExit,
  locale = "en",
  labels = {},
}: RfcDiffRailProps) {
  const lHeading = labels.diffsHeading ?? (locale === "zh" ? "变更点" : "Diffs");
  const lNoDiff = labels.noDifferences ?? (locale === "zh" ? "无差异" : "No differences");
  const lPrev = labels.prevDiff ?? (locale === "zh" ? "上一处变更" : "Previous diff");
  const lNext = labels.nextDiff ?? (locale === "zh" ? "下一处变更" : "Next diff");
  const lViewPr = labels.viewPr ?? (locale === "zh" ? "在 GitHub 查看 PR ↗" : "View PR on GitHub ↗");
  const lExit = labels.exitDiff ?? (locale === "zh" ? "退出 Diff 模式 ×" : "Exit diff mode ×");

  return (
    <aside className="hidden xl:block">
      <nav
        aria-label={lHeading}
        className="sticky top-20 max-h-[calc(100vh-6rem)] overflow-y-auto py-1 text-sm"
      >
        <div className="flex items-center justify-between gap-2">
          <p className="text-[13px] font-semibold tracking-tight text-gray-900 dark:text-gray-100">
            {lHeading}{" "}
            <span className="font-mono text-xs font-normal text-gray-500 dark:text-gray-400">
              ({hunks.length})
            </span>
          </p>
          {hunks.length > 0 ? (
            <div className="flex items-center gap-1 font-mono text-[11px]">
              <button
                type="button"
                title={lPrev}
                onClick={() => onJump(activeHunkIdx <= 0 ? hunks.length - 1 : activeHunkIdx - 1)}
                className="cursor-pointer rounded border border-gray-200 px-1.5 py-0.5 text-gray-600 transition-colors hover:border-gray-300 hover:text-gray-900 dark:border-gray-800 dark:text-gray-400 dark:hover:border-gray-700 dark:hover:text-gray-100"
              >
                ↑
              </button>
              <button
                type="button"
                title={lNext}
                onClick={() => onJump(activeHunkIdx < 0 ? 0 : activeHunkIdx + 1)}
                className="cursor-pointer rounded border border-gray-200 px-1.5 py-0.5 text-gray-600 transition-colors hover:border-gray-300 hover:text-gray-900 dark:border-gray-800 dark:text-gray-400 dark:hover:border-gray-700 dark:hover:text-gray-100"
              >
                ↓
              </button>
            </div>
          ) : null}
        </div>

        <div className="mt-1.5 flex flex-wrap items-center justify-between gap-1 font-mono text-[11px]">
          <span className="truncate text-gray-500 dark:text-gray-400">{compareSummary}</span>
          <span className="tabular-nums">
            <span className="text-emerald-600 dark:text-emerald-400">+{added}</span>{" "}
            <span className="text-gray-300 dark:text-gray-700">/</span>{" "}
            <span className="text-rose-600 dark:text-rose-400">-{removed}</span>
          </span>
        </div>

        {prUrl ? (
          <a
            href={prUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="mt-1.5 inline-block font-mono text-[11px] text-brand-700 underline underline-offset-2 dark:text-brand-400"
          >
            {lViewPr}
          </a>
        ) : null}

        {hunks.length === 0 ? (
          <p className="mt-3 font-mono text-xs text-gray-400 dark:text-gray-500">{lNoDiff}</p>
        ) : (
          <ul className="mt-3 space-y-1 border-l border-gray-200 text-xs dark:border-gray-800">
            {hunks.map((h, i) => {
              const active = i === activeHunkIdx;
              const dotCls =
                h.kind === "add"
                  ? "bg-emerald-500"
                  : h.kind === "del"
                    ? "bg-rose-500"
                    : "bg-brand-500 dark:bg-brand-400";
              return (
                <li key={h.id}>
                  <button
                    type="button"
                    onClick={() => onJump(i)}
                    className={`-ml-px flex w-full cursor-pointer items-start gap-2 border-l py-1 pl-3 text-left transition-colors ${
                      active
                        ? "border-brand-600 font-medium text-gray-900 dark:border-brand-400 dark:text-gray-100"
                        : "border-transparent text-gray-600 hover:border-gray-400 hover:text-gray-900 dark:text-gray-400 dark:hover:border-gray-600 dark:hover:text-gray-100"
                    }`}
                  >
                    <span className={`mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full ${dotCls}`} />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate font-mono text-[10px] tracking-wider text-gray-400 uppercase dark:text-gray-500">
                        {h.section}
                      </span>
                      <span className="block truncate">{h.summary}</span>
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
        )}

        <button
          type="button"
          onClick={onExit}
          className="mt-4 cursor-pointer font-mono text-[11px] text-gray-400 transition-colors hover:text-gray-700 dark:text-gray-500 dark:hover:text-gray-200"
        >
          {lExit}
        </button>
      </nav>
    </aside>
  );
}
