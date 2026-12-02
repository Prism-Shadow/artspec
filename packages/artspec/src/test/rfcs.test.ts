import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import {
  buildRfcDiffSources,
  buildRfcIndex,
  buildRfcSearchRecords,
  buildRfcTree,
  buildRfcTreeFromSpec,
  checkRfcPrBody,
  checkRfcs,
  collapsibleRfcTreeKeys,
  compareSemver,
  computeBilingualPairs,
  computeLineDiff,
  computeRfcMeta,
  computeRichRfcDiff,
  countRfcTreeEntries,
  countRfcTreeStatuses,
  detectConfig,
  extractAllRfcVersionSnapshots,
  extractRfcCategory,
  extractRfcChanges,
  extractRfcHeaderFields,
  extractRfcVersionSnapshots,
  fetchOpenNewRfcClaims,
  filterRfcTreeByStatus,
  findForbiddenCodeLinks,
  findRfcSearchMatchRanges,
  findUncategorizedRfcs,
  formatRfcTreeMarkdown,
  hasRfcPrChecklist,
  isMajorRfcVersion,
  isSemver,
  planRfcNumberAllocation,
  refreshRfcPrStatusCache,
  renumberLocalRfc,
  resolveConfig,
  rfcEntryOf,
  rfcLabelsFor,
  rfcPagerFor,
  searchRfcRecords,
  shortRfcNumber,
  shortRfcTitle,
  toRfcIndexTree,
  versionsOf,
} from "../index.js";

const enValid = `# RFC-0001 Example

- Feature Name: \`example\`
- Start Date: 2026-11-29

[中文版](RFC-0001-example.zh.md)

## Summary

Overview paragraph.

## Changes

### v1.0.0

- Initial version.
`;

const zhValid = `# RFC-0001 示例

- Feature Name: \`example\`
- Start Date: 2026-11-29

[English](RFC-0001-example.md)

## 摘要

概述段落。

## 变更记录

### v1.0.0

- 初始版本。
`;

test("single-language English-only OSS default passes without zh counterpart", () => {
  const files = new Map([["RFC-0001-example.md", enValid]]);
  assert.deepEqual(checkRfcs(files, null, { languages: ["en"] }), []);
});

test("bilingual pair passes and enforces counterpart presence", () => {
  const ok = new Map([
    ["RFC-0001-example.md", enValid],
    ["RFC-0001-example.zh.md", zhValid],
  ]);
  assert.deepEqual(checkRfcs(ok, null, { languages: ["en", "zh"] }), []);

  const missingZh = new Map([["RFC-0001-example.md", enValid]]);
  const errs = checkRfcs(missingZh, null, { languages: ["en", "zh"] });
  assert.equal(errs.length, 1);
  assert.match(errs[0]!, /counterpart/);
});

test("hand-kept PR/Rev header lines are refused", () => {
  const bad = enValid.replace(
    "- Start Date: 2026-11-29",
    "- Start Date: 2026-11-29\n- RFC PR: [#14](https://example.com/14)\n> **Rev**: v1.0.0",
  );
  const errs = checkRfcs(new Map([["RFC-0001-example.md", bad]]), null, { languages: ["en"] });
  assert.equal(errs.length, 2);
  assert.match(errs[0]!, /kept by hand/);
});

test("body edit requires SemVer bump while header-only edit does not", () => {
  const base = new Map([["RFC-0001-example.md", enValid]]);
  const editedNoBump = new Map([
    ["RFC-0001-example.md", enValid.replace("Overview paragraph.", "Changed body.")],
  ]);
  assert.equal(checkRfcs(editedNoBump, base, { languages: ["en"] }).length, 1);

  const editedWithBump = new Map([
    [
      "RFC-0001-example.md",
      enValid
        .replace("Overview paragraph.", "Changed body.")
        .replace("### v1.0.0", "### v1.1.0\n\n- Updated summary.\n\n### v1.0.0"),
    ],
  ]);
  assert.deepEqual(checkRfcs(editedWithBump, base, { languages: ["en"] }), []);

  const headerOnly = new Map([
    ["RFC-0001-example.md", enValid.replace("Example", "Refined Example")],
  ]);
  assert.deepEqual(checkRfcs(headerOnly, base, { languages: ["en"] }), []);
});

test("invariants position, blockquote style, and cross-language pairing", () => {
  const enInv = enValid.replace(
    "## Changes",
    "## Invariants\n\n### Single source\n\n> One config drives CI.\n\n## Changes",
  );
  const zhInv = zhValid.replace(
    "## 变更记录",
    "## 不变量\n\n### 单一来源\n\n> 一份配置驱动全部校验。\n\n## 变更记录",
  );
  assert.deepEqual(
    checkRfcs(
      new Map([
        ["RFC-0001-example.md", enInv],
        ["RFC-0001-example.zh.md", zhInv],
      ]),
      null,
      {
        languages: ["en", "zh"],
        rfcs: { invariantsStyle: "blockquote", invariantsBeforeChanges: true },
      },
    ),
    [],
  );

  // Unpaired invariants across languages
  const unpaired = checkRfcs(
    new Map([
      ["RFC-0001-example.md", enInv],
      ["RFC-0001-example.zh.md", zhValid],
    ]),
    null,
    { languages: ["en", "zh"] },
  );
  assert.equal(unpaired.length, 1);
  assert.match(unpaired[0]!, /不变量/);
});

test("PRFC custom prefix and label matching", () => {
  const labels = rfcLabelsFor({
    paths: ["rfcs/PRFC-0022-rfc-invariant.md", "README.md"],
    config: { dir: "rfcs", prefix: "PRFC", label: "request-for-comments" },
  });
  assert.deepEqual(labels, ["request-for-comments"]);
});

