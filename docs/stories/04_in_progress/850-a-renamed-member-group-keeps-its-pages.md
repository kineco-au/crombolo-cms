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

- [x] A test shows it first: a member of a renamed group is refused a page the group opened.
- [x] Renaming a group changes its name wherever access names it, in the same transaction: pages and media, in Main and in
      every open workspace.
- [x] Its members see what they saw before, at once, on every server. Nothing a visitor may not see is served from a cache.
- [x] A new group given the old name opens nothing.
- [x] A name another group has is refused, as now, and changes nothing.
- [x] A site whose members another site holds follows a rename there, or the story says why it can't.
- [x] Anything else that keeps a group by its name is found and listed here, and follows too: forms, segments, workflows,
      settings and the site's files.
- [x] `crombolo health`, or the like, names a page or media item whose access names a group that isn't there, which is what
      an earlier rename left.
- [x] No new command: `crombolo members groups rename` is story `166`'s.
- [ ] Tests on SQLite and Postgres, and release notes that say how to find what an earlier rename left.

## Implementation

- **One function**, `renameGroup` (`packages/server/src/member-group-names.ts`), renames a group and all that names it in one
  transaction inside the content tree's lock. The back office, the API, a members file, and a site following its live site use
  it; story `166`'s command should too. No migration.
- **It is nobody's edit:** no history entry, no change recorded, no outside change to the site's files, and no scheduled
  workspace asks about it. What an approval, a schedule, a mark or a conflict's answer was given for is rewritten with the rule,
  so none lapses. One that had lapsed already stays so.
- **Names** are trimmed at the rename and matched in any case, except where another group has that name in another case. A
  rename of case alone is one. A name another group has in any case is refused. Two entries of one rule that become the same group
  are joined, with the rights of both.
- **Caches:** the server that renames drops its pages, and tells the others as a change to a page's access does.
- **Members held by another site** (story `444`): a rename from here is followed in both sites' rules. One made there is
  followed here when its groups are next listed, compared by key with the names listed before. A live site before 0.115.0 leaves
  its own rules, so the warning stays for it, and for no other.
- **Health** has *Member groups*, in *Content*.

What keeps a group by its name, and what a rename does with it:

| Where | A rename |
| --- | --- |
| A page's access, in Main and in each open workspace, with the rule the workspace began from | follows |
| A media item's access, in Main, in each open workspace's `settings/media-access.jsonl` and in the site's list of its files | follows |
| What an approval, a schedule, a release, a mark or a conflict's answer was given for | follows |
| Changes recorded here, so that undoing or sending one uses the new name | follows |
| A sign-in service's groups, as changed in the back office | follows |
| A tester's own copy of a member | follows |
| A members file imported with `--update` | renames the group and all of the above |
| The site's files: templates that read `member.roles`, routes for a group, and in the config `members.groups`, `memberIdentityProviders` and `CROMBOLO_MEMBER_REGISTRATION_GROUPS` | not rewritten, as code can't be safely. Health names routes and config. A template can't be checked: the docs say so |
| Changes and workspaces another site sent, and files exported before | kept as they came. An import says when a rule names a group that doesn't exist (`access-group-missing`) |
| The audit log and a page's history | kept, as what was said then |
| Forms, workflows, extension grants, segments, shop | none names a member group; workflows and grants name user groups |
| Preview's member, a member group picker, a media item's grants to members | by key, so nothing to do |

Known gaps:

- A group made with a name an earlier rename left opens what still names it, until its access is set again. Health lists it first.
- `members.groups` naming a group that doesn't exist no longer stops the site's start (the maintainer, 2026-12-26). The log and health
  say so as an error, and the site's code can't add members to that group.
- A group renamed on the live site before this site ever listed its groups is not followed: health names what it left.
- A server before 0.115.0 beside this one still renames only the group.
- `tests/browser/members-elsewhere.browser.ts` changed and has not been run.
