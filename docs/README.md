# Rehearsal documentation

New to the code? Read the [project README](../README.md), then the [architecture guide](architecture.md), then the README of the app you will change.

## How it works

- [Architecture guide](architecture.md): processes, the path of a request and a voice turn, live updates, storage and ownership boundaries.
- [Rehearsal lifecycle](rehearsal-lifecycle.md): Room and Rehearsal states, server authority, time and the Student workspace.
- [Data model](data-model.md): tables, relationships, integrity rules and versioned assets (pt-BR, like the schema).
- [Frontend sitemap](frontend-sitemap.md): screens and the API operations behind them.
- [Domain vocabulary](../CONTEXT.md): the terms used in code, UI and docs.
- [Decisions](adr/): architecture decision records.

## Packages

- [API](../apps/api/README.md), with its [modules](../apps/api/src/modules/README.md), [transport](../apps/api/src/transport/README.md), [plugins](../apps/api/src/plugins/README.md) and [account CLI](../apps/api/scripts/README.md).
- [Web](../apps/web/README.md), with its [API operations](../apps/web/src/api/README.md).
- [Agent](../apps/agent/README.md).

## Operating it

- [Deployment and recovery](deployment.md): local and production stacks, smoke test, backups and restore.
- [Live diagnostics](live-diagnostics.md): tracing a voice conversation across browser, API and Agent.
- [Dependency upgrades](dependencies.md): review and upgrade procedure.

## Open work

- [Remaining work](remaining-work.md): data model, performance and running-environment validation.
- [Web components](web-components.md): component ownership and the migration plan.

## Research

Design rationale and reproducible measurements. Each describes its own workload, not deployment performance.

- [Role-play stakeholder prompting](research/role-play-agent-prompting.md)
- [LiveAgent performance](research/live-agent-performance/README.md)
- [Voice activity detection](research/voice-activity-detection.md)
- [Microphone feedback](research/microphone-feedback.md)
- [Avatar speech and secondary animation](research/avatar-speech-animation.md)
- [Avatar viseme transfer and visual verification](research/avatar-viseme-transfer/README.md)

## Writing docs

Describe how the system works and what remains, not when it changed. Leave dates, version inventories, commit hashes and test counts to git history and the lockfile. Update the affected docs in the same commit as the change, keep measurements under `research/`, and delete a doc once nothing current depends on it.
