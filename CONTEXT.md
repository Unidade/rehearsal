# Rehearsal

Rehearsal provides managed requirements-elicitation practice with a simulated stakeholder. Instructors author Rooms and review the evidence produced by each Student's Rehearsal.

## Language

**Instructor**:
A user who owns Rooms, defines their scenarios, provisions Students, and reviews their Rehearsals.
_Avoid_: Admin, professor, teacher

**Student**:
A user who joins a Room to practice requirements elicitation.
_Avoid_: User, member, participant

**Room**:
An instructor-owned training scenario that defines the simulated stakeholder, activities, invitation, and session constraints.
_Avoid_: Session, classroom

**Rehearsal**:
The single resumable attempt by one Student in one Room. Its conversation, timing, completion, Activity Responses, and review Evidence belong together.
_Avoid_: Participation, chat session, attempt

**Ready Rehearsal**:
A Rehearsal created for a Student who has entered a Room but has not started practicing. The Student may review the experience brief, wait for assets to load, and configure their devices without consuming working time. Only the Student's explicit Start action opens the Rehearsal and establishes its timing.
_Avoid_: Conversing Rehearsal, lobby session, waiting Room

**Conversing Rehearsal**:
A started Rehearsal whose Student may interact with the Simulated Stakeholder through the supported text and voice modes. Its conversation duration is measured from the Student's explicit Start action.
_Avoid_: Open Rehearsal, active Room, chat session

**Conversation duration**:
The required amount of time a Published Room gives each Student to interact with the Simulated Stakeholder after starting their Rehearsal. It ends the conversation phase but not activity work, and may be shortened by the Room due date.
_Avoid_: Room due date, Rehearsal duration, unlimited session

**Completing Rehearsal**:
A Rehearsal whose conversation duration has ended, closing text and voice interaction with the Simulated Stakeholder, while its Student may continue working on activities until the Room due date.
_Avoid_: Expired Rehearsal, Completed Rehearsal

**Initial interaction mode**:
The recorded mode when a Rehearsal starts, selected from the Room's voice availability. Actual message modality is recorded separately. Typed turns use the live channel while connected and otherwise the Fastify typed endpoint; initial mode does not itself authorize interaction.
_Avoid_: Room mode, permanent interaction mode

**Client tab coordination**:
A same-browser affordance using Web Locks and a BroadcastChannel handoff to coordinate the active Student runtime. An explicit takeover targets the current ownership token and releases the prior local runtime before the Web Lock moves, without pausing or resetting the clock. Pagehide cancels queued claims and releases ownership; pageshow/focus can recover an available lock after a document closes or crashes. Unsupported browser APIs keep the workspace gated. This is not a server Interaction Lease and provides no exclusivity across devices or browser profiles. Fastify independently checks ownership, lifecycle capabilities, and applicable command versions.
_Avoid_: Server permission, authentication session, timer pause, cross-device lease

**Published Room**:
A Room that accepts its Invitation code for new Rehearsals until its due date. Its scenario, Simulated Stakeholder, Activities, required Activity choices, and conversation duration are immutable. A Published Room may have its due date extended or be irreversibly archived, but never returned to authoring.
_Avoid_: Active Room, enabled Room

**Room due date**:
The Instructor-defined absolute date and time after which a Room accepts no new Rehearsals and all unfinished Rehearsals become permanently read-only. The Room preserves the Instructor's authoring timezone for human interpretation. The due date limits invitation validity, conversation, and activity completion; when earlier than a Rehearsal's calculated conversation end, it always takes precedence.
_Avoid_: Conversation timer, archive date, invitation-only expiry

**Due date extension**:
An Instructor action performed before the current due date that moves a Published Room's due date later without changing its authored experience. It records the previous due date, new due date, time, and Instructor. A due date can never be shortened or extended after it elapses, and an extension never reopens an Expired Rehearsal or Invitation code. For a currently Conversing Rehearsal, an on-time extension restores its remaining configured conversation time without exceeding its original conversation duration.
_Avoid_: Room editing, deadline replacement, Rehearsal extension

**Archived Room**:
A permanently retired Published Room. Archiving immediately prevents new Rehearsals and further interaction in existing Rehearsals while preserving their Evidence for review. Archiving does not complete interrupted Rehearsals and cannot be reversed.
_Avoid_: Paused Room, stopped Room, deleted Room

**Room deletion**:
The permanent, owner-initiated removal of a Draft without Evidence, or an Archived Room and its dependent Rehearsals and Evidence. Archived Room deletion requires explicit data-loss confirmation. Published Rooms cannot be deleted.
_Avoid_: Archiving, completion, automatic cleanup

**Completed Rehearsal**:
A Rehearsal permanently finalized by its Student after its required activity responses were validated. Finalization locks the current responses as Evidence; saving an activity response never implies completion. Room archival never implies Student completion.
_Avoid_: Archived Rehearsal, stopped Rehearsal

