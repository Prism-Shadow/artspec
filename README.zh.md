<p align="center">
  <a href="https://prism-shadow.github.io/artspec/">
    <picture>
      <source media="(prefers-color-scheme: dark)" srcset="assets/logo-dark.svg" />
      <source media="(prefers-color-scheme: light)" srcset="assets/logo-light.svg" />
      <img alt="ArtificialSpectrum (artspec)" src="assets/logo-light.svg" width="880" />
    </picture>
  </a>
</p>

<p align="center">
  <strong>面向 Agent 时代的 RFC 与零冲突 Changelog 工具套件</strong>——包含 Agent Skills、校验器、Vite 站点插件、UI 组件与可复用 CI 工作流。<br />
  <a href="https://prism-shadow.github.io/artspec/">官网</a> · <a href="README.md">English</a> · <a href="https://prism-shadow.github.io/artspec/rfcs/">RFCs</a> · <a href="https://prism-shadow.github.io/artspec/changelog/">Changelog</a>
</p>

## 安装

将 Agent Skills 安装到任意仓库（可全量安装，也可按需单独安装 RFC 或 Changelog）：

```sh
# 安装全部 artspec skills（接入指南 + RFC + Changelog）
npx skills add Prism-Shadow/artspec

# 或仅安装需要的模块
npx skills add Prism-Shadow/artspec --skill artspec-rfcs
npx skills add Prism-Shadow/artspec --skill artspec-changelog
```

如需在站点中使用 Vite 插件（`artspec/vite`）、UI 组件（`@artspec/ui-astro`、`@artspec/ui-react`）与本地 CLI 校验：

```sh
pnpm add -D artspec
```

## 快速开始

```sh
# 1. 一键生成 artspec.config.json、rfcs/、changelog/ 与可复用 GitHub 工作流
npx artspec init

# 2. 本地执行与 CI 完全一致的 RFC 与 Changelog 校验
npx artspec check-rfcs --base origin/main
npx artspec check-changelog --base origin/main
```

默认采用英文单语（`"languages": ["en"]`）与 `"prefix": "RFC"`，可在 `artspec.config.json` 中按需启用中英双语（`["en", "zh"]`）、自定义前缀（如 `PRFC`）或本地化标题。

## 设计理念

### 梳理内部设计与外部接口

软件能够长期稳健演进的关键，在于让**内部设计**与**外部接口**边界清晰且彼此可追溯：

- **RFC** 锚定内部设计与外部契约背后的核心概念模型、系统边界与持久不变量。
- **Changelog** 只记录面向用户与运维的外部接口变化，不将内部实现细节混入发布日志。
- 两者配合，为人类与编码 Agent 提供一张清晰的地图：*哪些约束必须恒成立*，以及*外部究竟发生了什么变化*。

### 为什么需要零冲突 Changelog

