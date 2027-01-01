# 1308 — The site's own search settings are changed in Main

**Epic:** S — Workspaces and changes · **Priority:** should · **Size:** S to M, by the option · **Release:** 0.119.0
**Depends on:** 1119

## Story

As someone who changes search settings in a workspace, I want the site to stay as it is until I publish, or to be told that what I change is live at once, so that nothing goes live that I thought was waiting.

## Context

*Settings → Search & sharing* has eight values on one screen with one *Save*. In a workspace, five wait for its publish: the site name, the title suffix, the sharing image, the page not found and the holding page. Three are saved to the site at once: *Let search engines list this site*, *Offer a list of pages to search engines* and *Instructions for search engines* (`robots.txt`). The screen says *Saved.* for all of them.

**It is as decided, not a slip.** `544` (2026-12-08): "Each site keeps its own e-mail …, sitemap, indexing and robots.txt", since a staging copy that search engines may not list must not make the live site so. `docs/workspaces.md`, `docs/seo.md` and `docs/remote-protocol.md` say that they are saved at once, whatever workspace is named. In the code it is `saveOwn` in `packages/server/src/seo.ts`, in every release since 0.96.0.

**What `1119` changed around it:** the screen is read only in Main. So the only place to change the three in the back office is a workspace, where they don't wait.

**Every setting saved in a workspace, by what it does:**

| Setting | In a workspace |
|---|---|
| Site name, title suffix, sharing image, page not found, holding page | Waits |
| **Listed by search engines, the sitemap, robots.txt** | **Saved to the site at once** |
| An extension's settings | Waits (`bundle-admin.ts`) |
| **An extension's secret settings** | **Saved to the site at once:** a secret is in no workspace and no file |
| Who may see a media folder or item | Waits (`media-library.ts`) |
| **Who may see a file that a member uploaded** | **Saved to the site at once:** it is in no change (`544`) |
| Words that mean the same in search, redirects added by hand, a type's search values | Waits |
| E-mail, counting of searches, webhooks, hostnames | Knows no workspace: the site's, saved at once |

`crombolo seo set` and the remote protocol save the three at once too, and their answer says that no workspace holds it.

## To be decided by the maintainer

Nothing is built before the answer. The story's name is that of option A.

- **A. They are the site's own, changed in Main (recommended).** In Main the screen lets these three be changed, and the other five stay read only. In a workspace the three are read only, and a save of one there is refused: it is a setting of the whole site, changed in Main. *For:* it keeps `544`, and treats them as e-mail and hostnames are. What a workspace holds and what a change brings to another site stay the same list. Small. It is also the maintainer's own rule (2026-12-31) that what belongs to the whole site isn't edited in a workspace. *Against:* one screen has two kinds of value, so it is drawn as two boxes, and a change of `robots.txt` can't wait for the work that needs it.
- **B. They wait in the workspace, and are never taken to another site.** *For:* everything on the screen does the same. *Against:* the first thing that a workspace holds and a change leaves behind, so every way out of a site has to leave them out and say so: a package, a push, a change sent or taken. A locked site needs a way of its own. The largest.
- **C. They wait in the workspace, and go wherever the change goes.** *Against:* the very thing `544` prevents. A staging copy's "don't list this site" would reach the live site.

The secrets and the members' uploads stay as they are under each option. Whether their screens say that they are live at once is part of the work.

## Acceptance criteria

- [ ] Nothing saved in a workspace from *Search & sharing* changes what the site serves before the publish, `/robots.txt` and `/sitemap.xml` included. A failing test first.
- [ ] The back office has a way to change the three, and says when they are live.
- [ ] `tests/writers-to-main.test.ts` holds each settings route that writes to the site from a workspace to the list above, and fails for one that isn't in it.
- [ ] `crombolo seo set` and the remote protocol do as the screen does.
- [ ] A change taken to another site leaves that site's three as they are.
- [ ] Tested on SQLite and Postgres. Release notes, `docs/seo.md` and `docs/workspaces.md`.
