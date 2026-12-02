import { useCallback, useEffect, useMemo, useState, type ReactNode } from "react";
import {
  collapsibleRfcTreeKeys,
  countRfcTreeEntries,
  countRfcTreeStatuses,
  filterRfcTreeByStatus,
  type RfcIndexRow,
  type RfcStatusFilter,
  type RfcTreeNode,
} from "artspec/browser";
import { RfcPrBadge, RfcPrStatusIcon } from "./RfcPrBadge.js";

export type RfcLinkRenderer = (props: {
  href: string;
  className?: string;
  "aria-current"?: "page";
  onClick?: () => void;
  children: ReactNode;
}) => ReactNode;

export interface RfcIndexLabels {
  heading?: string;
  expandAll?: string;
  collapseAll?: string;
  expandNode?: (name: string) => string;
  collapseNode?: (name: string) => string;
  filterAll?: string;
  filterMerged?: string;
  filterOpen?: string;
  openRevisions?: (count: number) => string;
  draftBadge?: string;
}

export interface RfcIndexProps {
  tree: readonly RfcTreeNode[];
  locale?: "en" | "zh";
  heading?: string;
  headingId?: string;
  labels?: RfcIndexLabels;
  /** Optional localStorage key for persisting collapsed node keys. */
  storageKey?: string;
  /** Initial lifecycle filter (`"all"`, `"merged"`, or `"open"`). Defaults to `"all"`. */
  defaultStatusFilter?: RfcStatusFilter;
  /** Show the status filter segmented control when both merged and open/draft RFCs exist. Defaults to `true`. */
  showStatusFilter?: boolean;
  /** Expand open revision PR rows under merged RFCs by default. Defaults to `false` (tucked into expandable row pills). */
  defaultExpandEditions?: boolean;
  /** Custom link renderer for client-side routers (e.g. React Router `<Link>`). */
  renderLink?: RfcLinkRenderer;
  className?: string;
}

interface FlatTreeRow {
  rowIndex: number;
  parentRowIndex: number | null;
  childRowIndices: number[];
  node: RfcTreeNode;
  depth: number;
  hasChildren: boolean;
  isCollapsed: boolean;
  descendantCount: number;
  hiddenChildCount: number;
  editionCount: number;
  editionsExpanded: boolean;
}

function defaultRenderLink({
  href,
  className,
  "aria-current": ariaCurrent,
  onClick,
  children,
}: Parameters<RfcLinkRenderer>[0]) {
  return (
    <a href={href} className={className} aria-current={ariaCurrent} onClick={onClick}>
      {children}
    </a>
  );
}

function flattenRfcTree(
  roots: readonly RfcTreeNode[],
  collapsed: ReadonlySet<string>,
  expandedEditions: ReadonlySet<string>,
): FlatTreeRow[] {
  const rows: FlatTreeRow[] = [];
  const visit = (node: RfcTreeNode, depth: number, parentRowIndex: number | null): number => {
    const allChildren = node.children ?? [];
    const editionChildren = allChildren.filter((c) => Boolean(c.editionPr));
    const structuralChildren = allChildren.filter((c) => !c.editionPr);
    const hasStructuralChildren = structuralChildren.length > 0;
    const editionsExpanded = editionChildren.length > 0 && expandedEditions.has(node.key);
    const hasChildren = hasStructuralChildren;
    const isCollapsed = hasStructuralChildren && collapsed.has(node.key);
    const visibleChildren = isCollapsed
      ? []
      : [...(editionsExpanded ? editionChildren : []), ...structuralChildren];
    const descendantCount = hasStructuralChildren ? countRfcTreeEntries(node) : 0;
    const hiddenChildCount = structuralChildren.length;
    const rowIndex = rows.length;
    const childRowIndices: number[] = [];

    rows.push({
      rowIndex,
      parentRowIndex,
      childRowIndices,
      node,
      depth,
      hasChildren,
      isCollapsed,
      descendantCount,
      hiddenChildCount,
      editionCount: editionChildren.length,
      editionsExpanded,
    });

    for (const child of visibleChildren) {
      const childRowIdx = visit(child, depth + 1, rowIndex);
      childRowIndices.push(childRowIdx);
    }

    return rowIndex;
  };
  for (const root of roots) {
    visit(root, 0, null);
  }
  return rows;
}

