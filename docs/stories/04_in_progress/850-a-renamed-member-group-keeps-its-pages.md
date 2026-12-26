# 850 — A renamed member group keeps the pages it opens

**Epic:** I — Hardening · **Priority:** must · **Size:** S · **Release:** 0.115.0
**Depends on:** —

## Story

As someone who looks after a site's members, I want to rename a member group without changing who can see what, so that
nobody is locked out, or let in, by a new name.

## Context

Found 2026-12-26, by reading. A page's access and a media item's name the member groups they open to
(`public_access_rule.rule_value`, and `member_group` for media). `rename` in `adapters/member-groups.ts` changes the
group's own name and nothing else, so its members are locked out of what it opened, without a word. A new group given the
old name opens it all.

## Acceptance criteria

- [ ] A test shows it first: a member of a renamed group is refused a page the group opened.
- [ ] Renaming a group changes its name wherever access names it, in the same transaction: pages and media, in Main and in
      every open workspace.
- [ ] Its members see what they saw before, at once, on every server. Nothing a visitor may not see is served from a cache.
- [ ] A new group given the old name opens nothing.
- [ ] A name another group has is refused, as now, and changes nothing.
- [ ] A site whose members another site holds follows a rename there, or the story says why it can't.
- [ ] Anything else that keeps a group by its name is found and listed here, and follows too: forms, segments, workflows,
      settings and the site's files.
- [ ] `crombolo health`, or the like, names a page or media item whose access names a group that isn't there, which is what
      an earlier rename left.
- [ ] No new command: `crombolo members groups rename` is story `166`'s.
- [ ] Tests on SQLite and Postgres, and release notes that say how to find what an earlier rename left.
