# 916 — An extension reaches the Library

**Epic:** G — Trusting and extending bundles · **Priority:** could · **Size:** M · **Release:** 0.119.0
**Depends on:** 906, 1119

## Story

As someone writing an extension, I want it to read and change Library items where its site allows it, so that it can work with everything an editor does.

## Context

Found while building `906`, 2026-12-27. Read again in the 0.118.0 code, 2026-12-31, and nothing run. It is still so.

- **`API_PERMISSIONS`** (`packages/server/src/bundle-api.ts`) names the addresses each permission opens, and none is the Library's. A request to an address no permission names is refused, for reading too, and for an extension that acts for the person signed in (`user.delegate`).
- **The Library's addresses** are `element`, `element/folder`, `element-version`, `item/element`, `tree/element` and `recycle-bin/element`. Its own rights are in `ElementPermissions` (`packages/core/src/permissions.ts`), and its section is *Library*.
- **The consent text says more than is so.** For `user.delegate` it says that the extension can do anything here that the person using it can do (`packages/backoffice-host/src/bundle-permissions.ts`). It can't open the Library.

Pages, media and types can be reached. Reading and changing are two permissions, as for every other area.

## What it waits for

`906` is done. `1119` comes first: after it an extension's change to a Library item is made in a workspace, and one in Main is refused with the words it gets for a page. Steps 1 to 3 are firm. Step 4 waits for `1119`.

## To decide

**How an extension that acts for a person gets the Library.** Naming the Library's addresses would give them at the upgrade to every extension that has `user.delegate`.

| | Means | For | Against |
|---|---|---|---|
| **A, it asks for the Library by name** | An extension with `user.delegate` alone is refused as today. A new version names `library.read` or `library.write` beside it, and the site grants that. The consent text says "except the Library" where it isn't named | Nothing installed gains anything unasked, as the story has it | The one area that is named beside `user.delegate`. The text gets longer |
| **B, it comes with `user.delegate`** | At the upgrade every such extension reaches the Library as the person can | One rule for every area, and the consent text becomes true as it stands | What an installed extension reaches grows without a new grant |

I recommend A.

## Plan

Provisional: written for the recommended options above; it is settled with the maintainer once 0.118.0 is finished.

1. **Tests first.** `tests/extension-delegate.test.ts`: an extension installed with `user.delegate` alone is refused the Library, before and after its site upgrades. `tests/extension-permissions.test.ts`: each address, read and write, with neither, one or both permissions.
2. **The two permissions,** `library.read` and `library.write`, in `API_PERMISSIONS`, `permissionsFor`, `SECTIONS`, `sectionOfPermission` and `verbsOf` (`bundle-api.ts`), and in `BUNDLE_PERMISSIONS`, `AREA_WORDS` and `AREA_PERMISSIONS` (`bundle-permissions.ts`). They cover items, folders, versions and the Library's recycle bin.
3. **Acting for a person.** Whether the request may go on is a function of the grant and the area, exported and tried with a table: `delegated` in `createBundleApi` asks it, and for the Library it wants one of the two named. `readPermissions`, which refuses an area named beside `user.delegate`, lets the Library's two through. The consent text says "except the Library" where neither is named.
4. **Read `extensionPrincipal` and the workspace header again once `1119` is in,** then `tests/extension-workspace.test.ts`: a Library item changed in the person's workspace, and refused in Main.
5. **The docs:** `docs/extension-threat-model.md`, the extension guide, `bun run generate`.

**What is risky.** An address that slips through under another area's name. A test goes through the Management API's list of routes and fails for a Library route with no permission.

**What may break.** Nothing an installed extension does. An older site refuses the unknown permission at the install, in words.

## Acceptance criteria

- [ ] An extension that asks for it, and is granted it, reads Library items; changing them is granted apart.
- [ ] One installed before is refused as today until the site grants it, at an upgrade too, with `user.delegate` or without.
- [ ] Acting for a person, it reaches what that person may, by their start folders, sections and languages; in a workspace too.
- [ ] A change it makes is in a workspace, and one in Main is refused in words.
- [ ] The Marketplace, the install and `crombolo extension check` name the permission in plain words, and what they say of `user.delegate` is true. No new command: these show and grant it.
- [ ] A test fails for a route of the Library that no permission names.
- [ ] Tested on SQLite and Postgres. There is no migration.
- [ ] No operation is added, only who may ask for one, so nothing joins the pairs and sequences of `938`.
- [ ] `docs/extension-threat-model.md`, the extension guide and the release notes say so.

## Size

S to M. No new screen, so no design board: the consent list gets two lines of the kind it has.
