import type { ReactNode } from "react";
import type { RfcChangeRelease } from "artspec/browser";
import { RfcPrBadge } from "./RfcPrBadge.js";

export interface RfcChangesProps {
  heading?: string;
  headingId?: string;
  releases: readonly RfcChangeRelease[];
  className?: string;
}

function renderInlineText(text: string): ReactNode[] {
  const out: ReactNode[] = [];
  const re = /\[([^\]]+)\]\((https?:\/\/[^)\s]+)\)|`([^`]+)`|\*\*([^*]+)\*\*/g;
  let last = 0;
  let m: RegExpExecArray | null;
  let k = 0;
  while ((m = re.exec(text)) !== null) {
    if (m.index > last) out.push(text.slice(last, m.index));
    if (m[1] && m[2]) {
      out.push(
        <a
          key={k++}
          href={m[2]}
          target="_blank"
          rel="noreferrer"
          className="text-brand-700 underline-offset-2 hover:underline dark:text-brand-400"
        >
          {m[1]}
        </a>,
      );
    } else if (m[3]) {
      out.push(
        <code
          key={k++}
          className="rounded bg-gray-100 px-1 py-0.5 font-mono text-[0.85em] dark:bg-gray-900"
        >
          {m[3]}
        </code>,
      );
    } else if (m[4]) {
      out.push(<strong key={k++}>{m[4]}</strong>);
    }
    last = re.lastIndex;
  }
  if (last < text.length) out.push(text.slice(last));
  return out;
}

/** Structured vertical SemVer release timeline for an RFC's `## Changes` / `## 变更记录` section. */
export function RfcChanges({
  heading = "Changes",
  headingId = "changes",
  releases,
  className = "",
}: RfcChangesProps) {
  if (releases.length === 0) return null;

  return (
    <section
      aria-labelledby={headingId}
      className={`artspec-rfc-changes mt-10 border-t border-gray-200 pt-8 dark:border-gray-800 ${className}`.trim()}
    >
      <h2
        id={headingId}
        className="text-xl font-semibold tracking-tight text-gray-900 dark:text-gray-100"
      >
        {heading}
      </h2>
      <ol className="mt-5 space-y-6 border-l border-gray-200 pl-5 dark:border-gray-800">
        {releases.map((rel, idx) => (
          <li key={rel.version} className="relative">
            <span
              aria-hidden="true"
              className={`absolute -left-[25px] top-1.5 h-2.5 w-2.5 rounded-full ring-4 ring-white dark:ring-gray-950 ${
                idx === 0
                  ? "bg-brand-600 dark:bg-brand-400"
                  : "bg-gray-300 dark:bg-gray-700"
              }`}
            />
            <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
              <h3
                id={rel.version.toLowerCase().replace(/[^a-z0-9-]+/g, "")}
                className="font-mono text-sm font-semibold text-gray-900 dark:text-gray-100"
              >
                {rel.version}
              </h3>
              {rel.date ? (
                <time className="font-mono text-xs tabular-nums text-gray-400 dark:text-gray-500">
                  {rel.date}
                </time>
              ) : null}
              {rel.prs.map((pr) => (
                <RfcPrBadge
                  key={pr.number}
                  href={pr.url}
                  number={pr.number}
                  status={pr.status}
                  title={pr.title}
                />
              ))}
            </div>
            {rel.items.length > 0 ? (
              <ul className="mt-2 list-disc space-y-1 pl-4 text-sm leading-relaxed text-gray-700 dark:text-gray-300">
                {rel.items.map((item, i) => (
                  <li key={i}>{renderInlineText(item)}</li>
                ))}
              </ul>
            ) : null}
          </li>
        ))}
      </ol>
    </section>
  );
}
