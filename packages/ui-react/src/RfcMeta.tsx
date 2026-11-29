import type { RfcMeta as RfcMetaData, RfcStatus } from "artspec";

export interface RfcMetaProps {
  meta: RfcMetaData;
  labels?: {
    version?: string;
    updated?: string;
    latestPr?: string;
    prs?: string;
    noPrs?: string;
  };
  className?: string;
}

function statusClass(status: RfcStatus): string {
  if (status === "merged") return "text-violet-500";
  if (status === "open") return "text-emerald-500";
  if (status === "closed") return "text-rose-500";
  return "opacity-60";
}

export function RfcMeta({ meta, labels = {}, className = "" }: RfcMetaProps) {
  const fields = meta.fields ?? [];
  const latestPr =
    meta.latestPr ??
    meta.prs.filter((pr) => pr.status !== "closed").at(-1) ??
    meta.prs.at(-1);

  return (
    <dl
      className={`artspec-rfc-meta grid grid-cols-[auto_minmax(0,1fr)] items-baseline gap-x-5 gap-y-2 rounded-lg border border-current/12 bg-current/[0.025] px-4 py-3.5 text-sm ${className}`.trim()}
    >
      {fields.map((field) => (
        <div key={field.label} className="contents">
          <dt className="text-xs opacity-55">{field.label}</dt>
          <dd className="min-w-0 font-mono text-xs tabular-nums">
            {field.code ? (
              <code className="rounded bg-current/[0.08] px-1.5 py-0.5">{field.value}</code>
            ) : (
              <span>{field.value}</span>
            )}
          </dd>
        </div>
      ))}
      <dt className="text-xs opacity-55">{labels.version ?? "Version"}</dt>
      <dd className="font-mono text-xs tabular-nums">{meta.version ?? "—"}</dd>
      <dt className="text-xs opacity-55">{labels.updated ?? "Updated"}</dt>
      <dd className="font-mono text-xs tabular-nums">{meta.updatedAt ?? "—"}</dd>
      <dt className="text-xs opacity-55">{labels.latestPr ?? labels.prs ?? "Latest PR"}</dt>
      <dd className="flex flex-wrap items-center">
        {!latestPr ? (
          <span className="font-mono text-xs opacity-55">{labels.noPrs ?? "—"}</span>
        ) : (
          <a
            href={latestPr.url}
            target="_blank"
            rel="noopener noreferrer"
            title={latestPr.date ? `${latestPr.title} (${latestPr.date})` : latestPr.title}
            className="inline-flex max-w-full items-center gap-1.5 font-mono text-xs tabular-nums opacity-85 transition-opacity hover:opacity-100"
          >
            <span className={statusClass(latestPr.status)} aria-hidden="true">
              ●
            </span>
            <span>#{latestPr.number}</span>
            <span className="truncate font-sans opacity-65">{latestPr.title}</span>
          </a>
        )}
      </dd>
    </dl>
  );
}