test("computeRfcMeta ignores closed unmerged PR dates and builds tree cleanly", () => {
  const meta = computeRfcMeta("RFC-0001-example", "RFC-0001", enValid, [
    {
      number: 10,
      title: "Add RFC-0001",
      url: "https://github.com/Prism-Shadow/artspec/pull/10",
      status: "merged",
      baseRefName: "main",
      headRefOid: "abc",
      createdAt: "2026-11-01T00:00:00Z",
      mergedAt: "2026-11-05T00:00:00Z",
      rfcs: [{ id: "RFC-0001-example", number: "RFC-0001", title: "RFC-0001 Example" }],
    },
    {
      number: 12,
      title: "Abandoned revision",
      url: "https://github.com/Prism-Shadow/artspec/pull/12",
      status: "closed",
      baseRefName: "main",
      headRefOid: "def",
      createdAt: "2026-11-20T00:00:00Z",
      closedAt: "2026-11-21T00:00:00Z",
      rfcs: [{ id: "RFC-0001-example", number: "RFC-0001", title: "RFC-0001 Example" }],
    },
  ]);

  assert.equal(meta.version, "v1.0.0");
  assert.equal(meta.updatedAt, "2026-11-05");
  assert.equal(meta.prs.length, 2);

  const tree = buildRfcTree([
    {
      id: "RFC-0001-example",
      number: "RFC-0001",
      title: "Example",
      href: "/rfcs/RFC-0001-example",
      external: false,
      status: "merged",
      prs: meta.prs,
      openEditions: [],
    },
  ]);
  assert.equal(countRfcTreeEntries(tree[0]!), 1);
});

test("SemVer helpers and comment stripping", () => {
  assert.equal(isSemver("v1.0.0"), true);
  assert.equal(isSemver("v0.0.0"), false);
  assert.equal(compareSemver("v1.0.0-rc.2", "v1.0.0-rc.10") < 0, true);
  assert.deepEqual(
    versionsOf("## Changes\n\n<!--\n### v9.9.9\n-->\n\n### v1.0.0\n- Init", "Changes"),
    ["v1.0.0"],
  );
});

test("extractRfcHeaderFields, latestPr, and extractRfcChanges link versions to PRs", () => {
  const md = [
    "# RFC-0001 Contract",
    "",
    "[中文版](RFC-0001-contract.zh.md)",
    "",
    "- Feature Name: `artspec-contract`",
    "- Start Date: 2026-11-29",
    "",
    "## Summary",
    "",
    "Body.",
    "",
    "## Changes",
    "",
    "### v1.1.0",
    "- Add Smartlog UI contract.",
    "",
    "### v1.0.0",
    "- Initial version.",
  ].join("\n");

  const records = [
    {
      number: 1,
      title: "docs(rfc): v1.1.0",
      url: "https://github.com/org/repo/pull/1",
      status: "merged" as const,
      baseRefName: "main",
      headRefOid: "abc",
      createdAt: "2026-11-29T10:00:00Z",
      mergedAt: "2026-11-29T12:00:00Z",
      closedAt: "2026-11-29T12:00:00Z",
      rfcs: [{ id: "RFC-0001-contract", number: "RFC-0001", title: "RFC-0001 Contract", version: "v1.1.0" }],
    },
  ];

  assert.deepEqual(extractRfcHeaderFields(md), [
    { label: "Feature Name", value: "artspec-contract", code: true },
    { label: "Start Date", value: "2026-11-29" },
  ]);

  const meta = computeRfcMeta("RFC-0001-contract", "RFC-0001", md, records);
  assert.equal(meta.latestPr?.number, 1);
  assert.equal(meta.fields?.length, 2);

  const changes = extractRfcChanges(md, "RFC-0001-contract", "RFC-0001", records);
  assert.equal(changes?.heading, "Changes");
  assert.equal(changes?.releases.length, 2);
  assert.equal(changes?.releases[0]?.version, "v1.1.0");
  assert.equal(changes?.releases[0]?.prs[0]?.number, 1);
  assert.equal(changes?.releases[0]?.date, "2026-11-29");
  assert.equal(changes?.releases[1]?.version, "v1.0.0");
  assert.equal(changes?.releases[1]?.prs.length, 0);
});

test("computeLineDiff computes added/removed counts and intra-line word spans", () => {
  const diff = computeLineDiff(
    "# RFC-0001\n\nOld summary line.\nKeep me.",
    "# RFC-0001\n\nNew summary line.\nKeep me.\nAdded line.",
  );
  assert.equal(diff.removed, 1);
  assert.equal(diff.added, 2);
  const delLine = diff.lines.find((l) => l.type === "del");
  const addLine = diff.lines.find((l) => l.type === "add");
  assert.ok(delLine?.spans?.some((s) => s.type === "del" && s.text === "Old"));
  assert.ok(addLine?.spans?.some((s) => s.type === "add" && s.text === "New"));
});

test("extractRfcVersionSnapshots walks real git history for RFC-0001", () => {
  const snaps = extractRfcVersionSnapshots(process.cwd() + "/../..", "rfcs/RFC-0001-artspec-contract.md");
  assert.ok(snaps.length >= 2, `expected >=2 snapshots, got ${snaps.map((s) => s.version).join(",")}`);
  assert.equal(snaps[0]?.version, "v1.1.0");
  assert.ok(snaps.some((s) => s.version === "v1.0.0"));
});

test("at most one new SemVer entry per RFC per PR (new, revised, and duplicate headings)", () => {
  const base = new Map([["RFC-0001-example.md", enValid]]);

  // Revising an existing RFC with 2 new versions in one PR fails
  const multiBump = new Map([
    [
      "RFC-0001-example.md",
      enValid
        .replace("Overview paragraph.", "Updated body.")
        .replace(
          "### v1.0.0",
          "### v1.2.0\n\n- Second review tweak.\n\n### v1.1.0\n\n- First revision.\n\n### v1.0.0",
        ),
    ],
  ]);
  const revErrs = checkRfcs(multiBump, base, { languages: ["en"] });
  assert.equal(revErrs.length, 1);
  assert.match(revErrs[0]!, /at most one new SemVer/);

  // Brand-new RFC with 2 versions in one PR fails
  const newMulti = new Map([
    [
      "RFC-0002-new.md",
      enValid.replace(
        "### v1.0.0",
        "### v1.1.0\n\n- Draft revision.\n\n### v1.0.0",
      ),
    ],
  ]);
  const newErrs = checkRfcs(newMulti, base, { languages: ["en"] });
  assert.equal(newErrs.length, 1);
  assert.match(newErrs[0]!, /only one SemVer/);

  // Brand-new RFC with 1 version passes
  const newSingle = new Map([["RFC-0002-new.md", enValid]]);
  assert.deepEqual(checkRfcs(newSingle, base, { languages: ["en"] }), []);

  // Duplicate version headings fail
  const dup = new Map([
    ["RFC-0001-example.md", enValid.replace("### v1.0.0", "### v1.0.0\n\n- Again.\n\n### v1.0.0")],
  ]);
  const dupErrs = checkRfcs(dup, null, { languages: ["en"] });
  assert.equal(dupErrs.length, 1);
  assert.match(dupErrs[0]!, /duplicate version heading/);
});

