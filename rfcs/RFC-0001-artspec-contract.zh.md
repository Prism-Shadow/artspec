# RFC-0001 ArtificialSpectrum 配置与表面协议

[English](RFC-0001-artspec-contract.md)

- Feature Name: `artspec-contract`
- Start Date: 2026-11-29

## 摘要

定义从 PenguinHarness 抽离的共享 `artspec.config.json` 配置协议、RFC 与 Changelog 文档契约，以及框架无关的 Vite 插件接口，供 Prism-Shadow 旗下项目及任意开源仓库复用。

## 动机

在 `penguin-harness`、`penguin-harness-community` 与 `awesome-rsi` 等仓库中各自复制维护 RFC 校验脚本、PR 自动打标、GraphQL 状态缓存和 Changelog 规范文档会导致规则漂移与重复劳动。抽离为统一可配置工具套件后，每个项目只需在单个 JSON 中声明差异即可共享同一套 Skills、CI 门禁与站点插件。

## 规范

1. **单一配置文件（`artspec.config.json`）**位于仓库根目录，声明 `repo`、`languages`、`rfcs`（`dir`、`prefix`、`label`、`requiredSections`、`headings`、`invariantsStyle`、`seedFile`）与 `changelog`（`dir`、`unreleasedDir`、`types`、`forbidReasoningHeadings`）。
2. **外部开源友好默认值**：省略 `languages` 时默认 `["en"]`，`prefix` 默认 `"RFC"`，单语开源项目无需承担双语镜像成本即可直接接入。
3. **自动计算 RFC 元数据**：RFC 文档头禁止手工维护 PR 链接或修订号；当前版本由 `## Changes` / `## 变更记录` 推导，关联 PR 与更新时间由带标签的 GitHub PR 自动计算。
4. **零冲突 Changelog**：每次变更在 `changelog/unreleased/` 下新增独立文件，不设单版本索引文件；已发布版本目录永久冻结。
5. **Smartlog PR 堆栈树 UI**：`@artspec/ui-astro` 与 `@artspec/ui-react` 将 RFC 索引渲染为可折叠的 Smartlog PR 堆栈图，展示 merged/open/draft 状态徽章、进行中的修订 PR 子分支以及自动计算的 `<RfcMeta>` 文档头。

## 不变量

### RFC 文档头禁止手工维护 PR 元数据

> RFC 文档头永远不手工记录 PR 链接或修订号；CI 拒绝此类行，站点构建器统一从 `## Changes` / `## 变更记录` 与带标签的 PR 计算。

手工维护的 PR 链接会在多次修订后迅速失真；改为从 GitHub 标签与 SemVer 变更节计算可让文档与 PR 流水解耦。

### 已发布 Changelog 目录永久冻结

> 一旦 `changelog/unreleased/` 重命名为已发布的 SemVer 版本目录，其中的记录即不可变，后续 PR 不得修改。

冻结已发布目录可确保每个版本的历史记录始终忠实反映当时发布的内容。

## 变更记录

### v1.1.0

- 补充 RFC 索引的 Smartlog PR 堆栈图 UI 契约，涵盖嵌套修订 PR 子分支与自动计算的 `<RfcMeta>` 文档头。

### v1.0.0

- 初始版本：定义 ArtificialSpectrum（`artspec`）配置与文档表面协议。
