import { useCallback, useEffect, useMemo, useState, type ReactNode } from "react";
import {
  computeRichRfcDiff,
  type RfcChangeRelease,
  type RfcDiffSource,
  type RfcMeta as RfcMetaData,
} from "artspec/browser";
import { RfcBilingualReader, type BilingualPrimary } from "./RfcBilingualReader.js";
import { RfcChanges } from "./RfcChanges.js";
import {
  RfcDiffPanel,
  RfcDiffPicker,
  RfcDiffRail,
  type RfcDiffLabels,
} from "./RfcDiffPanel.js";
import { RfcMeta, type RfcMetaProps } from "./RfcMeta.js";
import { RfcShell, type RfcShellProps } from "./RfcShell.js";

export interface RfcDocBilingualConfig {
  enRaw: string;
  zhRaw: string;
  titleEn?: string;
  titleZh?: string;
  label?: string;
  enFirstLabel?: string;
  zhFirstLabel?: string;
}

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
  /** Optional diff sources (open/draft PRs + SemVer git snapshots) powering inline JSX Diff Mode. */
  diffSources?: readonly RfcDiffSource[];
  diffLabels?: RfcDiffLabels;
  /** Optional EN+ZH raw pair enabling the inline W3C-style bilingual reader toggle. */
  bilingual?: RfcDocBilingualConfig;
}

function sourceTextForLocale(src: RfcDiffSource | undefined, locale: "en" | "zh"): string {
  if (!src) return "";
  return locale === "zh" ? (src.rawZh ?? src.rawEn ?? "") : (src.rawEn ?? src.rawZh ?? "");
}

/**
 * Complete drop-in JSX RFC document page view: 3-column `RfcShell`, H1 + Diff / Bilingual / action
 * toolbar, computed `RfcMeta` frontmatter bar, Markdown body (or live `RfcDiffPanel` /
 * `RfcBilingualReader`), right-rail `RfcDiffRail`, and `RfcChanges` timeline.
 */
