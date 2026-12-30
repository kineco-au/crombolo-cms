# 949 — Both databases end the same

**Epic:** S — Workspaces and changes · **Priority:** must · **Size:** S · **Release:** 0.118.0
**Depends on:** 938, 1124

## Story

As someone who runs Crombolo on Postgres, I want the same steps to leave the same site as on SQLite, so that a fault on one database alone is found by a test.

## Context

Asked for by the maintainer, 2026-12-28, for the stability release. `936` was wrong on Postgres alone: a type’s compositions came back in another order. Each test job runs
one database, so nothing holds the two against each other, and `938`’s pairs run on Postgres on release builds only.

## Plan

1. **What is left, written the same way:** the site exported whole, which is written in one order whatever the database, with what an export leaves out added: the
   recycle bin, workspaces, changes that can be undone, and who may see what.
2. **In the Postgres job,** each of `938`’s sequences and a share of its pairs run on a SQLite site too, which needs no service, and the two are compared.
3. **A difference** prints its seed or pair and what differs. One that is meant, such as the order of things made in the same moment, is on a list with why.

**Moved to 0.118.0 by the maintainer, 2026-12-30,** with the rest of what was not started, so that 0.117.0 goes out. Built after `1124`, so that it is written once, for a site whose Main is read only.

## Acceptance criteria

- [ ] The same steps on both databases leave the same site, or the test fails naming what differs.
- [ ] It fails on `936`’s fault with its fix taken out.
- [ ] It runs on release builds, with the time it adds measured and written here.
- [ ] Every difference found is fixed in 0.117.0, or listed with why it is meant.
- [ ] No new `crombolo` command: nothing a site does changes. `docs/testing.md` says so.