test("forbids GitHub code permalinks and repo-escaping relative links while allowing specs and sibling RFCs", () => {
  const okSpec = enValid.replace(
    "Overview paragraph.",
    "Follows [HTML Standard](https://html.spec.whatwg.org/multipage/), [SemVer](https://semver.org/), and [RFC-0002](RFC-0002-other.md#invariants). Example inline code `https://github.com/org/repo/blob/main/a.ts` and `../src/foo.ts` are ignored.\n\n```md\n[ignored](https://github.com/org/repo/blob/main/b.ts)\n```",
  );
  assert.deepEqual(findForbiddenCodeLinks(okSpec), []);
  assert.deepEqual(checkRfcs(new Map([["RFC-0001-example.md", okSpec]]), null, { languages: ["en"] }), []);

  const badLinks = enValid.replace(
    "Overview paragraph.",
    "See [impl](https://github.com/Prism-Shadow/artspec/blob/main/packages/artspec/src/cli.ts) and [local](../packages/artspec/src/cli.ts) and https://github.com/Prism-Shadow/artspec/commit/abcdef1.",
  );
  const found = findForbiddenCodeLinks(badLinks);
  assert.equal(found.length, 3);
  const errs = checkRfcs(new Map([["RFC-0001-example.md", badLinks]]), null, { languages: ["en"] });
  assert.equal(errs.length, 3);
  assert.match(errs[0]!, /implementation detail/);
});

test("PR description checklist check enforces checked artspec-rfcs box only on RFC-touching PRs", () => {
  assert.equal(hasRfcPrChecklist("- [x] I have written this RFC in accordance with `artspec-rfcs`."), true);
  assert.equal(hasRfcPrChecklist("- [X] 已按照 artspec-rfcs 书写 RFC"), true);
  assert.equal(hasRfcPrChecklist("- [ ] 已按照 artspec-rfcs 书写 RFC"), false);
  assert.equal(checkRfcPrBody("No checklist here").length, 1);

  const base = new Map([["RFC-0001-example.md", enValid]]);
  const unchanged = new Map([["RFC-0001-example.md", enValid]]);
  // Untouched RFCs do not require PR checklist (e.g. workflow-only PR)
  assert.deepEqual(checkRfcs(unchanged, base, { languages: ["en"], prBody: "" }), []);

  const added = new Map([
    ["RFC-0001-example.md", enValid],
    ["RFC-0002-new.md", enValid],
  ]);
  // Missing checkbox on RFC-touching PR fails
  const missingErrs = checkRfcs(added, base, { languages: ["en"], prBody: "- [ ] artspec-rfcs" });
  assert.equal(missingErrs.length, 1);
  assert.match(missingErrs[0]!, /artspec-rfcs/);

  // Checked box passes
  assert.deepEqual(
    checkRfcs(added, base, { languages: ["en"], prBody: "Summary\n\n- [x] 已按照 artspec-rfcs 书写 RFC" }),
    [],
  );
});

test("catalog index, spec tree, markdown formatting, pagination, and search work browser-safely", () => {
  assert.equal(isMajorRfcVersion("v1"), true);
  assert.equal(isMajorRfcVersion("v0.2"), true);
  assert.equal(isMajorRfcVersion("v1.0.0-alpha.1"), false);
  assert.equal(shortRfcNumber("PRFC-0001"), "0001");
  assert.equal(shortRfcTitle("PRFC-0008 Telemetry: Let the System Itself Say", "PRFC"), "Telemetry");

  const entries = buildRfcIndex(
    {
      "rfcs/PRFC-0001-module.md": "# PRFC-0001 Module\n\n## Summary\n\nCore module system.\n\n## Changes\n\n### v1.0.0\n- Initial.\n",
      "rfcs/PRFC-0001-module.zh.md": "# PRFC-0001 模块\n\n## 摘要\n\n核心模块系统。\n",
    },
    [
      {
        number: 10,
        title: "docs: add PRFC-0001",
        url: "https://github.com/org/repo/pull/10",
        status: "merged",
        baseRefName: "main",
        headRefOid: "sha1",
        rfcs: [{ id: "PRFC-0001-module", number: "PRFC-0001", title: "PRFC-0001 Module", version: "v1.0.0" }],
      },
      {
        number: 20,
        title: "docs: revise PRFC-0001",
        url: "https://github.com/org/repo/pull/20",
        status: "draft",
        baseRefName: "main",
        headRefOid: "sha2",
        rfcs: [{ id: "PRFC-0001-module", number: "PRFC-0001", title: "PRFC-0001 Module", version: "v2.0.0" }],
      },
    ],
    { prefix: "PRFC" },
  );

  assert.equal(entries.length, 1);
  assert.equal(entries[0]?.prNumber, 10);
  assert.equal(entries[0]?.openEditions?.length, 1);
  assert.equal(rfcEntryOf(entries, "PRFC-0001", { prefix: "PRFC" })?.id, "PRFC-0001-module");

  const tree = buildRfcTreeFromSpec(
    entries,
    [{ key: "core", label: "Core", children: [{ key: "PRFC-0001-module", rfcId: "PRFC-0001-module" }] }],
  );
  assert.deepEqual(collapsibleRfcTreeKeys(tree), ["core", "PRFC-0001-module"]);
  assert.equal(countRfcTreeEntries(tree[0]!), 1);
  const uiTree = toRfcIndexTree(tree, "en", { prefix: "PRFC" });
  assert.equal(uiTree[0]?.children?.[0]?.entry?.href, "/rfcs/PRFC-0001-module");
  const mdLines = formatRfcTreeMarkdown(tree, "en", { prefix: "PRFC" });
  assert.ok(mdLines.some((l) => l.includes("- **Core**")));
  assert.ok(mdLines.some((l) => l.includes("[PRFC-0001](/rfcs/PRFC-0001-module) Module")));

  const pager = rfcPagerFor(entries, "PRFC-0001-module", "en", "RFC index");
  assert.equal(pager.prev?.href, "/rfcs");
  assert.equal(pager.next, undefined);

  const records = buildRfcSearchRecords(entries, "en", { title: "RFC index", body: "Overview text." });
  const hits = searchRfcRecords(records, "module");
  assert.ok(hits.some((h) => h.record.href === "/rfcs/PRFC-0001-module"));
  assert.deepEqual(findRfcSearchMatchRanges("PRFC-0001 Module system", "module"), [{ start: 10, end: 16 }]);
});