function readCollapsed(storageKey: string | undefined, validKeys: ReadonlySet<string>): Set<string> {
  if (!storageKey || typeof window === "undefined") return new Set();
  try {
    const raw = window.localStorage.getItem(storageKey);
    if (!raw) return new Set();
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return new Set();
    return new Set(
      parsed.filter((item): item is string => typeof item === "string" && validKeys.has(item)),
    );
  } catch {
    return new Set();
  }
}

function writeCollapsed(storageKey: string | undefined, collapsed: ReadonlySet<string>): void {
  if (!storageKey || typeof window === "undefined") return;
  try {
    if (collapsed.size === 0) window.localStorage.removeItem(storageKey);
    else window.localStorage.setItem(storageKey, JSON.stringify([...collapsed]));
  } catch {
    // Ignore storage quota / private-mode restrictions.
  }
}

function nodeAccessibleName(node: RfcTreeNode): string {
  if (node.entry) return `${node.entry.number} ${node.entry.title}`;
  if (node.editionPr) return `#${node.editionPr.number} ${node.editionPr.title}`;
  return node.label ?? node.key;
}

function EntryLink({
  entry,
  renderLink,
}: {
  entry: RfcIndexRow;
  renderLink: RfcLinkRenderer;
}) {
  const cls = "group inline-flex min-w-0 items-baseline gap-1.5 text-sm";
  const numCls =
    "shrink-0 font-mono text-xs tabular-nums text-gray-500 group-hover:text-brand-700 dark:text-gray-400 dark:group-hover:text-brand-300";
  const titleCls =
    entry.status === "merged"
      ? "truncate font-medium text-gray-900 group-hover:text-brand-700 dark:text-gray-100 dark:group-hover:text-brand-300"
      : "truncate font-medium text-gray-700 group-hover:text-brand-700 dark:text-gray-300 dark:group-hover:text-brand-300";

  if (!entry.external && entry.href) {
    return (
      <>
        {renderLink({
          href: entry.href,
          className: cls,
          children: (
            <>
              <span className={numCls}>{entry.number}</span>
              <span className={titleCls}>{entry.title}</span>
            </>
          ),
        })}
      </>
    );
  }

  const targetHref = entry.href || entry.prHref;
  if (targetHref) {
    return (
      <a href={targetHref} target="_blank" rel="noreferrer" className={cls}>
        <span className={numCls}>{entry.number}</span>
        <span className={titleCls}>{entry.title}</span>
      </a>
    );
  }

  return (
    <span className="inline-flex min-w-0 items-baseline gap-1.5 text-sm">
      <span className="shrink-0 font-mono text-xs tabular-nums text-gray-500 dark:text-gray-400">
        {entry.number}
      </span>
      <span className="truncate font-medium text-gray-700 dark:text-gray-300">{entry.title}</span>
    </span>
  );
}

function collectEditionOwnerKeys(nodes: readonly RfcTreeNode[]): string[] {
  const keys: string[] = [];
  const walk = (list: readonly RfcTreeNode[]) => {
    for (const node of list) {
      if (node.children?.some((c) => Boolean(c.editionPr))) {
        keys.push(node.key);
      }
      if (node.children?.length) walk(node.children);
    }
  };
  walk(nodes);
  return keys;
}

function collectStructuralCollapsibleKeys(nodes: readonly RfcTreeNode[]): string[] {
  const keys: string[] = [];
  const walk = (list: readonly RfcTreeNode[]) => {
    for (const node of list) {
      const structural = (node.children ?? []).filter((c) => !c.editionPr);
      if (structural.length > 0) {
        keys.push(node.key);
        walk(structural);
      }
    }
  };
  walk(nodes);
  return keys;
}

/**
 * Collapsible Smartlog PR Stack Graph tree view for RFC indices:
 * continuous SVG cubic-bezier branches, 360-degree node halos, hover/focus lineage
 * highlighting, lifecycle status filtering, collapsible open revision PR pills,
 * and persistent collapse state.
 */
