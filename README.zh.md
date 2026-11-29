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
  <strong>面向 Agent 时代的 RFC 与零冲突 Changelog 工具套件</strong>——包含 Agent Skills、CI 校验器、Vite 站点插件、Astro/React 组件与可复用 GitHub Workflows。<br />
  <a href="https://prism-shadow.github.io/artspec/">官网</a> · <a href="README.md">English</a> · <a href="rfcs/RFC-0001-artspec-contract.zh.md">RFC-0001</a>
</p>

拆分自 [PenguinHarness](https://github.com/Prism-Shadow/penguin-harness)，在 `penguin-harness`、`penguin-harness-community`、`awesome-rsi` 等项目间共享，也面向任意开源项目开箱即用。

## 安装 Agent Skills

```sh
# RFC 编写、Invariants 不变量、SemVer 变更记录与双语同步
npx skills add Prism-Shadow/artspec --skill artspec-rfcs

# 零冲突按变更分文件的 Changelog、元数据校验与 RELEASE.md
npx skills add Prism-Shadow/artspec --skill artspec-changelog

# 安装全部 artspec skills（含仓库初始化脚手架）
npx skills add Prism-Shadow/artspec
```

## 快速接入

```sh
# 一键生成 artspec.config.json、rfcs/、changelog/ 与 GitHub Actions
npx artspec init

# 本地执行与 CI 一致的校验
npx artspec check-rfcs --base origin/main
npx artspec check-changelog --base origin/main
```

## 仓库结构

| 目录 | 说明 |
| --- | --- |
| `skills/artspec` | `artspec` 安装、配置与接入指南技能 |
| `skills/artspec-rfcs` | RFC 编写与修订技能（静态头、可选 `## Invariants`、SemVer `## Changes`、自动计算关联 PR） |
| `skills/artspec-changelog` | 零冲突 `changelog/unreleased/` 变更记录与 `RELEASE.md` 技能 |
| `packages/artspec` (`artspec`) | 零运行时依赖核心库、CLI、RFC/Changelog 校验器、GitHub GraphQL PR 缓存、Vite 插件 |
| `packages/ui-astro` (`@artspec/ui-astro`) | 开箱即用的 Astro 组件（`RfcMeta`、`RfcIndex`、`ChangelogTimeline`） |
| `packages/ui-react` (`@artspec/ui-react`) | 轻量 React 组件（`RfcMeta`、`RfcIndex`、`ChangelogTimeline`） |
| `.github/workflows/` | 可复用 `workflow_call` 工作流（`check-rfcs.yml`、`check-changelog.yml`、`label-rfc-prs.yml`） |
| `site/` | ArtificialSpectrum 官网与文档（自举展示本仓库自身的 `rfcs/` 与 `changelog/`） |

完整协议规范见 [rfcs/RFC-0001-artspec-contract.zh.md](rfcs/RFC-0001-artspec-contract.zh.md)。
