---
name: dev-progress-tracker
description: Maintains a single-file development progress record (PROGRESS.md) tracking completed stages, the currently active stage, pending stages, decisions made, and known issues across working sessions. Use when starting a multi-stage implementation, resuming development in a new session, completing or approving a stage, logging key decisions or bugs, or when the user asks to check or update project progress.
---

# Development Progress Tracker

Maintain a single, lightweight Markdown file (`PROGRESS.md` at the workspace root) that records implementation progress across working sessions. Keeping all state in one predictable file lets any new session resume immediately without relying on prior chat history.

## When to Use

- Starting a new multi-stage feature, refactor, or project
- Resuming development at the start of a new working session
- Finishing a stage and waiting for user approval before advancing
- Logging an architectural, design, or tooling decision
- Recording or resolving a known issue or blocker
- Checking what is done, active, or queued next

## Progress File Location

Use `PROGRESS.md` in the workspace root by default. If the user specifies a different path or filename, use that path consistently and never create duplicate or per-session progress files.

## Workflow

### 1. Session Start (Resume Context)

1. Check whether `PROGRESS.md` exists in the workspace root.
2. If it exists, read it before making code changes so you align with the currently active stage, past decisions, and open issues.
3. If it does not exist and multi-stage development is starting, initialize `PROGRESS.md` using the template below after confirming the planned stages with the user.

### 2. During an Active Stage

1. Work only within the scope of the **Currently Active Stage**.
2. Keep track of any significant decisions made and any issues or blockers encountered.
3. Do not mark the stage as completed until the user reviews and approves it.

### 3. After Stage Approval (Update Record)

Update `PROGRESS.md` in place immediately after the user approves a stage:

1. Move the approved stage from **Currently Active Stage** to **Completed Stages** with the date (`YYYY-MM-DD`) and a one-line summary of what was delivered.
2. Promote the next item from **Pending Stages** into **Currently Active Stage** (or set it to `None` if all stages are complete) and include a brief objective and next concrete step so a new session can pick it up cold.
3. Append any new entries to **Decisions Made** with brief rationale so future sessions do not revisit settled choices.
4. Add newly discovered bugs, limitations, or workarounds to **Known Issues**, and mark resolved items as resolved (or remove them if no longer relevant).
5. Update the `Last Updated` date at the top of the file.

## Template

```markdown
# Development Progress

**Last Updated:** YYYY-MM-DD

## Currently Active Stage

- **Stage N: <Stage Name>**
  - **Goal:** <Short description of what this stage accomplishes>
  - **Next Step:** <Exact action to take when resuming>

## Completed Stages

- **Stage 1: <Stage Name>** (YYYY-MM-DD) - <Brief summary of outcome>

## Pending Stages

1. **Stage N+1: <Stage Name>** - <Short scope>
2. **Stage N+2: <Stage Name>** - <Short scope>

## Decisions Made

- **YYYY-MM-DD - <Decision Title>:** <What was decided and why>

## Known Issues

- **[Open] <Issue Title>:** <Impact, affected area, and workaround if any>
```

## Verification

After updating `PROGRESS.md`, verify that:

- Only one progress file exists for the project.
- Exactly one stage (or `None`) is listed under **Currently Active Stage**.
- No stage appears in more than one status section.
- The **Next Step** under **Currently Active Stage** is specific enough for a fresh session to act on without extra context.

## Gotchas

- **Updating before approval:** Never move a stage to Completed Stages just because code is written. Wait for explicit user approval so the record stays authoritative.
- **Splitting files:** Avoid creating `PROGRESS_v2.md`, `SESSION_LOG.md`, or per-stage files. Keeping everything in one file is the whole point of this workflow.
- **Over-documenting:** Keep entries to 1-2 lines each. Long changelogs make the file noisy and burn context tokens on session start.
- **Erasing decision context:** Keep past entries under Decisions Made rather than overwriting them, so later sessions understand why the codebase looks the way it does.