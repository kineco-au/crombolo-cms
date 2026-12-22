# 732 — A workspace started from another site's Main in one command

**Epic:** S — Workspaces and changes · **Priority:** could · **Size:** S
**Depends on:** 729, 730, 731

## Story

As a developer starting a piece of work on my local site, I want one command that brings my site
level with the shared site's Main and opens a workspace that will push there, so that I start from
what the team has.

## Context

Asked for by another session, 2026-12-22. Today it is two commands: `crombolo workspace pull --from
<site>`, which brings what was merged there that this site lacks, then `crombolo workspace open`.
Nothing records where the new workspace's push should go. Story `731` makes the first step bring
only what is new; story `730` gives a workspace a link to record.

## Decisions

Taken 2026-12-22, each asked on its own:

1. **The command:** `crombolo workspace open <name> --from <site>`.
2. **Its partner is made at once:** opening also makes an empty workspace of the same name on that
   site, linked to it (story `730`). A name an open workspace has there refuses the whole command
   (story `729`), and so does a lack of the right to stage changes there: nothing is brought and
   nothing opened on either side.

## Acceptance criteria

- [ ] `crombolo workspace open <name> --from <site>` brings this site level with that site's Main,
      opens a new workspace, and makes its linked partner there under the same name.
- [ ] A name taken there, or no right to stage there, refuses before anything is brought.
- [ ] A conflict while bringing the site level stops it: no workspace is opened, and the answer
      names the workspace holding the conflict, as `workspace pull` does.
- [ ] `crombolo workspace push <name>` with no `--to` then sends it to the recorded site; `--to`
      still names another.
- [ ] Without `--yes` it says what would be brought and opens nothing.
- [ ] Tests on SQLite and Postgres between two real sites.
- [ ] `docs/workspaces.md`, the CLI reference and the release notes.