test("zero-config tolerates English headings in zh docs and untouched legacy RFCs vs base", () => {
  const enDoc = "# PRFC-0001 Module\n\n## Summary\n\nHi.\n\n## Invariants\n\n### Rule\n\n> Always.\n\n## Changes\n\n### v1.0.0\n\n- Init.\n";
  const zhDocEnglishHeadings =
    "# PRFC-0001 模块\n\n## 摘要\n\n你好。\n\n## Invariants\n\n### 规则\n\n> 总是。\n\n## Changes\n\n### v1.0.0\n\n- 初始。\n";
  assert.deepEqual(
    checkRfcs(
      new Map([
        ["PRFC-0001-module.md", enDoc],
        ["PRFC-0001-module.zh.md", zhDocEnglishHeadings],
      ]),
      null,
      { languages: ["en", "zh"], rfcs: { prefix: "PRFC" } },
    ),
    [],
  );

  // Untouched legacy RFC without ## Changes and with hand-kept `- RFC PR:` passes when present in base
  const legacy = "# MMSP-RFC-0001 Process\n\n- RFC PR: [#1](https://github.com/org/repo/pull/1)\n\n## Summary\n\nLegacy.\n";
  const base = new Map([["MMSP-RFC-0001-process.md", legacy]]);
  assert.deepEqual(
    checkRfcs(new Map([["MMSP-RFC-0001-process.md", legacy]]), base, {
      languages: ["en"],
      rfcs: { prefix: "MMSP-RFC" },
    }),
    [],
  );

  // Brand-new RFC with hand-kept `- RFC PR:` still fails
  const newBad = new Map([
    ["MMSP-RFC-0001-process.md", legacy],
    ["MMSP-RFC-0002-new.md", legacy.replace("0001", "0002")],
  ]);
  const errs = checkRfcs(newBad, base, { languages: ["en"], rfcs: { prefix: "MMSP-RFC" } });
  assert.ok(errs.some((e) => e.includes("kept by hand")));
  assert.ok(errs.some((e) => e.includes("missing section ## Changes")));

  // detectConfig on artspec repo itself infers rfcs, RFC, and bilingual en/zh
  const detected = detectConfig(process.cwd() + "/../..");
  assert.equal(detected.rfcs?.dir, "rfcs");
  assert.equal(detected.rfcs?.prefix, "RFC");
  assert.deepEqual(detected.languages, ["en", "zh"]);
});

test("taxonomy header placement, strict checkRfcs enforcement, and status tree filtering", () => {
  const taxonomy = [
    {
      key: "modules-and-plugins",
      label: "Modules & Plugins",
      children: [
        {
          key: "PRFC-0003-plugin",
          rfcId: "PRFC-0003-plugin",
        },
      ],
    },
    {
      key: "harness",
      label: "Harness",
      children: [
        {
          key: "agent",
          label: "Agent",
          children: [],
        },
      ],
    },
  ];

  const pluginDoc = "# PRFC-0003 Plugin\n\n- Feature Name: `plugin`\n\n## Summary\n\nPlugin.\n\n## Changes\n\n### v1.0.0\n\n- Init.\n";
  const featuresDoc = "# PRFC-0027 Plugin Features\n\n- Feature Name: `plugin-features`\n- Category: PRFC-0003\n\n## Summary\n\nFeatures.\n\n## Changes\n\n### v1.0.0\n\n- Init.\n";
  const uncategorizedDoc = "# PRFC-0099 Unplaced\n\n- Feature Name: `unplaced`\n\n## Summary\n\nNo category.\n\n## Changes\n\n### v1.0.0\n\n- Init.\n";
  const badCategoryDoc = "# PRFC-0098 Bad\n\n- Feature Name: `bad`\n- Category: Nonexistent Group\n\n## Summary\n\nBad.\n\n## Changes\n\n### v1.0.0\n\n- Init.\n";

  assert.equal(extractRfcCategory(featuresDoc), "PRFC-0003");

  // checkRfcs passes when RFCs are placed explicitly or via `- Category:`
  assert.deepEqual(
    checkRfcs(
      new Map([
        ["PRFC-0003-plugin.md", pluginDoc],
        ["PRFC-0027-plugin-features.md", featuresDoc],
      ]),
      null,
      { languages: ["en"], rfcs: { prefix: "PRFC" }, taxonomy },
    ),
    [],
  );

  // checkRfcs rejects uncategorized RFCs and unknown categories
  const taxErrors = checkRfcs(
    new Map([
      ["PRFC-0003-plugin.md", pluginDoc],
      ["PRFC-0099-unplaced.md", uncategorizedDoc],
      ["PRFC-0098-bad.md", badCategoryDoc],
    ]),
    null,
    { languages: ["en"], rfcs: { prefix: "PRFC" }, taxonomy },
  );
  assert.equal(taxErrors.length, 2);
  assert.ok(taxErrors.some((e) => e.includes("PRFC-0099-unplaced.md") && e.includes("uncategorized RFC")));
  assert.ok(taxErrors.some((e) => e.includes("PRFC-0098-bad.md") && e.includes('unknown Category "Nonexistent Group"')));

  // Build tree with a landed RFC, a category-placed open child RFC, and a draft RFC placed into an empty group
  const entries = buildRfcIndex(
    { "rfcs/PRFC-0003-plugin.md": pluginDoc },
    [
      {
        number: 1957,
        title: "docs(rfcs): PRFC-0027",
        url: "https://github.com/org/repo/pull/1957",
        status: "open",
        baseRefName: "main",
        headRefOid: "sha-1957",
        rfcs: [
          {
            id: "PRFC-0027-plugin-features",
            number: "PRFC-0027",
            title: "PRFC-0027 Plugin Features",
            category: "PRFC-0003",
          },
        ],
      },
      {
        number: 1982,
        title: "docs(rfcs): PRFC-0042",
        url: "https://github.com/org/repo/pull/1982",
        status: "draft",
        baseRefName: "main",
        headRefOid: "sha-1982",
        rfcs: [
          {
            id: "PRFC-0042-readonly-inspection-tools",
            number: "PRFC-0042",
            title: "PRFC-0042 Built-in Read-Only Workspace Inspection Tools",
            category: "Harness / Agent",
          },
        ],
      },
    ],
    { prefix: "PRFC" },
  );

  assert.deepEqual(findUncategorizedRfcs(entries, taxonomy), []);
  const tree = buildRfcTreeFromSpec(entries, taxonomy, { disallowUncategorized: true });
  const uiTree = toRfcIndexTree(tree, "en", { prefix: "PRFC" });

  // PRFC-0027 is nested under Modules & Plugins -> PRFC-0003; PRFC-0042 materialized Harness -> Agent
  assert.equal(uiTree[0]?.children?.[0]?.entry?.id, "PRFC-0003-plugin");
  assert.equal(uiTree[0]?.children?.[0]?.children?.[0]?.entry?.id, "PRFC-0027-plugin-features");
  assert.equal(uiTree[1]?.key, "harness");
  assert.equal(uiTree[1]?.children?.[0]?.key, "agent");
  assert.equal(uiTree[1]?.children?.[0]?.children?.[0]?.entry?.id, "PRFC-0042-readonly-inspection-tools");

  // Status counts & filtering: "open" promotes PRFC-0027 into Modules & Plugins and keeps PRFC-0042 under Harness/Agent
  assert.deepEqual(countRfcTreeStatuses(uiTree), { all: 3, merged: 1, open: 1, draft: 1 });
  const mergedOnly = filterRfcTreeByStatus(uiTree, "merged");
  assert.equal(mergedOnly.length, 1);
  assert.equal(mergedOnly[0]?.key, "modules-and-plugins");
  assert.equal(mergedOnly[0]?.children?.[0]?.children, undefined);

  const openOnly = filterRfcTreeByStatus(uiTree, "open");
  assert.equal(openOnly.length, 2);
  assert.equal(openOnly[0]?.children?.[0]?.entry?.id, "PRFC-0027-plugin-features");
  assert.equal(openOnly[1]?.children?.[0]?.children?.[0]?.entry?.id, "PRFC-0042-readonly-inspection-tools");

  // disallowUncategorized throws when an unplaced RFC has no category
  assert.throws(
    () =>
      buildRfcTreeFromSpec(
        [
          ...entries,
          { id: "PRFC-0099-orphan", number: "PRFC-0099", title: "Orphan", status: "open" },
        ],
        taxonomy,
        { disallowUncategorized: true },
      ),
    /Uncategorized RFC\(s\) are not allowed: PRFC-0099-orphan/,
  );
});

