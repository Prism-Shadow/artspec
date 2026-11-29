import assert from "node:assert/strict";
import test from "node:test";
import {
  buildRfcTree,
  checkRfcs,
  compareSemver,
  computeRfcMeta,
  countRfcTreeEntries,
  isSemver,
  rfcLabelsFor,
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
