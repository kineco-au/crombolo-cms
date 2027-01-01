# 1335 — A page keeps its old code until the package its new code needs is installed

**Epic:** R — Architecture and reliability · **Priority:** should · **Size:** L · **Release:** 0.119.0
**Depends on:** 1328

## Story

As whoever publishes a change, I want a page to go on with the code it had until the package its new code needs is installed, so that visitors don't get an error meanwhile.

## Context

Decided by the maintainer on 2027-01-01: the page keeps its old code and the health check says so, rather than the page showing an error.

A publish tries its packages first and installs them once it is live (`1220`). Where that install fails, the files are in place without the package. Measured for `1328`, with the files written by hand into a running site: **the server takes a page's new code at once and the page answers 500, while for a route it keeps the code it had.**

**Why** (read in `snapshots.ts`, `core.ts`, `renderer.ts`): a server takes the site's components as one copy of the whole folder. Before it serves a new copy it loads the actions, routes and middleware from it, and refuses the copy if one fails. A page's code is loaded only when the page is first drawn, so nothing finds the missing package before a visitor does.

## Plan

1. **To be tried first:** whether a file that failed to import can be imported in the same process once its package is there. The copy is named by what it holds, so it would be the same path again. If the runtime remembers the failure, the copy needs another name.
2. **Finding it.** Before a copy is served, the imports of its pages, and of what those import, are looked up without running them. Only one that can't be found counts. Any other fault in a page's code is as now.
3. **Only where there is old code to keep.** A server that is starting has none, and must come up as it does today.
4. **Taking the new code once the package is in.** A server looks again only when a file of the components has changed (`#check`), so the install has to tell it. Each server of the site, as each has its own memory.
5. **Saying so.** *Health Check* and `crombolo health` name each page that waits, and the package. Whoever published is told that it isn't live yet, in the publish's answer, beside what `1220` says of the packages. What a server last refused is kept until it next takes a copy (`#refused`), so it can't be what *Health Check* reads: after a revert it would still be there.

## What it can't do

- **After a restart the old code is gone.** It is only in the memory of the server that was running. The page then fails until the package is in.
- **A new page has no old code.** It can't be shown until the package is in.
- **A package that is there in an older version** is found, so the new code runs against the old version until the install and a restart, as today.
- An import made while the page is drawn isn't seen beforehand.

## What was worked out

**A layout or a component shared by several pages.** The new copy of it is in every page that uses it, so if it needs the package, all of them wait. A page's layout is loaded beside the page and not by it, so both have to come from the same copy. Otherwise a page's old code is drawn in a new layout, which nobody has seen.

**A change where one page waits and the rest could go live.** One copy serves the whole site, so today it is all or nothing, as for a route. Whatever is published afterwards is in the same folder, and waits too. This is the first question below.

**Old code and new fields.** A publish puts its content and types live in the database at once, whatever the code does. So old code can be drawn with a field that is gone or renamed. It is so for a route's old code today. This is the second question.

**A revert while it waits** needs no choice. The files are then as the old copy has them, the server finds that it already serves that copy, and nothing waits any more. If other changes were published meanwhile, they go live with the revert.

## To be decided

**1. What waits?**

- **A.** All of the site's components, as for a route. Every page is drawn from one version of the code, and little is built. But one missing package holds back every later change to components, until it is installed or reverted.
- **B.** Only the pages that need the package, with their layouts and shared components as they were. The rest goes live. Two versions of the code are then served side by side, and a page is drawn by the older one for as long as it waits, later changes to it included. It is much more to build.

*Suggested:* A, as it does what a route does already, and *Health Check* says what holds the rest back.

**2. What about old code that meets new fields and types?**

- **A.** It is accepted and said in the docs, as for a route today. A page whose field was removed may show a gap, or fail.
- **B.** A change whose packages can't be installed is reverted by itself, content, types and code. Nothing is half live, but a published change goes away with nobody asking, and an install that would have worked a minute later is not waited for.

*Suggested:* A.

**3. Does a restart then have to be refused for a page too?** `1334` refuses none for a page's import, as the page fails on the running server as well. Once this is built it doesn't, and a restart is what breaks it. This reaches sites of every size: the new server comes up, so it takes over.

- **A.** `1334`'s check covers a page that waits, on every site, and can be forced.
- **B.** It restarts, and the docs and *Health Check* say what it will do. The packages' own message already asks for no restart until they are in.

*Suggested:* A, or this story's work is undone by the next restart.

## Acceptance criteria

- [ ] A page whose new code imports a package that isn't installed goes on answering with its old code on a running server, and no request gets a 500.
- [ ] Once the package is installed, the page takes its new code with no restart, on every server of the site.
- [ ] *Health Check* and `crombolo health`, `-o json` too, name the page and the package it waits for, and neither once it is in or reverted.
- [ ] Whoever publishes is told that the page isn't live yet: in the back office, by `crombolo workspace publish` and by the MCP tool.
- [ ] A shared layout or component that needs the package leaves each page that uses it as it was, its layout too.
- [ ] A server that starts while the package is missing comes up, and only the pages that need it fail.
- [ ] A new page that waits is named as well.
- [ ] A revert while it waits leaves the old code serving, and nothing is named any more.
- [ ] No new command: `crombolo health` and the publish say it. Tests on a real server, and a table of cases for what is decided.
- [ ] `docs/operations.md`, `docs/workspaces.md` and the release notes say it, with what it can't do. The words are provisional until the maintainer has approved them.
