import {
  buildRfcTree,
  compareSemver,
  computeRfcMeta,
  extractH1Title,
  extractRfcChanges,
  extractRfcVersionSnapshots,
  readLocalRfcFiles,
  relatedRfcPrs,
  type RfcChangeRelease,
  type RfcEditionPr,
  type RfcIndexRow,
  type RfcMeta,
  type RfcTreeNode,
} from "artspec";
import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { prs as prRecords } from "virtual:artspec-rfc-prs";
import type { RfcDiffSource } from "@artspec/ui-astro/RfcDiffPanel.astro";
import type { RfcSidebarItem } from "@artspec/ui-astro/RfcShell.astro";

export interface SiteRfcDoc {
  id: string;
  slug: string;
  number: string;
  fileNameEn: string;
  fileNameZh?: string;
  titleEn: string;
  titleZh?: string;
  rawEn: string;
  rawZh?: string;
  meta: RfcMeta;
  metaZh?: RfcMeta;
  changesEn: { heading: string; releases: RfcChangeRelease[] } | null;
  changesZh: { heading: string; releases: RfcChangeRelease[] } | null;
  diffSources: RfcDiffSource[];
  openPrCount: number;
  githubUrlEn: string;
  githubUrlZh?: string;
}

export function withBase(path: string): string {
  const base = import.meta.env.BASE_URL.replace(/\/+$/, "");
  const clean = path.replace(/^\/+/, "");
  return clean ? `${base}/${clean}` : `${base}/`;
}

export function loadSiteRfcs(): SiteRfcDoc[] {
  const repoRoot = resolve(process.cwd(), "..");
  const files = readLocalRfcFiles(repoRoot, "rfcs");
  const docs: SiteRfcDoc[] = [];

  for (const [name, rawEn] of files.entries()) {
    if (!/^RFC-\d{4}-[a-z0-9-]+\.md$/.test(name)) continue;
    const id = name.replace(/\.md$/, "");
    const slug = id.toLowerCase();
    const number = id.match(/^RFC-\d{4}/)?.[0] ?? id;
    const zhName = `${id}.zh.md`;
    const rawZh = files.get(zhName);
    const fullEn = extractH1Title(rawEn) ?? id;
    const fullZh = rawZh ? (extractH1Title(rawZh) ?? fullEn) : undefined;
    const meta = computeRfcMeta(id, number, rawEn, prRecords);
    const metaZh = rawZh ? computeRfcMeta(id, number, rawZh, prRecords) : undefined;
    const changesEn = extractRfcChanges(rawEn, id, number, prRecords);
    const changesZh = rawZh ? extractRfcChanges(rawZh, id, number, prRecords) : null;

    // Collect git version snapshots (newest-first) + active open/draft PR snapshots for Diff Mode
    const snapsEn = extractRfcVersionSnapshots(repoRoot, `rfcs/${name}`);
    const snapsZh = rawZh ? extractRfcVersionSnapshots(repoRoot, `rfcs/${zhName}`) : [];
    const byVer = new Map<string, { version: string; date?: string; rawEn?: string; rawZh?: string }>();
    for (const s of snapsEn) {
      byVer.set(s.version, { version: s.version, ...(s.date ? { date: s.date } : {}), rawEn: s.raw });
    }
    for (const s of snapsZh) {
      const cur = byVer.get(s.version);
      if (cur) {
        cur.rawZh = s.raw;
        if (!cur.date && s.date) cur.date = s.date;
      } else {
        byVer.set(s.version, { version: s.version, ...(s.date ? { date: s.date } : {}), rawZh: s.raw });
      }
    }
    const sortedVersions = [...byVer.values()].sort((a, b) => compareSemver(b.version, a.version));
    const versionSources: RfcDiffSource[] = sortedVersions.map((v, idx) => ({
      id: `ver:${v.version}`,
      shortLabel: v.version,
      label: idx === 0 ? `${v.version} (current)` : v.date ? `${v.version} · ${v.date}` : v.version,
      kind: "version",
      ...(v.rawEn ? { rawEn: v.rawEn } : {}),
      ...(v.rawZh ? { rawZh: v.rawZh } : {}),
    }));

    const openPrSources: RfcDiffSource[] = prRecords
      .filter(
        (pr) =>
          (pr.status === "open" || pr.status === "draft") &&
          (pr.rfcs ?? []).some((r) => (r.id === id || r.number === number) && (r.raw || r.rawZh)),
      )
      .sort((a, b) => b.number - a.number)
      .map((pr) => {
        const ref = pr.rfcs.find((r) => r.id === id || r.number === number)!;
        const tag = pr.status === "draft" ? "Draft PR" : "Open PR";
        return {
          id: `pr:${pr.number}`,
          shortLabel: `PR #${pr.number}`,
          label: `${tag} #${pr.number}${ref.version ? ` (${ref.version})` : ""} · ${pr.title}`,
          kind: "pr",
          status: pr.status,
          url: pr.url,
          ...(ref.raw ? { rawEn: ref.raw } : {}),
          ...(ref.rawZh ? { rawZh: ref.rawZh } : {}),
        };
      });

    const diffSources: RfcDiffSource[] = [...openPrSources, ...versionSources];

    docs.push({
      id,
      slug,
      number,
      fileNameEn: name,
      ...(rawZh ? { fileNameZh: zhName } : {}),
      titleEn: fullEn.replace(/^RFC-\d{4}\s+/, ""),
      ...(fullZh ? { titleZh: fullZh.replace(/^RFC-\d{4}\s+/, "") } : {}),
      rawEn,
      ...(rawZh ? { rawZh } : {}),
      meta,
      ...(metaZh ? { metaZh } : {}),
      changesEn,
      changesZh,
      diffSources,
      openPrCount: openPrSources.length,
      githubUrlEn: `https://github.com/Prism-Shadow/artspec/blob/main/rfcs/${name}`,
      ...(rawZh ? { githubUrlZh: `https://github.com/Prism-Shadow/artspec/blob/main/rfcs/${zhName}` } : {}),
    });
  }

  return docs.sort((a, b) => a.number.localeCompare(b.number) || a.id.localeCompare(b.id));
}