test("refreshRfcPrStatusCache discovers unlabeled open and draft RFC PRs via paginated scan", () => {
  const config = resolveConfig({
    repo: "Prism-Shadow/penguin-harness",
    languages: ["en", "zh"],
    rfcs: { dir: "rfcs", prefix: "PRFC" },
  });
  const calls: string[] = [];
  const graphql = (query: string): Record<string, unknown> => {
    calls.push(query);
    if (query.includes("b_0:")) {
      return {
        repository: {
          b_0: { text: "# PRFC-0042 Inspection\n\n- Category: Harness / Agent\n\n## Changes\n\n### v1.0.0\n" },
        },
      };
    }
    if (query.includes('after: "cursor-1"')) {
      return {
        repository: {
          pullRequests: {
            pageInfo: { hasNextPage: false, endCursor: null },
            nodes: [
              {
                number: 1982,
                title: "docs(rfcs): add PRFC-0042",
                url: "https://github.com/Prism-Shadow/penguin-harness/pull/1982",
                state: "OPEN",
                isDraft: true,
                baseRefName: "main",
                headRefOid: "sha-1982",
                createdAt: "2026-12-01T00:00:00Z",
                mergedAt: null,
                closedAt: null,
                files: { nodes: [{ path: "rfcs/PRFC-0042-readonly-inspection-tools.md" }] },
              },
            ],
          },
        },
      };
    }
    return {
      repository: {
        openPrs: { nodes: [] },
        mergedPrs: { nodes: [] },
        allOpenPrs: {
          pageInfo: { hasNextPage: true, endCursor: "cursor-1" },
          nodes: [
            {
              number: 2029,
              title: "feat: non-rfc pr",
              url: "https://github.com/Prism-Shadow/penguin-harness/pull/2029",
              state: "OPEN",
              isDraft: false,
              baseRefName: "main",
              headRefOid: "sha-2029",
              createdAt: "2026-12-02T00:00:00Z",
              mergedAt: null,
              closedAt: null,
              files: { nodes: [{ path: "packages/core/src/index.ts" }] },
            },
          ],
        },
      },
    };
  };

  const { cache, fetched } = refreshRfcPrStatusCache({
    config,
    cache: {
      updatedAt: "2026-11-01T00:00:00.000Z",
      prs: [
        {
          number: 1228,
          title: "landed",
          url: "https://github.com/Prism-Shadow/penguin-harness/pull/1228",
          status: "merged",
          baseRefName: "main",
          headRefOid: "sha-1228",
          createdAt: "2026-10-19T00:00:00Z",
          mergedAt: "2026-10-23T00:00:00Z",
          closedAt: "2026-10-23T00:00:00Z",
          rfcs: [{ id: "PRFC-0001-module", number: "PRFC-0001", title: "PRFC-0001 Module", version: "v1.0.0" }],
        },
      ],
    },
    force: true,
    graphql,
  });

  assert.equal(fetched, true);
  assert.equal(calls.length, 3);
  const draft = cache.prs.find((p) => p.number === 1982);
  assert.ok(draft, "unlabeled draft PR #1982 should be discovered");
  assert.equal(draft.status, "draft");
  assert.equal(draft.rfcs[0]?.category, "Harness / Agent");
  assert.equal(cache.prs.find((p) => p.number === 2029), undefined, "non-RFC PRs must be ignored");
});

