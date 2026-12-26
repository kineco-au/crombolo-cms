# 857 — Looking after users does not let someone sign in as them

**Epic:** I — Hardening · **Priority:** must · **Size:** M · **Release:** 0.114.0
**Depends on:** —

## Story

As a site owner, I want someone who looks after users to be unable to take over the account of a person with more access than
they have, so that *Users* gives nobody a way to the rest.

## Context

Found on 2026-12-26 by reading the code, not tried. Someone with *Users* who is not an administrator may set or reset the password
of anyone who is neither an administrator nor a service account, and a reset shows them the new one. `mayActOn` in
`packages/server/src/adapters/users.ts` asks nothing about what that person may do. So someone with *Settings* and *Users* can
reset a developer's password, sign in as them, and have *Code*, which runs on the server.

Changing the e-mail address leads to the same place, as a reset link or an invitation is then sent to the new one. Two-factor does
not stop it where *Users* can reset that too.

What is sound already: groups are given only by those who own them (story `302`), an administrator's account is changed only by
an administrator, and linking a sign-in and a service account's secret are for administrators.

## Decisions

Taken by the maintainer, 2026-12-26:

- **Someone changes how a person signs in only if they already have everything that person has.** Otherwise an administrator
  does.

Taken as defaults, not asked:

- **How a person signs in** is their password, e-mail address, user name and two-factor, and sending their invitation again.
- **Everything that person has** is every area, permission, page exception, start node and language their groups give them.
- **Still allowed with *Users* alone:** seeing people, and changing their name and language, and disabling, enabling, unlocking and
  removing them. None of these lets anyone sign in as them.
- **Nothing new for a help desk.** A person resets their own password with *Forgot password*, and only they get the link. Where a
  site sends no e-mail, an administrator resets it.

## Acceptance criteria

- [ ] Setting or resetting a password, changing an e-mail address or user name, resetting two-factor and sending an invitation again
      are each refused to someone who lacks anything that person has, saying an administrator can do it.
- [ ] The same holds in the back office, from the command line, through the Management API, on a live site looked at from another
      copy, and in a users file being imported or an import being undone.
- [ ] Someone who has everything that person has may still do each, and an administrator may do all of it.
- [ ] The back office does not offer what would be refused.
- [ ] A client named as managing the site's users goes on as it does today.
- [ ] A refused attempt is in the audit log, naming who tried and whose account.
- [ ] A test for each route fails before the fix: someone with *Settings* and *Users* can't get into the account of someone with
      *Code*.
- [ ] No new command: `users reset-password`, `reset-2fa`, `update`, `invite` and `import` are refused by the same rule.
- [ ] `docs/permissions.md` says so, and the release notes have it under `### Security`, with what a help desk group loses.
