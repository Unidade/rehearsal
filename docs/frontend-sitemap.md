# Rehearsal frontend sitemap

Implemented screens and the API operations behind them. Lifecycle rules are in [the lifecycle](rehearsal-lifecycle.md); planned changes are in [the plan](architecture-plan.md).

## Access and transport

`/` resolves the actor and redirects to `/instructor` or `/student`; signed-out users go to `/login`. Authenticated layouts gate rendering, while Fastify independently owns authentication, role/ownership authorization, and domain behavior. `/forbidden` explains a role mismatch. Unknown browser routes show the not-found screen.

The SPA calls Fastify directly on its own origin through `apps/web/src/api/`, so the session cookie authenticates every call. API paths include the `/api` prefix used on the wire.

## Implemented screens

| Browser route | Purpose | Backend interface |
| --- | --- | --- |
| `/login` | Email/password sign-in and role entry. | Better Auth. |
| `/forbidden` | Explain unavailable role access and return to the actor's workspace. | Actor/session boundary. |
| `/instructor` | Overview of owned Rooms grouped by server lifecycle labels. | `GET /api/rooms`. |
| `/instructor/rooms` | Search/filter Rooms and use server-provided `allowedCommands` for lifecycle actions. | `GET /api/rooms`; Room commands below. |
| `/instructor/rooms/new` | Author a Draft's schedule, Simulated Stakeholder, assets, and ordered Activities. | `POST /api/instructor/scenarios`; Stakeholder preview below. |
| `/instructor/rooms/:roomId/edit` | Edit the complete Draft scenario. The edit affordance is server-decided. | `GET/PUT /api/instructor/scenarios/:roomId`; Stakeholder preview below. |
| `/instructor/:roomId/evidence` | Review Student transcripts, Activity Responses, provenance, and qualitative feedback. | `GET /api/instructor/rooms/:roomId/evidence`; review commands below. |
| `/instructor/students` | Search Students represented in owned Room Evidence and inspect their Rehearsals. Account provisioning remains a separate API/CLI capability. | Owned Room list and per-Room Evidence. |
| `/instructor/settings` | Instructor preferences. | User preference/session interface. |
| `/student` | Resume or review Rehearsals using server-computed summaries and counters; a Rehearsal with Instructor feedback says so, and links straight to the overall review when there is one. | `GET /api/student/rehearsals`. |
| `/student/join` | Enter an Invitation code to create or resume a Ready Rehearsal. | `POST /api/rehearsals/entry`. |
| `/student/rehearsal/:rehearsalId` | Ready ceremony, explicit Start, conversation, Activity work, Finalize, read-only Evidence, and the feedback the Student may see, in one workspace. | `/api/rehearsals/:rehearsalId/*`; entry returns the cohesive snapshot. |
| `/student/settings` | Student preferences. | User preference/session interface. |

There is no separate Student Activity or review route and no standalone Instructor Room-detail route. Room management lives in the collection and Draft editor; read-only Student Evidence uses the same Rehearsal workspace. Workspace URLs use the real Rehearsal ID.

## Stakeholder preview

The Stakeholder step of the Draft editor shows the selected avatar in the selected environment, framed as the Student sees it (the practice camera), head to feet, or on a small stage the Instructor can orbit. Instructors choose a female or male voice in Brazilian Portuguese or US English independently of the avatar. The selected voice sets the language and gender for persona generation. Each voice card plays a sample in that voice, and the preview can speak the authored First Message; the preview avatar lip-syncs to whichever sample plays.

`POST /api/instructor/speech-profiles/:speechProfileId/preview` answers `audio/mpeg` for an optional `text` of up to 400 characters, or the profile's own sample sentence. Fastify synthesizes it with the profile's recorded Fish voice, model, and Agent synthesis options, and keeps recent samples in memory, so replaying one does not call Fish again. Without `FISH_API_KEY` it answers 503 and authoring is otherwise unaffected. The preview owns its own AudioContext and lipsync driver, so it never shares audio or mouth movement with a Student's practice scene.

## Room operations