export function buildSiteRfcTree(docs: readonly SiteRfcDoc[], lang: "en" | "zh" = "en"): RfcTreeNode[] {
  const rowsById = new Map<string, RfcIndexRow>();

  for (const d of docs) {
    const docPrs = prRecords.filter(
      (pr) =>
        (!pr.baseRefName || pr.baseRefName === "main") &&
        (pr.rfcs ?? []).some((ref) => ref.id === d.id || ref.number === d.number),
    );
    const mainPr = docPrs
      .filter((pr) => pr.status === "merged")
      .sort((a, b) => a.number - b.number)[0];
    const openEditions: RfcEditionPr[] = docPrs
      .filter((pr) => pr.status === "open" || pr.status === "draft")
      .sort((a, b) => a.number - b.number)
      .map((pr) => {
        const ref = pr.rfcs.find((r) => r.id === d.id || r.number === d.number);
        return {
          number: pr.number,
          title: pr.title,
          url: pr.url,
          status: pr.status,
          ...(ref?.version ? { version: ref.version } : {}),
        };
      });

    rowsById.set(d.id, {
      id: d.id,
      number: d.number,
      title: lang === "zh" ? (d.titleZh ?? d.titleEn) : d.titleEn,
      href: lang === "zh" && d.rawZh ? withBase(`zh/rfcs/${d.slug}/`) : withBase(`rfcs/${d.slug}/`),
      external: false,
      status: "merged",
      ...(mainPr ? { prNumber: mainPr.number, prHref: mainPr.url } : {}),
      ...(d.meta.version ? { version: d.meta.version } : {}),
      ...(d.meta.updatedAt ? { updatedAt: d.meta.updatedAt } : {}),
      prs: d.meta.prs,
      openEditions,
    });
  }

  // Include active (open/draft) PRs proposing new RFCs not yet merged to main
  for (const pr of prRecords) {
    if (pr.status !== "open" && pr.status !== "draft") continue;
    if (pr.baseRefName && pr.baseRefName !== "main") continue;
    for (const ref of pr.rfcs ?? []) {
      if (rowsById.has(ref.id)) continue;
      const prs = relatedRfcPrs(ref.id, ref.number, prRecords);
      const updatedAt = prs
        .filter((item) => item.status !== "closed" && item.date)
        .map((item) => item.date!)
        .sort()
        .at(-1);
      const fullTitle = lang === "zh" ? (ref.titleZh ?? ref.title) : ref.title;
      const shortTitle = fullTitle.replace(/^RFC-\d{4}\s*/, "").trim() || fullTitle;
      rowsById.set(ref.id, {
        id: ref.id,
        number: ref.number,
        title: shortTitle,
        href: pr.url,
        external: true,
        status: pr.status,
        prNumber: pr.number,
        prHref: pr.url,
        ...(ref.version ? { version: ref.version } : {}),
        ...(updatedAt ? { updatedAt } : {}),
        prs,
        openEditions: [],
      });
    }
  }

  const rows = [...rowsById.values()].sort(
    (a, b) => a.number.localeCompare(b.number) || a.id.localeCompare(b.id),
  );

  return buildRfcTree(
    rows,
    lang === "zh" ? { landed: "已落地", drafts: "讨论中" } : { landed: "Landed", drafts: "In Discussion" },
  );
}

export function shortRfcNumber(num: string): string {
  return num.replace(/^[A-Z]+-/, "");
}

export function loadRfcReadme(): string {
  const path = resolve(process.cwd(), "..", "rfcs", "README.md");
  return existsSync(path) ? readFileSync(path, "utf8") : "";
}

export function buildRfcSidebar(
  docs: readonly SiteRfcDoc[],
  lang: "en" | "zh",
  activeId: string,
): RfcSidebarItem[] {
  const items: RfcSidebarItem[] = [
    {
      id: "index",
      title: lang === "zh" ? "总览" : "Overview",
      href: withBase("rfcs/"),
      active: activeId === "index",
    },
  ];
  for (const d of docs) {
    items.push({
      id: d.id,
      number: shortRfcNumber(d.number),
      title: lang === "zh" ? (d.titleZh ?? d.titleEn) : d.titleEn,
      href: lang === "zh" && d.rawZh ? withBase(`zh/rfcs/${d.slug}/`) : withBase(`rfcs/${d.slug}/`),
      active: activeId === d.id,
    });
  }
  return items;
}

export function pagerForRfc(
  sidebarItems: readonly RfcSidebarItem[],
  activeId: string,
): { previous?: { title: string; href: string }; next?: { title: string; href: string } } {
  const idx = sidebarItems.findIndex((i) => i.id === activeId);
  if (idx < 0) return {};
  const prev = sidebarItems[idx - 1];
  const next = sidebarItems[idx + 1];
  return {
    ...(prev
      ? { previous: { title: prev.number ? `RFC-${prev.number} ${prev.title}` : prev.title, href: prev.href } }
      : {}),
    ...(next
      ? { next: { title: next.number ? `RFC-${next.number} ${next.title}` : next.title, href: next.href } }
      : {}),
  };
}
