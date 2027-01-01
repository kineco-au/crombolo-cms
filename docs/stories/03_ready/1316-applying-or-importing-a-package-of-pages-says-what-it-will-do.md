# 1316 — Applying or importing a package of pages says what it will do to the pages

**Epic:** I — Hardening · **Priority:** should · **Size:** S · **Release:** 0.118.0
**Depends on:** —

## Story

As someone who moves a few pages from one site to another by the command line, I want to be told what will happen to those pages, so that I'm not put off by a warning about code the package doesn't have, and don't lose files I meant to keep.

## Context

Seen on 0.117.1, and the same on this release's code, 2027-01-01, on SQLite. The package was made with `crombolo site export --subtree /Campaigns --drafts --include-content`: four pages, and no code, types or settings. It was taken to a copy of the same site, in that site's own folder.

| Asked | It says | What is in the package |
|---|---|---|
| `crombolo site apply <folder> --dry-run` | First “Site package: replaces this site's code, config and dependencies”, then a plan of four unchanged pages | Pages only. Nothing it lists after that is code |
| `crombolo site import <folder>` | “removes 7 file(s) not in the file”: `schema/schema.ts`, the types and the template. Then “Nothing was made: a mode says how to replace this site.” and “Pass --replace: what it loses goes to the recycle bin once it is published.” | The same |

- **`apply`** writes the line for every site package, whatever is in it (`printSitePackage`, `packages/cli/src/support/describe.ts`). Applying is right for such a package: it changes the pages that differ, and leaves the rest.
- **`import`** is made to replace a whole site, and the package isn't one. The same answer says that the schema is not applied, as the file carries none, and lists the site's schema file among those to remove. What `--replace` then does with this package has not been tried. That comes first.

## What to build

1. Try `site import --replace` with such a package, on a copy, and write here what it changes.
2. `site apply` names what the package holds. The line about code, config and dependencies is there only where the package has some.
3. `site import` of a package that holds part of a site says so first, and names `site apply`. It lists no file as removed for want of being in a package that carries no files.

Provisional words, for the maintainer:

- `apply`, pages only: “Brings 4 pages. This site's code, settings and everything else stay as they are.”
- `import`, part of a site: “This package holds 4 pages, not a whole site. To bring them in, and leave the rest as it is: crombolo site apply <folder>”

**Commands.** None is added. What `-o json` answers stays as it is, but for the files that are no longer listed.

## Acceptance criteria

- [ ] What `site import --replace` does with a package of pages is written here, from a try.
- [ ] `site apply` of a package with no code, config or dependencies doesn't say that it replaces them, and one that has them says so as today.
- [ ] `site import` of a package that holds part of a site says what it holds and names `site apply`, and lists no file for removal.
- [ ] The same is said for a hosted site, with `--profile`.
- [ ] Each is tested for a package of pages, one of media and one of a whole site.
- [ ] The words are approved by the maintainer.
