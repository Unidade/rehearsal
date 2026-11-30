# Use server-authoritative clocks with durable lifecycle events

Fastify derives and materializes Rehearsal transitions from persisted timestamps; browser countdowns are display projections and never authorize commands. Important Room and Rehearsal changes are appended to a typed transactional journal, and authenticated SSE sends invalidations so connected clients refetch authoritative snapshots. This avoids restart-sensitive per-Rehearsal timers and unreliable memory-only fanout while keeping relational state—not the journal—as the source of truth.
