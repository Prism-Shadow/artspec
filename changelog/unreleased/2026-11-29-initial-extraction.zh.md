# 抽离 ArtificialSpectrum (`artspec`) 技能、核心校验器、插件与站点

- **Date:** 2026-11-29
- **Type:** feature
- **Scope:** `artspec`, `skills`, `ui-astro`, `ui-react`, `ci`, `site`

[English](2026-11-29-initial-extraction.md)

将可复用的 RFC 与 Changelog skills、校验器、GitHub PR 自动打标与缓存、Vite 站点插件、Astro/React UI 组件、可复用 CI 工作流与官网落地页抽离为独立的 `artspec` monorepo。

## 细节

- 新增 `skills/artspec`、`skills/artspec-rfcs` 与 `skills/artspec-changelog`，支持通过 `npx skills add Prism-Shadow/artspec` 安装。
- 实现 `packages/artspec`（`artspec`），提供可配置的 `check-rfcs`、`check-changelog`、`label-pr`、`sync-prs`、`init` 以及同时兼容 React 与 Astro 的 Vite 插件。
- 新增 `@artspec/ui-astro`、`@artspec/ui-react` 组件包与可复用 GitHub Actions 工作流。
- 构建了带有白洞 × 鹦鹉螺宇宙流体主视觉的 `ArtificialSpectrum` 官网首页。