test("computeRichRfcDiff, computeBilingualPairs, buildRfcDiffSources, and batch git history", () => {
  const oldMd = [
    "# PRFC-0001 Module",
    "",
    "- Feature Name: `module`",
    "",
    "## Summary",
    "[summary]: #summary",
    "",
    "One module system for the harness.",
    "",
    "- First item",
    "- Old second item",
  ].join("\n");

  const newMd = [
    "# PRFC-0001 Module",
    "",
    "- Feature Name: `module`",
    "",
    "## Summary",
    "[summary]: #summary",
    "",
    "One unified module system for the harness.",
    "",
    "- First item",
    "- New second item",
    "- Added third item",
  ].join("\n");

  const diff = computeRichRfcDiff(oldMd, newMd);
  assert.ok(diff.added > 0 && diff.removed > 0);
  assert.ok(diff.hunks.length >= 2);
  assert.equal(diff.hunks[0]?.section, "Summary");
  assert.ok(diff.blocks.some((b) => b.status === "mod-paragraph"));
  assert.ok(diff.blocks.some((b) => b.status === "mod-list"));
  assert.ok(
    !diff.blocks.some((b) => b.status === "equal" && b.block.kind === "paragraph" && b.block.text.includes("[summary]:")),
    "standalone anchor reference definitions should be stripped",
  );

  const zhMd = [
    "# PRFC-0001 模块",
    "",
    "## 摘要",
    "",
    "统一的模块系统。",
    "",
    "- 第一项",
    "- 第二项",
  ].join("\n");
  const pairs = computeBilingualPairs(newMd, zhMd);
  assert.equal(pairs[0]?.en?.kind, "heading");
  assert.equal(pairs[0]?.zh?.kind, "heading");
  assert.equal(pairs[1]?.en?.kind, "paragraph");
  assert.equal(pairs[1]?.zh?.kind, "paragraph");

  const sources = buildRfcDiffSources({
    id: "PRFC-0001-module",
    number: "PRFC-0001",
    currentEnRaw: newMd,
    enSnapshots: [
      { version: "v1.1.0", date: "2026-12-01", raw: newMd },
      { version: "v1.0.0", date: "2026-10-23", raw: oldMd },
    ],
    prRecords: [
      {
        number: 1560,
        title: "feat: module passes",
        url: "https://github.com/org/repo/pull/1560",
        status: "draft",
        baseRefName: "main",
        headRefOid: "sha-1560",
        rfcs: [{ id: "PRFC-0001-module", number: "PRFC-0001", title: "PRFC-0001 Module", version: "v2.0.0", raw: newMd }],
      },
    ],
  });
  assert.equal(sources[0]?.kind, "pr");
  assert.equal(sources[0]?.id, "pr:1560");
  assert.equal(sources[1]?.id, "ver:v1.1.0");
  assert.equal(sources[2]?.id, "ver:v1.0.0");

  const allHistory = extractAllRfcVersionSnapshots(process.cwd() + "/../..", "rfcs", { prefix: "RFC" });
  const rfc1 = allHistory["RFC-0001-artspec-contract"];
  assert.ok(rfc1?.en && rfc1.en.length >= 2, "batch git history should capture >=2 versions for RFC-0001");
});

test("mutually-exclusive RFC labels distinguish new RFCs (request-for-comments) from revisions (rfc-revision)", () => {
  const cfg = { dir: "rfcs", prefix: "PRFC", label: "request-for-comments", revisionLabel: "rfc-revision" };

  assert.deepEqual(
    rfcLabelsFor({
      files: [
        { filename: "rfcs/PRFC-0047-on-demand-mcp.md", status: "added" },
        { filename: "rfcs/PRFC-0047-on-demand-mcp.zh.md", status: "added" },
      ],
      config: cfg,
      languages: ["en", "zh"],
    }),
    ["request-for-comments"],
  );

  assert.deepEqual(
    rfcLabelsFor({
      files: [
        { filename: "rfcs/PRFC-0001-module.md", status: "modified" },
        { filename: "rfcs/PRFC-0001-module.zh.md", status: "modified" },
      ],
      config: cfg,
      languages: ["en", "zh"],
    }),
    ["rfc-revision"],
  );

  // Adding only a secondary translation for an existing RFC is a revision, not a new RFC
  assert.deepEqual(
    rfcLabelsFor({
      files: [{ filename: "rfcs/PRFC-0001-module.zh.md", status: "added" }],
      config: cfg,
      languages: ["en", "zh"],
    }),
    ["rfc-revision"],
  );

  // Mixed PR (adds a new RFC and updates an existing one) gets only request-for-comments, never both
  assert.deepEqual(
    rfcLabelsFor({
      files: [
        { filename: "rfcs/PRFC-0001-module.md", status: "modified" },
        { filename: "rfcs/PRFC-0025-module-pass.md", status: "added" },
      ],
      config: cfg,
      languages: ["en", "zh"],
    }),
    ["request-for-comments"],
  );

  assert.deepEqual(
    rfcLabelsFor({
      files: [{ filename: "packages/landing/src/pages/rfcs.tsx", status: "modified" }],
      config: cfg,
      languages: ["en", "zh"],
    }),
    [],
  );
});

