import type { RfcMeta as RfcMetaData } from "artspec/browser";
import { RfcPrBadge } from "./RfcPrBadge.js";

export interface RfcMetaProps {
  meta: RfcMetaData;
  locale?: "en" | "zh";
  labels?: {
    version?: string;
    updated?: string;
    latestPr?: string;
    prs?: string;
    noPrs?: string;
  };
  className?: string;
}

/**
 * Computed RFC frontmatter metadata header: extracted static header fields
 * (`Feature Name`, `Start Date`), `Version`, `Updated`, and `Latest PR`.
 */
export function RfcMeta({ meta, locale = "en", labels = {}, className = "" }: RfcMetaProps) {
  const fields = meta.fields ?? [];
  const latestPr =
    meta.latestPr ??
    meta.prs.filter((pr) => pr.status !== "closed").at(-1) ??
    meta.prs.at(-1);

  const lVersion = labels.version ?? (locale === "zh" ? "当前版本" : "Current version");
  const lUpdated = labels.updated ?? (locale === "zh" ? "更新时间" : "Updated");
  const lLatestPr = labels.latestPr ?? labels.prs ?? (locale === "zh" ? "最新 PR" : "Latest PR");
  const lNoPrs = labels.noPrs ?? (locale === "zh" ? "暂无" : "None yet");

  const labelCls = "text-gray-500 dark:text-gray-400";
  const valueCls = "font-mono text-gray-800 tabular-nums dark:text-gray-200";

  return (
    <dl
      className={`artspec-rfc-meta mt-4 grid grid-cols-[auto_minmax(0,1fr)] items-baseline gap-x-4 gap-y-1.5 text-sm ${className}`.trim()}
    >
      {fields.map((field) => (
        <div key={field.label} className="contents">
          <dt className={labelCls}>{field.label}</dt>
          <dd className={field.code ? valueCls : "text-gray-800 dark:text-gray-200"}>
            {field.code ? (
              <code className="rounded bg-gray-100 px-1.5 py-0.5 text-xs dark:bg-gray-900">
                {field.value}
              </code>
            ) : (
              field.value
            )}
          </dd>
        </div>
      ))}
      <dt className={labelCls}>{lVersion}</dt>
      <dd className={valueCls}>{meta.version ?? "—"}</dd>
      <dt className={labelCls}>{lUpdated}</dt>
      <dd className={valueCls}>{meta.updatedAt ?? "—"}</dd>
      <dt className={labelCls}>{lLatestPr}</dt>
      <dd className="-ml-1.5 flex flex-wrap items-center gap-x-0.5 gap-y-1">
        {!latestPr ? (
          <span className={`ml-1.5 ${labelCls}`}>{lNoPrs}</span>
        ) : (
          <RfcPrBadge
            href={latestPr.url}
            number={latestPr.number}
            status={latestPr.status}
            title={`${latestPr.title}${latestPr.date ? ` (${latestPr.date})` : ""}`}
          />
        )}
      </dd>
    </dl>
  );
}
