# Rehearsal lifecycle

How Rooms and Rehearsals move through their states, who decides each transition, and how the browser reflects it. Terms are defined in [CONTEXT.md](../CONTEXT.md); remaining architecture work is in [the plan](architecture-plan.md).

## Room

```text
Draft -> Published -> Archived -> deleted
```

- Publication requires a future due date, its IANA authoring timezone, and a positive conversation duration. Draft saving validates only that the date converts.
- Publication pins the current Speech Profile version and freezes the Scenario, Simulated Stakeholder, Room Activities, required choices, and conversation duration. Every voice attempt uses that pinned version.
- Before the current due date, the Instructor may only extend it. A due date is never shortened or extended after it elapses.
- Only a Published Room may be archived. Archival is irreversible and makes every unfinished Rehearsal Archived.
- A Draft without Evidence may be deleted directly. An Archived Room may be deleted by its owner after explicit data-loss confirmation, which removes its Rehearsals and Evidence. Published Rooms cannot be deleted.
- Duplicating a Room creates a new Draft with independent Room Activities.
- There is no unpublish, unarchive, or pause.

Due dates are stored as UTC instants. Authoring and extension interpret wall time in the Room's timezone; display uses the viewer's timezone.

## Rehearsal

```text
Ready -> Conversing -> Completing -> Completed
  |          |             |
  +----------+-------------+-> Expired
  +----------+-------------+-> Archived

Conversing --------------------> Completed
```

- Invitation entry creates or resumes a Ready Rehearsal without consuming conversation time.
- The Student's explicit Start is the only transition to Conversing and sets `startedAt`. Start is idempotent, so another device or a reconnect resumes the same conversation and clock.
- A Student has at most one Conversing Rehearsal across all Rooms and devices. Start refuses a new conversation with `REHEARSAL_STUDENT_CONVERSATION_ALREADY_ACTIVE` (HTTP 409, naming the active Rehearsal) while another is Conversing. Ready Rehearsals consume no time and do not count. A conversation stops counting when its clock elapses (Completing), on Finalize, at the Room due date or on archival. Start synchronizes the Student's other conversations first, so an elapsed clock releases them without waiting for the reconciler. Login sessions, browser tabs and LiveKit connections are separate concepts and are not limited by this rule.
- The effective conversation end is `min(startedAt + conversationDuration, currentRoomDueAt)`.
- Conversation timeout closes text and voice and moves to Completing; local answers stay editable.
- The Room due date moves every unfinished Rehearsal to Expired and expires the Invitation code.
- Room archival moves Ready, Conversing, and Completing Rehearsals to Archived. Completed and Expired Rehearsals keep their state.
- Finalize is the only way to complete. It validates required Activity Responses, ends any running conversation (after confirmation), locks responses as Evidence, and moves to Completed. It is idempotent.
- There is no Student-facing End Conversation action and no pause.

## Activities

- Room Activities belong to one Room, are ordered, and are required unless explicitly optional.
- During Conversing and Completing, answers stay in the current browser tab. Session storage preserves drafts across a refresh when available. Closing the tab can lose unsubmitted work. Expiry and archival never submit drafts.
- Finalize checks required answers locally before asking for confirmation. Confirmation sends one batch. Fastify checks ownership, phase, activity membership, answer validity and required coverage within the submitted batch. Answers, grading and completion commit together. Failure keeps the drafts available while the Rehearsal remains editable. Repeating a successful command returns the completed Rehearsal.
- Single-choice Activities are graded automatically from the authored correct option. Free-text responses are reviewed by the Instructor as `correct`, `partial`, or `incorrect`, with optional feedback; there are no numeric scores.
- The Student sees feedback only once the Rehearsal is read-only, so practice stays on the interview and switching options can never reveal the correct one. Instructor feedback, per response and overall, then appears; automatic feedback appears only when the Room shows it. The Instructor may review earlier, and the Student's dashboard and workspace stay silent until then.
- Offline queues and offline finalization are out of scope.

## Server authority

Two Fastify modules own the lifecycle:

- **Rooms** own authoring, publication, due-date extension, archival, duplication, deletion, and Room-level fanout.
- **Rehearsals** own entry, Start, clock snapshots, interaction authorization, Activity Responses, Finalize, expiry, and archival propagation.

Routes validate input, call one module operation, and map its Result. Expected failures are domain-qualified tagged errors (for example `RehearsalRequiredActivityResponsesMissingError`) that map to equally explicit HTTP codes (`REHEARSAL_REQUIRED_ACTIVITY_RESPONSES_MISSING`). The browser receives plain JSON, never Result instances.

Every Student read and command first synchronizes due transitions in the transaction that authorizes it, scoped to that Student's own Rehearsal. A background reconciler also materializes overdue records every 30 seconds. It processes each Rehearsal in its own transaction so a corrupted record can be logged and skipped without blocking the rest.

After finalization or archival commits, Fastify revokes the live session grant before requesting LiveKit room deletion. If deletion fails, the command still reports the committed outcome. The session remains in `ending` and the reconciler retries deletion on subsequent passes. Only successful deletion or confirmation that the room is already gone allows cleanup to finish.

Snapshots carry the decisions the browser renders:

