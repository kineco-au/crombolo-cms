# 869 — People are mentioned by a handle

**Epic:** C — The backoffice, end to end · **Priority:** should · **Size:** M · **Release:** to be decided
**Depends on:** —

## Story

As someone commenting on a page or a workspace, I want to mention people by a short handle, so that it is quick to write and always
the right person.

## Context

Asked for by the maintainer, 2026-12-26.

Mentions exist since `583`: typing *@* in a comment offers the people who may open the item, by name, and whoever is picked is told
in the Inbox, and by e-mail if they ask for it. What a handle adds:

- The name is written out in full, *@Ada Lovelace*, and only a name picked from the list counts. Typed by hand it tells nobody.
- Two people with the same name look the same, in the list and in the comment.
- The list looks for one word, so a surname after a space finds nobody.
- The command line takes people apart from the text, with `--mention`.

Nobody has a handle today: an account has a name, a sign-in name, often an e-mail address, and an e-mail address.

## To decide when planned

- **Who chooses a handle:** made from the name and changed by the person, or set by whoever manages users.
- **What a comment shows:** the handle, or the person's name.
- **Whether a handle typed by hand counts,** in the back office and in `--text` on the command line.
- **Whether a whole group can be mentioned.**

## Acceptance criteria

- [ ] Every account has a handle, unique on the site whatever its case; those there today are given one as the site is upgraded.
- [ ] *@* offers people by handle and by any part of their name, each with their name and handle.
- [ ] Only someone who may open the item can be mentioned, as now.
- [ ] A handle changed later leaves earlier mentions with the right person, and another person's handle never takes them over.
- [ ] Comments from before are shown, and edited, as they were.
- [ ] Users and invitations carry the handle: the Users screens, the users file, and the remote protocol.
- [ ] `crombolo users new`, `update`, `show` and `list` take and give it, and `--mention` takes one, here and with `--profile`.
- [ ] The docs say so, with tests on SQLite and Postgres and release notes.
