import type { ChangelogRelease } from "artspec/browser";

export interface ChangelogTimelineProps {
  releases: readonly ChangelogRelease[];
  lang?: string;
  className?: string;
}

export function ChangelogTimeline({
  releases,
  lang = "en",
  className = "",
}: ChangelogTimelineProps) {
  return (
    <section className={`artspec-changelog space-y-8 ${className}`.trim()}>
      {releases.map((rel) => {
        const entries = rel.entries.filter((e) => e.lang === lang);
        if (entries.length === 0) return null;
        return (
          <div key={rel.version} className="space-y-3">
            <div className="flex items-baseline justify-between border-b border-current/12 pb-1.5">
              <h3 className="font-mono text-sm tracking-wide">
                {rel.unreleased ? "unreleased/" : `v${rel.version}`}
              </h3>
              <span className="font-mono text-[11px] uppercase tracking-[0.16em] opacity-45">
                {rel.unreleased ? "Living edge" : "Frozen"}
              </span>
            </div>
            <ul className="space-y-4">
              {entries.map((entry) => (
                <li key={entry.file} className="space-y-1">
                  <div className="flex flex-wrap items-baseline justify-between gap-2">
                    <span className="text-sm font-medium">{entry.title}</span>
                    <div className="flex items-center gap-2 font-mono text-[11px] opacity-55">
                      {entry.meta.type ? <span>{entry.meta.type}</span> : null}
                      {entry.meta.date ? <span className="tabular-nums">{entry.meta.date}</span> : null}
                    </div>
                  </div>
                  {entry.lead ? <p className="text-xs leading-relaxed opacity-65">{entry.lead}</p> : null}
                  <div className="flex flex-wrap items-center gap-2 pt-0.5 font-mono text-[10.5px] opacity-50">
                    {entry.meta.scopes.map((s) => (
                      <span key={s}>`{s}`</span>
                    ))}
                    {entry.meta.prs.map((pr) => (
                      <a
                        key={pr.url}
                        href={pr.url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="underline hover:opacity-100"
                      >
                        {pr.label}
                      </a>
                    ))}
                  </div>
                </li>
              ))}
            </ul>
          </div>
        );
      })}
    </section>
  );
}