test("deterministic RFC number allocation picks first unused number, resolves collisions by smallest PR, and renumbers cleanly", () => {
  const landed = new Map([
    ["PRFC-0001-module.md", "# PRFC-0001 Module"],
    ["PRFC-0002-hmr.md", "# PRFC-0002 HMR"],
    ["PRFC-0005-versioning.md", "# PRFC-0005 Versioning"],
  ]);

  // 0003 is open in #100; 0004 was closed (excluded!) so first unused for brand-new RFC is 0004
  const openSimple = [
    { prNumber: 100, rfcNumber: "0003", rfcId: "PRFC-0003-plugin", fileName: "PRFC-0003-plugin.md" },
  ];
  const freshPlan = planRfcNumberAllocation({
    prefix: "PRFC",
    landedFiles: landed,
    openPrClaims: openSimple,
  });
  assert.equal(freshPlan.nextNumber, "0004");
  assert.equal(freshPlan.nextPrefixed, "PRFC-0004");
  assert.deepEqual(freshPlan.collisions, []);

  // Retired numbers are skipped when configured
  const retiredPlan = planRfcNumberAllocation({
    prefix: "PRFC",
    landedFiles: landed,
    openPrClaims: openSimple,
    retiredNumbers: ["0004"],
  });
  assert.equal(retiredPlan.nextNumber, "0006");

  // Collision: #2049, #2050, and #2052 all claimed 0004; #2051 cleanly claimed 0006.
  // Pass 1: #2049 wins 0004, innocent #2051 keeps 0006.
  // Pass 2: #2050 -> 0007, #2052 -> 0008 (zero secondary collision, innocent PR untouched).
  const collidingClaims = [
    { prNumber: 2052, rfcNumber: "0004", rfcId: "PRFC-0004-third", fileName: "PRFC-0004-third.md" },
    { prNumber: 2049, rfcNumber: "0004", rfcId: "PRFC-0004-first", fileName: "PRFC-0004-first.md" },
    { prNumber: 2051, rfcNumber: "0006", rfcId: "PRFC-0006-innocent", fileName: "PRFC-0006-innocent.md" },
    { prNumber: 2050, rfcNumber: "0004", rfcId: "PRFC-0004-second", fileName: "PRFC-0004-second.md" },
    ...openSimple,
  ];

  // Winner (#2049) has zero local collisions
  const winnerPlan = planRfcNumberAllocation({
    prefix: "PRFC",
    landedFiles: landed,
    openPrClaims: collidingClaims,
    localNewRfcs: [{ rfcNumber: "0004", rfcId: "PRFC-0004-first", fileName: "PRFC-0004-first.md" }],
    currentPrNumber: 2049,
  });
  assert.deepEqual(winnerPlan.localCollisions, []);

  // Loser (#2050) gets corrected to 0007 (skipping innocent #2051's 0006)
  const loser1Plan = planRfcNumberAllocation({
    prefix: "PRFC",
    landedFiles: landed,
    openPrClaims: collidingClaims,
    localNewRfcs: [{ rfcNumber: "0004", rfcId: "PRFC-0004-second", fileName: "PRFC-0004-second.md" }],
    currentPrNumber: 2050,
  });
  assert.equal(loser1Plan.localCollisions.length, 1);
  assert.equal(loser1Plan.localCollisions[0]?.winner.prNumber, 2049);
  assert.equal(loser1Plan.localCollisions[0]?.recommendedNumber, "0007");
  assert.equal(loser1Plan.localCollisions[0]?.recommendedId, "PRFC-0007-second");

  // Second loser (#2052) deterministically gets 0008
  const loser2Plan = planRfcNumberAllocation({
    prefix: "PRFC",
    landedFiles: landed,
    openPrClaims: collidingClaims,
    localNewRfcs: [{ rfcNumber: "0004", rfcId: "PRFC-0004-third", fileName: "PRFC-0004-third.md" }],
    currentPrNumber: 2052,
  });
  assert.equal(loser2Plan.localCollisions.length, 1);
  assert.equal(loser2Plan.localCollisions[0]?.recommendedNumber, "0008");

  // fetchOpenNewRfcClaims queries ONLY states:[OPEN] + request-for-comments and ignores MODIFIED/landed files
  let capturedQuery = "";
  const fetched = fetchOpenNewRfcClaims({
    config: resolveConfig({ repo: "org/repo", rfcs: { prefix: "PRFC" } }),
    landedFileNames: new Set(["PRFC-0001-module.md"]),
    graphql: (q) => {
      capturedQuery = q;
      return {
        repository: {
          pullRequests: {
            pageInfo: { hasNextPage: false, endCursor: null },
            nodes: [
              {
                number: 1560,
                files: {
                  nodes: [
                    { path: "rfcs/PRFC-0001-module.md", changeType: "MODIFIED" },
                    { path: "rfcs/PRFC-0025-module-pass.md", changeType: "ADDED" },
                    { path: "rfcs/PRFC-0025-module-pass.zh.md", changeType: "ADDED" },
                  ],
                },
              },
            ],
          },
        },
      };
    },
  });
  assert.match(capturedQuery, /states: \[OPEN\]/);
  assert.match(capturedQuery, /labels: \["request-for-comments"\]/);
  assert.deepEqual(fetched, [
    { prNumber: 1560, rfcNumber: "0025", rfcId: "PRFC-0025-module-pass", fileName: "PRFC-0025-module-pass.md" },
  ]);

  // checkRfcs surfaces collision error for losing PR and passes for winning PR
  const docNew = "# PRFC-0004 Second\n\n## Summary\n\nNew.\n\n## Changes\n\n### v1.0.0\n\n- Init.\n";
  const baseDoc = "# PRFC-0001 Module\n\n## Summary\n\nBase.\n\n## Changes\n\n### v1.0.0\n\n- Init.\n";
  const baseMap = new Map([["PRFC-0001-module.md", baseDoc]]);
  const prFiles = new Map([
    ["PRFC-0001-module.md", baseDoc],
    ["PRFC-0004-second.md", docNew],
  ]);
  const loserErrs = checkRfcs(prFiles, baseMap, {
    languages: ["en"],
    rfcs: { prefix: "PRFC" },
    openPrClaims: collidingClaims,
    currentPrNumber: 2050,
  });
  assert.equal(loserErrs.length, 1);
  assert.match(loserErrs[0]!, /claimed by open PR #2049/);
  assert.match(loserErrs[0]!, /allocate-rfc --fix/);

  const winnerErrs = checkRfcs(
    new Map([
      ["PRFC-0001-module.md", baseDoc],
      ["PRFC-0004-first.md", docNew],
    ]),
    baseMap,
    {
      languages: ["en"],
      rfcs: { prefix: "PRFC" },
      openPrClaims: collidingClaims,
      currentPrNumber: 2049,
    },
  );
  assert.deepEqual(winnerErrs, []);

  // renumberLocalRfc renames EN+ZH files, updates internal references, and updates taxonomy.json
  const tmp = mkdtempSync(join(tmpdir(), "artspec-alloc-"));
  try {
    const rfcDir = join(tmp, "rfcs");
    mkdirSync(rfcDir, { recursive: true });
    writeFileSync(
      join(rfcDir, "PRFC-0004-second.md"),
      "# PRFC-0004 Second\n\n[中文版](PRFC-0004-second.zh.md)\n\nSee PRFC-0004.\n",
    );
    writeFileSync(
      join(rfcDir, "PRFC-0004-second.zh.md"),
      "# PRFC-0004 第二\n\n[English](PRFC-0004-second.md)\n\n关于PRFC-0004的说明。\n",
    );
    writeFileSync(
      join(rfcDir, "taxonomy.json"),
      JSON.stringify([{ key: "g", label: "G", children: [{ key: "PRFC-0004-second", rfcId: "PRFC-0004-second" }] }]),
    );
    const res = renumberLocalRfc({
      rootDir: tmp,
      dir: "rfcs",
      prefix: "PRFC",
      languages: ["en", "zh"],
      rfcId: "PRFC-0004-second",
      oldNumber: "0004",
      newNumber: "0007",
    });
    assert.equal(res.newId, "PRFC-0007-second");
    assert.equal(res.renamedFiles.length, 2);
    assert.equal(res.updatedTaxonomy, true);
    assert.equal(existsSync(join(rfcDir, "PRFC-0004-second.md")), false);
    assert.match(readFileSync(join(rfcDir, "PRFC-0007-second.md"), "utf8"), /# PRFC-0007 Second[\s\S]*PRFC-0007-second\.zh\.md[\s\S]*See PRFC-0007\./);
    assert.match(readFileSync(join(rfcDir, "PRFC-0007-second.zh.md"), "utf8"), /# PRFC-0007 第二[\s\S]*PRFC-0007-second\.md[\s\S]*关于PRFC-0007的说明/);
    assert.match(readFileSync(join(rfcDir, "taxonomy.json"), "utf8"), /PRFC-0007-second/);
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
});

test("group-only taxonomy.json preserves declared group order, resolves multi-level parent RFC categories, and rejects cycles", () => {
  const groupOnlyTaxonomy = [
    { key: "meta", label: "Meta" },
    { key: "modules-and-plugins", label: "Modules & Plugins" },
    {
      key: "harness",
      label: "Harness",
      children: [
        { key: "observability", label: "Observability" },
        { key: "agent", label: "Agent" },
        { key: "runtime", label: "Runtime" },
      ],
    },
  ];

  const docs = {
    "rfcs/PRFC-0001-module.md": "# PRFC-0001 Module\n\n- Category: Modules & Plugins\n\n## Summary\n\nM.\n\n## Changes\n\n### v1.0.0\n\n- Init.\n",
    "rfcs/PRFC-0002-hmr.md": "# PRFC-0002 HMR\n\n- Category: Harness / Runtime\n\n## Summary\n\nH.\n\n## Changes\n\n### v1.0.0\n\n- Init.\n",
    "rfcs/PRFC-0014-workflow.md": "# PRFC-0014 Workflow\n\n- Category: Harness / Agent\n\n## Summary\n\nW.\n\n## Changes\n\n### v1.0.0\n\n- Init.\n",
    "rfcs/PRFC-0020-workbench.md": "# PRFC-0020 Workbench\n\n- Category: PRFC-0014\n\n## Summary\n\nWB.\n\n## Changes\n\n### v1.0.0\n\n- Init.\n",
    "rfcs/PRFC-0022-invariant.md": "# PRFC-0022 Invariant\n\n- Category: Meta\n\n## Summary\n\nI.\n\n## Changes\n\n### v1.0.0\n\n- Init.\n",
  };
  const entries = buildRfcIndex(
    docs,
    [
      {
        number: 1957,
        title: "legacy open without category",
        url: "https://github.com/org/repo/pull/1957",
        status: "open",
        baseRefName: "main",
        headRefOid: "sha-1957",
        rfcs: [{ id: "PRFC-0027-legacy", number: "PRFC-0027", title: "PRFC-0027 Legacy" }],
      },
    ],
    { prefix: "PRFC" },
  );

  const fallbackCategories = { "PRFC-0027": "PRFC-0001" };
  assert.deepEqual(findUncategorizedRfcs(entries, groupOnlyTaxonomy, fallbackCategories), []);
  const tree = buildRfcTreeFromSpec(entries, groupOnlyTaxonomy, {
    disallowUncategorized: true,
    fallbackCategories,
  });

  // Declared group order (Meta -> Modules & Plugins -> Harness, and Agent -> Runtime inside Harness) is preserved
  // even though PRFC-0001 (Modules) and PRFC-0002 (Runtime) sort before PRFC-0014 (Agent) and PRFC-0022 (Meta).
  assert.deepEqual(tree.map((n) => n.key), ["meta", "modules-and-plugins", "harness"]);
  const harness = tree.find((n) => n.key === "harness")!;
  assert.deepEqual(harness.children?.map((n) => n.key), ["agent", "runtime"]);

  // Multi-level parent RFC nesting: Harness -> Agent -> PRFC-0014 -> PRFC-0020
  const agent = harness.children![0]!;
  assert.equal(agent.children?.[0]?.key, "PRFC-0014-workflow");
  assert.equal(agent.children?.[0]?.children?.[0]?.key, "PRFC-0020-workbench");

  // Fallback category nests legacy PRFC-0027 under PRFC-0001
  const modules = tree.find((n) => n.key === "modules-and-plugins")!;
  assert.equal(modules.children?.[0]?.children?.[0]?.key, "PRFC-0027-legacy");

  // Cycle detection in checkRfcs
  const cycA = "# PRFC-0030 A\n\n- Category: PRFC-0031\n\n## Summary\n\nA.\n\n## Changes\n\n### v1.0.0\n\n- Init.\n";
  const cycB = "# PRFC-0031 B\n\n- Category: PRFC-0030\n\n## Summary\n\nB.\n\n## Changes\n\n### v1.0.0\n\n- Init.\n";
  const cycErrs = checkRfcs(
    new Map([
      ["PRFC-0030-a.md", cycA],
      ["PRFC-0031-b.md", cycB],
    ]),
    null,
    { languages: ["en"], rfcs: { prefix: "PRFC" }, taxonomy: groupOnlyTaxonomy },
  );
  assert.ok(cycErrs.some((e) => e.includes("circular Category reference")));

  // Taxonomy-free mode: auto-enforces `- Category:` when repo RFCs use it, allows dynamic group paths, and validates parent RFC numbers
  const dynEntries = buildRfcIndex(
    {
      ...docs,
      "rfcs/PRFC-0050-sec.md": "# PRFC-0050 Security\n\n- Category: Harness / Security\n\n## Summary\n\nS.\n\n## Changes\n\n### v1.0.0\n\n- Init.\n",
    },
    [],
    { prefix: "PRFC" },
  );
  assert.deepEqual(
    findUncategorizedRfcs(dynEntries, groupOnlyTaxonomy, undefined, { allowDynamicGroups: true }),
    [],
  );
  const dynTree = buildRfcTreeFromSpec(dynEntries, groupOnlyTaxonomy, {
    disallowUncategorized: true,
    allowDynamicGroups: true,
  });
  const dynHarness = dynTree.find((n) => n.key === "harness")!;
  assert.ok(dynHarness.children?.some((c) => c.label === "Security"));

  const noTaxMissing = checkRfcs(
    new Map([
      ["PRFC-0001-module.md", docs["rfcs/PRFC-0001-module.md"]],
      ["PRFC-0099-orphan.md", "# PRFC-0099 Orphan\n\n## Summary\n\nO.\n\n## Changes\n\n### v1.0.0\n\n- Init.\n"],
      ["PRFC-0098-bad-parent.md", "# PRFC-0098 Bad\n\n- Category: PRFC-9999\n\n## Summary\n\nB.\n\n## Changes\n\n### v1.0.0\n\n- Init.\n"],
    ]),
    null,
    { languages: ["en"], rfcs: { prefix: "PRFC" } },
  );
  assert.equal(noTaxMissing.length, 2);
  assert.ok(noTaxMissing.some((e) => e.includes("PRFC-0099-orphan.md") && e.includes("uncategorized RFC")));
  assert.ok(noTaxMissing.some((e) => e.includes("PRFC-0098-bad-parent.md") && e.includes("unknown parent RFC")));
});
