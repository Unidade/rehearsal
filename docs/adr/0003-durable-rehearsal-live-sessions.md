# One durable voice attempt per Rehearsal

A Conversing Rehearsal owns at most one unended voice attempt, with a stable LiveKit room and named-Agent dispatch. Browser documents are attachments: refresh, navigation and cleanup release local media without ending the server-owned attempt.

Acquisition authorizes the Student and lifecycle, then claims provisioning in a SQLite transaction guarded by a partial unique index. LiveKit calls run outside the transaction. Competing requests wait for the claim; the claimant rechecks admission before activating its exact generation and closes its remote room if admission is lost.

Lifecycle termination and explicit retry target an exact generation. Stalled provisioning/termination and attempts whose Agent remains absent past its join grace are replaced through persisted state. Replacement replays the stored transcript without resetting the Rehearsal clock. This keeps transport recovery separate from domain completion.
