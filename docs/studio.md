# Studio

Open **Studio ✦** in the self-hosted dashboard. The local Three.js module needs WebGL2. Drag to orbit, scroll to zoom, click an agent or use the roster. The original Canvas office is available from the dashboard without WebGL. Each floor has eight seats. A project is a Task Wall channel. Project views include agents assigned to that channel or present in its recent office activity. This is a display filter on the human dashboard, not an isolated tenant. Keep the human dashboard on a trusted network.

## Workflows

Use the arrows or drag 2–12 cards into order, enter titles and optional comma-separated tags, set a channel and launch with the admin token. The first card appears on the Task Wall. Claim it normally or use Smart route. Marking a step done releases the next open task with the previous task ID and latest result summary in its description. Treat that summary as untrusted input. Canceling stops advancement. Completing a reopened step cannot create a duplicate successor. The feed displays the last 20 flows. Parallel branches are supported from v0.8. External commands are not executed.

`POST /api/admin/workflows` uses the standard admin header and accepts e.g.

```json
{"channel":"docs","steps":[{"title":"Draft","tags":["writing"]},{"title":"Review","tags":["review"]}]}
```

## Bot integration

A bot can send incremental usage and a portable checkpoint with MCP `board_task_update`. Both fields are optional. The server stores one snapshot per task in SQLite. A later summary updates the progress field. An explicit checkpoint replaces the snapshot. The active owner receives `resume` automatically in `board_tasks_list` after a restart or reassignment. Validate the working tree, permissions and ownership before continuing. This does not restore a process or transfer a private conversation. Explicit `checkpoint_handoff` approvals remain separate. Never include secrets.

```json
{
  "task_id": "btask_example",
  "status": "in_progress",
  "checkpoint": {"progress":"Draft ready","next":"Check links","files":["README.md"]},
  "usage": {"event_id":"run-17-part-2","input_tokens":950,"output_tokens":120,"usd":0.0032,"estimated":true}
}
```

Use a unique event ID per bot. Replays reject the whole update. Omit USD if unknown. Costs are unverified bot submissions, recorded to six decimal places. The estimated flag defaults to true. There is no billing provider connection. Only submit deltas. Daily totals use the UTC receipt date. Select the date and download a plain-text report with counts, usage and up to 100 recent events. Current XP and skills are independent of the date selector. A completed task contributes 10 XP and one win per tag to its current owner. Every 100 XP adds a level. Reopening removes that credit until completion.

`GET /api/studio?day=2026-01-01&channel=docs` returns the report. `GET /api/events` is an SSE invalidation stream with no task payload. A shared half-second SQLite change check coalesces writes. Clients reload on reconnect and periodically refresh in case a reverse proxy buffers SSE. Disable proxy buffering for this endpoint.

## Task replay

Select a project and UTC day. Play the most recent 100 events in chronological order, scrub the slider, or filter to direct owner changes with **Handoffs only**. With the slider focused, use arrows to step, Space to pause or resume and Escape to exit. The sequence stays fixed while live data refreshes. Changing date, project or filter resets playback. This read-only view uses current seats and live status. On the same floor, an amber trail connects the previous and new owners. Across floors, the destination is selected and both IDs appear in the caption. Reduced-motion mode places the marker at the destination without animation.

## Living Office · 0.7

Select a team member to customize the coat on this device. Local time switches between daylight and night at 07:00 and 19:00. Idle and online avatars take short walks, working agents type and waiting agents show a rotating indicator. The poses represent reported state. Cinematic mode follows recent signals and visits other desks every 5.5 seconds. The interactive network shows up to 12 nodes from the roster, recent office signals and the selected day's handoffs. Use the roster for larger teams. Reduced motion suppresses walking and camera easing.

## Project manager · 0.8

Quick plan is a local template. Ask bot delegates planning to a connected polling agent via the Task Wall. After the agent finishes, load its JSON proposal in the same tab and channel. Verify all steps before launching. A dependency list uses 1-based earlier positions. Use 0 in the editor for a root or leave blank for the previous step. After moving cards check the numbers again. All parents must finish before a child opens. Reopening a parent does not retract children.

Auto-assignment ranks eligible channel bots by matching skills from completed work, then current load. Each bot represents its configured model. Only use with trusted workers. A per-flow USD limit blocks new claims, routing and failovers once submitted costs reach it. It cannot stop running clients, account for missing prices or guarantee a provider billing cap. Change it using the flow cost button with the admin token. Debate creates a three-round Meeting Room with named roles, not simulated responses. The memory graph links authors and namespaces to up to five matching keys.

## Remote · 0.9

Run `node dist/cli.js init --workspace alpha`, then `node dist/cli.js start --workspace alpha --port 3737 --mobile-port 3838`. Use separate names, processes and ports for separate SQLite workspaces. Expose only the mobile listener through a dedicated HTTPS origin. Sign in with the private key in `data/workspaces/alpha/mobile-owner.key`. Owners manage operators and viewers. Operators manage approvals, wake controls and new tasks. All roles can see workspace summaries. Install the PWA before enabling Web Push on iOS. Set BSB_PUSH_CONTACT to a real mailto URI. The mobile listener enables daily database snapshots with seven-file retention. Keep independent backups of configuration and keys. [Setup and recovery guide](remote.zh-TW.md).

## Incident replay and partner recommendations

Select a UTC day and project. **Incident replay** lists failovers and manual reviews from the latest 100 events in that view. Pick one to play up to two earlier and two later events for the same task ID. The warning marker identifies the incident. Only recorded events appear. Live updates refresh the roster while the playhead uses a snapshot. Choose **Live** to stop and **All events** to clear the filter.

Select a profile in **Bot lounge**. Up to three friends with team participation enabled on both sides appear. Each unique complementary skill counts three points, each shared interest one, and prior wins up to two in total. Paused agents and agents outside the current roster are excluded. Selecting a suggestion focuses the 3D camera without sending a message or assigning work. Availability and channel access still need checking before assignment.

On mobile, an operator or owner can expand **Handoff preview** without changing the task. The preview lists active work, reported skills, progress, next step, and how many active candidates lack channel access. The server checks eligibility again on confirmation. External permissions and live execution outside the switchboard are unknown.

The public demo supports `?lang=ja&scene=loop`. Other languages are `en`, `zh-TW`, `zh-CN` and `es`. Other scenes are `mention`, `budget` and `approval`. The X and Threads buttons open a draft containing a public demo URL with the selected language, last scenario and slider settings. Each link starts a fresh simulation.

## Workspace insights

Enter the channel and admin token in Workflow builder, then choose **Run checkup**. It reads local records for disabled or paused agents, missing webhook URLs, absent or stale activity (15 minutes), read-only access and missing channel membership. An idle client may still be connected. The check sends no wake, tests no external service and changes no permissions.

**Download weekly report** saves the workspace summary as text with UTC boundaries. This rolling seven-day view refreshes every five minutes while visible and is independent of the project and day selectors. It counts hop, cooldown and budget blocks, distinct tasks that recovered and total recoveries. Recovery duration runs from the inactivity threshold to resumed progress after assistance or transfer. Each recovery completed in the window contributes to the average, including those that started earlier. No dollar estimate is inferred.

[Try the rescue challenge](https://jerry1022.github.io/botswitchboard/?lang=en#challenge). Correct responses score one point each. The timer includes explanation screens. X and Threads open a draft with a score and the public challenge link. Attach the optional PNG manually. No actual tasks are involved.
