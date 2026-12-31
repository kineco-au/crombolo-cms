# 1241 — Public files are changed in the back office

**Epic:** S — Workspaces and changes · **Priority:** could · **Size:** M · **Release:** 0.119.0
**Depends on:** 1221

## Story

As someone who looks after a site's design, I want to add, replace and remove its public files in a workspace from the back office, so that a new logo or font goes live with the stylesheet that uses it, without the command line.

## Context

Decided by the maintainer, 2026-12-31, while `1221` was planned: in 0.118.0 public files are changed by the command line, imports and deploys, and a screen follows in 0.119.0.

Read in the 0.118.0 code and docs, 2026-12-31, and nothing run: `packages/server/src/site-public.ts`, `docs/rendering.md`, "Public files", the plan of `1221`, and `packages/backoffice-host/plugin/shared-code.js`. `1221` isn't built.

**This changes an earlier decision.** `284` kept `public/` for developers, and the back office doesn't edit it. Stylesheets and scripts are changed there already, by the same people: they are in *Shared code*, with components. `1221` asks for *Code* to publish a public file, as for those.

**What `1221` leaves to build on:** a workspace that holds public files by path, sha and size; their bytes kept until nothing names them; a conflict settled by the whole file; the size, and the picture where it is one, among a workspace's changes; the workspace's own address serving its files over Main's; and commands that add, replace and remove one.

**What the server knows already** about a name (`site-public.ts`):

- An address of the CMS's own never answers (`isReservedPublicPath`).
- A name that starts with a dot is not served, but under `.well-known/`.
- `publicClashes` finds a file at a reserved address, one that takes a route's address, and one that replaces `robots.txt` or `sitemap.xml`. `crombolo components check` names them.
- A file that hides a page is only logged as the server starts.

**What the folder is for:** fonts, logos and icons used in templates, verification files, files built elsewhere, and files whose links must keep working after a move. What editors upload is media, and a file of theirs with an address of its own is a File in the content tree (`450`). The screen mustn't become a second media library.

## What it waits for

`1221`, for all of it. Only the design board and the decisions can be done before. What `1221` names its commands and how it takes the bytes settle steps 2 and 3.

## To decide

**1. Where it is.**

| | Means | For | Against |
|---|---|---|---|
| **A, in *Shared code*, beside *Stylesheets* and *Scripts*** | A fourth tree there, *Public files* | Where the people who may change it work already. Editors who look for media don't meet it | A logo isn't code to everyone |
| **B, a row of its own beside *Shared code*** | Seen at once | Easier to find | One more row, for something changed seldom |
| **C, in *Media*** | A folder there | Where people look for pictures | Mixes two kinds that behave differently. It is what the story warns of |

I recommend A.

**2. Whether a text file is edited there.**

| | Means | For | Against |
|---|---|---|---|
| **A, replaced only** | Every file is treated alike: download, change, put back | Simple, and right for built files | A one-line verification file has to be made on a computer |
| **B, text files open in the code editor** | As stylesheets do | Handy for `robots.txt` and the like | Invites work on built files that the next build overwrites |

I recommend A.

**3. What happens with a name that clashes.**

| | Means | For | Against |
|---|---|---|---|
| **A, refused where it could never answer; said where it takes another's place** | A reserved address or a name that isn't served is refused. One that takes a page's, a route's or a generated file's address is asked about first | Nobody adds a file that does nothing, and replacing `robots.txt` on purpose works | Two behaviours |
| **B, always refused** | None of them can be added here | One rule | `robots.txt` in `public/` is a use the docs name |
| **C, only said** | Every one is taken, with a line that says so | Never in the way | A file that never answers looks as if it were live |

I recommend A.

## Plan

Provisional: written for the recommended options above; it is settled with the maintainer once 0.118.0 is finished.

1. **The design board.**
2. **Read what `1221` built:** its area in `workspace-schema.ts`, its commands and its route for bytes.
3. **What a name may be** is a function of the path, the back office's address, the site's routes and its pages: taken, asked about, or refused, with why. In `site-public.ts`, tried with a table; `components check` and `1221`'s commands use it too, so all say the same.
4. **The routes,** the back office's own and not the Management API's, whose contract is Umbraco's: the tree, one file, its bytes, add, replace, remove. Each asks for *Code*. The writes take a workspace, and one in Main is refused. An upload is streamed and held to `1221`'s limit, not to that of an ordinary request.
5. **The tree and the screen of a file** in the plugin, in files of their own, with several files added at once by choosing or dropping them. `shared-code-count.js` counts them too. In Main it is read only, with *Edit in workspace*.
6. **`main-ask-model.js`** gets the new addresses, held to the server's list by `tests/main-ask.test.ts`.
7. **The docs:** `docs/rendering.md` no longer says the back office doesn't edit it. `docs/permissions.md`, a guide, `bun run generate`.

**What is risky.** Bytes served from the site's own address. Nothing new is served: the file goes out as any in `public/` does, with its type and `nosniff`, and only once it is published, or at the workspace's own address. A test looks at an `.html` and an `.svg` in the screen: the picture is shown as an image and never opened as a page of the back office.

**The first failing test:** `tests/public-files-screen.test.ts`, the route that lists the files, refused without *Code*.

**Left out:** renaming or moving one. Its address would change, and links to it break; it is added under the new name and the old one removed.

## Acceptance criteria

- [ ] In a workspace somebody with *Code* adds, replaces and removes a public file, and sees it at the workspace's own address before it is published.
- [ ] In Main the files are read only, and lead to a workspace.
- [ ] Somebody without *Code* is not shown the screen, and is refused by its routes.
- [ ] A file over the limit, a name that isn't served and a reserved address are refused in words before anything is kept. A page's, a route's or a generated file's address is asked about first.
- [ ] The commands of `1221` and `crombolo components check` say the same of the same name.
- [ ] No command is needed: `1221` has those that do the same.
- [ ] No operation is added to the pairs and sequences of `938` that `1221` hasn't put there.
- [ ] Tested on SQLite and Postgres. There is no migration.
- [ ] The screens match the approved board. The docs and release notes have it.

## Design

A design board is drawn and approved before the build:

- *Public files* in *Shared code*, with folders;
- one file: its address, size and picture;
- adding one and several, replacing and removing;
- a name refused, a name asked about, and a file over the limit;
- in Main, read only.

## Size

M, as written.