| Command | Effect |
| --- | --- |
| `PATCH /api/rooms/:id` | Update Draft Room fields. |
| `POST /api/rooms/:id/publication` | Validate the experience and future schedule, then publish irreversibly. |
| `POST /api/rooms/:id/due-date-extensions` | Extend a Published Room before its existing deadline elapses. |
| `POST /api/rooms/:id/archival` | Close the Room and make unfinished Rehearsals Archived. |
| `POST /api/rooms/:id/duplicates` | Create an independent Draft copy. |
| `DELETE /api/rooms/:id` | Delete a Draft without Evidence, or an Archived Room after explicit data-loss confirmation. |

Published content is immutable. There are no unpublish, unarchive, or pause operations. The browser offers commands from `allowedCommands`; Fastify validates each submitted operation.

## Student flow

1. Join with the Invitation code or resume from My Rehearsals.
2. Review the Ready brief and goals, preload assets, and check devices. Onboarding consumes no conversation time.
3. Explicitly Start. Fastify establishes the clock after the mounted scene is ready; the initial mode follows the Room's voice availability.
4. Converse and save editable Activity Responses. Typed turns use the LiveKit channel when connected and the Fastify text endpoint otherwise; each shows whether it was sent and whether it is stored, with an explicit retry when sending fails.
5. At conversation timeout, Stakeholder interaction closes while Activities remain editable until the Room deadline.
6. Explicitly Finalize after required responses are present and every edited answer is saved or discarded (Finalize is refused while a save is pending or saved responses have not loaded); confirm conversation termination if it is still running. Review the resulting read-only Evidence in the same workspace.

The API snapshot decides Start, conversation, Activity editing, and confirmation capabilities. The countdown renders the server clock with monotonic elapsed time and locks locally at zero while requesting a fresh snapshot. It never completes a Rehearsal. SSE reconnects and visibility restoration refetch the snapshot. Tab takeover is a same-browser affordance, not a server lease or cross-device exclusivity guarantee.

## Evidence and feedback

| API interface | Purpose |
| --- | --- |
| `POST /api/rehearsals/:rehearsalId/activity-responses` | Save an editable response without completing the Rehearsal. |
| `POST /api/rehearsals/:rehearsalId/finalization` | Validate required responses and lock Evidence. |
| `PUT /api/instructor/rooms/:roomId/activity-responses/:activityResponseId/review` | Review a free-text response with a qualitative judgment and optional feedback. |
| `PUT /api/instructor/rooms/:roomId/rehearsals/:rehearsalId/review` | Record strengths and improvements for the conversation. |

Single-choice Activities are automatically graded from the authored correct option. Free-text responses are Instructor reviewed. Feedback uses `correct`, `partial`, or `incorrect`, not numeric scores. Fastify decides what feedback the Student sees. None of it appears until the Rehearsal is read-only (finalized, expired, or archived): practice stays focused on the interview, editable answers cannot be steered toward the correct option, and a re-save cannot replace an answer the Instructor already rated. From then on the Student sees Instructor ratings, comments, and the overall review, plus automatic feedback when the Room shows it. The browser renders what it receives. In the Student workspace, each answer shows its verdict, message, and source (automatic correction or Instructor review); the overall review appears as the "Parecer do instrutor" card at the top of the Atividades view, which the dashboard's "feedback disponível" link opens directly (`?view=atividades`). Recording either kind of Instructor review invalidates the Student's open workspace, so a read-only Rehearsal shows new feedback without a reload.

## Shared workspace behavior

Desktop navigation uses the shared workspace shell; mobile navigation uses the Content/Full bottom Sheet. The Rehearsal page switches between its Conversa and Atividades views in place, without navigating: the view is page state remembered per Rehearsal for the tab, and a link may request Atividades once with `?view=atividades`. The timer and phase remain visible, and the shared Activity controller preserves draft/save state across views and layouts.

Loading, empty, failure/retry, forbidden, and success states should explain the task outcome in the active locale. Destructive actions explain their consequences before confirmation. Metrics/BI, an Instructor AI dashboard, arbitrary per-Room provider configuration, and automatic provider fallback are outside this delivery.
