import type { RfcMeta as RfcMetaData, RfcStatus } from "artspec";

export interface RfcMetaProps {
  meta: RfcMetaData;
  labels?: {
    version?: string;
    updated?: string;
    prs?: string;
    noPrs?: string;
  };
  className?: string;
}

function statusClass(status: RfcStatus): string {
  if (status === "merged") return "text-purple-500";
  if (status === "open") return "text-emerald-500";
  if (status === "closed") return "text-rose-500";
  return "opacity-60";
}

export function RfcMeta({ meta, labels = {}, className = "" }: RfcMetaProps) {
  return (
    <dl
      className={`artspec-rfc-meta grid grid-cols-[auto_minmax(0,1fr)] items-baseline gap-x-4 gap-y-1.5 text-sm ${className}`.trim()}
    >
      <dt className="opacity-55">{labels.version ?? "Version"}</dt>
      <dd className="font-mono tabular-nums">{meta.version ?? "—"}</dd>
      <dt className="opacity-55">{labels.updated ?? "Updated"}</dt>
      <dd className="font-mono tabular-nums">{meta.updatedAt ?? "—"}</dd>
      <dt className="opacity-55">{labels.prs ?? "Related PRs"}</dt>
      <dd className="flex flex-wrap items-center gap-x-2 gap-y-1">
        {meta.prs.length === 0 ? (
          <span className="opacity-55">{labels.noPrs ?? "—"}</span>
        ) : (
          meta.prs.map((pr) => (
            <a
              key={pr.number}
              href={pr.url}
              target="_blank"
              rel="noopener noreferrer"
              title={pr.date ? `${pr.title} (${pr.date})` : pr.title}
              className="inline-flex items-center gap-1 font-mono text-xs tabular-nums opacity-75 transition-opacity hover:opacity-100"
            >
              <span className={statusClass(pr.status)} aria-hidden="true">
                ●
              </span>
              <span>#{pr.number}</span>
            </a>
          ))
        )}
      </dd>
    </dl>
  );
}
