import type { ReactNode } from "react";
import type { RfcStatusFilter, RfcTreeNode } from "artspec/browser";
import { RfcIndex, type RfcIndexLabels } from "./RfcIndex.js";
import { RfcShell, type RfcShellProps } from "./RfcShell.js";

export interface RfcIndexViewProps extends Omit<RfcShellProps, "children" | "activeId"> {
  title: string;
  description?: string;
  headerAction?: ReactNode;
  intro?: ReactNode;
  tail?: ReactNode;
  tree: readonly RfcTreeNode[];
  locale?: "en" | "zh";
  treeHeading?: string;
  treeHeadingId?: string;
  treeLabels?: RfcIndexLabels;
  treeStorageKey?: string;
  defaultStatusFilter?: RfcStatusFilter;
  showStatusFilter?: boolean;
  defaultExpandEditions?: boolean;
}

/** Complete drop-in RFC index page view: `RfcShell` + header + optional intro + Smartlog `RfcIndex` + optional tail. */
export function RfcIndexView({
  title,
  description,
  headerAction,
  intro,
  tail,
  tree,
  locale = "en",
  treeHeading,
  treeHeadingId,
  treeLabels,
  treeStorageKey,
  defaultStatusFilter,
  showStatusFilter,
  defaultExpandEditions,
  renderLink,
  ...shellProps
}: RfcIndexViewProps) {
  return (
    <RfcShell {...shellProps} activeId="index" renderLink={renderLink}>
      <header>
        <div className="flex flex-wrap items-start justify-between gap-x-6 gap-y-3">
          <h1 className="text-3xl font-semibold tracking-tight text-balance">{title}</h1>
          {headerAction ? <div className="pt-1.5">{headerAction}</div> : null}
        </div>
        {description ? (
          <p className="mt-3 text-sm leading-6 text-gray-600 dark:text-gray-400">{description}</p>
        ) : null}
      </header>
      {intro ? <div className="mt-6">{intro}</div> : null}
      <div className="mt-8">
        <RfcIndex
          tree={tree}
          locale={locale}
          heading={treeHeading}
          headingId={treeHeadingId}
          labels={treeLabels}
          storageKey={treeStorageKey}
          defaultStatusFilter={defaultStatusFilter}
          showStatusFilter={showStatusFilter}
          defaultExpandEditions={defaultExpandEditions}
          renderLink={renderLink}
        />
      </div>
      {tail ? <div className="mt-4">{tail}</div> : null}
    </RfcShell>
  );
}