export function RfcDocView({
  title,
  meta,
  locale = "en",
  metaLabels,
  headerAction,
  body,
  changes,
  diffSources = [],
  diffLabels,
  bilingual,
  tocSlot,
  ...shellProps
}: RfcDocViewProps) {
  const [activeDiffId, setActiveDiffId] = useState<string | null>(null);
  const [activeHunkIdx, setActiveHunkIdx] = useState(-1);
  const [bilingualMode, setBilingualMode] = useState<BilingualPrimary | null>(null);

  const versions = useMemo(
    () => diffSources.filter((s) => s.kind === "version"),
    [diffSources],
  );
  const openPrs = useMemo(() => diffSources.filter((s) => s.kind === "pr"), [diffSources]);
  const currentVersion = versions[0];
  const hasDiff = openPrs.length > 0 || versions.length > 1;

  // Reset diff selection when navigating between RFCs and respect `?diff=...` / `?bilingual=en|zh` deep links.
  useEffect(() => {
    if (typeof window === "undefined") {
      setActiveDiffId(null);
      setActiveHunkIdx(-1);
      return;
    }
    const params = new URLSearchParams(window.location.search);
    const diffParam = params.get("diff");
    if (diffParam && diffSources.some((s) => s.id === diffParam)) {
      setActiveDiffId(diffParam);
    } else if (diffParam === "1" && (openPrs[0] || versions[1])) {
      setActiveDiffId((openPrs[0] ?? versions[1])!.id);
    } else {
      setActiveDiffId(null);
    }
    const biParam = params.get("bilingual");
    if (biParam === "en" || biParam === "zh") {
      setBilingualMode(biParam);
    }
    setActiveHunkIdx(-1);
  }, [shellProps.activeId, diffSources, openPrs, versions]);

  const activeDiff = useMemo(() => {
    if (!activeDiffId) return null;
    const chosen = diffSources.find((s) => s.id === activeDiffId);
    if (!chosen) return null;

    let baseSrc: RfcDiffSource | undefined;
    let targetSrc: RfcDiffSource | undefined;
    let compareSummary = "";
    let prUrl: string | undefined;

    if (chosen.kind === "pr") {
      baseSrc = currentVersion;
      targetSrc = chosen;
      compareSummary = `${currentVersion?.shortLabel ?? "current"} → ${chosen.shortLabel ?? chosen.label}`;
      prUrl = chosen.url;
    } else {
      baseSrc = chosen;
      targetSrc = currentVersion;
      compareSummary = `${chosen.shortLabel ?? chosen.label} → ${currentVersion?.shortLabel ?? "current"}`;
    }

    const result = computeRichRfcDiff(
      sourceTextForLocale(baseSrc, locale),
      sourceTextForLocale(targetSrc, locale),
      { stripHeaderFields: true, stripChanges: false },
    );
    return { result, compareSummary, prUrl };
  }, [activeDiffId, diffSources, currentVersion, locale]);

  const jumpToHunk = useCallback(
    (idx: number) => {
      const hunks = activeDiff?.result.hunks ?? [];
      if (hunks.length === 0) return;
      const nextIdx = ((idx % hunks.length) + hunks.length) % hunks.length;
      setActiveHunkIdx(nextIdx);
      const hunk = hunks[nextIdx];
      if (hunk && typeof document !== "undefined") {
        const el = document.getElementById(hunk.id);
        el?.scrollIntoView({ behavior: "smooth", block: "center" });
      }
    },
    [activeDiff],
  );

  const activeHunkId =
    activeDiff && activeHunkIdx >= 0 ? (activeDiff.result.hunks[activeHunkIdx]?.id ?? null) : null;

  const effectiveTocSlot = activeDiff ? (
    <RfcDiffRail
      hunks={activeDiff.result.hunks}
      added={activeDiff.result.added}
      removed={activeDiff.result.removed}
      compareSummary={activeDiff.compareSummary}
      prUrl={activeDiff.prUrl}
      activeHunkIdx={activeHunkIdx}
      onJump={jumpToHunk}
      onExit={() => {
        setActiveDiffId(null);
        setActiveHunkIdx(-1);
      }}
      locale={locale}
      labels={diffLabels}
    />
  ) : (
    tocSlot
  );

  const bilingualLabel = bilingual?.label ?? (locale === "zh" ? "中英对照" : "Bilingual");
  const enFirstLabel = bilingual?.enFirstLabel ?? "EN → 中";
  const zhFirstLabel = bilingual?.zhFirstLabel ?? "中 → EN";
  const isBilingualActive = Boolean(bilingual && bilingualMode && !activeDiff);
  const displayTitle = isBilingualActive
    ? bilingualMode === "zh"
      ? (bilingual?.titleZh ?? title)
      : (bilingual?.titleEn ?? title)
    : title;
  const subtitleTitle = isBilingualActive
    ? bilingualMode === "zh"
      ? bilingual?.titleEn
      : bilingual?.titleZh
    : undefined;

  return (
    <RfcShell {...shellProps} tocSlot={effectiveTocSlot}>
      <header>
        <div className="flex flex-wrap items-start justify-between gap-x-6 gap-y-3">
          <div className="min-w-0">
            <h1 className="text-3xl font-semibold tracking-tight text-balance">{displayTitle}</h1>
            {subtitleTitle && subtitleTitle !== displayTitle ? (
              <p className="mt-1.5 text-lg font-normal text-gray-500 dark:text-gray-400">
                {subtitleTitle}
              </p>
            ) : null}
          </div>
          <div className="flex flex-wrap items-center gap-2 pt-1.5">
            {bilingual ? (
              isBilingualActive ? (
                <div
                  role="group"
                  aria-label={bilingualLabel}
                  className="inline-flex h-8 items-center rounded-lg border border-brand-500/60 bg-brand-50/70 p-0.5 font-mono text-xs dark:border-brand-400/50 dark:bg-brand-950/40"
                >
                  <button
                    type="button"
                    aria-pressed={bilingualMode === "en"}
                    onClick={() => setBilingualMode("en")}
                    className={`cursor-pointer rounded-md px-2 py-1 transition-colors ${
                      bilingualMode === "en"
                        ? "bg-white font-medium text-brand-700 shadow-xs dark:bg-gray-900 dark:text-brand-300"
                        : "text-gray-600 hover:text-gray-900 dark:text-gray-400 dark:hover:text-gray-100"
                    }`}
                  >
                    {enFirstLabel}
                  </button>
                  <button
                    type="button"
                    aria-pressed={bilingualMode === "zh"}
                    onClick={() => setBilingualMode("zh")}
                    className={`cursor-pointer rounded-md px-2 py-1 transition-colors ${
                      bilingualMode === "zh"
                        ? "bg-white font-medium text-brand-700 shadow-xs dark:bg-gray-900 dark:text-brand-300"
                        : "text-gray-600 hover:text-gray-900 dark:text-gray-400 dark:hover:text-gray-100"
                    }`}
                  >
                    {zhFirstLabel}
                  </button>
                  <button
                    type="button"
                    aria-label={locale === "zh" ? "退出中英对照" : "Exit bilingual view"}
                    title={locale === "zh" ? "退出中英对照" : "Exit bilingual view"}
                    onClick={() => setBilingualMode(null)}
                    className="cursor-pointer rounded-md px-1.5 py-1 text-gray-500 transition-colors hover:text-gray-900 dark:text-gray-400 dark:hover:text-gray-100"
                  >
                    ×
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  aria-pressed={false}
                  onClick={() => {
                    setActiveDiffId(null);
                    setBilingualMode(locale === "zh" ? "zh" : "en");
                  }}
                  className="inline-flex h-8 cursor-pointer items-center rounded-lg border border-gray-200 bg-white px-2.5 text-xs font-medium text-gray-700 transition-colors hover:bg-gray-50 hover:text-gray-950 dark:border-gray-800 dark:bg-gray-900 dark:text-gray-300 dark:hover:bg-gray-800 dark:hover:text-white"
                >
                  {bilingualLabel}
                </button>
              )
            ) : null}
            {hasDiff ? (
              <RfcDiffPicker
                sources={diffSources}
                activeChoice={activeDiffId}
                onSelect={(choice) => {
                  setActiveDiffId(choice);
                  setActiveHunkIdx(-1);
                }}
                locale={locale}
                labels={diffLabels}
              />
            ) : null}
            {headerAction}
          </div>
        </div>
        <RfcMeta meta={meta} locale={locale} labels={metaLabels} />
      </header>

      {activeDiff ? (
        <div className="mt-6">
          <div className="mb-4 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-gray-200 bg-gray-50/80 px-3 py-2 font-mono text-xs dark:border-gray-800 dark:bg-gray-900/60 xl:hidden">
            <span className="truncate text-gray-600 dark:text-gray-300">
              {activeDiff.compareSummary}
            </span>
            <div className="flex items-center gap-3">
              <span className="tabular-nums">
                <span className="text-emerald-600 dark:text-emerald-400">
                  +{activeDiff.result.added}
                </span>{" "}
                <span className="text-gray-300 dark:text-gray-700">/</span>{" "}
                <span className="text-rose-600 dark:text-rose-400">
                  -{activeDiff.result.removed}
                </span>
              </span>
              <button
                type="button"
                onClick={() => {
                  setActiveDiffId(null);
                  setActiveHunkIdx(-1);
                }}
                className="cursor-pointer text-gray-500 hover:text-gray-900 dark:text-gray-400 dark:hover:text-gray-100"
              >
                ×
              </button>
            </div>
          </div>
          <RfcDiffPanel diff={activeDiff.result} activeHunkId={activeHunkId} />
        </div>
      ) : isBilingualActive && bilingual && bilingualMode ? (
        <>
          <div className="mt-6">
            <RfcBilingualReader
              enRaw={bilingual.enRaw}
              zhRaw={bilingual.zhRaw}
              primary={bilingualMode}
              stripHeaderFields
              stripChanges={Boolean(changes && changes.releases.length > 0)}
            />
          </div>
          {changes && changes.releases.length > 0 ? (
            <RfcChanges heading={changes.heading} releases={changes.releases} />
          ) : null}
        </>
      ) : (
        <>
          <div className="mt-6">{body}</div>
          {changes && changes.releases.length > 0 ? (
            <RfcChanges heading={changes.heading} releases={changes.releases} />
          ) : null}
        </>
      )}
    </RfcShell>
  );
}
