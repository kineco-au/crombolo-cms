# 1233 — Hostnames are set in one place, for the whole site

**Epic:** S — Workspaces and changes · **Priority:** should · **Size:** M · **Release:** 0.119.0
**Depends on:** 946

## Story

As someone who looks after a site, I want its hostnames in one list beside its languages, so that I can see which address reaches which page and language without opening each page.

## Context

Asked for by the maintainer, 2026-12-31, as one of the Umbraco features that Crombolo carries in a harder shape than it needs.

Read in the 0.118.0 code, 2026-12-31: `packages/server/src/domains.ts`, `packages/data/src/repositories/domains.ts`, `setDomains` in `packages/content/src/operations.ts`, `packages/cli/src/support/domains.ts` and `tests/domains.test.ts`. Nothing was run.

**There are two ways in, and one of them is spread over the pages:**

- **A page's *Culture and hostnames* dialog,** behind `pages:culture-and-hostnames` on that page. It holds the page's hostnames, each with a language, and the page's own default language.
- **`domains.ts`** at the site's root (story `502`). Each start brings the `domain` table to it, `${VAR}` is read from the environment, and `crombolo domains list|set|clear|undo|apply` work on it.

**The doc was wrong about what the dialog does.** On a site with the file, a save in the dialog writes the file too (`writeDomainsFor`), so it isn't lost at the next start. `tests/domains.test.ts` holds that.

**Two things do go wrong,** read in the code and to be shown by a failing test first:

- **The dialog replaces a page's `${VAR}` with what it came to here.** It keeps other pages' entries as written, but rewrites the saved page's from what the dialog sent. The file then carries one environment's hostname to all of them.
- **`crombolo domains set` on a site without a file** makes one with that page alone and applies it. Hostnames set in the dialog on other pages are then unbound.

**A workspace holds none.** `setDomains` refuses in one, and a change, a bundle and a replace carry none. The undo of a deleted page puts its hostnames back where they are free (`931`), and removing a language takes its hostnames.

**Hostnames aren't content.** They differ in each environment and aren't reviewed with a page. `946` makes the same call for languages: settings of the whole site, changed in Main alone.

**What is proposed:** one screen beside *Languages* that lists each hostname with its page and language, and each page's own default language; one permission for it; and no setting of hostnames on a page.

## What it waits for

`946`, for the *Languages* screen this stands beside, and for hostnames that name a language not shown yet. The two faults above are firm and can be mended now. The rest waits.

## To decide

**1. What the screen writes on a site that has `domains.ts`.**

| | Means | For | Against |
|---|---|---|---|
| **A, the table and the file, as the dialog does today** | A change on the screen is in the file at once. An entry with `${VAR}` is shown with what it comes to here, and is changed in the file only | Nothing is taken away, and nothing is lost at a start | Where the site's files are replaced by a deploy, the change must be committed too, and the screen says so |
| **B, read only there** | The screen lists, and says that `domains.ts` sets them | One place to change them | Takes away what the dialog can do today |
| **C, a file for every site** | A site without one is given one at the upgrade | One truth, that can be reviewed | A site whose files can't be written can't use the screen |

I recommend A. Where the file can't be written, the screen is read only and says why.

**2. What is left on a page.**

| | Means | For | Against |
|---|---|---|---|
| **A, a menu item that opens the list at that page** | *Hostnames…* leads to the screen, with that page's rows shown | Found where people look for it today | Leaves the page |
| **B, a dialog that only shows** | The page's hostnames and a link | Stays on the page | A dialog that does nothing |
| **C, nothing** | Only the screen | Least | People look for it on the page |

I recommend A, offered to whoever may change the list.

**3. Who may change the list.**

| | Means | For | Against |
|---|---|---|---|
| **A, whoever has *Culture and hostnames* on every page** | The permission there is, held from the top. `crombolo domains apply` asks this already | No new permission, and nobody gains anything. By default only administrators have it | A group that has it on one branch alone loses it |
| **B, whoever may change languages** | The *Translation* section, as `946` | One rule for the two screens | Translators could take the site off the air |
| **C, a permission of its own** | Named *Hostnames* | Clear | One more to give, and every group has to be looked at |