- Room snapshots expose `allowedCommands` (`publish`, `editDraft`, `extendDueDate`, `archive`, `duplicate`, `delete`).
- Rehearsal snapshots expose `onboarding.interactionAccess` and the clock: state, server time, Room due date, effective conversation end, and a monotonic version.

## Time and live updates

The browser anchors the server clock to monotonic elapsed time and renders the countdown locally. At zero it locks interaction and requests a fresh snapshot; it never performs a transition itself. The lock holds against snapshots carrying the same or an earlier deadline, so stale data cannot re-enable interaction. Scene loading never pauses an established clock, and Ready snapshots have no countdown. Changing Rehearsals clears the previous clock and permissions.

Lifecycle changes append a typed journal event in the same transaction, and so does each Instructor review of a Rehearsal or of one of its Activity Responses, in a separate feedback journal. Authenticated SSE delivers event ids (`room:rehearsal:feedback` versions) and invalidations for extension, archival, lifecycle, and feedback changes; the browser refetches the snapshot after an invalidation, a reconnect, or regaining visibility, coalescing requests that arrive during a refresh into one follow-up. The stream polls the journal one query at a time, revalidates the browser session every 30 seconds, disconnects a client that leaves its socket buffer full for 30 seconds, and is ended before server shutdown. Any end of the stream is safe: the cursor advances only past written events, and the browser reconnects with `Last-Event-ID`. Relational state, not the journal, is the source of truth.

## Tab coordination

Same-browser tabs coordinate through Web Locks with a targeted BroadcastChannel takeover. Takeover releases the previous tab's local runtime, including voice, before the lock moves, and never pauses or resets time. Pagehide cancels pending claims and releases ownership; pageshow and focus can reclaim a lock left by a closed or crashed document. Unsupported APIs keep the workspace gated.

This is a client affordance, not authorization, and gives no exclusivity across devices or browser profiles. Fastify independently enforces ownership, lifecycle capabilities, and command version checks.

## Browser experience

The Student dashboard projects the server clock on each read, including deadlines reached since the last reconciliation. An open interview with no Student message offers Iniciar entrevista even if the clock has started. A greeting alone does not count. Once the Student replies, the action resumes the interview. After conversation time runs out, the card opens Atividades for submission. Open cards show the number of Activities because only the tab knows the draft contents. History counts persisted responses. Completed, expired and archived entries open for review.

Entry ceremony:

```text
Invitation -> Interview brief and device check -> Iniciar entrevista -> Assets ready -> Start
```

- Voice Rooms require a live, unmuted microphone before Start. Students can retry permission or switch inputs. The level meter helps confirm a signal without requiring speech. Text-only Rooms skip capture.
- When less than the full conversation duration remains before the due date, the brief shows the shortened time before Start, including seconds in the final minute.
- Start records the initial mode from the Room's voice availability. Typed turns use the live channel while it is connected and the Fastify typed endpoint otherwise. Initial mode and actual message modality are recorded separately.
- Each typed message carries a browser-generated client id on every send: a LiveKit stream attribute that the Agent keeps on the conversation item, or a field of the typed-turn command. The API stores at most one message per client id in a Rehearsal, so a resend never duplicates Evidence; resending a stored fallback message returns its stored reply or generates the one it never got. API retries stay on that endpoint after a live reconnect. The API authorizes each Evidence write in its transaction, including after generation. A typed generation has a 30-second deadline and must finish with a normal provider stop. A timeout, interrupted stream or output limit leaves the Student message available for retry without storing a fragment.
- The browser shows transport delivery and persistence separately. A typed message is shown as stored only after the typed-turn response, the Agent's acknowledgement on `rehearsal.typed_message_persisted` (sent after the API accepted the write), or a snapshot containing its client id. A failed fallback turn is reconciled against Evidence before its state is shown. Retrying is the Student's explicit command, reads Evidence first, and reuses the client id. A reload shows only stored Evidence, so a typed message that was never stored must be sent again.

Workspace:

- The timer and phase stay visible during conversation and Activity work.
- While Live, if the system silences the published microphone (a hardware switch, another app, a call), the voice dock and the compact live card show a recovery hint. It follows the track's native `muted` state, not a level threshold, and hides when the Student mutes, the system unmutes, the track is replaced, or voice ends.
- At conversation end, voice and chat lock immediately while the transcript and Activities remain available.
- Finalizing during conversation requires confirming that interaction ends and responses lock permanently.
- Completed, Expired, and Archived Rehearsals reopen the same workspace read-only, with the feedback the Student may see.

Workspace views: the Rehearsal page has two views, Conversa and Atividades, switched from the header (or Alt+1 and Alt+2). Both views render the same mounted transcript, stage, and Activities in one grid; a switch only reassigns grid areas, so the avatar scene, the voice connection, and the live stream never remount, reconnect, or refetch. In Atividades the stage becomes a live card (beside the transcript on desktop, floating on phones) with the stakeholder's speaking state and mute, and the Activities show a navigator, required/optional tags, local answer status and a pinned Finalize bar. A read-only Rehearsal opens Atividades on its feedback: counts by verdict, the "Parecer do instrutor" card, and each answer with its verdict. See [web presentation ownership](../apps/web/README.md#presentation-ownership).

## Deferred

Instructor metrics and BI. The lifecycle already records the facts they need: outcome, Ready-to-Start delay, working duration, remaining time at Finalize, turn count, text/voice split, Activity completion, and review status.
