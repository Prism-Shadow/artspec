import {
  buildRfcTree,
  computeRfcMeta,
  extractH1Title,
  readLocalRfcFiles,
  type RfcIndexRow,
  type RfcMeta,
  type RfcTreeNode,
} from "artspec";
import { resolve } from "node:path";
import { prs as prRecords } from "virtual:artspec-rfc-prs";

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
      githubUrlEn: `https://github.com/Prism-Shadow/artspec/blob/main/rfcs/${name}`,
      ...(rawZh ? { githubUrlZh: `https://github.com/Prism-Shadow/artspec/blob/main/rfcs/${zhName}` } : {}),
    });
  }

  return docs.sort((a, b) => a.number.localeCompare(b.number) || a.id.localeCompare(b.id));
}

export function buildSiteRfcTree(docs: readonly SiteRfcDoc[], lang: "en" | "zh" = "en"): RfcTreeNode[] {
  const rows: RfcIndexRow[] = docs.map((d) => ({
    id: d.id,
    number: d.number,
    title: lang === "zh" ? (d.titleZh ?? d.titleEn) : d.titleEn,
    href: lang === "zh" && d.rawZh ? withBase(`zh/rfcs/${d.slug}/`) : withBase(`rfcs/${d.slug}/`),
    external: false,
    status: "merged",
    version: d.meta.version,
    updatedAt: d.meta.updatedAt,
    prs: d.meta.prs,
    openEditions: [],
  }));

  return buildRfcTree(rows, lang === "zh" ? { landed: "已落地", drafts: "讨论中" } : { landed: "Landed", drafts: "In Discussion" });
}
