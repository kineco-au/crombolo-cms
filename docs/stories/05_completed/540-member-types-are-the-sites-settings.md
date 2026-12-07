# 540 — Member types are the site's settings, not a workspace's

**Epic:** D — Members and identity · **Priority:** should · **Size:** L
**Depends on:** —

## Story

As someone running a site, I want member types kept with the site's other settings and
changed only in Shared, so that a workspace never holds a member type whose members it
cannot touch.

## Context

Members, member groups and users are never in a workspace: "They are the site's"
(`docs/workspaces.md`). Member types are the one part of that model a workspace can change
today (story `376`), so a workspace can edit a type whose members it cannot see. Its preview
signs members in against Shared's members and their types either way.

Member types are also a separate island. A member type composes only other member types
(`validate.ts` keeps compositions within a kind), and no page type, block type or
composition depends on one. The one reference from the rest is a data type's config, a
member picker naming the member types it allows.

Story `527` moved data, media and member types into `components/` to make them code: changed
only with Code, kept from change where the code is locked, and carried by "Install code".
For member types this story undoes that. They go to `schema/member-types/`, beside
`user-groups/`, and are changed with Structure, as the rest of `schema/` is.

## Decided when planning (2026-12-08)

- **The files move to `schema/member-types/`,** each `<alias>.type.ts` as now, folders kept.
  `components/member-types/` is no longer read.
- **The screen moves to Settings:** a "Member types" card in the Access group of the
  Settings page, beside "Users and groups", and the editor beside it. Content › Components
  loses its Member types row (stories `525`, `532`).
- **Changed with Structure,** as the rest of `schema/`. No Code is asked for, and the code
  lock no longer keeps them from change. They leave "Install code" and are carried with
  the site's settings: the schema export and a bundle's settings section.
- **Never in a workspace.** A workspace's copy and its rows leave them out, and a workspace
  reads Shared's: for a data type naming one, for its checks, and for its merge. A member
  type cannot be saved or deleted with the workspace header, and the editor says it is
  changed in Shared.
- **Open workspaces at the upgrade: refused, named.** `crombolo upgrade definitions`, which
  makes the move as it made 0.94's (story `521`), stops before anything moves when an open
  workspace changed a member type (made, edited or deleted one in its copy), and names each.
  Its owner merges or discards it, then runs the command again; `--discard <name>` goes on
  without it, as for a workspace it cannot convert (story `529`).
- **Changes and bundles.** A change no longer carries a member type: the change format moves
  on, and an older change carrying one is refused, naming the release. A bundle carries them
  in its settings section; an older bundle's member types are read from their old place.

## Acceptance criteria

- [x] Member types are read from `schema/member-types/`, any depth, and written there by
      every writer (the editor, `crombolo types`, `site-files`, the converter, a bundle).
      A `.type.ts` member type left in `components/member-types/` is refused at start, with
      the command that moves it.
- [x] `crombolo upgrade definitions` moves a site's member types, its imports followed, and
      refuses, naming them, while an open workspace has changed one; `--discard` goes on
      without it.
- [x] Settings shows a Member types card under Access, opening the tree and the editor; the
      Components tree has no Member types row.
- [x] A member type save or delete needs Structure, not Code, and is not refused where the
      code is locked.
- [x] A workspace's copy and rows hold no member type. A member type write with the
      workspace header is refused, saying it is changed in Shared. A data type in a
      workspace that names a member type is checked against Shared's.
- [x] The workspace checks for member types go: a merge removing one, a Shared delete of
      one a workspace changed, the same one made in two workspaces. Deleting a member type
      members are made of is still refused.
- [x] A change carrying a member type is refused, naming the release; a bundle carries them
      in its settings section, and an older bundle's are read from `components/`.
- [x] Docs: `schema-as-code.md`, `workspaces.md` ("Never"), `members.md` if it names the
      folder, release notes with the upgrade note (run `crombolo upgrade definitions`).
- [x] Check and tests are clean.

## Implementation

- **Where:** `MEMBER_TYPES_DIR` left `DEFINITION_DIRS`; `findDefinitions` reads
  `schema/member-types/` deep, and a file in `components/member-types/` is a problem naming
  `crombolo upgrade definitions` (`MEMBER_TYPES_MESSAGE`, `@crombolo/core`). `definitionPath`,
  `schemaPathOf` and `isMemberTypeKey` (`definition-tree.ts`) follow.
- **The move:** `upgrade-layout.ts` moves `components/member-types/` to `schema/member-types/`,
  and a 0.93 file's `folder:` line into its folder. `moveWorkspaceFiles` drops a workspace's
  unchanged copies and refuses, naming it, one that changed any; `convertWorkspace` does the
  same for a workspace converted from TOML. `leftBehind` finds a workspace still holding
  `components/member-types/`.
- **Workspaces:** `sharedCopied` copies none; `withSharedMemberTypes` lays Shared's in
  wherever a workspace's definitions are opened, and nothing a workspace writes keeps one.
  The content-type port uses Shared's view for kind `member` and refuses a save or delete
  with the workspace header (409); the workspace sync skips the kind; the tree refuses a
  move or folder of them in a workspace.
- **Rights:** `member-type` writes need Structure (or Settings or Members to read), not Code;
  `codeLockedRefusal` skips member types.
- **Back office:** `Crombolo.Dashboard.MemberTypes` in Settings (Access) is the row element
  with `meta.open`; the Components row is gone, and the editor opens in Settings
  (`DEFINITION_ROWS.member.editor`).
- **Changes and bundles:** `changeFileProblem` refuses both places (`MEMBER_TYPE_PLACE`,
  which names no release number, the next one not being fixed when this was written);
  `carriedSections` reads an older bundle's member types as its settings section; an
  extension carrying any is refused (`transfer/load.ts`).
- **Left as they are:** the workspace merge checks that named member types cannot fire now,
  as no workspace holds one.
- **Tests:** `tests/member-types-settings.test.ts`.

## Out of scope

- Member groups as files (story `162`), which would sit beside them.
- Media and data types, which stay code in `components/`.
