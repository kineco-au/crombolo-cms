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

1. **They travel as files written from the database,** as the dictionary does
   (`content/dictionary.jsonl`): `settings/seo.json`, `settings/email.json`,
   `settings/extensions/<id>.json`, `settings/media-access.json`, and
   `content/redirects.jsonl`, one hand-made redirect per line. A change lists, diffs and
   conflicts on them as on any file, and applying one writes the database. Only what was set
   in the back office travels: the config's defaults stay with each site. Rejected: moving the
   settings into the site's own files, and sections of a change merged key by key.
2. **They are changed in Shared only.** Each save is recorded as a change by its author, as a
   direct edit is (`EDIT_WINDOW_MS`). A workspace shows them read-only, saying they are
   changed in Shared.
3. **Secrets are what is already sealed:** an extension setting declared `secret: true`, and
   the e-mail key (`sealSecret`). They are left out of the files, each site keeps its own,
   and applying a change never clears one.
4. **The first change levels the sites.** Nothing moves at upgrade. The content site's next
   change carries every settings file whole, as "Levelling a site first" (docs/changes.md)
   does; on the locked site one that differs is a conflict like any file's, shown in the
   merge preview with both sides. After that they stay in step. The release notes say so.
5. **An extension's settings** follow its version (story 462): they apply where that
   extension is installed at the version the change names, and otherwise wait or are
   refused as its items are.

## Shape

- **The settings people change in the back office,** and the redirects added by hand, travel
  in a change as sections of their own. They are listed and diffed like files, so a merge
  preview shows them, and a conflict on one is raised as on a file.
- **On a locked site** they are refused like content (543), saying where they are changed:
  543 classes them `allowed`, marked as 544's, and this story turns them to `content`.
- **Secrets stay out:** a setting holding a key or a password is not carried. Each site keeps
  its own, set there or by its environment, and the setting's page says so.
- **Settings that are about the site itself** stay with it, not carried: its address, where
  it takes content from, the lock itself.

## Acceptance criteria

- [ ] SEO, e-mail, extension settings, media access settings and manual redirects changed on
      one site travel in a change, show in the merge preview, and apply on the other.
- [ ] On a locked site they are refused, naming where they are changed.
- [ ] A setting holding a secret is never carried, and is kept on each site.
- [ ] A conflict on a setting is raised as on a file, and the first change after the upgrade
      shows each settings file that differs as one.
- [ ] A workspace shows the settings and redirects read-only.
- [ ] `docs/configuration.md` says which settings travel and which stay. Check and tests are
      clean.