export function RfcIndex({
  tree,
  locale = "en",
  heading,
  headingId = "all-rfcs",
  labels = {},
  storageKey,
  defaultStatusFilter = "all",
  showStatusFilter = true,
  defaultExpandEditions = false,
  renderLink = defaultRenderLink,
  className = "",
}: RfcIndexProps) {
  const statusCounts = useMemo(() => countRfcTreeStatuses(tree), [tree]);
  const openAndDraftCount = statusCounts.open + statusCounts.draft;
  const hasMultipleBuckets = statusCounts.merged > 0 && openAndDraftCount > 0;
  const initialFilter: RfcStatusFilter =
    defaultStatusFilter === "merged" && statusCounts.merged === 0
      ? "all"
      : defaultStatusFilter === "open" && openAndDraftCount === 0
        ? "all"
        : defaultStatusFilter;

  const [statusFilter, setStatusFilter] = useState<RfcStatusFilter>(initialFilter);
  const visibleTree = useMemo(
    () => filterRfcTreeByStatus(tree, statusFilter),
    [tree, statusFilter],
  );

  const allTreeCollapsibleKeys = useMemo(() => collapsibleRfcTreeKeys(tree), [tree]);
  const validKeysSet = useMemo(() => new Set(allTreeCollapsibleKeys), [allTreeCollapsibleKeys]);
  const visibleCollapsibleKeys = useMemo(
    () => collectStructuralCollapsibleKeys(visibleTree),
    [visibleTree],
  );
  const [collapsed, setCollapsed] = useState<Set<string>>(() =>
    readCollapsed(storageKey, validKeysSet),
  );
  const [expandedEditions, setExpandedEditions] = useState<Set<string>>(() =>
    defaultExpandEditions ? new Set(collectEditionOwnerKeys(tree)) : new Set(),
  );
  const [hoveredKey, setHoveredKey] = useState<string | null>(null);
  const [focusedKey, setFocusedKey] = useState<string | null>(null);
  const [activeSource, setActiveSource] = useState<"hover" | "focus">("hover");

  useEffect(() => {
    writeCollapsed(storageKey, collapsed);
  }, [storageKey, collapsed]);

  const toggleNode = useCallback((key: string) => {
    setCollapsed((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  }, []);

  const toggleEditions = useCallback((key: string) => {
    setExpandedEditions((prev) => {
      const next = new Set(prev);
      if (next.has(key)) {
        next.delete(key);
      } else {
        next.add(key);
        setCollapsed((c) => {
          if (!c.has(key)) return c;
          const nextC = new Set(c);
          nextC.delete(key);
          return nextC;
        });
      }
      return next;
    });
  }, []);

  const expandAll = useCallback(() => setCollapsed(new Set()), []);
  const collapseAll = useCallback(
    () => setCollapsed(new Set(visibleCollapsibleKeys)),
    [visibleCollapsibleKeys],
  );

  const rows = useMemo(
    () => flattenRfcTree(visibleTree, collapsed, expandedEditions),
    [visibleTree, collapsed, expandedEditions],
  );
  const activeKey =
    activeSource === "focus" ? (focusedKey ?? hoveredKey) : (hoveredKey ?? focusedKey);

  const lHeading = heading ?? labels.heading ?? (locale === "zh" ? "全部 RFC" : "All RFCs");
  const lExpandAll = labels.expandAll ?? (locale === "zh" ? "全部展开" : "Expand all");
  const lCollapseAll = labels.collapseAll ?? (locale === "zh" ? "全部折叠" : "Collapse all");
  const lExpandNode =
    labels.expandNode ?? ((name: string) => (locale === "zh" ? `展开 ${name}` : `Expand ${name}`));
  const lCollapseNode =
    labels.collapseNode ??
    ((name: string) => (locale === "zh" ? `折叠 ${name}` : `Collapse ${name}`));
  const lFilterMerged = labels.filterMerged ?? (locale === "zh" ? "已合并" : "Merged");
  const lFilterOpen = labels.filterOpen ?? (locale === "zh" ? "进行中 / 草稿" : "Open & Draft");
  const lFilterAll = labels.filterAll ?? (locale === "zh" ? "全部" : "All");
  const lOpenRevisions =
    labels.openRevisions ??
    ((count: number) =>
      locale === "zh" ? `${count} 个修订 PR` : `${count} open ${count === 1 ? "PR" : "PRs"}`);
  const lDraftBadge = labels.draftBadge ?? (locale === "zh" ? "草稿" : "Draft");

  const CELL = 24;
  const PAD_L = 12;
  const ROW_H = 34;
  const MID = ROW_H / 2;
  const R = 13;
  const xOf = (c: number) => c * CELL + PAD_L;
  const yOf = (idx: number) => idx * ROW_H + MID;

  const maxDepth = rows.reduce((m, r) => Math.max(m, r.depth), 0);
  const svgWidth = (maxDepth + 1) * CELL + 16;
  const totalHeight = rows.length * ROW_H;

  const hoveredIdx = useMemo(() => {
    if (activeKey === null) return null;
    const idx = rows.findIndex((r) => r.node.key === activeKey);
    return idx >= 0 ? idx : null;
  }, [activeKey, rows]);

  const activeLineageSet = useMemo(() => {
    const set = new Set<number>();
    if (hoveredIdx === null) return set;
    let cur: number | null = hoveredIdx;
    while (cur !== null && cur >= 0 && cur < rows.length) {
      set.add(cur);
      cur = rows[cur]!.parentRowIndex;
    }
    return set;
  }, [hoveredIdx, rows]);

  const rootRows = rows.filter((r) => r.depth === 0);
  const firstRootY = rootRows.length > 0 ? yOf(rootRows[0]!.rowIndex) : MID;
  const lastRootRow = rootRows[rootRows.length - 1];
  const lastTrunkY =
    lastRootRow && lastRootRow.childRowIndices.length > 0
      ? Math.max(
          firstRootY,
          yOf(lastRootRow.childRowIndices[lastRootRow.childRowIndices.length - 1]!) - R,
        )
      : lastRootRow
        ? yOf(lastRootRow.rowIndex)
        : firstRootY;

  const hoveredRow = hoveredIdx !== null ? rows[hoveredIdx] : undefined;
  const hoveredStatus = hoveredRow?.node.editionPr?.status ?? hoveredRow?.node.entry?.status;
  const highlightColorClass =
    hoveredStatus === "merged"
      ? "text-violet-500 dark:text-violet-400"
      : hoveredStatus === "open"
        ? "text-emerald-500 dark:text-emerald-400"
        : "text-slate-600 dark:text-slate-300";

  const allCollapsed =
    visibleCollapsibleKeys.length > 0 &&
    visibleCollapsibleKeys.every((k) => collapsed.has(k));

  const filterTabs: { id: RfcStatusFilter; label: string; count: number; dotCls?: string }[] = [
    {
      id: "merged",
      label: lFilterMerged,
      count: statusCounts.merged,
      dotCls: "bg-violet-600 dark:bg-violet-400",
    },
    {
      id: "open",
      label: lFilterOpen,
      count: openAndDraftCount,
      dotCls: "bg-emerald-500 dark:bg-emerald-400",
    },
    {
      id: "all",
      label: lFilterAll,
      count: statusCounts.all,
    },
  ];

  return (
    <section className={`artspec-rfc-index ${className}`.trim()}>
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-3">
          <h2
            id={headingId}
            className="text-xl font-semibold tracking-tight text-gray-900 dark:text-gray-100"
          >
            {lHeading}
          </h2>
          {showStatusFilter && hasMultipleBuckets ? (
            <div
              role="group"
              aria-label={lHeading}
              className="inline-flex items-center rounded-lg border border-gray-200 bg-gray-50/80 p-0.5 text-xs dark:border-gray-800 dark:bg-gray-900/70"
            >
              {filterTabs.map((tab) => {
                const active = statusFilter === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    aria-pressed={active}
                    onClick={() => setStatusFilter(tab.id)}
                    className={`inline-flex cursor-pointer items-center gap-1.5 rounded-md px-2.5 py-1 transition-colors ${
                      active
                        ? "bg-white font-medium text-gray-900 shadow-xs dark:bg-gray-800 dark:text-gray-100"
                        : "text-gray-600 hover:text-gray-900 dark:text-gray-400 dark:hover:text-gray-100"
                    }`}
                  >
                    {tab.dotCls ? (
                      <span
                        aria-hidden="true"
                        className={`h-1.5 w-1.5 rounded-full ${tab.dotCls}`}
                      />
                    ) : null}
                    <span>{tab.label}</span>
                    <span className="font-mono text-[11px] tabular-nums text-gray-400 dark:text-gray-500">
                      {tab.count}
                    </span>
                  </button>
                );
              })}
            </div>
          ) : null}
        </div>
        {visibleCollapsibleKeys.length > 0 ? (
          <div className="flex items-center gap-2 text-xs">
            <button
              type="button"
              onClick={allCollapsed ? expandAll : collapseAll}
              className="cursor-pointer rounded-md px-2 py-1 text-gray-500 transition-colors hover:bg-gray-100 hover:text-gray-900 dark:text-gray-400 dark:hover:bg-gray-800 dark:hover:text-gray-100"
            >
              {allCollapsed ? lExpandAll : lCollapseAll}
            </button>
          </div>
        ) : null}
      </div>

      <div aria-label={lHeading} className="relative select-none">
        <svg
          aria-hidden="true"
          width={svgWidth}
          height={totalHeight}
          fill="none"
          className="pointer-events-none absolute top-0 left-0 z-10 overflow-visible"
        >
          {rootRows.length > 0 && lastTrunkY > firstRootY ? (
            <line
              x1={xOf(0)}
              y1={firstRootY}
              x2={xOf(0)}
              y2={lastTrunkY}
              stroke="currentColor"
              strokeWidth={1.75}
              strokeLinecap="round"
              className="text-slate-300 dark:text-slate-700"
            />
          ) : null}

          {rows.map((parent) => {
            if (parent.childRowIndices.length === 0) return null;
            const xp = xOf(parent.depth);
            const yp = yOf(parent.rowIndex);
            const xc = xOf(parent.depth + 1);
            return parent.childRowIndices.map((childIdx, idx) => {
              const child = rows[childIdx]!;
              const ym = yOf(childIdx);
              const isLast = idx === parent.childRowIndices.length - 1;
              const yFork = Math.max(yp, ym - R);
              const pathD =
                isLast && parent.depth > 0
                  ? `M ${xp} ${yp} L ${xp} ${yFork} C ${xp} ${ym - 4.5}, ${xp + 4.5} ${ym}, ${xp + R} ${ym} H ${xc}`
                  : `M ${xp} ${yFork} C ${xp} ${ym - 4.5}, ${xp + 4.5} ${ym}, ${xp + R} ${ym} H ${xc}`;
              return (
                <path
                  key={`edge-${parent.node.key}->${child.node.key}`}
                  d={pathD}
                  stroke="currentColor"
                  strokeWidth={1.75}
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  className="text-slate-300 dark:text-slate-700"
                />
              );
            });
          })}

          {hoveredIdx !== null
            ? rows.map((parent) => {
                if (!activeLineageSet.has(parent.rowIndex) || parent.childRowIndices.length === 0) {
                  return null;
                }
                const xp = xOf(parent.depth);
                const yp = yOf(parent.rowIndex);
                const xc = xOf(parent.depth + 1);
                return parent.childRowIndices.map((childIdx) => {
                  if (!activeLineageSet.has(childIdx)) return null;
                  const ym = yOf(childIdx);
                  const yFork = Math.max(yp, ym - R);
                  return (
                    <path
                      key={`active-${parent.node.key}->${rows[childIdx]!.node.key}`}
                      d={`M ${xp} ${yp} L ${xp} ${yFork} C ${xp} ${ym - 4.5}, ${xp + 4.5} ${ym}, ${xp + R} ${ym} H ${xc}`}
                      stroke="currentColor"
                      strokeWidth={2.2}
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      className={highlightColorClass}
                    />
                  );
                });
              })
            : null}

          {rows.map((row) => {
            const cx = xOf(row.depth);
            const cy = yOf(row.rowIndex);
            if (row.isCollapsed) {
              return (
                <rect
                  key={`halo-${row.node.key}`}
                  x={cx - 6.5}
                  y={cy - 9.5}
                  width={13}
                  height={19}
                  rx={6.5}
                  className="fill-white dark:fill-gray-950"
                />
              );
            }
            const haloR = row.depth === 0 ? 6.75 : 6.25;
            return (
              <circle
                key={`halo-${row.node.key}`}
                cx={cx}
                cy={cy}
                r={haloR}
                className="fill-white dark:fill-gray-950"
              />
            );
          })}

          {rows.map((row) => {
            const cx = xOf(row.depth);
            const cy = yOf(row.rowIndex);
            const entry = row.node.entry;
            const editionPr = row.node.editionPr;
            const isLineage = activeLineageSet.has(row.rowIndex);
            const isHovered = hoveredIdx === row.rowIndex;

            if (row.isCollapsed) {
              const capsuleStroke =
                entry?.status === "merged"
                  ? "stroke-violet-600 dark:stroke-violet-400"
                  : entry?.status === "open"
                    ? "stroke-emerald-500 dark:stroke-emerald-400"
                    : "stroke-slate-600 dark:stroke-slate-300";
              const capsuleDotFill =
                entry?.status === "merged"
                  ? "fill-violet-600 dark:fill-violet-400"
                  : entry?.status === "open"
                    ? "fill-emerald-500 dark:fill-emerald-400"
                    : "fill-slate-600 dark:fill-slate-300";
              return (
                <g key={`node-${row.node.key}`}>
                  <rect
                    x={cx - 4.25}
                    y={cy - 7.25}
                    width={8.5}
                    height={14.5}
                    rx={4.25}
                    strokeWidth={1.75}
                    className={`fill-white dark:fill-gray-950 ${capsuleStroke}`}
                  />
                  <circle cx={cx} cy={cy - 2.6} r={1.3} className={capsuleDotFill} />
                  <circle cx={cx} cy={cy + 2.6} r={1.3} className={capsuleDotFill} />
                </g>
              );
            }

            if (row.depth === 0) {
              return (
                <circle
                  key={`node-${row.node.key}`}
                  cx={cx}
                  cy={cy}
                  r={isHovered ? 5 : 4.5}
                  className="fill-slate-800 dark:fill-slate-100"
                />
              );
            }

            if (!entry && !editionPr) {
              return (
                <circle
                  key={`node-${row.node.key}`}
                  cx={cx}
                  cy={cy}
                  r={isHovered ? 4.5 : 4}
                  strokeWidth={1.85}
                  className={`fill-white dark:fill-gray-950 ${
                    isLineage
                      ? "stroke-slate-700 dark:stroke-slate-200"
                      : "stroke-slate-500 dark:stroke-slate-400"
                  }`}
                />
              );
            }

            const status = editionPr ? editionPr.status : entry!.status;

            if (status === "merged") {
              return (
                <circle
                  key={`node-${row.node.key}`}
                  cx={cx}
                  cy={cy}
                  r={isHovered ? 4.75 : 4.15}
                  className="fill-violet-600 dark:fill-violet-400"
                />
              );
            }

            if (status === "open") {
              return (
                <circle
                  key={`node-${row.node.key}`}
                  cx={cx}
                  cy={cy}
                  r={isHovered ? 4.5 : 4}
                  strokeWidth={1.85}
                  className="fill-white stroke-emerald-500 dark:fill-gray-950 dark:stroke-emerald-400"
                />
              );
            }

            return (
              <circle
                key={`node-${row.node.key}`}
                cx={cx}
                cy={cy}
                r={isHovered ? 4.5 : 4}
                strokeWidth={1.75}
                strokeDasharray="2.2 1.5"
                className="fill-white stroke-slate-400 dark:fill-gray-950 dark:stroke-slate-500"
              />
            );
          })}
        </svg>

        <ol className="relative">
          {rows.map((row) => {
            const {
              rowIndex,
              node,
              depth,
              hasChildren,
              isCollapsed,
              descendantCount,
              hiddenChildCount,
              editionCount,
              editionsExpanded,
            } = row;
            const isHovered = hoveredIdx === rowIndex;
            const cx = xOf(depth);
            const contentLeft = (depth + 1) * CELL + 4;
            const entry = node.entry;
            const editionPr = node.editionPr;
            const name = nodeAccessibleName(node);
            const isGroupRow = !entry && !editionPr;

            return (
              <li
                key={node.key}
                onMouseEnter={() => {
                  setHoveredKey(node.key);
                  setActiveSource("hover");
                }}
                onMouseLeave={() => setHoveredKey((prev) => (prev === node.key ? null : prev))}
                onFocus={() => {
                  setFocusedKey(node.key);
                  setActiveSource("focus");
                }}
                onBlur={(event) => {
                  if (!event.currentTarget.contains(event.relatedTarget as Node | null)) {
                    setFocusedKey((prev) => (prev === node.key ? null : prev));
                  }
                }}
                style={{ height: `${ROW_H}px`, paddingLeft: `${contentLeft}px` }}
                className={`group/row relative flex items-center rounded-lg pr-2 transition-colors duration-150 ${
                  isHovered ? "bg-slate-50/90 dark:bg-slate-900/45" : ""
                }`}
              >
                {hasChildren ? (
                  <button
                    type="button"
                    tabIndex={-1}
                    aria-hidden={isGroupRow || undefined}
                    onClick={() => toggleNode(node.key)}
                    aria-expanded={!isCollapsed}
                    aria-label={
                      isGroupRow ? undefined : isCollapsed ? lExpandNode(name) : lCollapseNode(name)
                    }
                    style={{ left: `${cx - 10}px`, top: `${MID - 10}px` }}
                    className="absolute z-20 h-5 w-5 cursor-pointer rounded-full focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-500"
                  />
                ) : null}

                <div className="flex min-w-0 flex-1 items-center justify-between gap-2 select-text">
                  <div className="flex min-w-0 items-center gap-2">
                    {editionPr ? (
                      <a
                        href={editionPr.url}
                        target="_blank"
                        rel="noreferrer"
                        className="group inline-flex min-w-0 items-center gap-1.5 text-xs"
                      >
                        <RfcPrStatusIcon status={editionPr.status} className="shrink-0" />
                        <span className="shrink-0 font-mono tabular-nums text-gray-600 group-hover:text-brand-700 dark:text-gray-400 dark:group-hover:text-brand-300">
                          #{editionPr.number}
                        </span>
                        <span className="truncate text-gray-600 group-hover:text-brand-700 dark:text-gray-400 dark:group-hover:text-brand-300">
                          {editionPr.title}
                        </span>
                      </a>
                    ) : !entry ? (
                      <button
                        type="button"
                        onClick={() => toggleNode(node.key)}
                        aria-expanded={!isCollapsed}
                        aria-label={isCollapsed ? lExpandNode(name) : lCollapseNode(name)}
                        className="inline-flex cursor-pointer items-center gap-2 text-left"
                      >
                        <span
                          className={
                            depth === 0
                              ? "text-sm font-semibold text-gray-900 dark:text-gray-100"
                              : "text-sm font-medium text-gray-700 dark:text-gray-300"
                          }
                        >
                          {node.label}
                        </span>
                        <span className="rounded-full bg-slate-100 px-1.5 py-0.5 font-mono text-xs leading-none tabular-nums text-slate-500 dark:bg-slate-800 dark:text-slate-400">
                          {isCollapsed ? `+${descendantCount}` : descendantCount}
                        </span>
                      </button>
                    ) : (
                      <>
                        <EntryLink entry={entry} renderLink={renderLink} />
                        {entry.status === "draft" ? (
                          <span className="shrink-0 rounded-full border border-gray-200 bg-gray-50 px-1.5 py-0.5 font-mono text-[10px] leading-none text-gray-500 dark:border-gray-800 dark:bg-gray-900 dark:text-gray-400">
                            {lDraftBadge}
                          </span>
                        ) : null}
                        {editionCount > 0 ? (
                          <button
                            type="button"
                            onClick={() => toggleEditions(node.key)}
                            aria-expanded={editionsExpanded}
                            className={`inline-flex shrink-0 cursor-pointer items-center gap-1 rounded-full border px-1.5 py-0.5 font-mono text-[11px] leading-none tabular-nums transition-colors ${
                              editionsExpanded
                                ? "border-emerald-300 bg-emerald-50 text-emerald-700 dark:border-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300"
                                : "border-gray-200 bg-gray-50 text-gray-600 hover:border-gray-300 hover:text-gray-900 dark:border-gray-800 dark:bg-gray-900 dark:text-gray-400 dark:hover:border-gray-700 dark:hover:text-gray-200"
                            }`}
                          >
                            <span>{editionsExpanded ? "−" : "+"}</span>
                            <span>{lOpenRevisions(editionCount)}</span>
                          </button>
                        ) : null}
                        {hasChildren && isCollapsed ? (
                          <button
                            type="button"
                            onClick={() => toggleNode(node.key)}
                            aria-expanded={false}
                            aria-label={lExpandNode(name)}
                            className="cursor-pointer rounded-full bg-slate-100 px-1.5 py-0.5 font-mono text-xs leading-none tabular-nums text-slate-600 hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-400"
                          >
                            +{hiddenChildCount}
                          </button>
                        ) : null}
                      </>
                    )}
                  </div>

                  {entry?.prNumber && entry.prHref ? (
                    <RfcPrBadge href={entry.prHref} number={entry.prNumber} status={entry.status} />
                  ) : null}
                </div>
              </li>
            );
          })}
        </ol>
      </div>
    </section>
  );
}