**Activity Response**:
A Student's server-persisted, editable answer to one Activity in their Rehearsal. It is editable during Conversing and Completing; finalization, expiry and archival lock it. Each revision is identified so stale edits and assessments can be refused.
_Avoid_: Final submission, local form state

**Required Activity**:
A Room Activity whose valid Response must exist before the Student may finalize their Rehearsal. Room Activities are required by default; an Instructor may explicitly make one optional.
_Avoid_: Completed Activity, mandatory Rehearsal

**Room Activity**:
An Activity definition owned exclusively by one Room, including its prompt, response rules, position, and required choice. It becomes immutable when the Room is published. Duplicating a Room creates independent Room Activities rather than shared definitions.
_Avoid_: Instructor Activity, shared Activity, Activity library item

**Rehearsal finalization**:
The sole Student action that validates required Activity Responses, locks the current responses as Evidence, and permanently transitions a Conversing or Completing Rehearsal to Completed. When performed during conversation, explicit confirmation ends Stakeholder interaction immediately.
_Avoid_: Saving an answer, conversation timeout, Room archival

**Expired Rehearsal**:
A Ready, Conversing, or Completing Rehearsal whose Room due date elapsed before the Student finalized it. Expiry permanently prevents further interaction and activity work while preserving the Evidence produced so far; it never implies completion.
_Avoid_: Completed Rehearsal, timed-out completion

**Archived Rehearsal**:
A formerly unfinished Rehearsal made permanently read-only when its Room was archived. Its partial Evidence remains available for the Student and Instructor to review. Completed and Expired Rehearsals retain their original states when their Room is archived.
_Avoid_: Cancelled Rehearsal, Completed Rehearsal

**Invitation code**:
A Room-owned credential that permits a Student to create their Rehearsal while the Room is published and its due date has not elapsed. Only the Instructor may view the credential; existing Students resume from their Room identity until completion, expiry, or archival.
_Avoid_: Invitation record, share link

**Evidence**:
The conversation, transcripts, Activity Responses, qualitative assessments, and feedback produced by one Rehearsal.
_Avoid_: Room messages, logs

**Automatic feedback**:
The verdict and authored message the server records when a Student saves a single-choice Activity Response. The Student sees it only when the Room shows it and the Rehearsal is read-only, so changing answers can never reveal the correct option.
_Avoid_: Grade, score, answer key

**Instructor review**:
The Instructor's qualitative feedback on a Rehearsal: a `correct`, `partial`, or `incorrect` rating with an optional comment on each free-text Activity Response, and an overall review of strengths and improvements. The Student sees it once the Rehearsal is read-only, and recording it refreshes the Student's open workspace.
_Avoid_: Grade, score, evaluation

**Attested Evidence**:
Evidence accepted through authenticated server-owned paths, such as Student text and server-generated Stakeholder replies. Agent transcript writes also use the repository's `server_attested` default through the session-token API; that authenticates the reporting path, not the acoustic accuracy or spoken authorship.
_Avoid_: Trusted Evidence

**Client-reported Evidence**:
The `client_reported` provenance category for Evidence supplied by a browser rather than generated through a server-owned path. Voice transcripts are written through the authenticated LiveKit Agent/API seam and default to `server_attested`; so they are not stored under this category. Browser audio travels through LiveKit rather than directly to an AI provider.
_Avoid_: Attested Evidence, verified transcript

**Simulated Stakeholder**:
The Room-specific persona and knowledge constraints presented to a Student through text, voice, and an avatar.
_Avoid_: Bot, assistant, client

**Speech Activity**:
The periods during voice interaction in which the Student is likely speaking. Speech Activity is a signal for coordinating interaction and does not itself constitute a transcript, conversation turn, or Evidence.
_Avoid_: Student message, transcript, voice command, VAD event

**Speech Profile**:
An API-owned, versioned catalog entry describing the complete speech pipeline for a Simulated Stakeholder: language, STT, LLM, and TTS providers and models, voice, turn handling, and same-provider retry budgets. Seed definitions live in `modules/live-agent/voice-profiles.ts`; provisioning persists immutable versions in SQLite. Publishing a Room pins its current version. All attempts resolve that version through the Room; catalog updates do not change a published experience. There are no per-attempt overrides or provider fallbacks.
_Avoid_: Provisioned Speech Engine, arbitrary provider settings

**Avatar Asset**:
An approved visual model with versioned bytes and the visemes needed to render Stakeholder speech. Rooms select an immutable version.

**Background Asset**:
An approved visual environment whose immutable version is selected by a Room.

**First Message**:
The authored opening utterance recorded once when conversation begins. A stored opening is not proof that the Student heard its audio.
