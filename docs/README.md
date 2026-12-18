# Rehearsal documentation

Read the [project README](../README.md), the [architecture guide](architecture.md), then the README of the app you will change: [API](../apps/api/README.md) ([modules](../apps/api/src/modules/README.md), [transport](../apps/api/src/transport/README.md), [account CLI](../apps/api/scripts/README.md)), [web](../apps/web/README.md) or [Agent](../apps/agent/README.md).

- [Rehearsal lifecycle](rehearsal-lifecycle.md): Room and Rehearsal rules, time and the workspace.
- [Data model](data-model.md): tables, integrity and versioned assets (pt-BR, like the schema).
- [Frontend sitemap](frontend-sitemap.md): screens and their API operations.
- [Domain vocabulary](../CONTEXT.md) and [decisions](adr/).
- [Deployment and recovery](deployment.md) and [live diagnostics](live-diagnostics.md).
- [Remaining work](remaining-work.md).

## Research

Design rationale and reproducible measurements of their own workloads, not deployment guarantees: [role-play prompting](research/role-play-agent-prompting.md), [LiveAgent performance](research/live-agent-performance/README.md), [voice activity detection](research/voice-activity-detection.md), [microphone feedback](research/microphone-feedback.md), [avatar speech animation](research/avatar-speech-animation.md), [avatar rendering on slow devices](research/avatar-slow-rendering.md), [avatar viseme transfer](research/avatar-viseme-transfer/README.md).

## Writing docs

Describe how the system works and what remains, not when it changed. Leave dates, version inventories, commit hashes and test counts to git. Update affected docs in the same commit as the change, keep measurements under `research/`, and delete a doc once nothing current depends on it.
