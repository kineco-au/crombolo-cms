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

- [x] Setting or resetting a password, changing an e-mail address or user name, resetting two-factor and sending an invitation again
      are each refused to someone who lacks anything that person has, saying an administrator can do it.
- [x] The same holds in the back office, from the command line, through the Management API, on a live site looked at from another
      copy, and in a users file being imported or an import being undone.
- [x] Someone who has everything that person has may still do each, and an administrator may do all of it.
- [x] The back office does not offer what would be refused.
- [x] A client named as managing the site's users goes on as it does today.
- [x] A refused attempt is in the audit log, naming who tried and whose account.
- [x] A test for each route fails before the fix: someone with *Settings* and *Users* can't get into the account of someone with
      *Code*.
- [x] No new command: `users reset-password`, `reset-2fa`, `update`, `invite` and `import` are refused by the same rule.
- [x] `docs/permissions.md` says so, and the release notes have it under `### Security`, with what a help desk group loses.

## Implementation

- **The comparison** is `coversAccess` in `packages/server/src/access-compared.ts`, on what someone is asking with, so a token or
  *View as* counts as what it is. Page permissions are compared at each start node and at every page either has an exception on.
  A page that is not on the site counts as one of its own.
- **Also compared,** as being in a group gives them: the groups someone may add people to, the workflow stages they approve, sensitive
  data, and permissions only an extension knows.
- **The check** is in the user ports (`packages/server/src/adapters/users.ts`), for `resetPassword`, `changePassword`,
  `resendInvite`, `update` where the e-mail address or user name differs, and `mayManage`, which two-factor asks. So every route has
  it. It answers `HasMoreAccess`.
- **A refusal is audited there** as `SignInChangeRefused`, after any transaction it was refused in is undone.
- **The back office** asks `users-managed?signIn=<key>`: *Change password*, *Configure 2FA* and *Resend invitation* are left out
  (`packages/backoffice-host/plugin/user-sign-in.js`). The e-mail address and user name are read only, in a details view of the
  plugin's shown in place of Umbraco's (`user-details-read-only.js`), as Umbraco has no way to make them so.

How the criteria hold where the words differ:

- **Importing a users file and undoing an import** were already an administrator's alone, so they are refused by that and not by the
  comparison, their tests passed before the fix, and those refusals are not in the audit log.
- **`users invite`** makes a new person and never sends an invitation again. It goes by who owns the group (story 302), as before.
- **Workspaces shared with a group** are not compared.
