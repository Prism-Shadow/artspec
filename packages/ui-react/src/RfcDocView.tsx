import { useCallback, useEffect, useMemo, useState, type ReactNode } from "react";
import {
  computeRichRfcDiff,
  type RfcChangeRelease,
  type RfcDiffSource,
  type RfcMeta as RfcMetaData,
} from "artspec/browser";
import {
  RfcBilingualPicker,
  RfcBilingualReader,
  type BilingualPrimary,
  type RfcBilingualPickerLabels,
} from "./RfcBilingualReader.js";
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
  labels?: RfcBilingualPickerLabels;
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
  /** Optional EN+ZH raw pair enabling the inline W3C-style bilingual reader dropdown. */
  bilingual?: RfcDocBilingualConfig;
  /** Optional localStorage key for persisting bilingual mode (`"en"` | `"zh"`). Defaults to `"artspec-rfc-bilingual-mode"`. */
  bilingualStorageKey?: string;
}

const DEFAULT_BILINGUAL_STORAGE_KEY = "artspec-rfc-bilingual-mode";

function readStoredBilingual(storageKey: string): BilingualPrimary | null {
  if (typeof window === "undefined") return null;
  try {
    const val = window.localStorage.getItem(storageKey);
    return val === "en" || val === "zh" ? val : null;
  } catch {
    return null;
  }
}

function writeStoredBilingual(storageKey: string, mode: BilingualPrimary | null): void {
  if (typeof window === "undefined") return;
  try {
    if (mode) window.localStorage.setItem(storageKey, mode);
    else window.localStorage.removeItem(storageKey);
  } catch {
    // Ignore storage quota / private-mode errors.
  }
}

function syncUrlParams(updates: Record<string, string | null>): void {
  if (typeof window === "undefined") return;
  try {
    const url = new URL(window.location.href);
    let changed = false;
    for (const [key, value] of Object.entries(updates)) {
      const current = url.searchParams.get(key);
      if (value === null) {
        if (url.searchParams.has(key)) {
          url.searchParams.delete(key);
          changed = true;
        }
      } else if (current !== value) {
        url.searchParams.set(key, value);
        changed = true;
      }
    }
    if (changed) {
      const next = `${url.pathname}${url.search}${url.hash}`;
      window.history.replaceState(window.history.state, "", next);
    }
  } catch {
    // Ignore malformed URL or restricted history environments.
  }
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
  bilingualStorageKey = DEFAULT_BILINGUAL_STORAGE_KEY,
  tocSlot,
  ...shellProps
}: RfcDocViewProps) {
  const [activeDiffId, setActiveDiffId] = useState<string | null>(null);
  const [activeHunkIdx, setActiveHunkIdx] = useState(-1);
  const [bilingualMode, setBilingualMode] = useState<BilingualPrimary | null>(() => {
    if (typeof window === "undefined") return null;
    const param = new URLSearchParams(window.location.search).get("bilingual");
    if (param === "en" || param === "zh") return param;
    if (param === "off") return null;
    return readStoredBilingual(bilingualStorageKey);
  });

  const versions = useMemo(
    () => diffSources.filter((s) => s.kind === "version"),
    [diffSources],
  );
  const openPrs = useMemo(() => diffSources.filter((s) => s.kind === "pr"), [diffSources]);
  const currentVersion = versions[0];
  const hasDiff = openPrs.length > 0 || versions.length > 1;

  const selectDiff = useCallback((choice: string | null) => {
    setActiveDiffId(choice);
    setActiveHunkIdx(-1);
    syncUrlParams({ diff: choice });
  }, []);

  const selectBilingual = useCallback(
    (mode: BilingualPrimary | null) => {
      if (mode) {
        setActiveDiffId(null);
        setActiveHunkIdx(-1);
      }
      setBilingualMode(mode);
      writeStoredBilingual(bilingualStorageKey, mode);
      syncUrlParams({
        bilingual: mode,
        ...(mode ? { diff: null } : {}),
      });
    },
    [bilingualStorageKey],
  );

  // Sync URL & localStorage when navigating between RFCs (`?diff=...` and `?bilingual=en|zh|off`).
  useEffect(() => {
    if (typeof window === "undefined") {
      setActiveDiffId(null);
      setActiveHunkIdx(-1);
      return;
    }
    const params = new URLSearchParams(window.location.search);
    const diffParam = params.get("diff");
    let resolvedDiff: string | null = null;
    if (diffParam && diffSources.some((s) => s.id === diffParam)) {
      resolvedDiff = diffParam;
    } else if (diffParam === "1" && (openPrs[0] || versions[1])) {
      resolvedDiff = (openPrs[0] ?? versions[1])!.id;
    }
    setActiveDiffId(resolvedDiff);
    setActiveHunkIdx(-1);

    if (bilingual) {
      const biParam = params.get("bilingual");
      if (biParam === "en" || biParam === "zh") {
        setBilingualMode(biParam);
      } else if (biParam === "off") {
        setBilingualMode(null);
      } else {
        const stored = readStoredBilingual(bilingualStorageKey);
        setBilingualMode(stored);
        if (stored && !resolvedDiff) {
          syncUrlParams({ bilingual: stored });
        }
      }
    }
  }, [shellProps.activeId, diffSources, openPrs, versions, bilingual, bilingualStorageKey]);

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
      onExit={() => selectDiff(null)}
      locale={locale}
      labels={diffLabels}
    />
  ) : (
    tocSlot
  );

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
  const bilingualPickerLabels: RfcBilingualPickerLabels | undefined = bilingual
    ? {
        ...(bilingual.label ? { button: bilingual.label } : {}),
        ...(bilingual.enFirstLabel ? { enFirstShort: bilingual.enFirstLabel } : {}),
        ...(bilingual.zhFirstLabel ? { zhFirstShort: bilingual.zhFirstLabel } : {}),
        ...(bilingual.labels ?? {}),
      }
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
              <RfcBilingualPicker
                mode={activeDiff ? null : bilingualMode}
                onSelect={selectBilingual}
                locale={locale}
                labels={bilingualPickerLabels}
              />
            ) : null}
            {hasDiff ? (
              <RfcDiffPicker
                sources={diffSources}
                activeChoice={activeDiffId}
                onSelect={selectDiff}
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
                onClick={() => selectDiff(null)}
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
