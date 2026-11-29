import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { checkChangelog, initRepository, parseChangelogEntry } from "../index.js";

const validEn = `# Add changelog validator

- **Date:** 2026-11-29
- **Type:** feature
- **Scope:** \`core\`, \`cli\`
- **PR:** [#12](https://github.com/Prism-Shadow/artspec/pull/12)

[中文版](2026-11-29-add-validator.zh.md)

Added a zero-conflict changelog validator to catch metadata traps before release.

## Details

- Enforced metadata ordering and full URL links.
`;

const validZh = `# 新增 Changelog 校验器

- **Date:** 2026-11-29
- **Type:** feature
- **Scope:** \`core\`, \`cli\`
- **PR:** [#12](https://github.com/Prism-Shadow/artspec/pull/12)

[English](2026-11-29-add-validator.md)

新增零冲突 Changelog 校验器，在发版前拦截元数据错误。

## 细节

- 强制校验元数据顺序与完整 URL 链接。
`;

test("valid bilingual changelog pair passes", () => {
  const files = new Map([
    ["unreleased/2026-11-29-add-validator.md", validEn],
    ["unreleased/2026-11-29-add-validator.zh.md", validZh],
  ]);
  assert.deepEqual(checkChangelog(files, null, { languages: ["en", "zh"] }), []);
});

test("rejects bare #N refs, reasoning sections, per-release index, and missing Compatibility on Breaking", () => {
  const bad = `# Break something

- **Date:** 2026-11-29
- **Type:** nope
- **Scope:** \`core\`
- **Breaking:** yes — dropped old flag

Fixes #42 directly.

## Why

Reasoning should stay in the PR description.
`;
  const errs = checkChangelog(
    new Map([
      ["unreleased/2026-11-29-break.md", bad],
      ["unreleased/index.md", "# Index"],
    ]),
    null,
    { languages: ["en"] },
  );
  assert.ok(errs.some((e) => e.includes("per-release index")));
  assert.ok(errs.some((e) => e.includes("**Type:**")));
  assert.ok(errs.some((e) => e.includes("## Compatibility")));
  assert.ok(errs.some((e) => e.includes("reasoning section")));
  assert.ok(errs.some((e) => e.includes("#42")));
});

test("frozen released directories reject edits against git base", () => {
  const base = new Map([["0.1.0/2026-11-01-init.md", validEn.replace(/2026-11-29/g, "2026-11-01")]]);
  const edited = new Map([
    [
      "0.1.0/2026-11-01-init.md",
      validEn.replace(/2026-11-29/g, "2026-11-01").replace("Added", "Rewrote"),
    ],
  ]);
  const errs = checkChangelog(edited, base, { languages: ["en"] });
  assert.equal(errs.length, 1);
  assert.match(errs[0]!, /frozen/);
});

test("parseChangelogEntry extracts metadata and lead cleanly", () => {
  const parsed = parseChangelogEntry(validEn, {
    version: "unreleased",
    file: "2026-11-29-add-validator.md",
  });
  assert.equal(parsed.meta.type, "feature");
  assert.deepEqual(parsed.meta.scopes, ["core", "cli"]);
  assert.equal(parsed.meta.prs.length, 1);
  assert.match(parsed.lead, /Added a zero-conflict/);
});

test("initRepository scaffolds config, docs, and workflows without overwriting existing files", () => {
  const dir = mkdtempSync(join(tmpdir(), "artspec-init-"));
  try {
    const first = initRepository({ targetDir: dir, repo: "acme/demo", languages: ["en", "zh"] });
    assert.ok(first.created.includes("artspec.config.json"));
    assert.ok(first.created.includes(".github/workflows/check-rfcs.yml"));
    assert.equal(first.skipped.length, 0);

    const second = initRepository({ targetDir: dir, repo: "acme/demo" });
    assert.equal(second.created.length, 0);
    assert.equal(second.skipped.length, first.created.length);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
