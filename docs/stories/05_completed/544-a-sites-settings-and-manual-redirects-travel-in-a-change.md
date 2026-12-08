# 544 — A site's settings and manual redirects travel in a change

**Epic:** E — Cross-cutting · **Priority:** must · **Size:** L
**Depends on:** 543

## Story

As an editor on a site whose content is locked, I want its settings and the redirects people
add by hand to be changed on the site it takes content from, and to arrive in a change, so
that the locked site holds nothing of them that the other site doesn't.

## Context

A change carries pages, media, schema, components, styles, scripts, the dictionary, a
page's own earlier addresses (`redirects` on a node) and who may see media (`mediaAccess`).
It doesn't carry the site's settings:
- SEO;
- e-mail;
- each extension's settings;
- the site-wide media access settings;
- the redirects a person adds by hand.

A locked site (543) therefore either lets those be changed on it, where they exist nowhere
else, or can't have them changed at all.

## Decided (2026-12-08)

1. **What travels is content's settings:** SEO's site name, title suffix, default sharing
   image and page-not-found page; each extension's settings not declared secret; the media
   folder rules (public read, groups, members, new uploads, member types, size) and each
   media item's read and write policy; the redirects added by hand. **Each site keeps its
   own** e-mail (all of it: a stored key works only for the provider, address and access key
   id it was entered for), sitemap, indexing and robots.txt, every secret, and what the
   config or environment sets.
2. **They travel as files written from the database,** as the dictionary does
   (`content/dictionary.jsonl`): `settings/seo.json`, `settings/extensions/<id>.json`,
   `settings/media-access.json` and `content/redirects.jsonl`, one hand-made redirect per
   line. Only what was set in the back office is written: the config's defaults stay with
   each site. These files are capped at 16 MB, not 1 MB; a save past it is refused, saying
   so. Rejected: moving the settings into the site's own files.
3. **They are changed in a workspace, as the dictionary is (392).** A workspace holds its own
   copy of each file, reading Shared's until it first changes one, and its site renders
   with its own. They are listed with the workspace's other changes, merged and promoted
   with them. Where workspaces are not required they may be changed in Shared, recorded as a
   direct edit (`EDIT_WINDOW_MS`). Reverses "changed in Shared only".
4. **They merge by item,** as the dictionary does: each SEO field, extension setting, media
   folder rule, item policy and redirect. Items changed on one side each come through; one
   changed on both is a conflict, settled by choosing a side. Reverses "rejected: merged key
   by key".
5. **Applying the media file changes only the items it names.** Media made on the live site
   (by members or extensions, 546, 548) is never on the working copy, so its policies are
   left as they are. Rules naming members carry their keys as they are: where the live site
   holds no such member the grant matches nobody (with `members.source` set, 545, the keys
   are the live site's own).
6. **Secrets are set by the host.** A locked site takes secret extension settings only:
   bundle-manage's `PUT installed/{name}/settings` (and `crombolo extension settings
   --profile`) sets them, and any route refuses a save there that touches another setting,
   naming where it is changed. Applying a change never clears a secret.
7. **The first change levels the sites.** Nothing moves at upgrade: the files are taken as
   the site holds them, never recorded as a change made outside the back office (the trap
   551 describes). The content site's next change carries every settings file whole. On a
   locked site, a change whose settings items conflict is accepted whole, the change's side
   winning in every file, or sent back whole, carrying the locked site's side of each
   conflicting file. The release notes say so.
8. **An extension's settings** follow its version (story 462): they apply where that
   extension is installed at the version the change names, and otherwise wait or are
   refused as its items are, the refusal in the shape 550 gives (409, `refused`, each
   problem with its file).

## Shape

- **The settings people change in the back office,** and the redirects added by hand, travel
  in a change as files of their own. They are listed and diffed like files, so a merge
  preview shows them, and a conflict is raised on the item both sides changed.
- **On a locked site** they are refused like content (543), saying where they are changed:
  543 classes them `allowed`, marked as 544's, and this story turns them to `content`,
  but for an extension's secret settings.
- **Secrets stay out:** a setting holding a key or a password is not carried. Each site keeps
  its own, set there, by the host (decision 6) or by its environment.
- **Settings that are about the site itself** stay with it, not carried: its address, where
  it takes content from, the lock itself.

## Acceptance criteria

- [x] SEO, extension settings, media access settings and manual redirects changed in a
      workspace or on one site travel in a change, show in the merge preview, and apply on
      the other; e-mail, indexing and secrets stay on each site.
- [x] On a locked site they are refused, naming where they are changed.
- [x] A setting holding a secret is never carried, and is kept on each site.
- [x] The upgrade records no change made outside the back office for these files.
- [x] A conflict is raised on an item both sides changed, and on a locked site the first
      change after the upgrade is accepted or sent back whole where its settings differ.
- [x] A workspace changes its own copy, merged by item; a site's media that the file does
      not name keeps its policies.
- [x] A host sets an extension's secret settings on a locked site, and nothing else there.
- [x] `docs/configuration.md` says which settings travel and which stay. Check and tests are
      clean.

## Built

- **Files of keyed lines** (`keyed-lines.ts`), one JSON line per item, written from the rows:
  `settings/seo.jsonl` (site name, title suffix, default image, not-found page),
  `settings/extensions/<id>.jsonl` (every setting but a sealed one), `settings/media-access.jsonl`
  (`rule:<key>` and `item:<key>`; media a member uploaded is never in it) and
  `content/redirects.jsonl` (hand-made rules under their own keys). Each is a
  `DatabaseFileKind` (`database-files.ts`, `settings-files.ts`): written from Shared's rows,
  merged by item, applied touching only the items it names, after a merge's pages and media
  (`afterPages`). 16 MB at most (`DATABASE_FILE_LIMIT`).
- **Where a save goes** (`settings-edits.ts`): `settingsPlace` reads and writes the workspace's
  copy, else Shared's rows recorded as the person's edit; `recordSettingsEdit` wraps a store's
  own Shared save. Each settings route runs in `settingsScope` (`CromboloSettings` in the
  workspace operations; a locked site always Shared): search and sharing (`seo.ts`, and a
  workspace's site renders its own), extension settings (`bundle-admin.ts`), media access
  (`media-access.ts`, `media-library.ts`, `remote-media-library.ts`), redirects (the Management
  API's port and an extension's `redirects` capability, `bundles.ts`; a workspace's site renders
  its own, `adapters/documents.ts`). Media access and extension settings take effect at the merge.
- **The upgrade** lists the files quietly (`SETTINGS_LEVELLING`); the first edit or merge after
  carries them whole as `file-levelled` items, which a revert skips.
- **A locked site** refuses every carried setting with the lock's words and keeps taking its
  own (sitemap, indexing, robots.txt, secrets). A change whose settings differ from its own is
  the `settings-overwritten` finding (accepted, the change wins item by item) or is sent back
  carrying the site's files. A host sets secrets through bundle-manage's
  `PUT installed/{name}/settings` (`crombolo extension settings --profile`).
- **Extension settings** name the extension's version, and applying them marks a restart.
- Tests: `tests/settings-files.test.ts`, `settings-seo`, `settings-extensions`,
  `settings-media-access`, `settings-redirects`.
