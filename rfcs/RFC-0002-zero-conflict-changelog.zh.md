# RFC-0002 零冲突 Agentic Changelog

[English](RFC-0002-zero-conflict-changelog.md)

- Feature Name: `zero-conflict-changelog`
- Start Date: 2026-11-30

## 摘要

用按变更分文件的目录结构（`changelog/unreleased/<date>-<slug>.md`）与已发布版本冻结目录（`changelog/<version>/`）替代每次 PR 都去抢写同一份 `CHANGELOG.md` 的传统做法，使多个编码 Agent 与人类贡献者可以高频并发提交而零合并冲突。

## 动机

在 Agent 参与开发的仓库中，多个 Agent 与贡献者经常在同一时间窗口内并行提交大量 commit 与 PR。如果每个 PR 都向共享的 `CHANGELOG.md` 顶部或单版本索引文件追加条目，几乎所有并发分支都会在同一两行发生冲突，造成反复 rebase、浪费 CI 算力甚至误删他人条目。

与此同时，人类和 Agent 都需要稳定地检索历史：*哪个版本引入了破坏性变更？某个模块改动了什么？下个版本待发布哪些内容？* 将每条变更落成一份小而结构化的 Markdown 文件，文件系统本身就成了零冲突、可直接 `grep` 检索的变更数据库。

## 规范

1. **`changelog/unreleased/` 下每次变更独立成文件**：每个面向用户的 PR 新增自己的 `<YYYY-MM-DD>-<slug>.md`（及配置的双语配对 `.zh.md`），不修改任何既有变更文件或索引文件。
2. **结构化元数据头**：每条记录以机器可校验的列表元数据开头（`Type`、`Scope`、`Date`、`PR`，以及仅在存在破坏性变更时才书写的 `Breaking`——非破坏性变更完全省略该字段，保证 `grep -rl 'Breaking:' changelog/` 精确命中）。
3. **聚焦用户视角**：条目只陈述对用户与运维可见的变化；设计动机与内部权衡（如 `Why` / `Motivation`）留给 RFC 或 commit 说明，不混入发布日志。
4. **发布即冻结**：发版时将 `changelog/unreleased/` 重命名为 `changelog/<version>/`（如 `changelog/0.1.0/`），补充简洁的 `RELEASE.md` 摘要，并在根目录 `CHANGELOG.md` 追加一行版本链接。

## 不变量

### `changelog/unreleased/` 禁止维护共享索引文件

> 新增未发布变更的 PR 永远不修改共享的变更索引文件；每条变更必须在 `changelog/unreleased/` 下以独立文件存在。

消除共享索引写入点，就能从根源上消除高频并发 Agent PR 之间的合并冲突。

### 已发布版本目录永久冻结

> 一旦 `changelog/unreleased/` 移动为 `changelog/<version>/`，该版本目录内的文件即不可变，后续 PR 不得修改。

不可变性确保公开发布的变更记录始终忠实反映对应版本标签实际交付的内容。

## 变更记录

### v1.0.0

- 初始版本：定义零冲突按变更分文件的 Changelog 协议与发布冻结工作流。
