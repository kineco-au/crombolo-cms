# 1233 — Hostnames are set in one place, for the whole site

**Epic:** S — Workspaces and changes · **Priority:** should · **Size:** M · **Release:** 0.119.0
**Depends on:** 946

## Story

As someone who looks after a site, I want its hostnames in one list beside its languages, so that I can see which address reaches which page and language without opening each page.

## Context

Asked for by the maintainer, 2026-12-31, as one of the Umbraco features that Crombolo carries in a harder shape than it needs.

**Today there are two ways.**

- **Umbraco's:** a page's *Culture and hostnames* dialog, which writes the `domain` table, behind the permission `pages:culture-and-hostnames` on that page.
- **Crombolo's** (story `502`): `domains.ts` at the site's root. The file is the truth, each start brings the table to it, `${VAR}` is read from the environment so one file serves every environment, and `crombolo domains list|set|clear|undo|apply` work on it (`packages/server/src/domains.ts`).

A site with no file has only the dialog. A site with one has both, and what the dialog writes lasts until the next start.

**Hostnames aren't content.** They differ in each environment, they are not reviewed with a page, and they aren't part of what a deploy carries (`docs/schema-as-code.md`). `946` makes the same call for languages: settings of the whole site, changed in Main alone, outside workspaces and workflows.

**What is proposed.** Hostnames are settings of the whole site, beside its languages:

- one screen lists each hostname with its page and language, and a page's own default language;
- the dialog on a page goes, or only shows what reaches the page and leads to the screen;
- one permission for the list, not one on each page;
- one store.

Read in the 0.118.0 code and not run. To be read first: whether a workspace can hold a hostname today, and what a change from another site does with one.

## To decide

**1. Where they are kept.**

| | Means | For | Against |
|---|---|---|---|
| **A, the database, and the file is what a deploy applies** | The screen and the commands write the table; a site with `domains.ts` has it applied at each start, as now | Nothing changes for a site that deploys the file; a site without one needs no file | The file still wins at a start, so a hostname set on the screen of such a site is lost, and the screen must say so |
| **B, the file always** | The screen writes `domains.ts`; a site without one is given one at the upgrade | One truth that is read in a review | A site whose files can't be written at run time can't use the screen |

I recommend A, with the screen read only on a site that has the file.

**2. The dialog on a page:** gone, or kept to show what reaches the page. I recommend it shows and leads to the screen.

**3. Who may change the list.** Whoever may change languages, or a permission of its own. Groups that have *Culture and hostnames* on some pages today lose it; the upgrade note says who.

The screen is drawn on a design board with `946`'s *Languages* screen. The maintainer chooses each before the build.

## Plan

An outline. It is planned in full before it is built.

1. The list first: who reads and writes `domain` today, and what a workspace and a change do with one.
2. The screen beside *Languages*, as designed, and the permission as decided in 3.
3. The dialog as decided in 2; the Management API's routes for a page's hostnames answer as the client needs and write nothing.
4. `crombolo domains` works as now on the one store.
5. The docs (`docs/operations.md`, `docs/permissions.md`, `docs/configuration.md`) and the upgrade note.

## Acceptance criteria

- [ ] A site upgraded from 0.118.0 answers every hostname as before, with a `domains.ts` and without, on SQLite and Postgres.
- [ ] One screen lists and changes hostnames, as designed; a site with `domains.ts` is told there where they are set.
- [ ] No hostname is set from a page, and a workspace, a change and an import hold none; each says so where one is sent.
- [ ] `crombolo domains list`, `set`, `clear`, `undo` and `apply` work as before; no command is added.
- [ ] Who may change the list is as decided, and the upgrade note names the groups that lose *Culture and hostnames*.
- [ ] No operation is added to the pairs and sequences of `938`: hostnames change outside workspaces, as languages do after `946`.
- [ ] The release notes have it.