I recommend A. The upgrade note says how to find the groups that lose it, and `crombolo upgrade check` names them.

**4. The commands on a hosted site.** `crombolo domains` works only in the site's folder; `946` gives `languages` a `--profile`.

| | Means | For | Against |
|---|---|---|---|
| **A, `list`, `set` and `clear` take `--profile`** | What the screen does can be done from the command line on any site | Every operation has its command | Three routes more |
| **B, as now** | A hosted site's are changed on the screen, or in the file and deployed | Nothing to build | The screen can do what no command can |

I recommend A. `undo` and `apply` are about the file, and stay in the folder.

## Plan

Provisional: written for the recommended options above; it is settled with the maintainer once 0.118.0 is finished.

1. **The two faults first,** each with its failing test in `tests/domains.test.ts`. An entry whose `${VAR}` comes to the hostname sent is kept as written (`writeDomainsFor`). `domains set` on a site without a file starts the file with what is bound now (`rewriteDomains`).
2. **Read `946`'s screen, routes and permission again** once it is in.
3. **What a save does** is a function of the file's entries, what is bound and what was asked: the new entries, or why not (a hostname another page has, a language the site lacks, a name that isn't valid, an entry set by `${VAR}`). In a file of its own, tried with a table.
4. **The routes,** the back office's own: list, set, clear. A page the reader may not open is counted, not named, as `domains list` does. They write the table, the file, the audit entry and the message to the other servers.
5. **The screen,** as the board has it, beside *Languages*.
6. **On a page,** Umbraco's action is left out (`exclude('Umb.EntityAction.Document.CultureAndHostnames')`) and the menu item takes its place. The Management API's `GET …/domains` answers as now. Its `PUT` is refused, with a sentence that says where to do it.
7. **The commands** take `--profile`, by the same routes.
8. **The permission** can't be given on one page any more. `crombolo upgrade check` names the groups that have it so.
9. **The docs:** `docs/operations.md`, `docs/permissions.md`, `docs/configuration.md`, `docs/workspaces.md`, a guide's words, `bun run generate`.

**What is risky.** A wrong hostname takes a site off the air. The screen asks before it takes away the one the person is using, and `domains undo` still puts the file back. **What breaks:** a program that sends `PUT …/domains`. The release notes say what to call.

## Acceptance criteria

- [ ] A site upgraded from 0.118.0 answers every hostname as before, with a `domains.ts` and without, on SQLite and Postgres.
- [ ] One screen lists, adds, changes and removes hostnames and a page's own default language, as approved.
- [ ] On a site with `domains.ts` the file has each change at once, and every `${VAR}` in it is as it was. Where the file can't be written, the screen is read only and says so.
- [ ] `crombolo domains set` on a site without a file keeps every hostname that was bound.
- [ ] No hostname is set from a page: the API's `PUT` is refused in words. A workspace, a change and an import hold none, as now.
- [ ] The undo of a deleted page puts its hostnames back as now, and removing a language takes its own.
- [ ] Whoever has *Culture and hostnames* on every page may change the list, and nobody else. `crombolo upgrade check` names the groups that lose it.
- [ ] `crombolo domains list`, `set` and `clear` do the same with `--profile`; `undo` and `apply` work as before. No command is added.
- [ ] No operation is added to the pairs and sequences of `938`: hostnames change outside workspaces, as languages do after `946`.
- [ ] No migration is planned. The docs and release notes have it, with what a program does instead.

## Design

A design board is drawn and approved before the build, with `946`'s *Languages* screen:

- the list, with a hostname, its page and its language, and a page's own default language;
- adding, changing and removing one, and the question when it is the one in use;
- a site with `domains.ts`, an entry set by `${VAR}`, and a file that can't be written;
- the list opened from a page, and pages the reader may not open.

## Size

M. The two faults are S, and can be mended by themselves before it.
