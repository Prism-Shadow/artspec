import type { ReactNode } from "react";
import type { RfcChangeRelease, RfcMeta as RfcMetaData } from "artspec/browser";
import { RfcChanges } from "./RfcChanges.js";
import { RfcMeta, type RfcMetaProps } from "./RfcMeta.js";
import { RfcShell, type RfcShellProps } from "./RfcShell.js";

export interface RfcDocViewProps extends Omit<RfcShellProps, "children"> {
  title: string;
  meta: RfcMetaData;
  locale?: "en" | "zh";
  metaLabels?: RfcMetaProps["labels"];
  headerAction?: ReactNode;
  body: ReactNode;
  changes?: {
    heading: string;
    releases: readonly RfcChangeRelease[];
  };
}

/**
 * Complete drop-in RFC document page view: 3-column `RfcShell`, H1 + action slot,
 * computed `RfcMeta` frontmatter bar, Markdown body slot, and `RfcChanges` timeline.
 */
export function RfcDocView({
  title,
  meta,
  locale = "en",
  metaLabels,
  headerAction,
  body,
  changes,
  ...shellProps
}: RfcDocViewProps) {
  return (
    <RfcShell {...shellProps}>
      <header>
        <div className="flex flex-wrap items-start justify-between gap-x-6 gap-y-3">
          <h1 className="text-3xl font-semibold tracking-tight text-balance">{title}</h1>
          {headerAction ? <div className="pt-1.5">{headerAction}</div> : null}
        </div>
        <RfcMeta meta={meta} locale={locale} labels={metaLabels} />
      </header>
      <div className="mt-6">{body}</div>
      {changes && changes.releases.length > 0 ? (
        <RfcChanges heading={changes.heading} releases={changes.releases} />
      ) : null}
    </RfcShell>
  );
}
