import { countRfcTreeEntries, type RfcStatus, type RfcTreeNode } from "artspec";

export interface RfcIndexProps {
  tree: readonly RfcTreeNode[];
  heading?: string;
  className?: string;
}

function dotTone(status?: RfcStatus): string {
  if (status === "merged") return "bg-purple-500";
  if (status === "open") return "bg-emerald-500";
  if (status === "closed") return "bg-rose-500";
  return "bg-current opacity-40";
}

export function RfcIndex({ tree, heading = "RFCs", className = "" }: RfcIndexProps) {
  return (
    <section className={`artspec-rfc-index space-y-6 ${className}`.trim()}>
      {heading ? <h2 className="text-lg font-medium tracking-tight">{heading}</h2> : null}
      <div className="space-y-6">
        {tree.map((group) => (
          <div key={group.key} className="space-y-2">
            <div className="flex items-center gap-2 border-b border-current/12 pb-1.5 font-mono text-xs uppercase tracking-[0.16em] opacity-60">
              <span>{group.label ?? group.key}</span>
              <span className="tabular-nums opacity-60">{countRfcTreeEntries(group)}</span>
            </div>
            <ul className="divide-y divide-current/8">
              {(group.children ?? []).map((node) => {
                const entry = node.entry;
                if (!entry) return null;
                return (
                  <li key={node.key} className="py-2.5">
                    <div className="flex flex-wrap items-baseline justify-between gap-2">
                      <a
                        href={entry.href}
                        target={entry.external ? "_blank" : undefined}
                        rel={entry.external ? "noopener noreferrer" : undefined}
                        className="group inline-flex min-w-0 items-center gap-2.5 text-sm"
                      >
                        <span
                          className={`inline-block h-1.5 w-1.5 shrink-0 rounded-full ${dotTone(entry.status)}`}
                        />
                        <span className="font-mono text-xs opacity-55">{entry.number}</span>
                        <span className="truncate group-hover:underline">{entry.title}</span>
                      </a>
                      <div className="flex items-center gap-3 font-mono text-xs tabular-nums opacity-55">
                        {entry.version ? <span>{entry.version}</span> : null}
                        {entry.updatedAt ? <span>{entry.updatedAt}</span> : null}
                        {entry.prNumber && entry.prHref ? (
                          <a
                            href={entry.prHref}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="hover:opacity-100"
                          >
                            #{entry.prNumber}
                          </a>
                        ) : null}
                      </div>
                    </div>
                  </li>
                );
              })}
            </ul>
          </div>
        ))}
      </div>
    </section>
  );
}