> 详见 [RFC-0002](https://prism-shadow.github.io/artspec/zh/rfcs/rfc-0002-zero-conflict-changelog/)（[PR #2](https://github.com/Prism-Shadow/artspec/pull/2)）。

编码 Agent 可以在同一时间窗口内高频产生大量并行 commit 与 PR。如果每个 PR 都去修改共享的 `CHANGELOG.md` 顶部或单版本索引文件，并发分支几乎必然在同一两行反复冲突。

`artspec` 在 `changelog/unreleased/` 下采用**每次变更独立成文件**的结构，不维护共享索引，发版时整体冻结为 `changelog/<version>/`——既让多 Agent 并发提交零冲突，又让历史变更可直接用 `grep` 精确检索。

### 为什么需要 RFC

> 详见 [RFC-0003](https://prism-shadow.github.io/artspec/zh/rfcs/rfc-0003-invariants-and-rfcs/)（[PR #3](https://github.com/Prism-Shadow/artspec/pull/3)）。

RFC 并不试图面面俱到地覆盖每一行实现细节，而是围绕**核心概念**给出清晰陈述，并为软件沉淀出能够穿越重构、重写与 Agent 交接的持久**不变量（Invariants）**。

## Skills

### Changelog（`artspec-changelog`）

- **零冲突按变更分文件**：每条未发布变更在 `changelog/unreleased/` 下独立落成 `<YYYY-MM-DD>-<slug>.md`，无共享索引文件。
- **结构化可检索元数据**：强制校验 `Type`、`Scope`、`Date`、`PR` 及可选 `Breaking`（非破坏性变更完全省略，保证 `grep -rl 'Breaking:' changelog/` 精确命中）。
- **严格面向用户**：CI 拒绝内部动机章节（`Why` / `Motivation`），并在声明 `Breaking` 时强制要求补充兼容性说明。
- **发版即冻结与 `RELEASE.md`**：将 `unreleased/` 移至 `<version>/` 后目录永久只读，CI 拦截后续对已发版本的误改。
- **双语与站点集成**：支持中英双语配对（`.zh.md`）、Vite 虚拟模块（`virtual:artspec-changelog`）与 `<ChangelogTimeline>` 组件。

### RFC（`artspec-rfcs`）

- **静态文档头，零手工 PR 元数据**：文首 `- Feature Name:` / `- Start Date:` 在渲染时自动收入头部 Frontmatter 卡片，`Version`、`Updated`、`Latest PR` 均由 SemVer `## Changes` 与带标签 PR 自动计算。
- **一等公民 `## Invariants`**：高亮引用块声明永久不变量，支持 CI 跨语言不变量条数对齐校验。
- **SemVer `## Changes` 时间轴**：原地以 `### vX.Y.Z` 演进（CI 强制每个 PR 最多新增一个 SemVer），渲染为带版本号、日期与关联 PR 徽章的清晰时间轴。
- **Smartlog PR 堆栈树**：可折叠 SVG PR Stack Graph（`<RfcIndex>`），同屏呈现已落地 RFC、进行中的修订 PR 子分支与未合入草案。
- **Diff Mode**：支持一键审阅 Open PR 的待合并改动（requested changes），也支持基于 git 历史任意对比历史版本（如 `v1.0.0 → v1.1.0`），以正文富文本内联高亮渲染并配右侧 Diffs 跳转导航。
- **W3C 风格双语阅读**：支持 `EN` / `中文` / `中英对照` 三态即时切换，按段落、列表项、引用块与变更时间轴上下合并对照，配合右侧目录与 `.md` 原文端点。
- **自动化 CI 与 PR 打标**：开箱即用的 `check-rfcs`（校验 PR 描述中的 `artspec-rfcs` 勾选框、单 PR 单 SemVer 与禁止代码永久链接）与 `label-rfc-prs` 可复用工作流，以及带离线种子兜底的 24 小时 GraphQL PR 状态缓存。

## 文档

完整在线文档、RFC 索引与变更时间轴请访问 **[prism-shadow.github.io/artspec](https://prism-shadow.github.io/artspec/)**（含 [RFC-0001](https://prism-shadow.github.io/artspec/zh/rfcs/rfc-0001-artspec-contract/)、[RFC-0002](https://prism-shadow.github.io/artspec/zh/rfcs/rfc-0002-zero-conflict-changelog/) 与 [RFC-0003](https://prism-shadow.github.io/artspec/zh/rfcs/rfc-0003-invariants-and-rfcs/)）。

## 开源协议

基于 [Apache License, Version 2.0](LICENSE) 开源。

## 致谢

- 抽离自 [PenguinHarness](https://github.com/Prism-Shadow/penguin-harness)，并在 [Prism-Shadow](https://github.com/Prism-Shadow) 生态（`penguin-harness`、`penguin-harness-community`、`awesome-rsi`）间共享演进。
- 理念与交互受 [Rust RFCs](https://github.com/rust-lang/rfcs)、[W3C](https://www.w3.org/) 双语规范排版及 [Sapling Smartlog](https://sapling-scm.com/) 堆栈图启发。
