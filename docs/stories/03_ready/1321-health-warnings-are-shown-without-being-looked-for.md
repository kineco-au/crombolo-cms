# 1321 — Health warnings are shown in the back office without being looked for

**Epic:** C — The backoffice, end to end · **Priority:** should · **Size:** M · **Release:** 0.119.0
**Depends on:** 1285

## Story

As an administrator, I want to be shown when something about the site needs putting right, so that I find out before it stops the site or an editor's work, and not when I happen to run a check.

## Context

Asked for by the maintainer, 2027-01-01, after `1285` gave `crombolo health` a warning for a type file that would stop the next start.

**In the code today,** by reading:

- The checks are in one place (`packages/server/src/adapters/health.ts`), in seven groups. `crombolo health` and *Settings › Health Check* both run them.
- *Health Check* is a screen somebody opens, and then runs a group at a time. Nothing else in the back office says that a check found anything.
- A result is a success, information, a warning or an error. Each has its sentence, and nothing says which screen puts it right.
- Some checks are not cheap: one reads the blocks of every page and Library item, another asks each server, another writes and reads a media file. They can't all run each time a page of the back office opens.
- `/health`, which a host probes, runs none of them, and that stays so.

## Plan

Provisional until the board is approved.

1. **The site runs the checks by itself:** after a start, then once an hour, by one server for all, as a job. What they found and when is kept in the database. Running them on the screen or with `crombolo health` brings it up to date.
2. **Shown to** people with the Settings section, as *Health Check* is (to be confirmed for Home, below). Nobody else is told, as a sentence may name a page or a file they may not open.
3. **Where,** decided by the maintainer, 2027-01-01: "Show health warnings in settings but with a warnings section on the dashboard page when users log in so serious problems are immediately visible".
   - **Home,** the page the back office opens on (`overview-dashboard.js`), has a *Warnings* section at its top, above *Recent content*: each serious problem in its own sentence, then a line with how many others there are, which opens *Settings*. It isn't there when nothing is wrong.
   - **Settings** has a count beside its name, and the whole list at its top, the serious ones first.
   - **Serious** is what has stopped something, or will stop the site: every error, and the warnings that say of themselves that they will, such as a type file that would stop the next start (`1285`). The check says which it is, in one place, so Home, *Settings* and `crombolo health` agree.
4. **Put away:** a warning can be hidden for everybody until what it says changes, with who hid it and when, and shown again. An error can't be hidden.
5. **A way to it:** a result that has a screen of its own carries a link there.

## To decide

1. Who sees the section on Home. Recommended: people with the Settings section, as for the rest. An editor can't put these right, and a sentence may name a page or a file they may not open.
2. Whether a warning can be put away, and by whom. Recommended: by anybody with Settings, for everybody.
3. Whether an e-mail or a webhook tells of a new error. Recommended: not here. `885` has Slack, and a webhook can be a story of its own.

## Acceptance criteria

- [ ] The decisions above are recorded here, and a design board is approved before the screen is built.
- [ ] A warning or an error that a check finds is shown to somebody with the Settings section without their running anything, within an hour, and goes by itself once it is put right and checked again.
- [ ] A serious problem is on Home as somebody signs in, with the way to what puts it right where there is one. With nothing wrong, Home is as it was.
- [ ] Somebody without the Settings section is shown nothing of it, and no answer to them holds its words or its count.
- [ ] The sentences are those of *Health Check* and `crombolo health`, from the same place.
- [ ] With several servers the checks run once, not once a server, and what each server says of itself is still there.
- [ ] No check runs because a screen opens, other than *Health Check* itself. What the hourly run costs on the large site of `945` is measured and written here.
- [ ] `/health` is as it was: no host restarts a site because of a warning.
- [ ] A check that fails to run is itself shown, and stops no other.
- [ ] The count and the list are read out by a screen reader, and pass the accessibility sweep in Light, Dark and High contrast.
- [ ] `crombolo health` says when the site last ran the checks itself. If a warning can be put away, a `crombolo` command does that and shows it again, here and on a hosted site.
- [ ] Nothing joins the pairs and sequences of `938`: no operation on content is added.
- [ ] Tests on SQLite and Postgres, `docs/operations.md` and the release notes.
