# 916 — An extension reaches the Library

**Epic:** G — Trusting and extending bundles · **Priority:** could · **Size:** M · **Release:** 0.118.0
**Depends on:** 906, 1119

## Story

As someone writing an extension, I want it to read and change Library items where its site allows it, so that it can work with everything an editor does.

## Context

Found while building `906`, 2026-12-27. `API_PERMISSIONS` (`packages/server/src/bundle-api.ts`) lists no Library address, so an extension is refused there whatever it was granted, reading included, and one
that acts for the person signed in too. Pages, media and types can be reached.

Reading and changing are two permissions, as for every other area. An extension installed already gains nothing until its site grants it.

## Plan

**Today.** `API_PERMISSIONS` (`packages/server/src/bundle-api.ts`) names the addresses each permission opens, and none is the Library's. A request to an address no permission names is refused, for `user.delegate` too.

1. **Two permissions, `library.read` and `library.write`,** as every other area has (`docs/extension-threat-model.md`). They cover items, folders, their versions and the Library's bin, and
   are added to `API_PERMISSIONS`, `permissionsFor`, `SECTIONS` and `verbsOf` there, and to `BUNDLE_PERMISSIONS`, `AREA_WORDS` and `AREA_PERMISSIONS` in `packages/backoffice-host/src/bundle-permissions.ts`.
2. **An extension that acts for a person** (`user.delegate`) reaches any address some permission names. So naming the Library's would give it to every such extension at the upgrade, against the second criterion.
   For the Library, `delegated` also asks that the grant names `library.read` or `library.write`. `readPermissions` refuses an area declared beside `user.delegate`; the Library's two are let through.
3. **Changes are made in a workspace.** `1119` refuses one in Main, with the same words an extension gets for a page.

**Tests, failing first:** `tests/extension-delegate.test.ts`: an extension installed with `user.delegate` alone is refused the Library, before and after its site upgrades. Then `extension-permissions.test.ts` for each address, read and write,
`extension-workspace.test.ts`, and a person held to a folder and a language. SQLite and Postgres.

**What may break:** nothing an installed extension does. A new version that asks for the Library waits for the grant, as any other. An older site refuses the unknown permission at the install.

**Order:** after `1119`. No operation is added, only who may ask for them, so nothing joins the pairs and sequences of `938`. Size S to M.

## Acceptance criteria

- [ ] An extension that asks for it, and is granted it, reads Library items; changing them is granted apart.
- [ ] One installed before is refused as today until the site grants it, at an upgrade too.
- [ ] Acting for a person, it reaches what that person may, by their start folders, sections and languages; in a workspace too.
- [ ] The Marketplace, the install and `crombolo extension check` name the permission in plain words. No new command.
- [ ] `docs/extension-threat-model.md` and the extension guide say so, with tests on SQLite and Postgres and release notes.
