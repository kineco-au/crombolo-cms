# 1372 — An extension brings no user group or language

**Epic:** I — Hardening · **Priority:** must · **Size:** S · **Release:** 0.118.0
**Depends on:** —

## Story

As somebody who looks after a site, I want an extension I install to leave my user groups, languages and approval workflows alone, so that nobody's rights change, my default language stays and who approves is mine to say, without my saying so.

## Context

Found 2027-01-01 by trying each way an extension is installed. An extension's content may hold files under `schema/`, and an install synced them as the site's own:

- **A user group** (`schema/user-groups/`) was added, or took the place of the one here with the same alias, rights and all. One made under *Users* was changed too. `admin` can't be: the file is refused.
- **Languages** (`schema/languages.ts`) were added, and could change the default language.
- **An approval workflow** (`components/workflows/`) took effect in Main at once, with the approvers its author chose, and whether publishers may skip it. One over a type that a workflow here covers was refused.

The install said only *Its content was applied.* It was so from a file, by name, in the back office, by a site's host, in an upgrade that began to carry them, and over the remote. Where the site had a file of its own by that name with other text, all of the content was refused.

**Over the remote it was an access gap.** *Install code on this site* counts there as the administrator who grants an extension. So somebody with that right and no administrator could install an extension that named their own group, and had its rights at once. The rule that only an administrator signed in changes a group (`482`) was asked of a site's package and not of an extension's.

Removing the extension with its content took its files away and left the group's rights and the languages.

By the code it has been so since groups became files in 0.41.0, and over the remote since 0.45.0. It was run on this release before the change, on SQLite.

## Decisions

The maintainer, 2027-01-01: an extension brings no user group or language. They are left out and named, and the extension is installed all the same. Approval workflows go the same way: proposed the same day, and merged only once the maintainer agrees. `schema/schema.ts`, taken only where the site has none, stays as it was.

## Acceptance criteria

- [x] A user group or the languages in an extension are left out and named, by the check, from a file, by name, in the back office, over the remote, by a host, in an upgrade and imported from *Changes*; the rest of it comes (`tests/extension-leaves-groups.test.ts`)
- [x] A group here with the same alias, made under *Users* or from a file, and the default language stay as they were (the same)
- [x] An approval workflow is left out and named in the same ways, and the site's own stays as it was (the same)
- [x] The casing of the folder makes no difference (the same)
- [x] Somebody who is no administrator and installs over the remote has the rights they had (the same)
- [x] Whoever may not change a user group changes none by a package that has one, and nothing else of that package comes (the same)
- [x] An extension made in the back office with a workflow, its groups and a language can be made, downloaded and installed elsewhere, and names what is left out (`tests/bundle-schema-picks.test.ts`)
- [x] Member types are refused whatever the casing of their folder
- [x] The same tests pass on Postgres
- [x] A release note

## Implementation

- **Left out as the package is read** (`loadBundle`, `packages/transfer/src/load.ts`), once its hash is checked: `extensionLeavesOut` decides by the path, whatever its casing. What reads the package after that has none of them among its files, so each way in, and any later one, leaves them out. They are kept apart as `leftOut`, to be named.
- **The words** are `extensionLeftOutSaid` (`packages/server/src/extension-left-out.ts`): *Left out, as an extension brings no user group, language or approval workflow: the user group "Editors" (editors) and the language "Danish" (da-DK).* All the file holds are named, those the site has too. `extension check` answers them as `leftOut`; an install says them after *Its content was applied.*, a host's in the message of its job, and *Changes* beside what it did.
- **The second guard.** Who asked goes with an install as `mayChangeGroups`, the rule of `482`: an administrator signed in as themselves, never CI or an API client. Where it is no, content that would change a group is refused before anything is written. It was tried with the first guard taken out: the remote install was refused, and the person's group stayed.
- **The tests first.** Before the change, 15 of the 17 cases failed for what this story is about; one held, of an extension with neither, and one failed by a fault of its own. The workflows came after, and their cases failed first too.

**What an earlier install brought stays.** An upgrade doesn't take away a workflow, a group or a language that came with the version before. Removing the extension with its content takes away a workflow only where no later version was installed since (tried on the code before the change, on SQLite).

**Not changed:** a site's own package (`site apply`, `push`) moves groups and languages as it did.

**Commands.** `extension check` has one more field. **Operations** (`938`): installing an extension is no operation there, so no pair is added.
