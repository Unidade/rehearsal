# Rehearsal documentation

- [Architecture and remaining work](architecture-plan.md): architecture, ownership boundaries, and verification.
- [Dependency review and upgrade priorities](dependency-review.md)
- [Live diagnostics](live-diagnostics.md) and [deployment and recovery](deployment.md).
- [Rehearsal lifecycle](rehearsal-lifecycle.md): Room and Rehearsal rules, server authority, time, live updates, and the workspace.
- [Frontend sitemap](frontend-sitemap.md): screens and the API operations behind them.
- [Web component consolidation](web-components.md): component ownership, the field API, and the remaining migrations.
- [Domain vocabulary](../CONTEXT.md): the terms used in code, UI, and docs.
- [Data model](data-model.md): pt-BR tables, relationships, integrity rules, versioned assets, and persistence boundaries.
- [Decisions](adr/): architecture decision records.

Package guides: [API](../apps/api/README.md) (with [modules](../apps/api/src/modules/README.md) and [transport](../apps/api/src/transport/README.md)), [web](../apps/web/README.md), [Agent](../apps/agent/README.md).

## Research

Design rationale and reproducible measurements. Recorded measurements describe their workloads, not a guarantee of deployment performance.

- [Role-play stakeholder prompting](research/role-play-agent-prompting.md)
- [LiveAgent performance measurements](research/live-agent-performance/README.md)
- [Avatar speech and secondary animation](research/avatar-speech-animation.md)
- [Avatar viseme transfer and visual verification](research/avatar-viseme-transfer/README.md)

## Writing docs

Describe how the system works and what remains, not when it changed. Leave dates, commit hashes, and test counts to git history. Update the affected docs in the same commit as the change, and delete a doc once nothing current depends on it.
