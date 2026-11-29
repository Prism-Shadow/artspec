# RFC-0003 Why RFCs: Core Concepts and Software Invariants

[中文版](RFC-0003-invariants-and-rfcs.zh.md)

- Feature Name: `invariants-and-rfcs`
- Start Date: 2026-11-30

## Summary

Define the purpose and scope of RFCs in ArtificialSpectrum: an RFC does not attempt to document every line of implementation or transient API detail. Instead, it establishes shared statements about core concepts and codifies durable software invariants that must hold across refactors, agent handoffs, and multi-PR evolution.

## Motivation

In fast-moving repositories where both humans and coding agents ship continuous changes, comprehensive design specifications rot within weeks if they try to mirror every internal file, helper, or edge case. Conversely, shipping purely through scattered pull requests without an architectural anchor causes silent concept drift: two contributors name the same abstraction differently, or an agent optimizes one path while accidentally breaking a subtle guarantee relied on elsewhere.

A well-scoped RFC solves this tension by staying deliberately compact: it names the **core concepts** (the shared vocabulary of internal design and external interfaces) and states the **invariants** (the permanent properties that remain true even when the implementation is rewritten from scratch).

## Specification

1. **Concept-first, not exhaustive**: an RFC focuses on domain boundaries, external contracts, and conceptual models rather than line-by-line implementation blueprints.
2. **Explicit `## Invariants` section**: when a design introduces properties that must survive future rewrites, each invariant is stated concisely in a highlighted blockquote under `## Invariants` (`## 不变量`), followed by a brief rationale. When no permanent invariant applies, the section is omitted rather than filled with boilerplate.
3. **Living SemVer evolution**: RFCs evolve in place via SemVer `### vX.Y.Z` entries under `## Changes` (`## 变更记录`) instead of spawning redundant superseding documents; revision history, PR links, and diffs are derived automatically from git history and labeled pull requests.
4. **Separate from implementation PRs**: proposing or revising an RFC lands in its own `request-for-comments` pull request so conceptual alignment and invariant review happen cleanly before code churn begins.

## Invariants

### RFCs govern core concepts and invariants, not implementation exhaustiveness

> An RFC defines the conceptual model, external boundaries, and durable invariants of a subsystem; it never attempts to be an exhaustive mirror of internal implementation details.

Keeping RFCs focused on concepts and invariants makes them small enough for both humans and agents to read completely before modifying code, while ensuring they stay accurate across rewrites.

### Every stated invariant must hold across rewrites

> Any statement placed under `## Invariants` must represent a permanent architectural property that remains valid regardless of how the underlying code is refactored or re-implemented.

Reserving `## Invariants` for true permanent guarantees prevents alert fatigue and gives reviewers, CI checks, and agents a high-signal checklist of boundaries that must never be violated silently.

## Changes

### v1.0.0

- Initial specification defining the role of RFCs around core concepts and durable software invariants.
